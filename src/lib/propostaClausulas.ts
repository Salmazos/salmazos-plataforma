// Campos de texto compartilhados entre os modelos de proposta.
// Cláusulas adicionais livres da proposta (opcionais), no MESMO padrão e com os MESMOS limites para R&S e MOT: até 10 cláusulas de até 600 caracteres,
// sem cláusula vazia e só com caracteres que o PDF consegue imprimir. Fonte única: propostaModelos (R&S) e propostaMot (MOT) importam daqui.
// Módulo sem imports de servidor.
import { z } from "zod";
import { textoDesenhavel } from "@/lib/propostaTexto";

export const MAX_CLAUSULAS_ADICIONAIS = 10;
export const MAX_CLAUSULA_ADICIONAL = 600;

export const clausulaAdicional = z
  .string()
  .trim()
  .min(1, "Preencha a cláusula adicional ou remova-a.")
  .max(MAX_CLAUSULA_ADICIONAL, `Cada cláusula adicional vai até ${MAX_CLAUSULA_ADICIONAL} caracteres.`)
  .refine((t) => textoDesenhavel(t) !== "", "A cláusula adicional só tem caracteres que o PDF não consegue imprimir.");

// Texto simples que vai para o PDF: sem HTML, imprimível e sem caracteres de controle. `linhas` = aceita quebra de linha (lista ou observação em mais de uma linha).
export const textoSimples = (rotulo: string, max: number, linhas = false) => {
  const Rotulo = rotulo.charAt(0).toUpperCase() + rotulo.slice(1);
  return z.string().trim().max(max, `${Rotulo} vai até ${max} caracteres.`)
    .refine((t) => !/[<>]/.test(t), `${Rotulo} não pode ter HTML (os sinais < e >).`)
    .refine((t) => !/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/.test(linhas ? t.replace(/\r?\n/g, " ") : t), `${Rotulo} deve ser um texto simples${linhas ? "" : " de uma linha só"}.`)
    .refine((t) => t === "" || textoDesenhavel(t) !== "", `${Rotulo} só tem caracteres que o PDF não consegue imprimir.`)
    .optional().nullable();
};

// "Supervisão Técnica" do cabeçalho do PDF (MOT e TS): opcional, digitada, uma linha só; vazia ou só com espaços = a linha não sai.
export const MAX_SUPERVISAO_TECNICA = 120;
export const supervisaoTecnicaSchema = textoSimples("a supervisão técnica", MAX_SUPERVISAO_TECNICA);
