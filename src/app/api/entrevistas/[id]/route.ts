import { NextRequest, NextResponse } from "next/server";
import { registrarAuditoria } from "@/lib/audit";
import { parseBody, entrevistaRespostasSchema } from "@/lib/schemas";
import { textoRespostaNormalizado, type RespostaEntrevista } from "@/lib/entrevistaEstruturada";
import { COLUNAS_RESPOSTA, carregarEntrevista } from "@/lib/entrevistaDados";
import { abrirEntrevista } from "@/lib/entrevistaAcesso";
import { regenerarResumoEntrevista } from "@/lib/entrevistaResumo";

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    return NextResponse.json({ data: await carregarEntrevista(aberta.svc, id) });
  } catch (err) {
    console.error("[GET /api/entrevistas/[id]]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}

// Salva respostas. Em andamento: autosave silencioso. Finalizada: a edição é permitida, fica na auditoria (quem, quando e QUAIS perguntas, sem
// copiar o conteúdo — pode ser dado de saúde) e o resumo é refeito. Um resumo antigo nunca sobrevive a uma resposta alterada.
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    const { svc, user, entrevista, unidadeId, nome } = aberta;

    const parsed = parseBody(entrevistaRespostasSchema, await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const { data: atuais } = await svc.from("entrevista_respostas").select(COLUNAS_RESPOSTA).eq("entrevista_id", id);
    const porId = new Map(((atuais ?? []) as RespostaEntrevista[]).map((r) => [r.id, r]));
    if (!parsed.data.respostas.every((r) => porId.has(r.id))) {
      return NextResponse.json({ error: "Resposta não pertence a esta entrevista." }, { status: 400 });
    }

    const alteradas: string[] = [];
    for (const nova of parsed.data.respostas) {
      const atual = porId.get(nova.id)!;
      // O tipo da pergunta (copiado na entrevista) decide quais campos valem: nunca sobra texto numa pergunta só de Sim/Não, nem o inverso.
      const simNao = atual.tipo_resposta === "texto" ? null : (nova.resposta_sim_nao ?? null);
      const texto = atual.tipo_resposta === "sim_nao" ? null : textoRespostaNormalizado(nova.resposta_texto);
      if (simNao === atual.resposta_sim_nao && texto === textoRespostaNormalizado(atual.resposta_texto)) continue;
      const { error } = await svc.from("entrevista_respostas").update({ resposta_sim_nao: simNao, resposta_texto: texto }).eq("id", nova.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      alteradas.push(atual.pergunta_texto);
    }

    let resumoOk: boolean | null = null;
    if (entrevista.status === "finalizada" && alteradas.length > 0) {
      await svc
        .from("entrevistas_candidato")
        .update({ editada_por: user.id, editada_por_nome: nome, editada_em: new Date().toISOString() })
        .eq("id", id);
      resumoOk = (await regenerarResumoEntrevista(id, svc)).ok;
      registrarAuditoria({
        usuario_id: user.id,
        usuario_nome: nome,
        acao: "entrevista_editada_apos_finalizar",
        entidade: "entrevista_estruturada",
        entidade_id: id,
        detalhes: { candidato_id: entrevista.candidato_id, perguntas_alteradas: alteradas, resumo_regerado: resumoOk },
        unidade_id: unidadeId,
      });
    }

    return NextResponse.json({ data: await carregarEntrevista(svc, id), resumo_ok: resumoOk });
  } catch (err) {
    console.error("[PATCH /api/entrevistas/[id]]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
