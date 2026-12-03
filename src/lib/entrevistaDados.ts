import { createServiceClient } from "@/lib/supabase/server";
import { escolherEstadoEntrevista, type EntrevistaStatusCard, type LinhaEstadoEntrevista } from "@/lib/entrevistaEstado";
import { ordenarExperiencias, ordenarRespostas, type ExperienciaEntrevista, type RespostaEntrevista } from "@/lib/entrevistaEstruturada";

type ServiceClient = ReturnType<typeof createServiceClient>;

export const COLUNAS_ENTREVISTA =
  "id, candidato_id, candidato_vaga_id, status, ciente_candidato, ciente_texto, ciente_em, iniciada_por_nome, finalizada_em, resumo_ia, resumo_gerado_em, resumo_editado_em, resumo_editado_por_nome, editada_por_nome, editada_em, created_at";
export const COLUNAS_RESPOSTA =
  "id, entrevista_id, pergunta_id, ordem, chave, pergunta_texto, tipo_resposta, visivel_cliente, resposta_sim_nao, resposta_texto";

export const COLUNAS_EXPERIENCIA = "id, entrevista_id, ordem, empresa, cargo, remuneracao, atividades, motivo_saida, inicio, inicio_so_mes, inicio_so_ano, fim, fim_so_mes, fim_so_ano";

// Estado da entrevista de cada candidatura, para o botão do card (Kanban geral e tela da vaga). UMA consulta em lote para todos os ids (nunca uma por
// card), só com candidato_vaga_id, status e created_at: nenhum conteúdo de resposta sai daqui. Os ids vêm de telas que já filtraram a unidade.
// A URL do PostgREST tem tamanho máximo: acima de TAMANHO_LOTE_ESTADO ids a lista é repartida em poucos lotes (nunca um por card).
// Falha de qualquer lote = nenhum estado (o card mostra o botão padrão); o log leva só o nome/código do erro, nunca ids nem dados.
export const TAMANHO_LOTE_ESTADO = 150;

export async function mapEstadoEntrevistaPorCandidatura(svc: ServiceClient, cvIds: string[]): Promise<Map<string, EntrevistaStatusCard>> {
  const ids = Array.from(new Set(cvIds.filter(Boolean)));
  const mapa = new Map<string, EntrevistaStatusCard>();
  if (ids.length === 0) return mapa;
  try {
    const lotes: string[][] = [];
    for (let i = 0; i < ids.length; i += TAMANHO_LOTE_ESTADO) lotes.push(ids.slice(i, i + TAMANHO_LOTE_ESTADO));
    const respostas = await Promise.all(lotes.map((lote) => svc.from("entrevistas_candidato").select("candidato_vaga_id, status, created_at").in("candidato_vaga_id", lote)));
    const porCv = new Map<string, LinhaEstadoEntrevista[]>();
    for (const r of respostas) {
      if (r.error) throw r.error;
      for (const l of (r.data ?? []) as { candidato_vaga_id: string; status: string; created_at: string }[]) {
        const lista = porCv.get(l.candidato_vaga_id) ?? [];
        lista.push({ status: l.status, created_at: l.created_at });
        porCv.set(l.candidato_vaga_id, lista);
      }
    }
    for (const id of ids) mapa.set(id, escolherEstadoEntrevista(porCv.get(id) ?? []));
    return mapa;
  } catch (e) {
    const nome = (e as { code?: string; name?: string } | null)?.code ?? (e as { name?: string } | null)?.name ?? "erro";
    console.error("[entrevistaEstado] consulta em lote falhou:", nome);
    return new Map();
  }
}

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
  resumo_editado_em: string | null;
  resumo_editado_por_nome: string | null;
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
