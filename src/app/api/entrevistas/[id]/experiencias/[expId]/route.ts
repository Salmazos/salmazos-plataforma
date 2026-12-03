import { NextRequest, NextResponse } from "next/server";
import { registrarAuditoria } from "@/lib/audit";
import { experienciaEmBranco } from "@/lib/entrevistaEstruturada";
import { carregarExperiencias } from "@/lib/entrevistaDados";
import { abrirEntrevista } from "@/lib/entrevistaAcesso";
import { regenerarResumoEntrevista } from "@/lib/entrevistaResumo";

interface Params {
  params: Promise<{ id: string; expId: string }>;
}

// Remoção SEMPRE explícita (nunca por omissão num PATCH). Em entrevista finalizada, tirar uma experiência com conteúdo é edição: refaz o
// resumo, grava quem editou e audita só a POSIÇÃO (nunca o nome da empresa nem o conteúdo).
export async function DELETE(_request: NextRequest, { params }: Params) {
  try {
    const { id, expId } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    const { svc, user, entrevista, unidadeId, nome } = aberta;

    const experiencias = await carregarExperiencias(svc, id);
    const indice = experiencias.findIndex((e) => e.id === expId);
    if (indice < 0) return NextResponse.json({ error: "Experiência não encontrada." }, { status: 404 });
    const removida = experiencias[indice];

    const { error } = await svc.from("entrevista_experiencias").delete().eq("id", expId).eq("entrevista_id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    let resumoOk: boolean | null = null;
    if (entrevista.status === "finalizada" && !experienciaEmBranco(removida)) {
      await svc
        .from("entrevistas_candidato")
        .update({ editada_por: user.id, editada_por_nome: nome, editada_em: new Date().toISOString() })
        .eq("id", id);
      // Relatório editado à mão não é refeito sozinho (a tela avisa que as respostas mudaram).
      const editadoAMao = entrevista.resumo_editado_em != null;
      if (!editadoAMao) resumoOk = (await regenerarResumoEntrevista(id, svc)).ok;
      registrarAuditoria({
        usuario_id: user.id,
        usuario_nome: nome,
        acao: "entrevista_editada_apos_finalizar",
        entidade: "entrevista_estruturada",
        entidade_id: id,
        detalhes: { candidato_id: entrevista.candidato_id, perguntas_alteradas: [], experiencias_alteradas: [], experiencias_removidas: [indice + 1], resumo_regerado: resumoOk, ...(editadoAMao ? { relatorio_editado_mantido: true } : {}) },
        unidade_id: unidadeId,
      });
    }
    return NextResponse.json({ ok: true, resumo_ok: resumoOk });
  } catch (err) {
    console.error("[DELETE /api/entrevistas/[id]/experiencias/[expId]]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
