import { createServiceClient } from "@/lib/supabase/server";
import {
  SISTEMA_RESUMO,
  candidatoFumante,
  garantirFumanteNoResumo,
  linhasParaResumo,
  montarPromptResumo,
  resumoViolaRegras,
  type RespostaEntrevista,
} from "@/lib/entrevistaEstruturada";

type ServiceClient = ReturnType<typeof createServiceClient>;

// Mesmo padrão e mesmo modelo das demais IAs da plataforma (sem serviço novo). Só recebe `linhas`, que já vêm filtradas
// pelas perguntas visíveis ao cliente: nem o nome do candidato nem as respostas internas chegam aqui.
async function chamarIa(linhas: string[]): Promise<string> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 400,
      system: SISTEMA_RESUMO,
      messages: [{ role: "user", content: montarPromptResumo(linhas) }],
    }),
  });
  const aiData = await response.json();
  if (aiData.type === "error") throw new Error(aiData.error?.message ?? "Erro na IA");
  return (aiData.content ?? [])
    .map((i: { type: string; text?: string }) => i.text ?? "")
    .join("")
    .trim();
}

export interface ResultadoResumo {
  ok: boolean;
  resumo: string | null;
}

// Regenera o resumo a partir das respostas JÁ gravadas. Nunca deixa um resumo velho para trás: limpa antes de chamar a IA e só grava o
// novo se passar na checagem de regras. Falha da IA não derruba o chamador (o analista gera de novo depois).
export async function regenerarResumoEntrevista(entrevistaId: string, svc: ServiceClient = createServiceClient()): Promise<ResultadoResumo> {
  const { data: respostas } = await svc
    .from("entrevista_respostas")
    .select("id, entrevista_id, pergunta_id, ordem, chave, pergunta_texto, tipo_resposta, visivel_cliente, resposta_sim_nao, resposta_texto")
    .eq("entrevista_id", entrevistaId);
  const lista = (respostas ?? []) as RespostaEntrevista[];

  await svc.from("entrevistas_candidato").update({ resumo_ia: null, resumo_gerado_em: null }).eq("id", entrevistaId);

  const linhas = linhasParaResumo(lista);
  if (linhas.length === 0) return { ok: true, resumo: null };

  try {
    const bruto = await chamarIa(linhas);
    if (!bruto || resumoViolaRegras(bruto)) return { ok: false, resumo: null };
    const resumo = garantirFumanteNoResumo(bruto, candidatoFumante(lista));
    await svc
      .from("entrevistas_candidato")
      .update({ resumo_ia: resumo, resumo_gerado_em: new Date().toISOString() })
      .eq("id", entrevistaId);
    return { ok: true, resumo };
  } catch (err) {
    console.error("[entrevistaResumo]", err);
    return { ok: false, resumo: null };
  }
}
