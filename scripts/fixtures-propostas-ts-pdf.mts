// Casos de PDF da Terceirização usados pelo teste (verificar-propostas-ts-pdf) e pelo gerador de exemplo (gerar-pdf-ts-exemplo). Dados ZZTEST, nada vem do banco.
// Os preços manuais são os dos modelos Word. Salários do caso Bella Vida, valor do prêmio assiduidade e valores de custo são fictícios (não saem no PDF, exceto os salários).
// Flynow informa a refeição por dia (R$ 21,80 × 22 = R$ 479,60 no custo); Bella Vida informa o mensal.
import { conteudoTsSchema, montarSnapshotTs, TEMPLATE_VERSAO_TS, type SnapshotTs } from "@/lib/propostaTs";
import { PARAMETROS_TS_INICIAIS } from "@/lib/propostaTsCalculo";

export const PARAMETROS_EXEMPLO = { vigente_desde: "2026-11-25", id: "zztest", ...PARAMETROS_TS_INICIAIS, ganho_padrao_bp: 3000, ganho_minimo_bp: 0 };

type Cru = Record<string, unknown>;
export const posto = (funcao: string, salario: number, extra: Cru = {}): Cru => ({
  funcao, escala: "44h", horas_semanais: 44, horas_mensais: 220, efetivos: 1, salario_centavos: salario, adicionais: [], beneficios: [], ...extra,
});
export const servico = (nome: string, postos: Cru[], extra: Cru = {}): Cru => ({ modo: "postos", nome, postos, ...extra });
const valor = (tipo: string, valor_centavos: number, extra: Cru = {}): Cru => ({ tipo, modo: "valor", valor_centavos, ...extra });
const beneficio = (tipo: string, valor_centavos: number, extra: Cru = {}): Cru => ({ tipo, valor_centavos, ...extra });

export function snapshotExemplo(conteudo: Cru, entrada: Cru = {}): SnapshotTs {
  return montarSnapshotTs({
    numero: "TESTE-TS-0001/26", revisao: 0, templateVersao: TEMPLATE_VERSAO_TS, dataEmissao: "2026-11-30", validadeDias: 30, validadeAte: "2026-12-30",
    clienteNome: "ZZTEST Cliente S/A", aosCuidados: "ZZTEST Ana", vendedorNome: "ZZTEST Vendedor", vendedorCargo: "Especialista em pessoas", vendedorTelefone: "(19) 99999-0000",
    vendedorEmail: "zztest@salmazos.com.br", parametros: PARAMETROS_EXEMPLO, conteudo: conteudoTsSchema.parse(conteudo), ...entrada,
  });
}

export const CONTEUDO_FLYNOW: Cru = {
  cliente_cnpj: "00.000.000/0001-00", cliente_endereco: "Rua ZZTEST, 100 - Campinas/SP",
  servicos: [servico("Limpeza & Conservação", [posto("Auxiliar de Limpeza", 183740, {
    adicionais: [valor("insalubridade", 32420), valor("assiduidade", 10000)],
    beneficios: [beneficio("cesta_basica", 15191), { tipo: "refeicao", valor_dia_centavos: 2180, dias_no_mes: 22 }, beneficio("vale_transporte", 22000)],
    insumos_quem_paga: "cliente",
  })], { preco_manual_centavos: 639000 })],
};

export const CONTEUDO_BELLA_VIDA: Cru = {
  supervisao_tecnica: "ZZTEST Supervisão Técnica",
  servicos: [
    servico("Limpeza", [
      posto("Aux. de Limpeza", 183740, { efetivos: 2, beneficios: [beneficio("vale_transporte", 22000), beneficio("cesta_basica", 15191), beneficio("refeicao", 47960)] }),
      posto("Zelador", 210000, { adicionais: [valor("outro", 42000, { rotulo: "Acúmulo de função" })], beneficios: [beneficio("vale_transporte", 22000), beneficio("cesta_basica", 15191)] }),
    ], { preco_manual_centavos: 2249000, observacao: "Sugestão de horário: segunda a sexta, das 07h às 16h48." }),
    servico("Controle de acesso", [
      posto("Controlador de Acesso", 195000, { escala: "12x36", escala_texto: "12x36, posto 24 horas", horas_semanais: null, horas_mensais: 730, efetivos: 4, beneficios: [beneficio("vale_transporte", 22000), beneficio("refeicao", 0, { quem_paga: "cliente" })] }),
    ], { preco_manual_centavos: 2350000, equipamentos: "celular, lanterna recarregável e livro de ocorrência" }),
  ],
};

// Caso de referência da planilha (custo 2.868,02; encargos 686,11; preço 3.728,43 com 30%): é o do teste de SIGILO.
export const CONTEUDO_LIMPEZA: Cru = {
  servicos: [servico("Limpeza", [posto("Auxiliar de Limpeza", 100000, {
    beneficios: [beneficio("vale_transporte", 20000), beneficio("refeicao", 48000), beneficio("cesta_basica", 15191)],
    uniforme_epi_centavos: 10000, operacao_centavos: 25000,
  })])],
};
