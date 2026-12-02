import { createServiceClient } from "@/lib/supabase/server";
import { carregarExperiencias } from "@/lib/entrevistaDados";
import {
  SISTEMA_RESUMO,
  candidatoFumante,
  garantirFumanteNoResumo,
  linhasExperienciasParaResumo,
  linhasParaResumo,
  montarPromptResumo,
  regraViolada,
  type RespostaEntrevista,
} from "@/lib/entrevistaEstruturada";

type ServiceClient = ReturnType<typeof createServiceClient>;

// Mesmo padrão e mesmo modelo das demais IAs da plataforma (sem serviço novo). Só recebe `linhas`, que já vêm filtradas
// pelas perguntas visíveis ao cliente (e `experiencias`, pelo mapa de visibilidade dos campos): nem o nome do candidato nem as respostas internas chegam aqui.
async function chamarIa(linhas: string[], experiencias: string[], reforco = false): Promise<string> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 600,
      system: SISTEMA_RESUMO,
      messages: [{ role: "user", content: montarPromptResumo(linhas, reforco, experiencias) }],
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
  const experiencias = linhasExperienciasParaResumo(await carregarExperiencias(svc, entrevistaId));
  if (linhas.length === 0 && experiencias.length === 0) return { ok: true, resumo: null };

  try {
    // Barrado pela trava (recomendação, decisão de contratar, nota): UMA segunda tentativa com o prompt reforçado; se barrar de novo, fica sem
    // resumo (o analista gera depois). O log leva só o NOME da regra, nunca o texto (pode ter dado do candidato).
    let bruto = await chamarIa(linhas, experiencias);
    let regra = bruto ? regraViolada(bruto) : "vazio";
    if (regra) {
      console.error("[entrevistaResumo] resumo barrado pela regra:", regra, "(tentativa 1)");
      bruto = await chamarIa(linhas, experiencias, true);
      regra = bruto ? regraViolada(bruto) : "vazio";
      if (regra) {
        console.error("[entrevistaResumo] resumo barrado pela regra:", regra, "(tentativa 2)");
        return { ok: false, resumo: null };
      }
    }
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
