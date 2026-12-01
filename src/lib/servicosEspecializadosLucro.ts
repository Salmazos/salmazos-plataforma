// Lucro por serviço/orçamento da Serviços Especializados — UMA função pura, usada pela tela (aba "Serviços") e pelos testes
// (scripts/verificar-servicos-especializados.mts). Sem rede, sem banco, sem arredondamento: os valores são somados crus,
// exatamente como os cards do Faturamento Unidades (calcularCards), e só a exibição arredonda (toLocaleString). Por isso a linha
// TOTAL fecha com os cards para o mesmo período.
//
// DECISÕES DO ÖLVER: lucro = entradas líquidas do imposto menos custos (saídas). O imposto de cada entrada segue percentualEfetivo
// (manual do lançamento vence; senão o do mês de emissão). Cancelado não é faturamento (igual aos cards). Sem o período ligado, cada
// serviço soma TODAS as entradas e saídas, de qualquer mês.

import { percentualEfetivo } from "@/lib/faturamentoUnidadesFiltros";

export type SituacaoServico = "em_andamento" | "concluido" | "cancelado";

export const ROTULO_SITUACAO_SERVICO: Record<SituacaoServico, string> = {
  em_andamento: "Em andamento",
  concluido: "Concluído",
  cancelado: "Cancelado",
};

export interface ServicoLucroBase {
  id: string;
  situacao: SituacaoServico;
}

export interface EntradaLucro {
  servicoId?: string | null;
  valor: number;
  status: "pendente" | "pago" | "cancelado";
  impostoPercentualManual: number | null;
  dataEmissaoNf: string | null;
}

export interface SaidaLucro {
  servicoId?: string | null;
  valor: number;
}

export interface LinhaLucro {
  // null = a linha "Sem serviço" (lançamentos antigos) e, no total, a soma de tudo.
  servicoId?: string | null;
  // Entradas não canceladas: já recebido (pago) e ainda a receber (pendente).
  recebido: number;
  aReceber: number;
  entradas: number;
  qtdEntradas: number;
  custos: number;
  qtdSaidas: number;
  // Soma do imposto só das entradas com percentual conhecido.
  imposto: number;
  // Entradas sem percentual manual nem imposto do mês de emissão (ou sem data de emissão): o lucro não é calculado.
  entradasSemImposto: number;
  // Entradas menos custos, sem imposto.
  lucroBruto: number;
  // Entradas líquidas do imposto menos custos. null = falta imposto de alguma entrada (nunca assume): mostra-se o bruto.
  lucro: number | null;
}

export type DestaqueServico = "a_receber" | "sem_entrada" | null;

export interface ResultadoLucro {
  linhas: LinhaLucro[]; // uma por serviço informado, na mesma ordem
  semServico: LinhaLucro; // lançamentos com servicoId nulo (ou de um serviço que não está na lista)
  total: LinhaLucro;
}

function linhaVazia(servicoId: string | null): LinhaLucro {
  return {
    servicoId,
    recebido: 0,
    aReceber: 0,
    entradas: 0,
    qtdEntradas: 0,
    custos: 0,
    qtdSaidas: 0,
    imposto: 0,
    entradasSemImposto: 0,
    lucroBruto: 0,
    lucro: 0,
  };
}

function fechar(l: LinhaLucro): LinhaLucro {
  l.entradas = l.recebido + l.aReceber;
  l.lucroBruto = l.entradas - l.custos;
  l.lucro = l.entradasSemImposto > 0 ? null : l.entradas - l.imposto - l.custos;
  return l;
}

export function calcularLucroPorServico(
  servicos: ServicoLucroBase[],
  entradas: EntradaLucro[],
  saidas: SaidaLucro[],
  impostosPorMes: Record<string, number>
): ResultadoLucro {
  const porId = new Map<string, LinhaLucro>(servicos.map((s) => [s.id, linhaVazia(s.id)]));
  const semServico = linhaVazia(null);
  const total = linhaVazia(null);

  for (const e of entradas) {
    if (e.status === "cancelado") continue;
    const alvo = (e.servicoId ? porId.get(e.servicoId) : undefined) ?? semServico;
    for (const l of [alvo, total]) {
      if (e.status === "pago") l.recebido += e.valor;
      else l.aReceber += e.valor;
      l.qtdEntradas++;
    }
    const pct = percentualEfetivo(e, impostosPorMes);
    for (const l of [alvo, total]) {
      if (pct == null) l.entradasSemImposto++;
      else l.imposto += (e.valor * pct) / 100;
    }
  }
  for (const s of saidas) {
    const alvo = (s.servicoId ? porId.get(s.servicoId) : undefined) ?? semServico;
    for (const l of [alvo, total]) {
      l.custos += s.valor;
      l.qtdSaidas++;
    }
  }

  return {
    linhas: servicos.map((s) => fechar(porId.get(s.id)!)),
    semServico: fechar(semServico),
    total: fechar(total),
  };
}

// Serviço concluído que ainda tem valor a receber, ou que não tem nenhuma entrada lançada — os dois casos pedem atenção do Ölver.
// Deve receber a linha ACUMULADA (sem filtro de período): um período sem movimento não significa serviço sem entrada.
export function destaqueDoServico(situacao: SituacaoServico, acumulada: LinhaLucro): DestaqueServico {
  if (situacao !== "concluido") return null;
  if (acumulada.qtdEntradas === 0) return "sem_entrada";
  if (acumulada.aReceber > 0) return "a_receber";
  return null;
}
