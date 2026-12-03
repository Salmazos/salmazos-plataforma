import { NextRequest, NextResponse } from "next/server";
import { registrarAuditoria } from "@/lib/audit";
import { parseBody, entrevistaRelatorioSchema } from "@/lib/schemas";
import { carregarEntrevista } from "@/lib/entrevistaDados";
import { abrirEntrevista } from "@/lib/entrevistaAcesso";
import { normalizarTextoRelatorio } from "@/lib/entrevistaRelatorioEdicao";

interface Params {
  params: Promise<{ id: string }>;
}

const SEM_EDICAO = { resumo_original_ia: null, resumo_editado_em: null, resumo_editado_por: null, resumo_editado_por_nome: null };

// Edição manual do relatório: texto 100% humano (não passa pela IA), gravado na MESMA coluna que o portal, o "Copiar relatório" e o perfil já leem.
// A auditoria leva só o TAMANHO do texto: o conteúdo pode ter dado de saúde.
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    const { svc, user, entrevista, unidadeId, nome } = aberta;

    const parsed = parseBody(entrevistaRelatorioSchema, await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

    if (entrevista.status !== "finalizada") {
      return NextResponse.json({ error: "Só é possível editar o relatório de uma entrevista finalizada." }, { status: 400 });
    }
    if (!entrevista.resumo_ia) {
      return NextResponse.json({ error: "Esta entrevista ainda não tem relatório. Gere o relatório antes de editar." }, { status: 400 });
    }
    const { texto } = parsed.data;
    if (texto === normalizarTextoRelatorio(entrevista.resumo_ia)) {
      return NextResponse.json({ data: await carregarEntrevista(svc, id), alterado: false });
    }

    const { data: linha, error: erroLeitura } = await svc.from("entrevistas_candidato").select("resumo_original_ia").eq("id", id).maybeSingle();
    if (erroLeitura) return NextResponse.json({ error: erroLeitura.message }, { status: 400 });
    // O original é guardado só na 1ª edição: da 2ª em diante o resumo_ia já é texto humano.
    const semOriginal = (linha as { resumo_original_ia: string | null } | null)?.resumo_original_ia == null;

    const { error } = await svc
      .from("entrevistas_candidato")
      .update({
        ...(semOriginal ? { resumo_original_ia: entrevista.resumo_ia } : {}),
        resumo_ia: texto,
        resumo_editado_em: new Date().toISOString(),
        resumo_editado_por: user.id,
        resumo_editado_por_nome: nome,
      })
      .eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    registrarAuditoria({
      usuario_id: user.id,
      usuario_nome: nome,
      acao: "entrevista_relatorio_editado",
      entidade: "entrevista_estruturada",
      entidade_id: id,
      detalhes: { candidato_id: entrevista.candidato_id, tamanho: texto.length },
      unidade_id: unidadeId,
    });
    return NextResponse.json({ data: await carregarEntrevista(svc, id), alterado: true });
  } catch (err) {
    console.error("[PATCH /api/entrevistas/[id]/relatorio]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}

// "Restaurar original": devolve o texto gerado guardado na 1ª edição e apaga a marca de edição.
export async function DELETE(_request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    const { svc, user, entrevista, unidadeId, nome } = aberta;

    if (entrevista.status !== "finalizada") {
      return NextResponse.json({ error: "Só é possível restaurar o relatório de uma entrevista finalizada." }, { status: 400 });
    }
    const { data: linha, error: erroLeitura } = await svc.from("entrevistas_candidato").select("resumo_original_ia").eq("id", id).maybeSingle();
    if (erroLeitura) return NextResponse.json({ error: erroLeitura.message }, { status: 400 });
    const original = (linha as { resumo_original_ia: string | null } | null)?.resumo_original_ia;
    if (!entrevista.resumo_editado_em || !original) {
      return NextResponse.json({ error: "Este relatório não tem edição para restaurar." }, { status: 400 });
    }

    const { error } = await svc.from("entrevistas_candidato").update({ resumo_ia: original, ...SEM_EDICAO }).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    registrarAuditoria({
      usuario_id: user.id,
      usuario_nome: nome,
      acao: "entrevista_relatorio_restaurado",
      entidade: "entrevista_estruturada",
      entidade_id: id,
      detalhes: { candidato_id: entrevista.candidato_id, tamanho: original.length },
      unidade_id: unidadeId,
    });
    return NextResponse.json({ data: await carregarEntrevista(svc, id) });
  } catch (err) {
    console.error("[DELETE /api/entrevistas/[id]/relatorio]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
