// A IA do relatório faz UMA coisa: reescrever em linguagem profissional os textos de atividades (e o detalhe de "trabalho sem registro"). Recebe
// SOMENTE esses textos: nunca o nome do candidato, a empresa, o cargo, a remuneração, o motivo de saída nem qualquer outra resposta.
// Cada texto devolvido é validado; o que falhar em qualquer validação volta ao TEXTO ORIGINAL digitado. A IA nunca bloqueia nada.
// Mesmo padrão e mesmo modelo das demais IAs da plataforma (fetch direto, ANTHROPIC_API_KEY, sem serviço novo).
import { regraViolada } from "@/lib/entrevistaEstruturada";

export const SISTEMA_MELHORIA_TEXTOS =
  'Você reescreve, em português, trechos curtos de atividades profissionais digitados por um analista de RH, em linguagem profissional e na terceira pessoa neutra (por exemplo: "Responsável por…", "Suas atividades envolviam…"). Use SOMENTE o que está no texto original: não acrescente tarefa, máquina, número, empresa, resultado nem adjetivo que não esteja nele. Não avalie a pessoa, não recomende nada e não tire conclusão sobre motivo de saída ou estabilidade. Não use "o candidato", "a candidata", "desligado" nem "desligada". Mantenha todos os números exatamente como estão. Responda APENAS com JSON no formato {"itens":[{"id":"...","texto":"..."}]}, com o mesmo número de itens e os mesmos ids da entrada.';

export interface ItemMelhoria {
  chave: string;
  texto: string;
}

// Os ids que vão para a IA são "1", "2", … (nada que identifique a experiência ou a entrevista).
export function montarEntradaIa(itens: ItemMelhoria[]): { itens: { id: string; texto: string }[] } {
  return { itens: itens.map((it, i) => ({ id: String(i + 1), texto: it.texto })) };
}

const numeros = (t: string) => t.match(/\d+/g) ?? [];
const PALAVRAS_PROIBIDAS = /\bcandidat[oa]s?\b|\bdesligad[oa]s?\b/i;

// Devolve o texto reescrito aprovado (por chave) e os MOTIVOS (só nomes) de cada item recusado: nunca o conteúdo.
export function validarMelhorias(itens: ItemMelhoria[], respostaDaIa: string): { melhorados: Record<string, string>; motivos: string[] } {
  const bruto = respostaDaIa.slice(respostaDaIa.indexOf("{"), respostaDaIa.lastIndexOf("}") + 1);
  let json: unknown;
  try {
    json = JSON.parse(bruto);
  } catch {
    return { melhorados: {}, motivos: ["json_invalido"] };
  }
  const lista = (json as { itens?: unknown })?.itens;
  if (!Array.isArray(lista) || lista.length !== itens.length) return { melhorados: {}, motivos: ["quantidade"] };
  const porId = new Map<string, unknown>();
  for (const x of lista as { id?: unknown; texto?: unknown }[]) {
    if (typeof x?.id !== "string" || porId.has(x.id)) return { melhorados: {}, motivos: ["ids"] };
    porId.set(x.id, x.texto);
  }
  const melhorados: Record<string, string> = {};
  const motivos: string[] = [];
  itens.forEach((it, i) => {
    const novo = porId.get(String(i + 1));
    if (typeof novo !== "string" || !novo.trim()) return void motivos.push("vazio");
    const texto = novo.trim();
    const originais = new Set(numeros(it.texto));
    if (numeros(texto).some((n) => !originais.has(n))) return void motivos.push("numero_novo");
    if (PALAVRAS_PROIBIDAS.test(texto) && !PALAVRAS_PROIBIDAS.test(it.texto)) return void motivos.push("palavra_proibida");
    if (texto.length > it.texto.length * 2.5 + 60) return void motivos.push("tamanho");
    const regra = regraViolada(texto);
    if (regra && !regraViolada(it.texto)) return void motivos.push(regra);
    melhorados[it.chave] = texto;
  });
  return { melhorados, motivos };
}

async function chamarIa(itens: ItemMelhoria[]): Promise<string> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 2000,
      system: SISTEMA_MELHORIA_TEXTOS,
      messages: [{ role: "user", content: JSON.stringify(montarEntradaIa(itens)) }],
    }),
  });
  const aiData = await response.json();
  if (aiData.type === "error") throw new Error("erro_da_ia");
  return (aiData.content ?? []).map((i: { type: string; text?: string }) => i.text ?? "").join("").trim();
}

// Uma chamada só. Qualquer falha (IA fora do ar, resposta inválida) devolve {} = todos os textos ficam como digitados. O log leva só nomes.
export async function melhorarTextos(itens: ItemMelhoria[]): Promise<Record<string, string>> {
  if (itens.length === 0) return {};
  try {
    const { melhorados, motivos } = validarMelhorias(itens, await chamarIa(itens));
    for (const motivo of motivos) console.error("[entrevistaRelatorio] texto original mantido, motivo:", motivo);
    return melhorados;
  } catch {
    console.error("[entrevistaRelatorio] IA indisponível: textos originais mantidos");
    return {};
  }
}
