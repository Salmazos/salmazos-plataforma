// Estado da entrevista estruturada de UMA candidatura, para o botão do card do Kanban. Função pura, sem banco (segura para o navegador):
// o servidor só entrega o estado (nenhum conteúdo de resposta).
export type EntrevistaStatusCard = "nenhuma" | "em_andamento" | "finalizada";

export interface LinhaEstadoEntrevista {
  status: string;
  created_at: string;
}

// Regra: se existe alguma em andamento, ela manda (é o que o analista precisa continuar); senão vale a finalizada mais recente; sem nenhuma, "nenhuma".
// Status desconhecido é ignorado (nunca inventa estado).
export function escolherEstadoEntrevista(linhas: LinhaEstadoEntrevista[]): EntrevistaStatusCard {
  const validas = linhas.filter((l) => l.status === "em_andamento" || l.status === "finalizada");
  if (validas.some((l) => l.status === "em_andamento")) return "em_andamento";
  const maisRecente = [...validas].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))[0];
  return maisRecente ? "finalizada" : "nenhuma";
}

// O que a janela faz com a resposta do GET da entrevista. Resposta que não é ok (erro de servidor, sem acesso…) é ERRO: a janela mostra a mensagem
// e NÃO a tela de iniciar uma nova (iniciar às cegas poderia duplicar uma entrevista que já existe). Ok: em andamento tem prioridade; sem ela,
// a finalizada mais recente (relatório); sem nenhuma, entrevista = null ("Antes de começar").
export type CargaEntrevista<T> = { erro: string } | { entrevista: T | null; estado: EntrevistaStatusCard };

export const MENSAGEM_ERRO_CARGA_ENTREVISTA = "Não foi possível carregar a entrevista.";

export function interpretarCargaEntrevista<T extends { status: string; finalizada_em?: string | null; created_at?: string | null }>(
  respostaOk: boolean,
  corpo: unknown
): CargaEntrevista<T> {
  const j = (corpo && typeof corpo === "object" ? corpo : {}) as { error?: unknown; data?: unknown };
  if (!respostaOk) return { erro: typeof j.error === "string" && j.error ? j.error : MENSAGEM_ERRO_CARGA_ENTREVISTA };
  if (!Array.isArray(j.data)) return { erro: MENSAGEM_ERRO_CARGA_ENTREVISTA };
  const lista = j.data as T[];
  const aberta = lista.find((e) => e.status === "em_andamento");
  const data = (e: T) => e.finalizada_em ?? e.created_at ?? "";
  const finalizada = lista.filter((e) => e.status === "finalizada").sort((a, b) => data(b).localeCompare(data(a)))[0];
  const escolhida = aberta ?? finalizada ?? null;
  return { entrevista: escolhida, estado: aberta ? "em_andamento" : finalizada ? "finalizada" : "nenhuma" };
}

// Texto do botão no card (e na linha da tela da vaga). Sem estado conhecido (carga falhou) vale o botão padrão.
export const ROTULO_BOTAO_ENTREVISTA: Record<EntrevistaStatusCard, string> = {
  nenhuma: "📝 Entrevista estruturada",
  em_andamento: "📝 Entrevista em andamento · continuar",
  finalizada: "✅ Entrevista finalizada · ver relatório",
};

export const ROTULO_BOTAO_ENTREVISTA_CURTO: Record<EntrevistaStatusCard, string> = {
  nenhuma: "📝 Entrevista",
  em_andamento: "📝 Em andamento · continuar",
  finalizada: "✅ Finalizada · ver relatório",
};

export function estadoOuPadrao(s: EntrevistaStatusCard | null | undefined): EntrevistaStatusCard {
  return s === "em_andamento" || s === "finalizada" ? s : "nenhuma";
}

// Classes do botão por estado (padrão amarelo como hoje; andamento laranja claro; finalizada verde claro).
export const CLASSE_BOTAO_ENTREVISTA: Record<EntrevistaStatusCard, string> = {
  nenhuma: "border border-[#FFB800] text-gray-800 bg-[#FFF8E1] hover:bg-[#FFEFB3]",
  em_andamento: "border border-orange-400 text-orange-900 bg-orange-100 hover:bg-orange-200",
  finalizada: "border border-green-500 text-green-900 bg-green-100 hover:bg-green-200",
};
