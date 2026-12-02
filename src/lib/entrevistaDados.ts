import { createServiceClient } from "@/lib/supabase/server";
import { ordenarRespostas, type RespostaEntrevista } from "@/lib/entrevistaEstruturada";

type ServiceClient = ReturnType<typeof createServiceClient>;

export const COLUNAS_ENTREVISTA =
  "id, candidato_id, candidato_vaga_id, status, ciente_candidato, ciente_texto, ciente_em, iniciada_por_nome, finalizada_em, resumo_ia, resumo_gerado_em, editada_por_nome, editada_em, created_at";
export const COLUNAS_RESPOSTA =
  "id, entrevista_id, pergunta_id, ordem, chave, pergunta_texto, tipo_resposta, visivel_cliente, resposta_sim_nao, resposta_texto";

export interface EntrevistaLinha {
  id: string;
  candidato_id: string;
  candidato_vaga_id: string;
  status: "em_andamento" | "finalizada";
  ciente_candidato: boolean;
  ciente_texto: string | null;
  ciente_em: string | null;
  iniciada_por_nome: string | null;
  finalizada_em: string | null;
  resumo_ia: string | null;
  resumo_gerado_em: string | null;
  editada_por_nome: string | null;
  editada_em: string | null;
  created_at: string;
}

// Visão do ANALISTA: todas as respostas, internas inclusive. O portal nunca usa esta função (tem a sua consulta filtrada).
export async function anexarRespostas(svc: ServiceClient, entrevistas: EntrevistaLinha[]): Promise<(EntrevistaLinha & { respostas: RespostaEntrevista[] })[]> {
  if (entrevistas.length === 0) return [];
  const { data } = await svc
    .from("entrevista_respostas")
    .select(COLUNAS_RESPOSTA)
    .in("entrevista_id", entrevistas.map((e) => e.id));
  const porEntrevista = new Map<string, RespostaEntrevista[]>();
  for (const r of (data ?? []) as RespostaEntrevista[]) {
    const lista = porEntrevista.get(r.entrevista_id) ?? [];
    lista.push(r);
    porEntrevista.set(r.entrevista_id, lista);
  }
  return entrevistas.map((e) => ({ ...e, respostas: ordenarRespostas(porEntrevista.get(e.id) ?? []) }));
}

export async function carregarEntrevista(svc: ServiceClient, id: string) {
  const { data } = await svc.from("entrevistas_candidato").select(COLUNAS_ENTREVISTA).eq("id", id).maybeSingle();
  if (!data) return null;
  const [completa] = await anexarRespostas(svc, [data as EntrevistaLinha]);
  return completa;
}
