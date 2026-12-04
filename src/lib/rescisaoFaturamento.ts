// Pré-preenchimento da saída (contas a pagar) lançada a partir de uma rescisão. Sem dependência de servidor: a tela usa.

export interface LancamentoSaidaInicial {
  data_pagamento: string;
  descricao: string;
  valor: number;
}

export interface RescisaoParaLancamento {
  empresa: string;
  valor_rescisao: number;
  data_pagamento_rescisao: string;
  valor_guia: number | null;
  funcionarios: { nome_completo: string } | null;
}

// DECISÃO DO ÖLVER: o custo que sai do caixa é rescisão + guia; pensão e farmácia NÃO entram no valor.
export function lancamentoSaidaDaRescisao(r: RescisaoParaLancamento): LancamentoSaidaInicial {
  const guia = Number(r.valor_guia ?? 0);
  const quem = [r.funcionarios?.nome_completo, `(${r.empresa})`].filter(Boolean).join(" ");
  return {
    data_pagamento: r.data_pagamento_rescisao ?? "",
    descricao: `${guia > 0 ? "Rescisão + Guia" : "Rescisão"} ${quem}`,
    // Soma em centavos: 0,1 + 0,2 não pode virar 0,30000000000000004 no banco.
    valor: (Math.round(Number(r.valor_rescisao) * 100) + Math.round(guia * 100)) / 100,
  };
}
