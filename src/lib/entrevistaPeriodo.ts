// Período de cada experiência profissional (início e fim): digitação "dd/mm/aaaa", "mm/aaaa" ou só "aaaa", gravação como date (+ flags de precisão)
// e tempo na empresa. Funções puras, sem banco; usadas pelo servidor, pelas telas e pelo relatório.
// Precisão: dia (data completa), mês (grava o dia 1 + soMes) ou ano (grava 1º de janeiro + soAno). soMes e soAno nunca são true ao mesmo tempo.

export interface PeriodoData {
  iso: string; // "aaaa-mm-dd" (só mês: dia 01; só ano: 01 de janeiro)
  soMes: boolean;
  soAno: boolean;
}

export type PrecisaoPeriodo = "dia" | "mes" | "ano";

export type ResultadoPeriodo = { ok: true; valor: PeriodoData | null } | { ok: false };

export const MENSAGEM_PERIODO_INVALIDO = "Use dd/mm/aaaa, mm/aaaa ou só o ano com 4 números.";
// Só o ano é aceito de 1950 até o ano atual (ninguém trabalhou numa empresa em 2999 nem em 1800).
export const ANO_MINIMO_SO_ANO = 1950;

export function precisaoDe(p: { soMes: boolean; soAno: boolean }): PrecisaoPeriodo {
  return p.soAno ? "ano" : p.soMes ? "mes" : "dia";
}

function diasNoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

const doisDigitos = (n: number) => String(n).padStart(2, "0");

// Vazio = sem data (ok, valor null). Qualquer outra coisa que não seja dd/mm/aaaa, mm/aaaa ou aaaa válidos = { ok: false }.
// `anoAtual` só existe para os testes poderem fixar o limite.
export function interpretarPeriodo(texto: string | null | undefined, anoAtual: number = new Date().getFullYear()): ResultadoPeriodo {
  const t = (texto ?? "").trim();
  if (!t) return { ok: true, valor: null };
  const completa = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (completa) {
    const [dia, mes, ano] = [Number(completa[1]), Number(completa[2]), Number(completa[3])];
    if (ano < 1900 || ano > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > diasNoMes(ano, mes)) return { ok: false };
    return { ok: true, valor: { iso: `${ano}-${doisDigitos(mes)}-${doisDigitos(dia)}`, soMes: false, soAno: false } };
  }
  const soMes = /^(\d{1,2})\/(\d{4})$/.exec(t);
  if (soMes) {
    const [mes, ano] = [Number(soMes[1]), Number(soMes[2])];
    if (ano < 1900 || ano > 2100 || mes < 1 || mes > 12) return { ok: false };
    return { ok: true, valor: { iso: `${ano}-${doisDigitos(mes)}-01`, soMes: true, soAno: false } };
  }
  const soAno = /^(\d{4})$/.exec(t);
  if (soAno) {
    const ano = Number(soAno[1]);
    if (ano < ANO_MINIMO_SO_ANO || ano > anoAtual) return { ok: false };
    return { ok: true, valor: { iso: `${ano}-01-01`, soMes: false, soAno: true } };
  }
  return { ok: false };
}

function partes(iso: string): { ano: number; mes: number; dia: number } {
  const [ano, mes, dia] = iso.slice(0, 10).split("-").map(Number);
  return { ano, mes, dia };
}

// "14/03/2022"; com só mês, "03/2022"; com só ano, "2022". Devolve "" se não há data.
export function formatarData(iso: string | null | undefined, soMes: boolean, soAno: boolean = false): string {
  if (!iso) return "";
  const { ano, mes, dia } = partes(iso);
  if (soAno) return String(ano);
  return soMes ? `${doisDigitos(mes)}/${ano}` : `${doisDigitos(dia)}/${doisDigitos(mes)}/${ano}`;
}

// Fim antes do início? Compara na MENOR precisão das duas datas: com algum lado só ano, ano contra ano; com algum lado só mês, mês contra mês
// (2022 até 14/03/2022 e 03/2022 até 14/03/2022 não são erro).
export function fimAntesDoInicio(inicio: PeriodoData, fim: PeriodoData): boolean {
  if (inicio.soAno || fim.soAno) return inicio.iso.slice(0, 4) > fim.iso.slice(0, 4);
  if (inicio.soMes || fim.soMes) return inicio.iso.slice(0, 7) > fim.iso.slice(0, 7);
  return inicio.iso > fim.iso;
}

// O tempo na empresa só é calculado quando início e fim têm precisão de dia ou de mês: com só o ano de um dos lados, o erro pode chegar a 11 meses.
export function tempoCalculavel(inicio: { soAno: boolean }, fim: { soAno: boolean }): boolean {
  return !inicio.soAno && !fim.soAno;
}

// Meses entre as datas, arredondados ao mês mais próximo: 15 dias ou mais sobe um mês. Com data só mm/aaaa, é a diferença de meses.
// Só vale quando tempoCalculavel(): com só ano de um dos lados, a conta não é feita (devolve 0).
export function mesesEntre(inicio: PeriodoData, fim: PeriodoData): number {
  if (!tempoCalculavel(inicio, fim)) return 0;
  const a = partes(inicio.iso);
  const b = partes(fim.iso);
  let meses = (b.ano - a.ano) * 12 + (b.mes - a.mes);
  if (inicio.soMes || fim.soMes) return Math.max(0, meses);
  if (b.dia < a.dia) meses -= 1;
  if (meses < 0) return 0;
  const ancoraMes = a.mes - 1 + meses;
  const ancora = Date.UTC(a.ano, ancoraMes, Math.min(a.dia, diasNoMes(a.ano + Math.floor(ancoraMes / 12), (ancoraMes % 12) + 1)));
  const dias = Math.round((Date.UTC(b.ano, b.mes - 1, b.dia) - ancora) / 86400000);
  return dias >= 15 ? meses + 1 : meses;
}

// "menos de 1 mês", "6 meses", "1 ano", "1 ano e 5 meses", "3 anos e 4 meses".
export function formatarTempo(meses: number): string {
  if (meses < 1) return "menos de 1 mês";
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  const mesesTxt = `${resto} ${resto === 1 ? "mês" : "meses"}`;
  if (anos === 0) return mesesTxt;
  const anosTxt = `${anos} ${anos === 1 ? "ano" : "anos"}`;
  return resto === 0 ? anosTxt : `${anosTxt} e ${mesesTxt}`;
}
