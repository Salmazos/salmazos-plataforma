import { createServiceClient } from "@/lib/supabase/server";
import { COLUNAS_EXPERIENCIA } from "@/lib/entrevistaDados";
import {
  candidatoFumante,
  experienciasVisiveisAoCliente,
  filtrarVisiveisAoCliente,
  formatarResposta,
  ordenarRespostas,
  respostaPreenchida,
  type ExperienciaEntrevista,
  type ExperienciaParaCliente,
  type RespostaEntrevista,
} from "@/lib/entrevistaEstruturada";

type ServiceClient = ReturnType<typeof createServiceClient>;

export interface EntrevistaParaCliente {
  finalizada_em: string | null;
  resumo: string | null;
  fumante: boolean;
  respostas: { pergunta: string; resposta: string }[];
  experiencias: ExperienciaParaCliente[];
}

// ÚNICO caminho do portal até a entrevista. Alcance: SÓ a candidatura (candidatos_vagas) do cliente logado, e dela a entrevista FINALIZADA
// mais recente; entrevista de outra vaga do mesmo candidato nunca aparece. O filtro de visibilidade é na própria consulta (.eq) E de novo em
// código: a resposta interna (ex.: "Bebe?") nunca é lida aqui, então não há como vazar por esquecimento na tela.
// "Não bateu ou ambíguo = não mostra": sem candidatura, vaga de outro cliente ou vaga SEM cliente cadastrado, devolve null (a seção não aparece).
export async function carregarEntrevistaParaCliente(
  svc: ServiceClient,
  alvo: { candidatoVagaId: string | null | undefined; clienteId: string }
): Promise<EntrevistaParaCliente | null> {
  if (!alvo.candidatoVagaId || !alvo.clienteId) return null;

  // ⚠️ FK explícita (ver CLAUDE.md, "Ambiguidade de FK").
  const { data: cv } = await svc
    .from("candidatos_vagas")
    .select("id, vagas!candidatos_vagas_vaga_id_fkey(cliente_id)")
    .eq("id", alvo.candidatoVagaId)
    .maybeSingle();
  // PostgREST devolve o embed many-to-one como objeto, mas o tipo inferido é array.
  const clienteDaVaga = (cv as unknown as { vagas: { cliente_id: string | null } | null } | null)?.vagas?.cliente_id ?? null;
  if (!cv || clienteDaVaga !== alvo.clienteId) return null;

  const { data: entrevista } = await svc
    .from("entrevistas_candidato")
    .select("id, finalizada_em, resumo_ia")
    .eq("candidato_vaga_id", alvo.candidatoVagaId)
    .eq("status", "finalizada")
    .order("finalizada_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!entrevista) return null;

  const { data } = await svc
    .from("entrevista_respostas")
    .select("id, entrevista_id, pergunta_id, ordem, chave, pergunta_texto, tipo_resposta, visivel_cliente, resposta_sim_nao, resposta_texto")
    .eq("entrevista_id", (entrevista as { id: string }).id)
    .eq("visivel_cliente", true);
  const visiveis = filtrarVisiveisAoCliente((data ?? []) as RespostaEntrevista[]);

  // Experiências: só pelo mapa de visibilidade por campo (entrevistaEstruturada.ts); linha em branco e campo escondido nunca saem daqui.
  const { data: exps } = await svc
    .from("entrevista_experiencias")
    .select(COLUNAS_EXPERIENCIA)
    .eq("entrevista_id", (entrevista as { id: string }).id)
    .order("ordem", { ascending: true });

  return {
    finalizada_em: (entrevista as { finalizada_em: string | null }).finalizada_em,
    resumo: (entrevista as { resumo_ia: string | null }).resumo_ia ?? null,
    fumante: candidatoFumante(visiveis),
    respostas: ordenarRespostas(visiveis)
      .filter(respostaPreenchida)
      .map((r) => ({ pergunta: r.pergunta_texto, resposta: formatarResposta(r) })),
    experiencias: experienciasVisiveisAoCliente((exps ?? []) as ExperienciaEntrevista[]),
  };
}
