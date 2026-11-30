// Gera PDFs de EXEMPLO da proposta de Terceirização (dados ZZTEST, nada vem do banco) para inspeção visual. Não grava nada no sistema.
// Rodar: HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/gerar-pdf-ts-exemplo.mts <pasta-de-saida>
import fs from "node:fs";
import path from "node:path";
import { gerarPdfPropostaTs } from "@/lib/propostaPdfTs";
import { CONTEUDO_BELLA_VIDA, CONTEUDO_FLYNOW, snapshotExemplo } from "./fixtures-propostas-ts-pdf.mts";

const saida = process.argv[2];
if (!saida) throw new Error("Informe a pasta de saída.");
fs.mkdirSync(saida, { recursive: true });

for (const [nome, conteudo, cliente] of [["pdf-ts-exemplo-flynow", CONTEUDO_FLYNOW, "ZZTEST Flynow"], ["pdf-ts-exemplo-bella-vida", CONTEUDO_BELLA_VIDA, "ZZTEST Condomínio Bella Vida"]] as const) {
  const bytes = await gerarPdfPropostaTs(snapshotExemplo(conteudo, { clienteNome: cliente }), { teste: true });
  const arquivo = path.join(saida, `${nome}.pdf`);
  fs.writeFileSync(arquivo, bytes);
  console.log(arquivo, bytes.length);
}
