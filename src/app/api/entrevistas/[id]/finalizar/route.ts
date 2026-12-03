import { NextRequest, NextResponse } from "next/server";
import { registrarAuditoria } from "@/lib/audit";
import { parseBody, entrevistaFinalizarSchema } from "@/lib/schemas";
import { experienciaEmBranco, mensagemExperienciasIncompletas, posicoesIncompletas } from "@/lib/entrevistaEstruturada";
import { carregarEntrevista, carregarExperiencias } from "@/lib/entrevistaDados";
import { abrirEntrevista } from "@/lib/entrevistaAcesso";
import { regenerarResumoEntrevista } from "@/lib/entrevistaResumo";

interface Params {
  params: Promise<{ id: string }>;
}

// Finaliza a entrevista e gera o resumo. Em entrevista já finalizada, só gera o resumo de novo ("Gerar de novo"); se o texto foi editado à mão, só com
// substituir_edicao (uma tela desatualizada nunca apaga a edição de outra pessoa). Se a IA falhar, a entrevista fica finalizada sem resumo
// (resumo_ok = false) — a IA nunca trava o analista.
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    const { svc, user, entrevista, unidadeId, nome } = aberta;

    const parsed = parseBody(entrevistaFinalizarSchema, await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const finalizando = entrevista.status === "em_andamento";
    const editadoAMao = !finalizando && entrevista.resumo_editado_em != null;
    const substituirEdicao = editadoAMao && parsed.data.substituir_edicao === true;
    if (editadoAMao && !substituirEdicao) {
      return NextResponse.json({ error: "O relatório desta entrevista foi editado à mão. Abra a entrevista de novo; para substituir o texto, use \"Gerar de novo\"." }, { status: 409 });
    }
    let descartadas = 0;
    if (finalizando) {
      // Experiência com resposta mas sem empresa ou cargo BLOQUEIA (400, nada é gravado); linha totalmente em branco é descartada; zero é permitido.
      const experiencias = await carregarExperiencias(svc, id);
      const incompletas = posicoesIncompletas(experiencias);
      if (incompletas.length > 0) return NextResponse.json({ error: mensagemExperienciasIncompletas(incompletas) }, { status: 400 });
      const brancas = experiencias.filter(experienciaEmBranco).map((e) => e.id);
      if (brancas.length > 0) {
        const { error: erroDescarte } = await svc.from("entrevista_experiencias").delete().in("id", brancas).eq("entrevista_id", id);
        if (erroDescarte) return NextResponse.json({ error: erroDescarte.message }, { status: 400 });
        descartadas = brancas.length;
      }

      const { error } = await svc
        .from("entrevistas_candidato")
        .update({ status: "finalizada", finalizada_em: new Date().toISOString() })
        .eq("id", id)
        .eq("status", "em_andamento");
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const resultado = await regenerarResumoEntrevista(id, svc, { substituirEdicao });

    registrarAuditoria({
      usuario_id: user.id,
      usuario_nome: nome,
      acao: finalizando ? "entrevista_finalizada" : "entrevista_resumo_regerado",
      entidade: "entrevista_estruturada",
      entidade_id: id,
      detalhes: { candidato_id: entrevista.candidato_id, candidato_vaga_id: entrevista.candidato_vaga_id, resumo_gerado: resultado.ok && resultado.resumo != null, experiencias_em_branco_descartadas: descartadas, ...(substituirEdicao ? { edicao_manual_substituida: resultado.ok } : {}) },
      unidade_id: unidadeId,
    });
    return NextResponse.json({ data: await carregarEntrevista(svc, id), resumo_ok: resultado.ok });
  } catch (err) {
    console.error("[POST /api/entrevistas/[id]/finalizar]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
