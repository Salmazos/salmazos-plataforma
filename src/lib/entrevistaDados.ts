import { createServiceClient } from "@/lib/supabase/server";
import { ordenarExperiencias, ordenarRespostas, type ExperienciaEntrevista, type RespostaEntrevista } from "@/lib/entrevistaEstruturada";

type ServiceClient = ReturnType<typeof createServiceClient>;

export const COLUNAS_ENTREVISTA =
  "id, candidato_id, candidato_vaga_id, status, ciente_candidato, ciente_texto, ciente_em, iniciada_por_nome, finalizada_em, resumo_ia, resumo_gerado_em, editada_por_nome, editada_em, created_at";
export const COLUNAS_RESPOSTA =
  "id, entrevista_id, pergunta_id, ordem, chave, pergunta_texto, tipo_resposta, visivel_cliente, resposta_sim_nao, resposta_texto";

export const COLUNAS_EXPERIENCIA = "id, entrevista_id, ordem, empresa, cargo, remuneracao, atividades, motivo_saida, inicio, inicio_so_mes, inicio_so_ano, fim, fim_so_mes, fim_so_ano";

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
export async function carregarExperiencias(svc: ServiceClient, entrevistaId: string): Promise<ExperienciaEntrevista[]> {
  const { data } = await svc.from("entrevista_experiencias").select(COLUNAS_EXPERIENCIA).eq("entrevista_id", entrevistaId);
  return ordenarExperiencias((data ?? []) as ExperienciaEntrevista[]);
}

// Visão do ANALISTA: todas as respostas, internas inclusive, e todas as experiências. O portal nunca usa esta função (tem a sua consulta filtrada).
export async function anexarRespostas(
  svc: ServiceClient,
  entrevistas: EntrevistaLinha[]
): Promise<(EntrevistaLinha & { respostas: RespostaEntrevista[]; experiencias: ExperienciaEntrevista[] })[]> {
  if (entrevistas.length === 0) return [];
  const ids = entrevistas.map((e) => e.id);
  const [{ data }, { data: exps }] = await Promise.all([
    svc.from("entrevista_respostas").select(COLUNAS_RESPOSTA).in("entrevista_id", ids),
    svc.from("entrevista_experiencias").select(COLUNAS_EXPERIENCIA).in("entrevista_id", ids),
  ]);
  const porEntrevista = new Map<string, RespostaEntrevista[]>();
  for (const r of (data ?? []) as RespostaEntrevista[]) {
    const lista = porEntrevista.get(r.entrevista_id) ?? [];
    lista.push(r);
    porEntrevista.set(r.entrevista_id, lista);
  }
  const expPorEntrevista = new Map<string, ExperienciaEntrevista[]>();
  for (const x of (exps ?? []) as ExperienciaEntrevista[]) {
    const lista = expPorEntrevista.get(x.entrevista_id) ?? [];
    lista.push(x);
    expPorEntrevista.set(x.entrevista_id, lista);
  }
  return entrevistas.map((e) => ({
    ...e,
    respostas: ordenarRespostas(porEntrevista.get(e.id) ?? []),
    experiencias: ordenarExperiencias(expPorEntrevista.get(e.id) ?? []),
  }));
}

export async function carregarEntrevista(svc: ServiceClient, id: string) {
  const { data } = await svc.from("entrevistas_candidato").select(COLUNAS_ENTREVISTA).eq("id", id).maybeSingle();
  if (!data) return null;
  const [completa] = await anexarRespostas(svc, [data as EntrevistaLinha]);
  return completa;
}
