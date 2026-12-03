// A IA do relatório NARRA cada parágrafo a partir de fatos que o sistema calculou (entrevistaRelatorio.ts, montarBlocos). Recebe SOMENTE os fatos já
// filtrados pela visibilidade (nome incluído; a pergunta interna 'bebe' nunca chega aqui). Cada bloco é validado sozinho: o que falhar volta ao
// TEXTO FIXO daquele bloco, depois de uma segunda tentativa só para os reprovados. A IA nunca bloqueia nada.
// Mesmo padrão e mesmo modelo das demais IAs da plataforma (fetch direto, ANTHROPIC_API_KEY, sem serviço novo). Log só com id do bloco e nome da regra.
import { normalizarParaRegras, regraViolada } from "@/lib/entrevistaEstruturada";
import { NEGA_FUMO, NEGA_VICIO, type BlocoRelatorio } from "@/lib/entrevistaRelatorio";

// Regra contra negação inventada (caso real: "Sim, pressão alta controlada" virou "e NÃO faz uso de medicação"). Vale no prompt e no aviso de reforço.
export const REGRA_NEGACAO =
  "Nunca afirme que a pessoa NÃO faz, NÃO tem ou NÃO possui algo se os fatos não disserem isso explicitamente com a palavra 'não' ou 'sem'. Uma resposta 'Sim' a uma pergunta que junta duas coisas não diz nada sobre cada coisa separada: use apenas o detalhe informado, sem completar o que faltou. 'Não fuma' e 'não possui vícios' são coisas diferentes: escreva cada uma SOMENTE se estiver nos fatos, e nunca troque uma pela outra.";

// Padrão da Salmazos para cada experiência (a validação exige). Vale no prompt e no aviso de reforço.
export const REGRA_EXPERIENCIA =
  "O parágrafo de cada experiência começa SEMPRE com 'Trabalhou na empresa X como Y', seguido, NESTA ORDEM, de ', durante T' (se houver tempo) e ', no período de A a B' (se houver período), ou seja: 'Trabalhou na empresa X como Y, durante T, no período de A a B.' Nunca inverta: 'no período de A a B, durante T' está errado. Sem tempo, escreva só 'Trabalhou na empresa X como Y, no período de A a B.'";

export const SISTEMA_NARRACAO =
  'Você é um especialista em recrutamento e seleção e redige o relatório de uma entrevista como um recrutador que apresenta a pessoa a um cliente: com voz natural, fluida e profissional. Essa voz é só o TOM: o conteúdo é limitado ao que foi respondido na entrevista. Escreva em português do Brasil, em terceira pessoa, sem tom de formulário, sem barras ("/") e sem dois-pontos desnecessários. Use frases completas e variadas.\n' +
  'Para o que a pessoa declarou, use verbos de relato como "informou que", "relatou que" e "contou que", variando; não repita o mesmo verbo em todas as frases.\n' +
  'Use SOMENTE os fatos recebidos. Não acrescente nenhum fato, número, data, valor, empresa, cargo, cidade, atividade, motivo ou adjetivo que não esteja nos fatos. Não omita nenhum fato recebido (saúde, medicação, cirurgia e filhos incluídos). Você pode corrigir ortografia, acentuação e maiúsculas das palavras digitadas (por exemplo, "visicula" para "vesícula"), sem mudar o sentido.\n' +
  'Datas, períodos, tempo na empresa, remuneração e nomes de empresas devem aparecer exatamente como recebidos.\n' +
  'Não avalie a pessoa, não opine e não conclua nada (nada de "perfil", "adequado", "ideal", "estável", "recomendo", "nota", "facilidade de aprendizado", "comprometimento" ou "dedicado"; nenhum adjetivo ou característica de perfil que a pessoa não tenha dito). Não interprete o motivo da saída. Nunca use "o candidato" nem "a candidata": use o nome na primeira menção e, depois, repita o nome ou reescreva a frase de forma neutra (os fatos não trazem o gênero, então não use "ela" nem "ele"). Não flexione gênero por conta própria: o estado civil fica como foi digitado.\n' +
  REGRA_NEGACAO + '\n' +
  'Estrutura: cada bloco é UM texto, em uma única linha. Você recebe apenas estes blocos (o sistema escreve sozinho o título, o endereço, a remuneração, o motivo da saída e a CNH; não os mencione):\n' +
  '- "abertura": no estilo "{Nome}, {idade} anos, {estado civil como digitado}, {filhos}, {é fumante ou não fuma}." seguido de "Informou que …" (vícios, saúde e medicação, cirurgia e com quem mora) em frases naturais. Havendo fato sobre vícios (possui, quais, ou não possui), ele é OBRIGATÓRIO. Com quem a pessoa mora é OBRIGATÓRIO: havendo o fato "Mora com", escreva "Mora com …" com tudo o que foi informado (havendo o fato "Mora", escreva "Mora …"). Só o ENDEREÇO (bairro, cidade, rua) não deve ser escrito: o sistema o acrescenta.\n' +
  '- "formacao": o sistema já escreve o rótulo "Formação | Conhecimentos:". Escreva SOMENTE o que vem depois dele (escolaridade e cursos, com a ortografia corrigida), sem repetir o rótulo. Verbo digitado em primeira pessoa passa para a terceira ("Estudei" ou "Estudo até o…" vira "Estudou até o…"; quem diz que ainda está estudando, "Estuda"), sem acrescentar escola, curso, ano ou situação.\n' +
  '- "sem_registro_e_carteira": o trabalho sem registro (diária ou freelancer) e o último registro em carteira. A pergunta sobre trabalho sem registro é no presente: quando a resposta é Sim, "Atualmente …" é permitido.\n' +
  '- "exp_N": uma experiência, no estilo "Trabalhou na empresa X como Y, durante T, no período de A a B." (use só o que os fatos trazem: sem período, sem tempo) e depois as atividades em texto corrido. ' + REGRA_EXPERIENCIA + '\n' +
  'Cirurgia: a pergunta é sobre cirurgia RECENTE. Quando os fatos disserem que a resposta foi Sim, escreva "cirurgia recente" no texto; nunca apenas "cirurgia".\n' +
  'Atividades: escreva em texto corrido SOMENTE o que foi digitado, variando a abertura ("Suas atividades envolviam…", "Era responsável por…", "Atuava na…"). Texto digitado curto vira parágrafo curto. Nunca complete com atividades típicas do cargo.\n' +
  'Exemplos do tom desejado (não copie os fatos): "Rodrigo Ewalt Yek, 45 anos, divorciado, sem filhos. Informou que não possui problemas de saúde e não faz o uso de medicação controlada." e "Trabalhou na empresa Covolan Indústria Têxtil Ltda, no período de 02/10/2024 a 12/08/2025, no cargo de Tecelão III. Suas atividades envolviam a operação e o monitoramento de teares industriais na fabricação de tecidos."\n' +
  'Responda APENAS com JSON no formato {"<id do bloco>": "<texto do parágrafo>"}, com todos os ids recebidos e nenhum a mais.';

export const AVISO_REFORCO_NARRACAO =
  'ATENÇÃO: a versão anterior destes blocos foi recusada. Reescreva usando EXATAMENTE os mesmos números, datas, valores, tempo, nomes de empresa e cargo dos fatos, sem acrescentar nenhuma palavra com inicial maiúscula que não esteja nos fatos, sem "ela" nem "ele", sem "candidato" nem "candidata" e sem nenhuma avaliação. Não deixe NENHUM fato de fora (idade, estado civil, filhos, fumo, vícios, saúde, medicação, cirurgia e com quem mora). ' + REGRA_EXPERIENCIA + ' Se o fato for cirurgia RECENTE (resposta Sim), use a palavra "recente". ' + REGRA_NEGACAO;

export function montarEntradaIa(blocos: BlocoRelatorio[]): { blocos: { id: string; fatos: string[]; instrucoes?: string[] }[] } {
  return { blocos: blocos.map((b) => ({ id: b.id, fatos: b.fatos, ...(b.instrucoes && b.instrucoes.length > 0 ? { instrucoes: b.instrucoes } : {}) })) };
}

const numeros = (t: string) => new Set(t.match(/\d+/g) ?? []);
const semAcento = normalizarParaRegras;
const PALAVRAS = /[\p{L}\p{N}]+/gu;

// Palavras proibidas no texto narrado (texto normalizado: minúsculas, sem acento). Valem salvo se o próprio fato já traz a palavra
// (ex.: empresa "Ambev Bebidas", atividade "atendia candidatos"): aí ela é do fato, não da IA.
const PROIBIDAS: { nome: string; padrao: RegExp }[] = [
  { nome: "candidato", padrao: /\bcandidat[oa]s?\b/ },
  { nome: "desligado", padrao: /\bdesligad[oa]s?\b/ },
  { nome: "bebida", padrao: /\b(bebe|bebem|bebida|bebidas|alcool|alcoolic[oa]s?|alcoolismo|etilismo|etilista)\b/ },
  // Voz de recrutador é só tom: adjetivo ou característica de perfil que a pessoa não disse é avaliação inventada.
  { nome: "avaliacao_perfil", padrao: /\b(facilidade|comprometiment[oa]|comprometid[oa]s?|dedicad[oa]s?|dedicacao|perfil|adequad[oa]s?|proativ[oa]s?|competente|habilidos[oa]|talentos[oa]|motivad[oa]s?|responsabilidade)\b/ },
  { nome: "genero_pronome", padrao: /\b(ela|ele|elas|eles|dela|dele|delas|deles)\b/ },
];

// Negação: o texto narrado NÃO pode ter mais palavras de negação do que os fatos do bloco (cada "não"/"sem" a mais é uma afirmação que ninguém fez),
// nem trazer "não faz uso", "não usa" ou "não toma" se os fatos não trazem exatamente essa negação. Texto normalizado (minúsculas, sem acento).
// As instruções extras do bloco não são fato e não entram na conta.
const NEGACAO = /\b(nao|nem|nunca|nenhum|nenhuma|nenhuns|nenhumas|jamais|sem)\b/g;
const NEGACAO_DE_USO = /\bnao\s+(?:(?:faz|fazia)\s+(?:o\s+)?uso|usa|usava|toma|tomava)\b/g;
const contarNegacoes = (normalizado: string) => (normalizado.match(NEGACAO) ?? []).length;
// "não faz o uso" = "não faz uso"; "não usava" = "não usa": cada negação de uso do texto tem que existir IGUAL nos fatos.
const negacoesDeUso = (normalizado: string) =>
  (normalizado.match(NEGACAO_DE_USO) ?? []).map((m) => m.replace(/\s+/g, " ").replace("fazia", "faz").replace("faz o uso", "faz uso").replace("usava", "usa").replace("tomava", "toma"));

// Palavras comuns que podem aparecer com inicial maiúscula fora do começo da frase sem serem "nome novo".
const FUNCIONAIS = new Set(["a", "o", "as", "os", "um", "uma", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas", "por", "para", "com", "sem", "e", "ou", "que", "se", "ao", "aos", "ate"]);

function distancia(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const atual = [i];
    for (let j = 1; j <= b.length; j++) atual[j] = Math.min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    anterior = atual;
  }
  return anterior[b.length];
}

// Palavra com inicial maiúscula (fora do começo de frase) que NÃO existe nos fatos: nome inventado. Aceita correção de ortografia: palavra a até
// 2 letras de distância de alguma palavra dos fatos (só para palavras com 5 letras ou mais: em palavra curta, 2 letras já é outra palavra).
function temMaiusculaNova(texto: string, fatos: string): boolean {
  const dosFatos = new Set((fatos.match(PALAVRAS) ?? []).map(semAcento));
  const listaFatos = [...dosFatos];
  for (const m of texto.matchAll(PALAVRAS)) {
    const palavra = m[0];
    if (palavra[0] === palavra[0].toLowerCase() || /^\d/.test(palavra)) continue;
    const antes = texto.slice(0, m.index).replace(/[\s"'(“‘]+$/, "");
    if (antes === "" || /[.!?]$/.test(antes)) continue;
    const norm = semAcento(palavra);
    if (dosFatos.has(norm) || FUNCIONAIS.has(norm)) continue;
    if (norm.length >= 5 && listaFatos.some((f) => f.length >= 5 && distancia(norm, f) <= 2)) continue;
    return true;
  }
  return false;
}

// Palavras que não carregam o fato: artigos, preposições, possessivos, pronomes, o que a IA é PROIBIDA de escrever ("candidato") e os verbos e advérbios que
// a narração troca ("relatou que toma diariamente" -> "informou que faz uso diário").
const SEM_PESO = new Set(
  ("a o e as os um uma de da do das dos em no na nos nas com que ao aos por para seu sua seus suas meu minha meus minhas dele dela ele ela eu se sim " +
    "candidato candidata relatou relata relatei informou informa informei disse diz contou conta declarou declara " +
    "mora moro tem tenho tinha possui possuo faz faco fez fiz usa uso usando toma tomo tomando opera operei operou operado operada realizou realizei realizado realizada " +
    "atualmente diariamente diario diaria dia dias todo toda todos todas").split(" ")
);

// Mesma palavra pelo radical (5 primeiras letras; palavra menor compara inteira) ou por correção de ortografia da IA ("visicula" -> "vesícula"):
// 1 letra de diferença a partir de 4 letras, 2 a partir de 8.
const mesmaPalavra = (a: string, b: string) =>
  a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5)) || (a.length >= 4 && distancia(a, b) <= (a.length >= 8 ? 2 : 1));

// Nome do primeiro fato obrigatório que SUMIU do texto narrado (normalizado), ou null. Reescrever não é omitir: de um trecho digitado basta metade das
// palavras principais (arredondando para cima); números e datas têm de vir todos.
function fatoOmitido(bloco: BlocoRelatorio, normalizado: string): string | null {
  const doTexto: string[] = normalizado.match(PALAVRAS) ?? [];
  const sumiu = (trechos: string) => {
    const principais = (semAcento(trechos).match(PALAVRAS) ?? []).filter((p) => /\d/.test(p) || (p.length > 1 && !SEM_PESO.has(p)));
    if (principais.some((p) => /\d/.test(p) && !doTexto.includes(p))) return true;
    const palavras = principais.filter((p) => !/\d/.test(p));
    return palavras.filter((p) => doTexto.some((q) => mesmaPalavra(p, q))).length < Math.ceil(palavras.length / 2);
  };
  const corrido = normalizado.replace(/\s+/g, " ");
  const omitido = (bloco.obrigatorios ?? []).find((o) => (o.padrao && !o.padrao.test(corrido)) || (o.trechos != null && sumiu(o.trechos)));
  return omitido ? omitido.nome : null;
}

// Nome da primeira regra violada pelo texto narrado de UM bloco (ou null se aprovado). Só o nome vai para o log.
export function motivoReprovacao(bloco: BlocoRelatorio, texto: string): string | null {
  const fatos = bloco.fatos.join(" ");
  if (texto.length > fatos.length * 2 + 300) return "tamanho";
  // O rótulo ("Formação | Conhecimentos:") é fixo e já vem do sistema: a IA não pode repeti-lo.
  if (bloco.antes && semAcento(texto).replace(/\s+/g, "").includes(semAcento(bloco.antes).replace(/[\s:]+/g, ""))) return "rotulo_repetido";
  const nosFatos = numeros(fatos);
  const nosTexto = numeros(texto);
  if (nosFatos.size !== nosTexto.size || [...nosTexto].some((n) => !nosFatos.has(n))) return "numeros";
  const t = semAcento(texto);
  if (bloco.literais.some((l) => !t.includes(semAcento(l)))) return "literal_ausente";
  // Padrão da Salmazos para a experiência: "Trabalhou na empresa X como Y", "durante T" (se houver tempo), "no período de A a B" (se houver período).
  const mesmoTexto = (s: string) => semAcento(s).replace(/\s+/g, " ").trim();
  if (bloco.comeca && !mesmoTexto(texto).startsWith(mesmoTexto(bloco.comeca))) return "exp_abertura_fora_do_padrao";
  if (bloco.exige && bloco.exige.some((x) => !mesmoTexto(texto).includes(mesmoTexto(x)))) return "exp_periodo_fora_do_padrao";
  // A pergunta é sobre cirurgia RECENTE: se o fato diz Sim, a palavra "recente" tem que estar no texto.
  if (fatos.includes("Fez cirurgia RECENTE?") && !/\brecente\b/.test(t)) return "cirurgia_sem_recente";
  const f = semAcento(fatos);
  if (contarNegacoes(t) > contarNegacoes(f)) return "negacao_nova";
  const usoNosFatos = negacoesDeUso(f);
  if (negacoesDeUso(t).some((n) => !usoNosFatos.includes(n))) return "negacao_uso";
  // A contagem não basta: com uma negação nos fatos, a IA poderia trocá-la por outra ("não fuma" virar "não possui vícios").
  if (NEGA_FUMO.test(t) && !NEGA_FUMO.test(f)) return "negacao_fumo";
  if (NEGA_VICIO.test(t) && !NEGA_VICIO.test(f)) return "negacao_vicio";
  // Saúde e medicação só aparecem no texto se estiverem nos fatos (a IA não afirma nem nega além deles).
  if (/\b(medicac\w*|remedios?)\b/.test(t) && !/\b(medicac\w*|remedios?)\b/.test(semAcento(fatos))) return "medicacao_inventada";
  if (/\bsaude\b/.test(t) && !/\bsaude\b/.test(semAcento(fatos))) return "saude_inventada";
  for (const p of PROIBIDAS) if (p.padrao.test(t) && !p.padrao.test(f)) return p.nome;
  const regra = regraViolada(texto);
  if (regra && !regraViolada(fatos)) return regra;
  if (temMaiusculaNova(texto, fatos)) return "palavra_nova";
  // Por último: o texto não inventou nada, mas pode ter deixado um fato de fora.
  const omitido = fatoOmitido(bloco, t);
  if (omitido) return `omitiu_${omitido}`;
  return null;
}

// Devolve o texto narrado aprovado (por id de bloco) e os motivos de cada recusa (id + nome da regra, nunca conteúdo).
export function validarNarracoes(blocos: BlocoRelatorio[], respostaDaIa: string): { aprovados: Record<string, string>; recusas: { id: string; motivo: string }[] } {
  const bruto = respostaDaIa.slice(respostaDaIa.indexOf("{"), respostaDaIa.lastIndexOf("}") + 1);
  let json: unknown;
  try {
    json = JSON.parse(bruto);
  } catch {
    return { aprovados: {}, recusas: blocos.map((b) => ({ id: b.id, motivo: "json_invalido" })) };
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return { aprovados: {}, recusas: blocos.map((b) => ({ id: b.id, motivo: "json_invalido" })) };
  const objeto = json as Record<string, unknown>;
  const aprovados: Record<string, string> = {};
  const recusas: { id: string; motivo: string }[] = [];
  for (const b of blocos) {
    const bruto = objeto[b.id];
    const texto = typeof bruto === "string" ? bruto.replace(/\s+/g, " ").trim() : "";
    if (!texto) {
      recusas.push({ id: b.id, motivo: "vazio" });
      continue;
    }
    const motivo = motivoReprovacao(b, texto);
    if (motivo) recusas.push({ id: b.id, motivo });
    else aprovados[b.id] = texto;
  }
  return { aprovados, recusas };
}

async function chamarIa(blocos: BlocoRelatorio[], reforco: boolean): Promise<string> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: Math.min(16000, 1500 + 450 * blocos.length),
      system: reforco ? `${SISTEMA_NARRACAO}\n${AVISO_REFORCO_NARRACAO}` : SISTEMA_NARRACAO,
      messages: [{ role: "user", content: JSON.stringify(montarEntradaIa(blocos)) }],
    }),
  });
  const aiData = await response.json();
  if (aiData.type === "error") throw new Error("erro_da_ia");
  return (aiData.content ?? []).map((i: { type: string; text?: string }) => i.text ?? "").join("").trim();
}

// UMA chamada para todos os blocos; se algum for reprovado, UMA segunda chamada só com os reprovados (com o aviso de reforço). O que ainda falhar
// fica de fora do resultado = texto fixo. IA fora do ar ou resposta quebrada nunca lança: o relatório sai todo com o texto fixo.
export async function narrarBlocos(blocos: BlocoRelatorio[]): Promise<Record<string, string>> {
  const aprovados: Record<string, string> = {};
  let pendentes = blocos.filter((b) => b.fatos.length > 0);
  for (let tentativa = 0; tentativa < 2 && pendentes.length > 0; tentativa++) {
    let bruto: string;
    try {
      bruto = await chamarIa(pendentes, tentativa > 0);
    } catch {
      console.error("[entrevistaRelatorio] IA indisponível: textos fixos mantidos");
      return aprovados;
    }
    const { aprovados: novos, recusas } = validarNarracoes(pendentes, bruto);
    Object.assign(aprovados, novos);
    for (const r of recusas) console.error(`[entrevistaRelatorio] narração recusada (tentativa ${tentativa + 1}), bloco ${r.id}, regra:`, r.motivo);
    pendentes = pendentes.filter((b) => !(b.id in aprovados));
  }
  return aprovados;
}
