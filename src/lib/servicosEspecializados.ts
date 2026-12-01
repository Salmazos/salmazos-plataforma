// Constantes da empresa "Serviços Especializados" (Salmazos Serviços Especializados, outro CNPJ). NÃO é uma unidade: não há
// linha em "unidades" e os lançamentos ficam em tabelas próprias. Sem dependência de servidor, para a tela poder usar.

import type { SituacaoServico } from "@/lib/servicosEspecializadosLucro";

export const EMPRESA_SERVICOS_ESPECIALIZADOS = "servicos_especializados";
export const NOME_SERVICOS_ESPECIALIZADOS = "Serviços Especializados";
export const API_SERVICOS_ESPECIALIZADOS = "/api/servicos-especializados";

export const TABELA_SE_RECEBER = "servicos_esp_contas_receber";
export const TABELA_SE_PAGAR = "servicos_esp_contas_pagar";
export const TABELA_SE_IMPOSTOS = "servicos_esp_impostos_mensais";

export const TABELA_SE_TIPOS = "servicos_esp_tipos";
export const TABELA_SE_SERVICOS = "servicos_esp_servicos";

// Nome de tipo é único sem diferenciar maiúscula/minúscula (e sem espaço nas pontas) — o mesmo critério do índice do banco.
export function mesmoNomeDeTipo(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

// Linhas como a tela as usa (camelCase), vindas de servicos_esp_tipos e servicos_esp_servicos.
export interface TipoServicoRow {
  id: string;
  nome: string;
  ativo: boolean;
}

export interface ServicoRow {
  id: string;
  nome: string;
  tipoId: string;
  clienteId: string;
  clienteNome: string;
  valorOrcado: number;
  observacoes: string | null;
  situacao: SituacaoServico;
}

// Linha do banco (com o embed clientes(id, nome)) -> ServicoRow. Serve à página (servidor) e ao modal (cliente).
/* eslint-disable @typescript-eslint/no-explicit-any */
export function paraServicoRow(r: any): ServicoRow {
  return {
    id: r.id,
    nome: r.nome,
    tipoId: r.tipo_id,
    clienteId: r.cliente_id,
    clienteNome: (Array.isArray(r.clientes) ? r.clientes[0]?.nome : r.clientes?.nome) ?? "—",
    valorOrcado: Number(r.valor_orcado),
    observacoes: r.observacoes ?? null,
    situacao: r.situacao,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
