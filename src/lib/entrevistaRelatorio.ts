// Relatório da entrevista no padrão Salmazos. Função pura: sem banco, sem IA, sem relógio. O SISTEMA calcula os FATOS de cada bloco do relatório
// (strings finais, exatamente como digitadas) e um TEXTO FIXO para o mesmo bloco. A IA (entrevistaRelatorioIa.ts) só narra os fatos; o texto
// narrado entra no lugar do fixo, bloco a bloco, quando passa na validação. Sem narração (IA fora do ar ou bloco reprovado), vale o texto fixo.
// Recebe SÓ dados que o servidor já filtrou pela visibilidade (e filtra de novo aqui, por garantia): a pergunta interna ('bebe') nunca é lida,
// nem como "vícios". O texto é neutro quanto a gênero: nunca "o candidato", "a candidata", "desligado" ou "desligada".
import {
  ehComentarioRecrutador,
  filtrarVisiveisAoCliente,
  normalizarParaRegras,
  ordenarRespostas,
  respostaPreenchida,
  textoRespostaNormalizado,
  type ExperienciaParaCliente,
  type RespostaEntrevista,
} from "@/lib/entrevistaEstruturada";
import { formatarData, formatarTempo, mesesEntre, tempoCalculavel, type PeriodoData } from "@/lib/entrevistaPeriodo";

export type ExperienciaDoRelatorio = ExperienciaParaCliente & { id: string };

export interface DadosRelatorio {
  nome: string | null;
  cargoVaga: string | null;
  respostas: RespostaEntrevista[];
  experiencias: ExperienciaDoRelatorio[];
  // Texto narrado pela IA e já validado, por id de bloco (ver montarBlocos). Bloco sem entrada usa o texto fixo.
  narrados?: Record<string, string>;
}

// Um parágrafo do relatório. `fatos`: o que a IA recebe (strings finais, já filtradas). `literais`: trechos que o texto narrado TEM de repetir
// exatamente (datas, tempo, remuneração, empresa, cargo, nome). `fixo`: o texto que vale sem IA. `instrucoes`: avisos extras para a IA neste bloco
// (não são fatos: as negações delas não entram na conta da validação).
// Layout do Modelo do Tecelão: parte do bloco é FIXA e nunca passa pela IA. `antes` é um rótulo fixo que vem antes do texto narrado ("Formação | Conhecimentos: ");
// `depois` são linhas fixas logo abaixo (quebra simples) do texto narrado ("Reside em…", "Remuneração mensal: …", "Motivo da saída: …").
// `fixo` é sempre o bloco COMPLETO sem IA (rótulo, texto fixo e linhas). Bloco com `fatos` vazio nunca vai à IA: vale só o `fixo`.
export interface BlocoRelatorio {
  id: string;
  fatos: string[];
  literais: string[];
  fixo: string;
  instrucoes?: string[];
  antes?: string;
  depois?: string[];
  // Padrão da Salmazos para a experiência: o texto narrado COMEÇA com `comeca` ("Trabalhou na empresa X como Y") e CONTÉM cada trecho de `exige`
  // (", durante T, no período de A a B", NESSA ORDEM; sem tempo, ", no período de A a B"). Comparação sem acento e sem diferença de maiúsculas.
  comeca?: string;
  exige?: string[];
  // Completude: o que o texto narrado NÃO pode deixar de dizer (a IA às vezes omite um fato e nenhuma outra regra percebe).
  obrigatorios?: FatoObrigatorio[];
}

// `padrao`: precisa casar no texto narrado normalizado (minúsculas, sem acento). `trechos`: texto digitado do qual ao menos metade das palavras principais
// (e todos os números) precisa aparecer.
export interface FatoObrigatorio {
  nome: string;
  padrao?: RegExp;
  trechos?: string;
}

// Perguntas separadas ('saude' e 'medicacao'): o relatório só diz o que foi respondido; o que não foi respondido (ou foi "Não" em saúde) não é mencionado.
export const INSTRUCAO_SAUDE_SEPARADA =
  "Não afirme nem negue saúde ou medicação além do que os fatos dizem. Se um assunto não está nos fatos, não o mencione.";

// A pergunta de saúde junta duas coisas (problema de saúde E medicação). "Sim" não diz nada sobre cada uma separada: a IA só pode usar o detalhe.
export const INSTRUCAO_SAUDE_COMBINADA =
  "Não afirme, nem negue, separadamente se a pessoa usa medicação ou se tem problema de saúde além do que o detalhe diz. Use só o detalhe.";

// A pergunta é sobre cirurgia RECENTE: a palavra "recente" não pode se perder na narração (a validação exige "recente" no texto).
export const INSTRUCAO_CIRURGIA_RECENTE = "Mantenha a ideia de cirurgia RECENTE: use a palavra \"recente\".";

export const ID_ABERTURA = "abertura";
export const ID_FORMACAO = "formacao";
export const ROTULO_FORMACAO = "Formação | Conhecimentos: ";
export const ID_SEM_REGISTRO_E_CARTEIRA = "sem_registro_e_carteira";
export const ID_CNH_VEICULO = "cnh_veiculo";
export const idExperiencia = (posicao: number) => `exp_${posicao}`;

const limpar = (t: string) => t.replace(/\s+/g, " ").trim();
const semPontoFinal = (t: string) => limpar(t).replace(/[.\s]+$/, "");
const comPontoFinal = (t: string) => {
  const l = limpar(t);
  return /[.!?]$/.test(l) ? l : `${l}.`;
};

interface Resp {
  sim: boolean | null;
  texto: string | null;
}

function mapaDeRespostas(respostas: RespostaEntrevista[]): Map<string, Resp> {
  const mapa = new Map<string, Resp>();
  for (const r of ordenarRespostas(filtrarVisiveisAoCliente(respostas)).filter(respostaPreenchida)) {
    if (!r.chave || mapa.has(r.chave)) continue;
    mapa.set(r.chave, { sim: r.tipo_resposta === "texto" ? null : r.resposta_sim_nao, texto: textoRespostaNormalizado(r.resposta_texto) });
  }
  return mapa;
}

// Dinheiro no padrão "R$ 1.300,00". Aceita "1300", "1300 reais", "R$1300", "R$ 1.300", "1.300,50", "1300,5". Palavras de unidade depois do número ficam como
// digitadas ("13,05 por hora" -> "R$ 13,05 por hora"; "120 diária" -> "R$ 120,00 diária"). Valor que a função não entende ("a combinar", "2 mil",
// "salário mínimo", "1300 + comissão") fica EXATAMENTE como digitado: nunca se inventa número. Função pura, sem IA.
export function formatarRemuneracao(texto: string): string {
  const t = semPontoFinal(texto);
  const m = t.match(/^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s*reais)?(?:\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s]*))?$/i);
  if (!m) return t;
  const resto = m[2] ? limpar(m[2]) : "";
  if (/^(mil|milhao|milhoes|k)\b/.test(normalizarParaRegras(resto))) return t;
  const bruto = m[1];
  const numero = bruto.includes(",") ? Number(bruto.replace(/\./g, "").replace(",", ".")) : /^\d{1,3}(\.\d{3})+$/.test(bruto) ? Number(bruto.replace(/\./g, "")) : Number(bruto);
  if (!Number.isFinite(numero)) return t;
  const [inteiro, decimais] = numero.toFixed(2).split(".");
  return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${decimais}${resto ? ` ${resto}` : ""}`;
}

// "Remuneração mensal:" é o padrão; se o valor digitado fala de hora, diária, dia ou semana, o rótulo é só "Remuneração:" (não é mensal).
export function linhaRemuneracao(digitado: string): string {
  const naoMensal = /\b(hora|horas|diaria|diarias|dia|dias|semanal|semana|semanas)\b/.test(normalizarParaRegras(digitado));
  return `${naoMensal ? "Remuneração" : "Remuneração mensal"}: ${formatarRemuneracao(digitado)}.`;
}

// Categorias da CNH (A, B, C, D, E) a partir do texto digitado: "B", "CNH B", "Tipo B", "A/B", "A e B", "categoria AB". Se qualquer pedaço não for categoria
// (texto livre), devolve null e o relatório usa o texto digitado.
export function categoriasCnh(texto: string): string[] | null {
  const limpo = semPontoFinal(texto).replace(/\b(cnh|categorias?|tipos?|cat)\b\.?/gi, " ");
  const palavras = limpo.match(/[A-Za-zÀ-ÿ]+/g) ?? [];
  if (palavras.length === 0 || limpo.replace(/[A-Za-zÀ-ÿ]+/g, "").replace(/[\s/,+\-.]/g, "") !== "") return null;
  const categorias: string[] = [];
  for (let i = 0; i < palavras.length; i++) {
    const p = palavras[i];
    // "e"/"ou" minúsculos NO MEIO da lista são conjunção ("A e B"); "E" maiúsculo é a categoria E.
    if ((p === "e" || p === "ou") && i > 0 && i < palavras.length - 1) continue;
    if (!/^[A-Ea-e]+$/.test(p)) return null;
    for (const letra of p.toUpperCase()) if (!categorias.includes(letra)) categorias.push(letra);
  }
  return categorias.length > 0 ? categorias : null;
}

// O analista costuma digitar o detalhe já como frase ("Possui CNH B"): o começo que a linha fixa vai escrever de novo é descartado.
// "a"/"de" só saem quando vêm antes de outra palavra descartada ("tem a CNH", "carteira de habilitação"): sozinho, "A" é a categoria.
const PREFIXO_CNH = /^(?:(?:(?:a|de)\s+)?(?:possui|tem|cnh|categorias?|cat|tipos?|carteira|habilitacao|habilitado)(?![a-z0-9])|de\s+motorista(?![a-z0-9]))[\s:.,\-–]*/;

// Compara sem acento e sem maiúsculas, mas corta o texto ORIGINAL (cada letra acentuada volta a ter 1 caractere no normalizado).
function tirarPrefixos(texto: string, prefixo: RegExp): string {
  let resto = limpar(texto).normalize("NFC");
  for (let m = prefixo.exec(normalizarParaRegras(resto)); m && m[0]; m = prefixo.exec(normalizarParaRegras(resto))) resto = resto.slice(m[0].length);
  return resto;
}

const CATEGORIA_CNH = /^(?:a[bcde]?|[bcde])$/i;

// "Possui CNH categoria B" / "categoria AB" / "categorias A/B" (digitadas separadas); sem categoria reconhecível, o que sobrou do texto
// digitado (sem repetir "CNH"); sem nada, "Possui CNH".
function frasePossuiCnh(texto: string | null, temVeiculo: boolean): string {
  let detalhe = tirarPrefixos(semPontoFinal(texto ?? ""), PREFIXO_CNH);
  // "B e veículo próprio" no detalhe: o veículo é outra pergunta e a linha já o acrescenta.
  if (temVeiculo) detalhe = detalhe.replace(/(?:^|[\s,]+)e\s+(?:(?:possui|tem)\s+)?(?:ve[ií]culo|carro|moto)(?:\s+pr[óo]pri[oa])?$/i, "");
  if (!detalhe) return "Possui CNH";
  if (CATEGORIA_CNH.test(detalhe)) return `Possui CNH categoria ${detalhe.toUpperCase()}`;
  const categorias = categoriasCnh(detalhe);
  if (categorias) return `Possui CNH ${categorias.length > 1 ? "categorias" : "categoria"} ${categorias.join("/")}`;
  return `Possui CNH ${detalhe}`;
}

const SUJEITO_DE_MORADIA = /^(?:(?:ele|ela|mora|moro|reside|resido|morando|residindo|residente)|(?:esta|estou)(?=\s+(?:morando|residindo)))(?![a-z0-9])[\s:,]*/;
// Começos que já formam frase depois de "Reside" sem precisar de "em".
const COMECA_COM_PREPOSICAO = /^(?:em|no|na|nos|nas|num|numa|com|perto|pr[óo]ximo|sozinh[oa]|h[áa]|desde)(?![\p{L}\p{N}])/iu;

const ANTES_DE_NOME = new Set(["bairro", "cidade", "jardim", "vila", "parque", "residencial", "distrito"]);
const CONECTOR_DE_NOME = new Set(["de", "da", "do", "das", "dos", "e"]);
// Palavra que encerra o nome do lugar: dali em diante o texto fica como foi digitado.
const FIM_DE_NOME = new Set(["em", "no", "na", "nos", "nas", "num", "numa", "com", "perto", "proximo", "ao", "aos", "para", "que", "mas", "ou", "ha", "desde", "faz", "tem", "mora", "moro", "atualmente", "aqui", "bairro", "cidade", "distrito", "rua", "avenida", "casa", "apartamento", "aluguel", "alugada", "propria", "trabalha", "estuda", "vive", "paga", "divide"]);

const inicialMaiuscula = (palavra: string) =>
  palavra.split("-").map((p) => (CONECTOR_DE_NOME.has(p) ? p : /^d'/i.test(p) ? `d'${maiuscula(p.slice(2))}` : maiuscula(p))).join("-");

// "bairro vista alegre" -> "bairro Vista Alegre". Só mexe na inicial de palavras que vêm depois de uma das ANTES_DE_NOME, até pontuação,
// número, " - " ou FIM_DE_NOME. Mais de 5 palavras seguidas provavelmente não é só um nome: fica como digitado.
function maiusculasEmNomeDeLugar(texto: string): string {
  const palavras = texto.split(" ");
  for (let i = 0; i < palavras.length; i++) {
    if (!ANTES_DE_NOME.has(normalizarParaRegras(palavras[i]))) continue;
    const nome: number[] = [];
    for (let j = i + 1; j < palavras.length; j++) {
      const semPontuacao = palavras[j].replace(/[,;.)]+$/, "");
      if (!/^[\p{L}'’-]*\p{L}$/u.test(semPontuacao) || FIM_DE_NOME.has(normalizarParaRegras(semPontuacao))) break;
      nome.push(j);
      if (semPontuacao !== palavras[j]) break;
    }
    if (nome.length > 5) continue;
    for (const j of nome) palavras[j] = inicialMaiuscula(palavras[j]);
  }
  return palavras.join(" ");
}

// "Mora no bairro vista alegre" -> "Reside no bairro Vista Alegre."; "Vista Alegre" -> "Reside em Vista Alegre.". Nada é acrescentado ao lugar.
export function linhaResidencia(digitado: string): string {
  let resto = tirarPrefixos(semPontoFinal(digitado), SUJEITO_DE_MORADIA);
  const adverbio = /^atualmente\s+/i.exec(resto)?.[0] ?? "";
  resto = tirarPrefixos(resto.slice(adverbio.length), SUJEITO_DE_MORADIA);
  if (!resto) return "";
  const lugar = COMECA_COM_PREPOSICAO.test(resto) ? `${resto.charAt(0).toLocaleLowerCase("pt-BR")}${resto.slice(1)}` : `em ${resto}`;
  return `Reside ${adverbio.toLocaleLowerCase("pt-BR")}${maiusculasEmNomeDeLugar(lugar)}.`;
}

// Escolaridade e cursos digitados na voz de quem anotou ou de quem respondeu: o verbo do COMEÇO vai para a 3ª pessoa. "Estudo" só quando
// seguido de "até": "Estudo na faculdade X" pode ser quem ainda estuda, e "Estudo incompleto" nem é verbo.
const VERBOS_DE_FORMACAO: [RegExp, string][] = [
  [/^estudo(?=\s+at[ée](?![\p{L}]))/iu, "Estudou"],
  [/^estudei(?![\p{L}])/iu, "Estudou"],
  [/^cursei(?![\p{L}])/iu, "Cursou"],
  [/^conclu[ií](?![\p{L}])/iu, "Concluiu"],
];

export function formacaoEmTerceiraPessoa(digitado: string): string {
  const t = limpar(digitado).normalize("NFC");
  const troca = VERBOS_DE_FORMACAO.find(([padrao]) => padrao.test(t));
  return troca ? t.replace(troca[0], troca[1]) : t;
}

const maiuscula = (t: string) => `${t.charAt(0).toLocaleUpperCase("pt-BR")}${t.slice(1)}`;

// "Ele mora com esposa e filhos", "Moro com a mãe", "Com os pais" -> só com quem mora, para a frase não repetir o sujeito nem o verbo.
const SUJEITO_MORA_COM = /^(?:(?:ele|ela|eu)\s+)?(?:(?:mora|moro)(?![\p{L}])\s*)?(?:atualmente\s+)?(?:com(?![\p{L}])\s*)?/iu;
// "Sozinho", "na casa dos pais": não é "mora com", e sim "mora …".
const MORA_SEM_COM = /^(?:s[oó]|sozinh[oa]|em|no|na|nos|nas|num|numa)(?![\p{L}])/iu;

const AFIRMA_FUMO = /\bfuma|\btabag|\bcigarr/;
// "não fuma" (pergunta 'fuma') e "não possui vícios" (pergunta 'vicios') são fatos DIFERENTES: um nunca vale pelo outro. Só palavras de ligação podem
// ficar entre a negação e o assunto, para "não possui vícios e é fumante" não contar como negação do fumo.
export const NEGA_FUMO = /\b(nao|nem|nunca|sem)\s+(?:(?:e|possui|tem|faz|o|um|uma|uso|de|do|habito|costume)\s+){0,4}(?:fum|cigarr|tabag)/;
export const NEGA_VICIO = /\b(nao|nem|nunca|sem|nenhum)\s+(?:(?:possui|possuir|tem|ter|apresenta|ha|nenhum|tipo|de|outro|outros|qualquer|quaisquer)\s+){0,3}vicio/;
const NEGA_FILHOS = /\b(sem|nem|nenhum|nao (tem|possui))\s+filh/;
const NEGA_MEDICACAO = /\b(nao|nem|sem|nenhum\w*)\b[^.]{0,40}\b(medica|remedio)/;
const NEGA_CIRURGIA = /\b(nao|nem|sem|nenhuma)\b[^.]{0,40}cirurgia|cirurgia[^.]{0,30}\bnao\b/;

// O detalhe de saúde às vezes é digitado como frase inteira ("O candidato relatou que possui pressão alta", "Tenho diabetes"): o começo que a frase do
// relatório já escreve sai, e o relatório nunca chama a pessoa de "candidato"/"candidata".
const SUJEITO_DE_RELATO = /^(?:(?:o\s+|a\s+)?candidat[oa]|a\s+pessoa|ele|ela|eu)(?![a-z0-9])[\s,]*/;
const VERBO_DE_RELATO = /^(?:relatou|relata|disse|diz|informou|informa|contou|conta|falou|fala)\s+que(?![a-z0-9])\s*/;
// "Tem que operar" não é posse: fica como digitado.
const VERBO_DE_POSSE = /^(?:possui|possuo|tem|tenho)(?![a-z0-9])(?!\s+que(?![a-z0-9]))[\s:,]*/;

// "Vícios: jogos", "vício em jogos" -> "jogos": a frase do relatório já diz "possui vícios".
const PALAVRA_VICIO = /^(?:(?:o|os|um|uns|algum|alguns)\s+)?vicios?(?![a-z0-9])(?:\s*[:\-–,]|\s+(?:em|de|com)(?![a-z0-9]))?\s*/;

// Vale para saúde e vícios. `posse`: false quando sobrou outra frase ("O candidato relatou que sente dores" -> "sente dores"), que não cabe depois de "possui".
function detalheSemRelato(texto: string): { detalhe: string; posse: boolean } {
  const digitado = semPontoFinal(texto);
  const semRelato = tirarPrefixos(tirarPrefixos(digitado, SUJEITO_DE_RELATO), VERBO_DE_RELATO);
  const semPosse = tirarPrefixos(semRelato, VERBO_DE_POSSE);
  const posse = semPosse !== semRelato || semRelato === limpar(digitado).normalize("NFC");
  const detalhe = semPosse.replace(/(?<![\p{L}])(?:[oa]\s+)candidat[oa](?![\p{L}])/giu, "a pessoa").replace(/(?<![\p{L}])candidat[oa](?![\p{L}])/giu, "pessoa");
  return { detalhe, posse };
}

// Abertura: nome, idade, estado civil, filhos, fumo (pergunta "Fuma?"), vícios (pergunta "Possui vícios?"), saúde/medicação (a pergunta combinada antiga 'saude_medicacao', das
// entrevistas já feitas, OU as novas 'saude' e 'medicacao'), cirurgia e com quem mora.
// Sem resposta (ou se for interna) o fato some: nunca se afirma "sem vícios" sem a resposta.
function blocoAbertura(nome: string | null, m: Map<string, Resp>): BlocoRelatorio | null {
  const nomeLimpo = nome && limpar(nome) ? limpar(nome) : "";
  const fatos: string[] = [];
  const partes: string[] = [];
  const frases: string[] = [];
  const instrucoes: string[] = [];
  const obrigatorios: FatoObrigatorio[] = [];
  const exigir = (nome: string, regra: Omit<FatoObrigatorio, "nome">) => obrigatorios.push({ nome, ...regra });
  if (nomeLimpo) fatos.push(`Nome: ${nomeLimpo}`);

  const idade = m.get("idade")?.texto;
  if (idade) {
    const t = /anos?\b/i.test(idade) ? limpar(idade) : /^\d+$/.test(limpar(idade)) ? `${limpar(idade)} anos` : limpar(idade);
    fatos.push(`Idade: ${t}`);
    partes.push(t);
    exigir("idade", { trechos: t.replace(/\banos?\b/gi, " ") });
  }
  const civil = m.get("estado_civil")?.texto;
  if (civil) {
    const t = limpar(civil).toLocaleLowerCase("pt-BR");
    fatos.push(`Estado civil: ${t}`);
    partes.push(t);
    exigir("estado_civil", { trechos: t });
  }
  const filhos = m.get("filhos");
  if (filhos && filhos.sim != null) {
    let t: string;
    if (filhos.sim === false) t = "sem filhos";
    else if (!filhos.texto) t = "possui filhos";
    else if (/^\d+$/.test(limpar(filhos.texto))) t = `${limpar(filhos.texto)} ${Number(limpar(filhos.texto)) === 1 ? "filho" : "filhos"}`;
    else t = semPontoFinal(filhos.texto);
    fatos.push(`Filhos: ${t}`);
    // Vem depois de vírgula no texto fixo: "casado, possui 4 filhos" (se for a primeira palavra da frase, a maiúscula volta na montagem).
    partes.push(`${t.charAt(0).toLocaleLowerCase("pt-BR")}${t.slice(1)}`);
    // Texto livre ("duas meninas") é conferido palavra a palavra; nos textos do sistema basta falar de filhos (ou negar).
    const livre = filhos.sim === true && !!filhos.texto && !/^\d+(\s+filh\w*)?$/i.test(limpar(filhos.texto));
    exigir("filhos", filhos.sim === false ? { padrao: NEGA_FILHOS } : livre ? { trechos: t } : { padrao: /\bfilh/ });
  }
  const fuma = m.get("fuma");
  if (fuma && fuma.sim != null) {
    const t = fuma.sim ? "é fumante" : "não fuma";
    fatos.push(`Fumo: ${t}`);
    partes.push(t);
    exigir("fuma", { padrao: fuma.sim ? AFIRMA_FUMO : NEGA_FUMO });
  }
  const vicios = m.get("vicios");
  if (vicios && vicios.sim === true) {
    const d = tirarPrefixos(detalheSemRelato(vicios.texto ?? "").detalhe, PALAVRA_VICIO);
    const fato = d ? `Informou que possui vícios: ${d}.` : "Informou que possui vícios.";
    fatos.push(fato);
    frases.push(fato);
    exigir("vicios", { padrao: /\bvici/, ...(d ? { trechos: d } : {}) });
  } else if (vicios && vicios.sim === false) {
    fatos.push("Não possui vícios.");
    frases.push("Não possui vícios.");
    exigir("vicios", { padrao: NEGA_VICIO });
  }
  const saude = m.get("saude_medicacao");
  if (saude && saude.sim != null) {
    const detalhe = saude.texto ? detalheSemRelato(saude.texto).detalhe : "";
    // Não: as duas negações são fato (a pessoa respondeu Não à pergunta combinada). Sim: o fato NÃO traz negação nenhuma e a IA só pode usar o detalhe.
    if (saude.sim === false) {
      fatos.push("Informou que não possui problemas de saúde e não faz uso de medicação controlada.");
      frases.push("Informou que não possui problemas de saúde e não faz uso de medicação controlada.");
      exigir("saude", { padrao: /\bsaude\b/ });
      exigir("medicacao", { padrao: NEGA_MEDICACAO });
    } else if (detalhe) {
      exigir("saude", { trechos: detalhe });
      fatos.push(`Respondeu SIM à pergunta combinada sobre problema de saúde ou uso de medicação controlada. Detalhe informado: ${detalhe}.`);
      frases.push(`Informou problema de saúde ou uso de medicação controlada: ${detalhe}.`);
      instrucoes.push(INSTRUCAO_SAUDE_COMBINADA);
    } else {
      fatos.push("Respondeu SIM à pergunta combinada sobre problema de saúde ou uso de medicação controlada, sem detalhar.");
      frases.push("Informou problema de saúde ou uso de medicação controlada, sem detalhar.");
      exigir("saude", { padrao: /\bsaude\b/ });
      exigir("medicacao", { padrao: /\b(medica|remedio)/ });
      instrucoes.push(INSTRUCAO_SAUDE_COMBINADA);
    }
  }
  // Perguntas novas, separadas. Saúde Não ou em branco: nada. Medicação Não: fato explícito (é a ÚNICA negação de medicação que a IA pode escrever).
  const saudeNova = m.get("saude");
  if (saudeNova && saudeNova.sim === true) {
    const { detalhe: d, posse } = detalheSemRelato(saudeNova.texto ?? "");
    const frase = d ? `Informou que ${posse ? "possui " : ""}${d}.` : "Informou que possui problema de saúde.";
    fatos.push(frase);
    frases.push(frase);
    instrucoes.push(INSTRUCAO_SAUDE_SEPARADA);
    exigir("saude", d ? { trechos: d } : { padrao: /\bsaude\b/ });
  }
  const medicacao = m.get("medicacao");
  if (medicacao && medicacao.sim === true) {
    const d = medicacao.texto ? semPontoFinal(medicacao.texto) : "";
    fatos.push(d ? `Faz uso de medicação controlada: ${d}.` : "Faz uso de medicação controlada.");
    frases.push(d ? `Informou que faz uso de medicação controlada: ${d}.` : "Informou que faz uso de medicação controlada.");
    if (!instrucoes.includes(INSTRUCAO_SAUDE_SEPARADA)) instrucoes.push(INSTRUCAO_SAUDE_SEPARADA);
    exigir("medicacao", d ? { trechos: d } : { padrao: /\b(medica|remedio)/ });
  } else if (medicacao && medicacao.sim === false) {
    fatos.push("Não faz uso de medicação controlada.");
    frases.push("Informou que não faz uso de medicação controlada.");
    exigir("medicacao", { padrao: NEGA_MEDICACAO });
    if (!instrucoes.includes(INSTRUCAO_SAUDE_SEPARADA)) instrucoes.push(INSTRUCAO_SAUDE_SEPARADA);
  }
  const cirurgia = m.get("cirurgia_recente");
  if (cirurgia && cirurgia.sim != null) {
    if (cirurgia.sim === false) {
      fatos.push("Cirurgia recente: não fez");
      frases.push("Informou que não fez cirurgia recente.");
      exigir("cirurgia", { padrao: NEGA_CIRURGIA });
    } else if (cirurgia.texto) {
      exigir("cirurgia", { padrao: /\bcirurg/, trechos: semPontoFinal(cirurgia.texto) });
      fatos.push(`Respondeu SIM à pergunta 'Fez cirurgia RECENTE?'. Detalhe: ${semPontoFinal(cirurgia.texto)}.`);
      instrucoes.push(INSTRUCAO_CIRURGIA_RECENTE);
      frases.push(`Informou que fez cirurgia recente: ${semPontoFinal(cirurgia.texto)}.`);
    } else {
      fatos.push("Respondeu SIM à pergunta 'Fez cirurgia RECENTE?', sem detalhar.");
      instrucoes.push(INSTRUCAO_CIRURGIA_RECENTE);
      frases.push("Informou que fez cirurgia recente.");
      exigir("cirurgia", { padrao: /\bcirurg/ });
    }
  }
  const mora = m.get("mora_com")?.texto;
  if (mora) {
    const resto = semPontoFinal(mora).replace(SUJEITO_MORA_COM, "");
    if (resto) {
      const semCom = MORA_SEM_COM.test(resto);
      const dito = semCom ? `${resto.charAt(0).toLocaleLowerCase("pt-BR")}${resto.slice(1)}` : resto;
      fatos.push(semCom ? `Mora: ${dito}` : `Mora com: ${dito}`);
      frases.push(semCom ? `Mora ${dito}.` : `Mora com ${dito}.`);
      exigir("mora_com", { padrao: semCom ? /\bmora\b/ : /\bmora com\b/, trechos: dito });
    }
  }
  // "Reside em X." / "Reside no bairro X." é linha FIXA logo abaixo da abertura (quebra simples): o endereço nunca passa pela IA.
  const reside = m.get("reside")?.texto;
  const linhaReside = reside ? linhaResidencia(reside) : "";
  if (fatos.length === 0 && !linhaReside) return null;
  const corpo = [...(nomeLimpo ? [nomeLimpo] : []), ...partes];
  const inicio = corpo.length > 0 ? `${maiuscula(corpo.join(", "))}.` : "";
  const textoFixo = [inicio, ...frases].filter(Boolean).join(" ");
  return {
    id: ID_ABERTURA,
    fatos,
    literais: nomeLimpo ? [nomeLimpo] : [],
    fixo: [textoFixo, linhaReside].filter(Boolean).join("\n"),
    ...(linhaReside ? { depois: [linhaReside] } : {}),
    ...(instrucoes.length > 0 ? { instrucoes } : {}),
    ...(obrigatorios.length > 0 ? { obrigatorios } : {}),
  };
}

// "Formação | Conhecimentos: " é rótulo FIXO; a IA escreve só o que vem depois (escolaridade e cursos, com a ortografia corrigida).
function blocoFormacao(m: Map<string, Resp>): BlocoRelatorio | null {
  const emTerceira = (t: string | null | undefined) => (t ? formacaoEmTerceiraPessoa(t) : null);
  const escolaridade = emTerceira(m.get("escolaridade")?.texto);
  const cursos = emTerceira(m.get("cursos")?.texto);
  const fatos: string[] = [];
  if (escolaridade) fatos.push(`Escolaridade: ${limpar(escolaridade)}`);
  if (cursos) fatos.push(`Cursos e conhecimentos: ${limpar(cursos)}`);
  if (fatos.length === 0) return null;
  const formacao = [escolaridade, cursos].filter((p): p is string => !!p).map(comPontoFinal);
  return { id: ID_FORMACAO, fatos, literais: [], antes: ROTULO_FORMACAO, fixo: `${ROTULO_FORMACAO}${formacao.join(" ")}` };
}

function blocoSemRegistroECarteira(m: Map<string, Resp>): BlocoRelatorio | null {
  const fatos: string[] = [];
  const paragrafos: string[] = [];
  const semRegistro = m.get("trabalho_sem_registro");
  if (semRegistro && semRegistro.sim === true) {
    if (semRegistro.texto) {
      fatos.push(`Trabalho sem registro (diária ou freelancer): sim, detalhe: ${semPontoFinal(semRegistro.texto)}`);
      paragrafos.push(`Trabalho sem registro (diária ou freelancer): ${semPontoFinal(semRegistro.texto)}.`);
    } else {
      fatos.push("Trabalho sem registro (diária ou freelancer): sim");
      paragrafos.push("Possui trabalho sem registro.");
    }
  }
  const ultimo = m.get("ultimo_registro")?.texto;
  if (ultimo) {
    fatos.push(`Último registro em carteira: ${semPontoFinal(ultimo)}`);
    paragrafos.push(`Último registro em carteira: ${semPontoFinal(ultimo)}.`);
  }
  if (fatos.length === 0) return null;
  return { id: ID_SEM_REGISTRO_E_CARTEIRA, fatos, literais: [], fixo: paragrafos.join("\n\n") };
}

// Mais recente primeiro: sem data de fim (trabalho atual) vem antes; quem tem data entra por fim e início; quem não tem NENHUMA data fica no fim, na ordem digitada.
function ordenarMaisRecentePrimeiro(lista: ExperienciaDoRelatorio[]): ExperienciaDoRelatorio[] {
  const comIndice = lista.map((e, i) => ({ e, i }));
  const chave = (e: ExperienciaDoRelatorio) => (e.fim ? e.fim : e.inicio ? "9999-12-31" : null);
  comIndice.sort((a, b) => {
    const ca = chave(a.e);
    const cb = chave(b.e);
    if (ca == null && cb == null) return a.i - b.i;
    if (ca == null) return 1;
    if (cb == null) return -1;
    if (ca !== cb) return ca < cb ? 1 : -1;
    const ia = a.e.inicio ?? "";
    const ib = b.e.inicio ?? "";
    if (ia !== ib) return ia < ib ? 1 : -1;
    return a.i - b.i;
  });
  return comIndice.map((x) => x.e);
}

interface DetalhesPeriodo {
  fixo: string;
  fatos: string[];
  literais: string[];
  exige: string[];
}

function detalhesPeriodo(e: ExperienciaDoRelatorio): DetalhesPeriodo {
  if (!e.inicio) return { fixo: "", fatos: [], literais: [], exige: [] };
  const inicio = formatarData(e.inicio, e.inicio_so_mes, e.inicio_so_ano);
  if (!e.fim) return { fixo: ` desde ${inicio}, até o momento`, fatos: [`Período: desde ${inicio}, até o momento`], literais: [inicio], exige: [] };
  const fim = formatarData(e.fim, e.fim_so_mes, e.fim_so_ano);
  const de: PeriodoData = { iso: e.inicio, soMes: e.inicio_so_mes, soAno: e.inicio_so_ano };
  const ate: PeriodoData = { iso: e.fim, soMes: e.fim_so_mes, soAno: e.fim_so_ano };
  // Só se calcula o tempo quando início e fim têm precisão de dia ou mês: com só o ano de um dos lados o número seria chute.
  if (!tempoCalculavel(de, ate)) return { fixo: `, no período de ${inicio} a ${fim}`, fatos: [`Período: de ${inicio} a ${fim}`], literais: [inicio, fim], exige: [`, no período de ${inicio} a ${fim}`] };
  const tempo = formatarTempo(mesesEntre(de, ate));
  return {
    fixo: `, durante ${tempo}, no período de ${inicio} a ${fim}`,
    fatos: [`Período: de ${inicio} a ${fim}`, `Tempo na empresa: ${tempo}`],
    literais: [inicio, fim, tempo],
    exige: [`, durante ${tempo}, no período de ${inicio} a ${fim}`],
  };
}

function blocoExperiencia(e: ExperienciaDoRelatorio, posicao: number): BlocoRelatorio {
  const empresa = e.empresa ? semPontoFinal(e.empresa) : "";
  const cargo = e.cargo ? semPontoFinal(e.cargo) : "";
  const periodo = detalhesPeriodo(e);
  const sujeito = [empresa ? `na empresa ${empresa}` : "", cargo ? `como ${cargo}` : ""].filter(Boolean).join(" ");
  const linha1 = `${sujeito ? `Trabalhou ${sujeito}` : "Trabalhou"}${periodo.fixo}.${e.atividades ? ` ${maiuscula(comPontoFinal(e.atividades))}` : ""}`;
  // Remuneração e motivo da saída são linhas FIXAS: a IA nunca os recebe. Só a linha 1 (empresa, cargo, período, atividades) é narrada.
  const depois: string[] = [];
  if (e.remuneracao) depois.push(linhaRemuneracao(e.remuneracao));
  if (e.motivo_saida) depois.push(`Motivo da saída: ${comPontoFinal(e.motivo_saida)}`);
  const fatos: string[] = [];
  const literais = [...(empresa ? [empresa] : []), ...(cargo ? [cargo] : []), ...periodo.literais];
  // Sem atividades digitadas não há o que narrar: a linha fixa já é exata e a IA não é chamada.
  if (e.atividades) {
    if (empresa) fatos.push(`Empresa: ${empresa}`);
    if (cargo) fatos.push(`Cargo: ${cargo}`);
    fatos.push(...periodo.fatos);
    fatos.push(`Atividades: ${limpar(e.atividades)}`);
  }
  return {
    id: idExperiencia(posicao),
    fatos,
    literais,
    fixo: [linha1, ...depois].join("\n"),
    ...(depois.length > 0 ? { depois } : {}),
    comeca: sujeito ? `Trabalhou ${sujeito}` : "Trabalhou",
    exige: periodo.exige,
  };
}

// CNH e veículo: texto FIXO, sem IA. "Possui CNH categoria B e veículo próprio." / "Possui CNH categorias A/B e veículo próprio."
function blocoHabilitacao(m: Map<string, Resp>): BlocoRelatorio | null {
  const cnh = m.get("cnh");
  const veiculo = m.get("veiculo_proprio");
  const temCnh = cnh && cnh.sim != null ? cnh.sim : null;
  const temVeiculo = veiculo && veiculo.sim != null ? veiculo.sim : null;
  let fixo: string;
  if (temCnh === true) {
    const base = frasePossuiCnh(cnh?.texto ?? null, temVeiculo === true);
    fixo = temVeiculo === true ? `${base} e veículo próprio.` : temVeiculo === false ? `${base}, mas não possui veículo próprio.` : `${base}.`;
  } else if (temCnh === false) {
    fixo = temVeiculo === true ? "Não possui CNH, mas possui veículo próprio." : temVeiculo === false ? "Não possui CNH nem veículo próprio." : "Não possui CNH.";
  } else if (temVeiculo != null) {
    fixo = temVeiculo ? "Possui veículo próprio." : "Não possui veículo próprio.";
  } else return null;
  return { id: ID_CNH_VEICULO, fatos: [], literais: [], fixo };
}

// Blocos na ordem do relatório (o título, em maiúsculas, não passa pela IA). Bloco sem nenhum fato não existe.
export function montarBlocos(dados: Pick<DadosRelatorio, "nome" | "cargoVaga" | "respostas" | "experiencias">): { titulo: string; blocos: BlocoRelatorio[] } {
  const m = mapaDeRespostas(dados.respostas);
  const titulo = dados.cargoVaga && limpar(dados.cargoVaga) ? limpar(dados.cargoVaga).toLocaleUpperCase("pt-BR") : "";
  const blocos = [
    blocoAbertura(dados.nome, m),
    blocoFormacao(m),
    blocoSemRegistroECarteira(m),
    ...ordenarMaisRecentePrimeiro(dados.experiencias).map((e, i) => blocoExperiencia(e, i + 1)),
    blocoHabilitacao(m),
  ].filter((b): b is BlocoRelatorio => b != null && b.fixo.trim() !== "");
  return { titulo, blocos };
}

export const ROTULO_COMENTARIO_RECRUTADOR = "Comentário do recrutador:";

// Anexado em código DEPOIS de tudo, fora dos blocos: nunca vira fato, nunca vai à IA nem passa pelas validações. O texto sai como foi digitado
// (só trim e quebra de linha uniforme). Vale a mesma visibilidade das outras perguntas.
function blocoComentarioRecrutador(respostas: RespostaEntrevista[]): string {
  const texto = (filtrarVisiveisAoCliente(respostas).find(ehComentarioRecrutador)?.resposta_texto ?? "").replace(/\r\n?/g, "\n").trim();
  return texto ? `${ROTULO_COMENTARIO_RECRUTADOR}\n${texto}` : "";
}

export function montarRelatorio(dados: DadosRelatorio): string {
  const { titulo, blocos } = montarBlocos(dados);
  const narrados = dados.narrados ?? {};
  const paragrafos = blocos.map((b) => (narrados[b.id] ? `${b.antes ?? ""}${limpar(narrados[b.id])}${(b.depois ?? []).map((l) => `\n${l}`).join("")}` : b.fixo));
  return [titulo, ...paragrafos, blocoComentarioRecrutador(dados.respostas)].filter((b) => b.trim() !== "").join("\n\n");
}

// Há algo para mostrar? (Evita um relatório só com título e nome quando nada visível foi respondido.)
export function temConteudoParaRelatorio(respostas: RespostaEntrevista[], experiencias: ExperienciaDoRelatorio[]): boolean {
  return mapaDeRespostas(respostas).size > 0 || experiencias.length > 0;
}
