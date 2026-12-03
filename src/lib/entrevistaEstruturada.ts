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
  "Informei ao candidato que as respostas desta entrevista, inclusive as sobre saúde, uso de medicação e cirurgia, e as informações sobre suas experiências profissionais (empresa, cargo, remuneração, atividades e motivo de saída), serão COMPARTILHADAS COM O CLIENTE da vaga (exceto as perguntas marcadas como internas), e que um relatório delas será redigido com apoio de inteligência artificial, que receberá essas informações, junto com o nome do candidato, para escrever o texto (também sem as perguntas internas). O candidato foi informado e concordou em prosseguir.";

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

// ── Experiências profissionais ────────────────────────────────────────────────
export const CAMPOS_EXPERIENCIA = ["empresa", "cargo", "remuneracao", "atividades", "motivo_saida"] as const;
export type CampoExperiencia = (typeof CAMPOS_EXPERIENCIA)[number];
// Início e fim valem como UM campo para a visibilidade ("período").
export type CampoVisibilidadeExperiencia = CampoExperiencia | "periodo";

export const ROTULO_CAMPO_EXPERIENCIA: Record<CampoVisibilidadeExperiencia, string> = {
  empresa: "Empresa",
  cargo: "Cargo",
  remuneracao: "Remuneração mensal",
  atividades: "Atividades da função",
  motivo_saida: "Motivo de saída",
  periodo: "Período",
};

// Mesmos limites do CHECK da tabela entrevista_experiencias.
export const LIMITE_CAMPO_EXPERIENCIA: Record<CampoExperiencia, number> = { empresa: 200, cargo: 200, remuneracao: 100, atividades: 1000, motivo_saida: 500 };
export const MAX_EXPERIENCIAS = 15;

// ÚNICO ponto que decide quais campos da experiência o CLIENTE pode ver. Vale no servidor, para o portal E para o relatório (e para o que a IA
// recebe). Todos TRUE por decisão do negócio; para esconder um campo no futuro, troque UMA linha aqui.
export const VISIBILIDADE_CAMPO_EXPERIENCIA: Record<CampoVisibilidadeExperiencia, boolean> = {
  empresa: true,
  cargo: true,
  remuneracao: true,
  atividades: true,
  motivo_saida: true,
  periodo: true,
};

export interface ExperienciaEntrevista {
  id: string;
  entrevista_id: string;
  ordem: number;
  empresa: string | null;
  cargo: string | null;
  remuneracao: string | null;
  atividades: string | null;
  motivo_saida: string | null;
  inicio: string | null; // date "aaaa-mm-dd"
  inicio_so_mes: boolean;
  inicio_so_ano: boolean;
  fim: string | null;
  fim_so_mes: boolean;
  fim_so_ano: boolean;
}

export type CamposExperiencia = Record<CampoExperiencia, string | null>;
type ComPeriodo = Partial<CamposExperiencia> & { inicio?: string | null; fim?: string | null };

function textoDoCampo(e: Partial<CamposExperiencia>, campo: CampoExperiencia): string | null {
  return textoRespostaNormalizado(e[campo]);
}

// Linha sem nenhuma resposta (nem período): é descartada ao finalizar.
export function experienciaEmBranco(e: ComPeriodo): boolean {
  return CAMPOS_EXPERIENCIA.every((c) => textoDoCampo(e, c) == null) && !e.inicio && !e.fim;
}

// Tem alguma resposta, mas falta empresa ou cargo: bloqueia o finalizar (sem empresa e cargo a experiência não diz nada ao cliente).
// O período é opcional e nunca bloqueia.
export function experienciaIncompleta(e: ComPeriodo): boolean {
  return !experienciaEmBranco(e) && (textoDoCampo(e, "empresa") == null || textoDoCampo(e, "cargo") == null);
}

export function ordenarExperiencias<T extends { ordem: number }>(lista: T[]): T[] {
  return [...lista].sort((a, b) => a.ordem - b.ordem);
}

// Posições (1, 2, 3…) como o analista vê na tela, para a mensagem de bloqueio e para a auditoria (nunca o nome da empresa).
export function posicoesIncompletas(lista: ExperienciaEntrevista[]): number[] {
  return ordenarExperiencias(lista).flatMap((e, i) => (experienciaIncompleta(e) ? [i + 1] : []));
}

export function mensagemExperienciasIncompletas(posicoes: number[]): string {
  const quais = posicoes.length === 1 ? `A experiência ${posicoes[0]}` : `As experiências ${posicoes.join(", ")}`;
  return `${quais} ${posicoes.length === 1 ? "tem" : "têm"} resposta, mas falta empresa ou cargo. Preencha os dois ou remova a experiência.`;
}

export interface ExperienciaParaCliente {
  empresa: string | null;
  cargo: string | null;
  remuneracao: string | null;
  atividades: string | null;
  motivo_saida: string | null;
  inicio: string | null;
  inicio_so_mes: boolean;
  inicio_so_ano: boolean;
  fim: string | null;
  fim_so_mes: boolean;
  fim_so_ano: boolean;
}

type EntradaExperiencia = Partial<CamposExperiencia> & {
  id?: string;
  inicio?: string | null;
  inicio_so_mes?: boolean | null;
  inicio_so_ano?: boolean | null;
  fim?: string | null;
  fim_so_mes?: boolean | null;
  fim_so_ano?: boolean | null;
};

// Fronteira de privacidade das experiências: linha em branco some; campo marcado FALSE no mapa vira null (nunca sai). Portal e relatório
// passam por aqui. Esta versão mantém o `id` (só o servidor a usa, para casar o texto reescrito pela IA); o portal usa a de baixo, sem id.
export function experienciasVisiveisComId(
  lista: EntradaExperiencia[],
  mapa: Record<CampoVisibilidadeExperiencia, boolean> = VISIBILIDADE_CAMPO_EXPERIENCIA
): (ExperienciaParaCliente & { id: string })[] {
  return lista
    .map((e) => {
      const saida = { id: e.id ?? "" } as ExperienciaParaCliente & { id: string };
      for (const c of CAMPOS_EXPERIENCIA) saida[c] = mapa[c] === true ? textoDoCampo(e, c) : null;
      const periodoVisivel = mapa.periodo === true;
      saida.inicio = periodoVisivel ? (e.inicio ?? null) : null;
      // Só uma precisão por data: se o banco trouxer as duas marcas (não deveria), vale a mais grossa (ano).
      saida.inicio_so_ano = periodoVisivel && !!e.inicio && e.inicio_so_ano === true;
      saida.inicio_so_mes = periodoVisivel && !!e.inicio && e.inicio_so_mes === true && !saida.inicio_so_ano;
      saida.fim = periodoVisivel ? (e.fim ?? null) : null;
      saida.fim_so_ano = periodoVisivel && !!e.fim && e.fim_so_ano === true;
      saida.fim_so_mes = periodoVisivel && !!e.fim && e.fim_so_mes === true && !saida.fim_so_ano;
      return saida;
    })
    .filter((e) => !experienciaEmBranco(e));
}

export function experienciasVisiveisAoCliente(
  lista: EntradaExperiencia[],
  mapa: Record<CampoVisibilidadeExperiencia, boolean> = VISIBILIDADE_CAMPO_EXPERIENCIA
): ExperienciaParaCliente[] {
  return experienciasVisiveisComId(lista, mapa).map(({ id: _id, ...resto }) => resto);
}

// Trava dos textos reescritos pela IA: se a versão da IA trouxer recomendação, decisão de contratar ou nota, vale o texto original digitado.
// As regras olham o JULGAMENTO da IA, não palavras soltas: "fim da contratação temporária", "carta de recomendação" e "foi indicada por uma
// amiga" são fatos ditos pelo candidato e têm que passar. O texto é normalizado (minúsculas, sem acento) antes, então \b e "nao"/"não" valem igual.
export function normalizarParaRegras(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const VERBO_DECISAO = "contratad[oa]s?|contratar|admitid[oa]s?|admitir|aprovad[oa]s?|aprovar|reprovad[oa]s?|reprovar|descartad[oa]s?|descartar";

export const REGRAS_RESUMO: { nome: string; padrao: RegExp }[] = [
  { nome: "recomendacao", padrao: /\b(recomendo|recomendamos|recomenda-se|sugiro|sugerimos|aconselho|aconselhamos)\b/ },
  // "recomendada por uma amiga" é fato do candidato; "recomendado" sem "por" é a IA recomendando (ou "não recomendado").
  { nome: "recomendado", padrao: /\brecomendad[oa]s?\b(?!\s+(por|pel[oa]s?)\b)/ },
  { nome: "decisao_contratar", padrao: new RegExp(`\\b(deve|devem|deveria|deveriam|poderia|podemos|vale a pena)\\s+(ser\\s+)?(${VERBO_DECISAO})\\b`) },
  { nome: "nao_contratar", padrao: /\bnao\s+(deve\s+|deveria\s+)?(contratar|contratem|contrate|admitir|aprovar)\b/ },
  { nome: "imperativo", padrao: /\b(contrate|contratem|aprove|aprovem|reprove|reprovem)\b/ },
  { nome: "contratar_candidato", padrao: /\bcontratar\s+(o|a|este|esse|esta|essa)\s+candidat/ },
  { nome: "contratacao_recomendada", padrao: /\bcontratacao\s+(recomendada|sugerida|indicada|aconselhada)\b/ },
  { nome: "adequado_para_vaga", padrao: /\b(indicad|apt|adequad|ideal|perfeit)[oa]s?\s+para\s+(a|o|as|os)\s+(vaga|cargo|funcao|posicao|oportunidade)\b/ },
  { nome: "perfil_ideal", padrao: /\bperfil\s+ideal\b/ },
  { nome: "adjetivo_candidato", padrao: /\b(bom|otimo|excelente|fraco|ruim|pessimo|forte)\s+candidat[oa]s?\b|\bcandidat[oa]\s+(ideal|excelente|forte|fraco|ruim|adequad[oa]|inadequad[oa])\b/ },
  { nome: "nota", padrao: /\bnota\s*[:=]?\s*\d|\b\d+(?:[.,]\d+)?\s*\/\s*10\b|\bpontuacao\b|\bscore\b|\branking\b/ },
];

// Nome da primeira regra violada (ou null). Só o NOME vai para o log: o texto do resumo pode ter dado do candidato.
export function regraViolada(texto: string): string | null {
  const t = normalizarParaRegras(texto);
  return REGRAS_RESUMO.find((r) => r.padrao.test(t))?.nome ?? null;
}

export function resumoViolaRegras(texto: string): boolean {
  return regraViolada(texto) != null;
}
