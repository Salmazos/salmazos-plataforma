// Período de cada experiência profissional (início e fim): digitação "dd/mm/aaaa" ou "mm/aaaa", gravação como date (+ flag "só mês") e tempo na empresa.
// Funções puras, sem banco; usadas pelo servidor, pelas telas e pelo relatório.

export interface PeriodoData {
  iso: string; // "aaaa-mm-dd" (com só mês: dia 01)
  soMes: boolean;
}

export type ResultadoPeriodo = { ok: true; valor: PeriodoData | null } | { ok: false };

function diasNoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

const doisDigitos = (n: number) => String(n).padStart(2, "0");

// Vazio = sem data (ok, valor null). Qualquer outra coisa que não seja dd/mm/aaaa ou mm/aaaa válidos = { ok: false }.
export function interpretarPeriodo(texto: string | null | undefined): ResultadoPeriodo {
  const t = (texto ?? "").trim();
  if (!t) return { ok: true, valor: null };
  const completa = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (completa) {
    const [dia, mes, ano] = [Number(completa[1]), Number(completa[2]), Number(completa[3])];
    if (ano < 1900 || ano > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > diasNoMes(ano, mes)) return { ok: false };
    return { ok: true, valor: { iso: `${ano}-${doisDigitos(mes)}-${doisDigitos(dia)}`, soMes: false } };
  }
  const soMes = /^(\d{1,2})\/(\d{4})$/.exec(t);
  if (soMes) {
    const [mes, ano] = [Number(soMes[1]), Number(soMes[2])];
    if (ano < 1900 || ano > 2100 || mes < 1 || mes > 12) return { ok: false };
    return { ok: true, valor: { iso: `${ano}-${doisDigitos(mes)}-01`, soMes: true } };
  }
  return { ok: false };
}

function partes(iso: string): { ano: number; mes: number; dia: number } {
  const [ano, mes, dia] = iso.slice(0, 10).split("-").map(Number);
  return { ano, mes, dia };
}

// "14/03/2022" ou, com só mês, "03/2022". Devolve "" se não há data.
export function formatarData(iso: string | null | undefined, soMes: boolean): string {
  if (!iso) return "";
  const { ano, mes, dia } = partes(iso);
  return soMes ? `${doisDigitos(mes)}/${ano}` : `${doisDigitos(dia)}/${doisDigitos(mes)}/${ano}`;
}

// Fim antes do início? Com qualquer lado "só mês", compara só ano e mês (03/2022 até 14/03/2022 não é erro).
export function fimAntesDoInicio(inicio: PeriodoData, fim: PeriodoData): boolean {
  if (inicio.soMes || fim.soMes) return inicio.iso.slice(0, 7) > fim.iso.slice(0, 7);
  return inicio.iso > fim.iso;
}

// Meses entre as datas, arredondados ao mês mais próximo: 15 dias ou mais sobe um mês. Com data só mm/aaaa, é a diferença de meses.
export function mesesEntre(inicio: PeriodoData, fim: PeriodoData): number {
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
