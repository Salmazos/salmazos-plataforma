// Regras puras da entrevista estruturada (sem banco, sem IA): o que o cliente pode ver, o que a IA recebe e o texto da ciência do candidato.

export const TIPOS_RESPOSTA = ["sim_nao", "texto", "sim_nao_texto"] as const;
export type TipoResposta = (typeof TIPOS_RESPOSTA)[number];

export interface PerguntaRoteiro {
  id: string;
  chave: string | null;
  texto: string;
  tipo_resposta: TipoResposta;
  ordem: number;
  ativo: boolean;
  visivel_cliente: boolean;
}

// Cópia da pergunta + resposta, como gravada em entrevista_respostas.
export interface RespostaEntrevista {
  id: string;
  entrevista_id: string;
  pergunta_id: string | null;
  ordem: number;
  chave: string | null;
  pergunta_texto: string;
  tipo_resposta: TipoResposta;
  visivel_cliente: boolean;
  resposta_sim_nao: boolean | null;
  resposta_texto: string | null;
}

// Texto EXATO mostrado ao analista e gravado em entrevistas_candidato.ciente_texto. É a rota (não o navegador) que grava este texto,
// então o registro nunca depende do que o cliente HTTP mandou. Aguardando validação do jurídico: mudar aqui muda só as entrevistas novas.
export const TEXTO_CIENTE_CANDIDATO =
  "Informei ao candidato que as respostas desta entrevista, inclusive as sobre saúde, uso de medicação e cirurgia, serão COMPARTILHADAS COM O CLIENTE da vaga (exceto as perguntas marcadas como internas), e que um resumo delas será gerado por inteligência artificial. O candidato foi informado e concordou em prosseguir.";

export const LIMITE_RESPOSTA_TEXTO = 1000;

export function textoRespostaNormalizado(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t ? t : null;
}

export function respostaPreenchida(r: Pick<RespostaEntrevista, "tipo_resposta" | "resposta_sim_nao" | "resposta_texto">): boolean {
  if (r.tipo_resposta === "texto") return textoRespostaNormalizado(r.resposta_texto) != null;
  return r.resposta_sim_nao != null;
}

export function contarSemResposta(respostas: RespostaEntrevista[]): number {
  return respostas.filter((r) => !respostaPreenchida(r)).length;
}

// "Sim — 2 filhos", "Não", "28 anos".
export function formatarResposta(r: Pick<RespostaEntrevista, "tipo_resposta" | "resposta_sim_nao" | "resposta_texto">): string {
  const texto = textoRespostaNormalizado(r.resposta_texto);
  if (r.tipo_resposta === "texto") return texto ?? "";
  const simNao = r.resposta_sim_nao == null ? "" : r.resposta_sim_nao ? "Sim" : "Não";
  if (!simNao) return "";
  return texto ? `${simNao} — ${texto}` : simNao;
}

// Fronteira de privacidade: o portal e a IA só enxergam o que passa por aqui. Pergunta interna NUNCA sai.
export function filtrarVisiveisAoCliente<T extends { visivel_cliente: boolean }>(respostas: T[]): T[] {
  return respostas.filter((r) => r.visivel_cliente === true);
}

export function ordenarRespostas<T extends { ordem: number }>(respostas: T[]): T[] {
  return [...respostas].sort((a, b) => a.ordem - b.ordem);
}

// Regra determinística (não depende da IA): "Fuma? Sim" → fumante. Só vale se a pergunta é visível ao cliente.
export function candidatoFumante(respostas: RespostaEntrevista[]): boolean {
  return filtrarVisiveisAoCliente(respostas).some((r) => r.chave === "fuma" && r.resposta_sim_nao === true);
}

// Linhas "Pergunta: resposta" que a IA recebe: só visíveis ao cliente e só as respondidas.
export function linhasParaResumo(respostas: RespostaEntrevista[]): string[] {
  return ordenarRespostas(filtrarVisiveisAoCliente(respostas))
    .filter(respostaPreenchida)
    .map((r) => `${r.pergunta_texto} ${formatarResposta(r)}`);
}

export const SISTEMA_RESUMO =
  "Você resume, em português, as respostas que um candidato deu numa entrevista de seleção. Só reproduza o que ele disse. Não dê nota, não recomende contratar ou não contratar, não compare com a vaga e não tire conclusões sobre saúde, família, moradia ou qualquer outro tema. Não invente nada que não esteja nas respostas. Responda apenas com o resumo, em texto corrido de 2 a 5 frases curtas.";

export function montarPromptResumo(linhas: string[]): string {
  return `Respostas do candidato:\n${linhas.map((l) => `- ${l}`).join("\n")}\n\nEscreva o resumo.`;
}

// Segunda trava, além do prompt: se o texto da IA trouxer recomendação ou nota, não vai para o cliente.
const PALAVRAS_PROIBIDAS = /\b(recomend\w*|contratar|contratação|nota\s+\d|pontuaç\w*|indicad[oa]\s+para|ideal\s+para|não\s+indicad\w*)\b/i;

export function resumoViolaRegras(texto: string): boolean {
  return PALAVRAS_PROIBIDAS.test(texto);
}

// "Se sim, aparece como fumante": garantido pelo código, não pela IA.
export function garantirFumanteNoResumo(resumo: string, fumante: boolean): string {
  if (!fumante || /fumante/i.test(resumo)) return resumo;
  return `${resumo.trim()} Candidato fumante.`;
}

export function mensagemSemResumo(): string {
  return "Resumo indisponível: gere novamente.";
}
