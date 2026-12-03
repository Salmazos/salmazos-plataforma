// Regras puras da edição manual do relatório (sem banco, sem IA): seguras para o navegador e para o servidor.

export const LIMITE_TEXTO_RELATORIO = 8000;

// O texto é o que o analista digitou: só se uniformiza a quebra de linha, se tiram espaços no fim das linhas e se limita a 2 linhas em branco seguidas.
export function normalizarTextoRelatorio(texto: string): string {
  return texto
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+$/gm, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}

// Respostas alteradas DEPOIS da última edição manual: o relatório editado não é refeito sozinho, então a tela avisa.
export function respostasMudaramDepoisDaEdicao(editadaEm: string | null | undefined, resumoEditadoEm: string | null | undefined): boolean {
  if (!editadaEm || !resumoEditadoEm) return false;
  return Date.parse(editadaEm) > Date.parse(resumoEditadoEm);
}
