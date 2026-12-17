import type { createServiceClient } from "@/lib/supabase/server";
import { generateUniqueSlug } from "@/lib/slug";
import { registrarAuditoria } from "@/lib/audit";
import { registrarHistorico } from "@/lib/registrarHistorico";
import { sincronizarEncaminhamentoComEtapa } from "@/lib/sincronizarEncaminhamento";

// Vaga casada (vaga que já nasce fechada e preenchida), usada pela Admissão Rápida e pela Readmissão.
// Em duas etapas: criarVagaCasada só cria linhas novas (dá pra desfazer apagando); efetivarVagaCasada mexe no
// que já existia (candidato, encaminhamento, histórico) e por isso só roda quando nada mais pode falhar.

type Service = ReturnType<typeof createServiceClient>;
export type TipoServicoCasado = "mao_obra_temporaria" | "terceirizacao";

export interface ClienteVagaCasada {
  id: string;
  nome: string;
  unidade_id: string | null;
}

export function statusAlocacao(tipoServico: TipoServicoCasado): string {
  return tipoServico === "mao_obra_temporaria" ? "alocado_mot" : "alocado_terceirizacao";
}

export type VagaCasadaCriada =
  | { ok: true; vaga: { id: string; titulo: string; tipo_servico: string; cliente_id: string }; cvId: string; dataInicio: string }
  | { ok: false; etapa: "vaga" | "vinculo"; error: string; vagaId?: string };

export async function criarVagaCasada(
  svc: Service,
  o: {
    cliente: ClienteVagaCasada;
    tipoServico: TipoServicoCasado;
    funcao: string;
    candidatoId: string;
    responsavel: string | null;
    responsavelVaga: string;
    observacoes: string;
    origem: string;
    userId: string;
  }
): Promise<VagaCasadaCriada> {
  const funcao = o.funcao.trim();
  const slug = await generateUniqueSlug(funcao, svc);
  const agoraISO = new Date().toISOString();
  const hojeISO = agoraISO.split("T")[0];

  // Nasce e já morre "fechada": não é uma vaga real em processo, já veio preenchida.
  // visivel_publicamente=false é redundante com status='fechada' (ambos já escondem do site,
  // ver vagas/page.tsx e vagas/[slug]/page.tsx), mantido pra nunca depender de só um dos dois filtros.
  const { data: vaga, error: vagaError } = await svc
    .from("vagas")
    .insert({
      titulo: funcao,
      slug,
      cliente_id: o.cliente.id,
      tipo_servico: o.tipoServico,
      num_posicoes: 1,
      num_posicoes_abertas: 0,
      status: "fechada",
      visivel_publicamente: false,
      responsavel: o.responsavelVaga,
      confidencial: false,
      taxa_cancelamento: false,
      observacoes: o.observacoes,
      data_abertura: agoraISO,
      data_fechamento: agoraISO,
      // Vaga fica na unidade do cliente, como toda vaga com cliente (ver POST /api/vagas).
      unidade_id: o.cliente.unidade_id,
    })
    .select("id, titulo, tipo_servico, cliente_id")
    .single();
  if (vagaError) return { ok: false, etapa: "vaga", error: vagaError.message };

  registrarAuditoria({
    usuario_id: o.userId,
    acao: "vaga_criada",
    entidade: "vagas",
    entidade_id: vaga.id,
    detalhes: { titulo: vaga.titulo, tipo_servico: vaga.tipo_servico, status: "fechada", origem: o.origem },
  });

  const { data: cv, error: cvError } = await svc
    .from("candidatos_vagas")
    .insert({
      vaga_id: vaga.id,
      candidato_id: o.candidatoId,
      cliente_id: o.cliente.id,
      etapa: "contratado",
      data_inicio: hojeISO,
      responsavel: o.responsavel,
    })
    .select("id")
    .single();
  if (cvError) return { ok: false, etapa: "vinculo", error: cvError.message, vagaId: vaga.id };

  return { ok: true, vaga, cvId: cv.id, dataInicio: hojeISO };
}

export async function efetivarVagaCasada(
  svc: Service,
  o: {
    cliente: ClienteVagaCasada;
    tipoServico: TipoServicoCasado;
    candidatoId: string;
    vaga: { id: string; titulo: string };
    cvId: string;
    dataInicio: string;
    descricaoHistorico: string;
    origem: string;
  }
): Promise<void> {
  void sincronizarEncaminhamentoComEtapa(o.candidatoId, o.cliente.id, "contratado", svc);

  await svc
    .from("candidatos")
    .update({
      status_alocacao: statusAlocacao(o.tipoServico),
      alocacao_cliente_nome: o.cliente.nome,
      alocacao_vaga_titulo: o.vaga.titulo,
      alocacao_data_inicio: o.dataInicio,
      alocacao_data_fim: null,
      alocacao_tipo_servico: o.tipoServico,
      alocacao_renovavel: o.tipoServico === "terceirizacao",
    })
    .eq("id", o.candidatoId);

  void registrarHistorico({
    candidato_id: o.candidatoId,
    tipo: "contratado",
    descricao: o.descricaoHistorico,
    metadata: { cv_id: o.cvId, vaga_id: o.vaga.id, data_inicio: o.dataInicio, tipo_servico: o.tipoServico, origem: o.origem },
  });
}
