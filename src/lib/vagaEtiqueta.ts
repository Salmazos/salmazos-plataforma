// Clientes podem ter duas ou mais vagas com o MESMO título (caso real: duas "Controlador de Acesso" abertas em dias seguidos, e a vaga
// errada foi reaberta). Onde a pessoa escolhe ou decide por uma vaga, o título vai acompanhado desta etiqueta. Funções puras, sem busca de
// dados, usadas pelo painel, pelo portal e pela rota de decisão (scripts/verificar-indicacao-vaga-etiqueta.mts).
import { dataBR } from "@/lib/dataBR";
import { ROTULO_TIPO_SERVICO } from "@/lib/indicacaoSemVaga";

export interface DadosEtiquetaVaga {
  created_at?: string | null;
  num_posicoes?: number | null;
  tipo_servico?: string | null;
  status?: string | null;
}

const ROTULO_STATUS_VAGA: Record<string, string> = { pausada: "Pausada", fechada: "Fechada", cancelada: "Cancelada" };

// "criada em 13/11/2026 · 1 posição · Mão de Obra Temporária · Pausada". Parte sem dado fica de fora; status só quando não é "aberta".
// Quem não passa tipo_servico/status (portal) simplesmente não os mostra.
export function etiquetaVaga(v: DadosEtiquetaVaga): string {
  const n = v.num_posicoes;
  return [
    v.created_at ? `criada em ${dataBR(v.created_at)}` : null,
    n ? `${n} ${n === 1 ? "posição" : "posições"}` : null,
    v.tipo_servico ? ROTULO_TIPO_SERVICO[v.tipo_servico] ?? null : null,
    v.status && v.status !== "aberta" ? ROTULO_STATUS_VAGA[v.status] ?? v.status : null,
  ].filter(Boolean).join(" · ");
}

// Status desconhecido (dado não carregado) NÃO bloqueia: o servidor continua sendo a barreira final.
export const vagaNaoAberta = (v: { status?: string | null } | null | undefined): boolean => !!v?.status && v.status !== "aberta";

// Mesmo texto na tela do analista e na recusa do servidor.
export function mensagemVagaNaoAberta(v: { titulo?: string | null; created_at?: string | null; status?: string | null }): string {
  const status = v.status ?? "";
  const situacao = (ROTULO_STATUS_VAGA[status] ?? (status || "indisponível")).toUpperCase();
  const identificacao = [v.titulo || "sem título", v.created_at ? `criada em ${dataBR(v.created_at)}` : null].filter(Boolean).join(", ");
  return `A vaga desta indicação (${identificacao}) está ${situacao}. Reabra ESSA vaga (Abrir vaga > Editar > Status > Aberta) antes de aprovar. Atenção: pode haver outra vaga com o mesmo nome.`;
}
