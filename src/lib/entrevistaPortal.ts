import { createServiceClient } from "@/lib/supabase/server";
import {
  candidatoFumante,
  filtrarVisiveisAoCliente,
  formatarResposta,
  ordenarRespostas,
  respostaPreenchida,
  type RespostaEntrevista,
} from "@/lib/entrevistaEstruturada";

type ServiceClient = ReturnType<typeof createServiceClient>;

export interface EntrevistaParaCliente {
  finalizada_em: string | null;
  resumo: string | null;
  fumante: boolean;
  respostas: { pergunta: string; resposta: string }[];
}

// ÚNICO caminho do portal até a entrevista. O filtro de visibilidade é na própria consulta (.eq) E de novo em código: a resposta interna
// (ex.: "Bebe?") nunca chega a ser lida aqui, então não há como vazar por esquecimento na tela. Escopo: a entrevista FINALIZADA mais recente
// do candidato (a página do portal já garante que o candidato foi encaminhado a este cliente).
export async function carregarEntrevistaParaCliente(svc: ServiceClient, candidatoId: string): Promise<EntrevistaParaCliente | null> {
  const { data: entrevista } = await svc
    .from("entrevistas_candidato")
    .select("id, finalizada_em, resumo_ia")
    .eq("candidato_id", candidatoId)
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

  return {
    finalizada_em: (entrevista as { finalizada_em: string | null }).finalizada_em,
    resumo: (entrevista as { resumo_ia: string | null }).resumo_ia ?? null,
    fumante: candidatoFumante(visiveis),
    respostas: ordenarRespostas(visiveis)
      .filter(respostaPreenchida)
      .map((r) => ({ pergunta: r.pergunta_texto, resposta: formatarResposta(r) })),
  };
}
