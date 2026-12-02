import { NextRequest, NextResponse } from "next/server";
import { registrarAuditoria } from "@/lib/audit";
import { carregarEntrevista } from "@/lib/entrevistaDados";
import { abrirEntrevista } from "@/lib/entrevistaAcesso";
import { regenerarResumoEntrevista } from "@/lib/entrevistaResumo";

interface Params {
  params: Promise<{ id: string }>;
}

// Finaliza a entrevista e gera o resumo. Em entrevista já finalizada, só gera o resumo de novo (botão "Gerar resumo"). Se a IA falhar, a
// entrevista fica finalizada sem resumo (resumo_ok = false) — a IA nunca trava o analista.
export async function POST(_request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    const { svc, user, entrevista, unidadeId, nome } = aberta;

    const finalizando = entrevista.status === "em_andamento";
    if (finalizando) {
      const { error } = await svc
        .from("entrevistas_candidato")
        .update({ status: "finalizada", finalizada_em: new Date().toISOString() })
        .eq("id", id)
        .eq("status", "em_andamento");
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const resultado = await regenerarResumoEntrevista(id, svc);

    registrarAuditoria({
      usuario_id: user.id,
      usuario_nome: nome,
      acao: finalizando ? "entrevista_finalizada" : "entrevista_resumo_regerado",
      entidade: "entrevista_estruturada",
      entidade_id: id,
      detalhes: { candidato_id: entrevista.candidato_id, candidato_vaga_id: entrevista.candidato_vaga_id, resumo_gerado: resultado.ok && resultado.resumo != null },
      unidade_id: unidadeId,
    });
    return NextResponse.json({ data: await carregarEntrevista(svc, id), resumo_ok: resultado.ok });
  } catch (err) {
    console.error("[POST /api/entrevistas/[id]/finalizar]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
