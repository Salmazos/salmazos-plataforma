// Relatório da entrevista no padrão Salmazos: o SISTEMA monta o texto com os dados exatamente como foram digitados; a IA, no máximo, entrega a
// versão reescrita de trechos de atividades (`melhorados`). Função pura: sem banco, sem IA, sem relógio. Recebe SÓ dados que o servidor já filtrou
// pela visibilidade (e filtra de novo aqui, por garantia): a pergunta interna ('bebe') nunca é lida, nem como "vícios".
// O texto é neutro quanto a gênero: nunca "o candidato", "a candidata", "desligado" ou "desligada".
import {
  filtrarVisiveisAoCliente,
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
  // Texto reescrito pela IA, por chave: `exp:<id da experiência>` (atividades) ou "sem_registro" (detalhe do trabalho sem registro).
  melhorados?: Record<string, string>;
}

export const CHAVE_SEM_REGISTRO = "sem_registro";
export const chaveExperiencia = (id: string) => `exp:${id}`;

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

// "R$ 1.300,00" quando a remuneração é só um número; qualquer outra coisa fica exatamente como foi digitada.
export function formatarRemuneracao(texto: string): string {
  const t = limpar(texto);
  let numero: number | null = null;
  if (/^\d+$/.test(t)) numero = Number(t);
  else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) numero = Number(t.replace(/\./g, "").replace(",", "."));
  else if (/^\d+,\d{1,2}$/.test(t)) numero = Number(t.replace(",", "."));
  else if (/^\d+\.\d{1,2}$/.test(t)) numero = Number(t);
  if (numero == null || !Number.isFinite(numero)) return t;
  const [inteiro, decimais] = numero.toFixed(2).split(".");
  return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${decimais}`;
}

function abertura(nome: string | null, m: Map<string, Resp>): string {
  const partes: string[] = [];
  const idade = m.get("idade")?.texto;
  if (idade) partes.push(/anos?\b/i.test(idade) ? limpar(idade) : /^\d+$/.test(limpar(idade)) ? `${limpar(idade)} anos` : limpar(idade));
  const civil = m.get("estado_civil")?.texto;
  if (civil) partes.push(limpar(civil).toLocaleLowerCase("pt-BR"));
  const filhos = m.get("filhos");
  if (filhos && filhos.sim != null) {
    if (filhos.sim === false) partes.push("sem filhos");
    else if (!filhos.texto) partes.push("possui filhos");
    else if (/^\d+$/.test(limpar(filhos.texto))) partes.push(`${limpar(filhos.texto)} ${Number(limpar(filhos.texto)) === 1 ? "filho" : "filhos"}`);
    else partes.push(semPontoFinal(filhos.texto));
  }
  // Só a pergunta "Fuma?". Sem resposta (ou se for interna) a frase some: nunca se afirma "sem vícios" sem a resposta.
  const fuma = m.get("fuma");
  if (fuma && fuma.sim != null) partes.push(fuma.sim ? "é fumante" : "não possui vícios");
  const saude = m.get("saude_medicacao");
  if (saude && saude.sim != null) {
    if (saude.sim === false) partes.push("não possui problemas de saúde e não faz uso de medicação controlada");
    else partes.push(saude.texto ? `possui problema de saúde / faz uso de medicação: ${semPontoFinal(saude.texto)}` : "possui problema de saúde / faz uso de medicação");
  }
  const corpo = [...(nome && limpar(nome) ? [limpar(nome)] : []), ...partes];
  if (corpo.length === 0) return "";
  const texto = corpo.join(", ");
  return `${texto.charAt(0).toLocaleUpperCase("pt-BR")}${texto.slice(1)}.`;
}

function frasesSoltas(m: Map<string, Resp>): string[] {
  const frases: string[] = [];
  const cirurgia = m.get("cirurgia_recente");
  if (cirurgia && cirurgia.sim != null) {
    if (cirurgia.sim === false) frases.push("Não fez cirurgia recente.");
    else frases.push(cirurgia.texto ? `Fez cirurgia recente: ${semPontoFinal(cirurgia.texto)}.` : "Fez cirurgia recente.");
  }
  const mora = m.get("mora_com")?.texto;
  if (mora) {
    const resto = semPontoFinal(mora).replace(/^mora\s+com\s+/i, "");
    if (resto) frases.push(`Mora com ${resto}.`);
  }
  return frases;
}

function formacao(m: Map<string, Resp>): string {
  const escolaridade = m.get("escolaridade")?.texto;
  const cursos = m.get("cursos")?.texto;
  const partes = [escolaridade, cursos].filter((p): p is string => !!p).map(comPontoFinal);
  return partes.length > 0 ? `Formação | Conhecimentos: ${partes.join(" ")}` : "";
}

function trabalhoSemRegistro(m: Map<string, Resp>, melhorados: Record<string, string>): string {
  const r = m.get("trabalho_sem_registro");
  if (!r || r.sim !== true) return "";
  const detalhe = melhorados[CHAVE_SEM_REGISTRO] ?? r.texto;
  return detalhe ? `Trabalho sem registro (diária/freelancer): ${semPontoFinal(detalhe)}.` : "Possui trabalho sem registro.";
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

function periodo(e: ExperienciaDoRelatorio): string {
  if (!e.inicio) return "";
  const inicio = formatarData(e.inicio, e.inicio_so_mes, e.inicio_so_ano);
  if (!e.fim) return ` desde ${inicio}, até o momento`;
  const fim = formatarData(e.fim, e.fim_so_mes, e.fim_so_ano);
  const de: PeriodoData = { iso: e.inicio, soMes: e.inicio_so_mes, soAno: e.inicio_so_ano };
  const ate: PeriodoData = { iso: e.fim, soMes: e.fim_so_mes, soAno: e.fim_so_ano };
  // Só se calcula o tempo quando início e fim têm precisão de dia ou mês: com só o ano de um dos lados o número seria chute.
  if (!tempoCalculavel(de, ate)) return ` no período de ${inicio} a ${fim}`;
  return ` durante ${formatarTempo(mesesEntre(de, ate))}, no período de ${inicio} a ${fim}`;
}

function paragrafoExperiencia(e: ExperienciaDoRelatorio, melhorados: Record<string, string>): string {
  const atividades = melhorados[chaveExperiencia(e.id)] ?? e.atividades;
  const sujeito = [e.empresa ? `na empresa ${semPontoFinal(e.empresa)}` : "", e.cargo ? `como ${semPontoFinal(e.cargo)}` : ""].filter(Boolean).join(" ");
  const linhas = [`${sujeito ? `Trabalhou ${sujeito}` : "Trabalhou"}${periodo(e)}.${atividades ? ` ${comPontoFinal(atividades)}` : ""}`];
  if (e.remuneracao) linhas.push(`Remuneração: ${semPontoFinal(formatarRemuneracao(e.remuneracao))}.`);
  if (e.motivo_saida) linhas.push(`Motivo da saída: ${semPontoFinal(e.motivo_saida)}.`);
  return linhas.join("\n");
}

function habilitacao(m: Map<string, Resp>): string {
  const cnh = m.get("cnh");
  const veiculo = m.get("veiculo_proprio");
  const temVeiculo = veiculo && veiculo.sim != null ? veiculo.sim : null;
  const frases: string[] = [];
  if (cnh && cnh.sim != null) {
    if (cnh.sim === false) {
      frases.push("Não possui CNH.");
      if (temVeiculo != null) frases.push(temVeiculo ? "Possui veículo próprio." : "Não possui veículo próprio.");
    } else {
      const detalhe = cnh.texto ? semPontoFinal(cnh.texto).replace(/^cnh\s*/i, "") : "";
      const base = `Possui CNH${detalhe ? ` ${detalhe}` : ""}`;
      if (temVeiculo === true) frases.push(`${base} e veículo próprio.`);
      else {
        frases.push(`${base}.`);
        if (temVeiculo === false) frases.push("Não possui veículo próprio.");
      }
    }
  } else if (temVeiculo != null) {
    frases.push(temVeiculo ? "Possui veículo próprio." : "Não possui veículo próprio.");
  }
  return frases.join(" ");
}

export function montarRelatorio(dados: DadosRelatorio): string {
  const m = mapaDeRespostas(dados.respostas);
  const melhorados = dados.melhorados ?? {};
  const titulo = dados.cargoVaga && limpar(dados.cargoVaga) ? limpar(dados.cargoVaga).toLocaleUpperCase("pt-BR") : "";
  const dadosPessoais = [[abertura(dados.nome, m), ...frasesSoltas(m)].filter(Boolean).join(" "), m.get("reside")?.texto ? `Reside em ${semPontoFinal(m.get("reside")!.texto!).replace(/^reside\s+em\s+/i, "")}.` : ""]
    .filter(Boolean)
    .join("\n");
  const blocos = [
    titulo,
    dadosPessoais,
    formacao(m),
    trabalhoSemRegistro(m, melhorados),
    m.get("ultimo_registro")?.texto ? `Último registro em carteira: ${semPontoFinal(m.get("ultimo_registro")!.texto!)}.` : "",
    ...ordenarMaisRecentePrimeiro(dados.experiencias).map((e) => paragrafoExperiencia(e, melhorados)),
    habilitacao(m),
  ];
  return blocos.filter((b) => b.trim() !== "").join("\n\n");
}

// Textos que a IA pode reescrever: SÓ as atividades de cada experiência e o detalhe de "trabalho sem registro". Nada mais sai daqui para a IA.
export function itensParaMelhoria(respostas: RespostaEntrevista[], experiencias: ExperienciaDoRelatorio[]): { chave: string; texto: string }[] {
  const itens: { chave: string; texto: string }[] = [];
  const semRegistro = mapaDeRespostas(respostas).get("trabalho_sem_registro");
  if (semRegistro?.sim === true && semRegistro.texto) itens.push({ chave: CHAVE_SEM_REGISTRO, texto: semRegistro.texto });
  for (const e of experiencias) {
    const t = textoRespostaNormalizado(e.atividades);
    if (t) itens.push({ chave: chaveExperiencia(e.id), texto: t });
  }
  return itens;
}

// Há algo para mostrar? (Evita um relatório só com título e nome quando nada visível foi respondido.)
export function temConteudoParaRelatorio(respostas: RespostaEntrevista[], experiencias: ExperienciaDoRelatorio[]): boolean {
  return mapaDeRespostas(respostas).size > 0 || experiencias.length > 0;
}
