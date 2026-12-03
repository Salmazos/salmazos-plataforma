// Verificação do PDF da proposta de Terceirização (2E): texto extraído, valores e por extenso, cláusulas, "fornecido pelo cliente", SIGILO (nada de custo, encargos,
// ganho, operação ou uniforme em valor) e geometria (nenhum texto fora da margem nem sobre outro). Não usa banco.
// Rodar: HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-propostas-ts-pdf.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { extractTextItems, getDocumentProxy } from "unpdf";
import { CW, ML, PW } from "@/lib/pdfWriter";
import { dataPorExtenso, fraseDoServico, gerarPdfPropostaTs, tituloTs } from "@/lib/propostaPdfTs";
import { ESCALAS_TS, clausulasDaPropostaTs, conteudoTsSchema, snapshotTsSchema, type SnapshotTs } from "@/lib/propostaTs";
import { CLAUSULAS_PADRAO_TS, TEXTO_INTRODUTORIO_PADRAO_TS } from "@/lib/propostaTexto";
import { formatarCentavosBRL } from "@/lib/propostaMotCalculo";
import { CONTEUDO_BELLA_VIDA, CONTEUDO_FLYNOW, CONTEUDO_LIMPEZA, posto, servico, snapshotExemplo } from "./fixtures-propostas-ts-pdf.mts";

let total = 0;
async function caso(nome: string, fn: () => Promise<void> | void) {
  try { await fn(); total++; console.log(`OK    ${nome}`); }
  catch (e) { console.log(`FALHA ${nome}\n      ${(e as Error).message.split("\n").join("\n      ")}`); process.exitCode = 1; }
}

const SEM_PASTA = path.join(process.cwd(), "nao-existe-pasta-zz");
const CABECALHO_REAL = path.join(process.cwd(), "public", "propostas", "cabecalho");
const dec = new TextDecoder("windows-1252");
const gerar = (snap: SnapshotTs, o: Record<string, unknown> = {}) => gerarPdfPropostaTs(snap, { pastaClientes: SEM_PASTA, pastaCabecalho: CABECALHO_REAL, ...o });

async function paginasPdf(bytes: Uint8Array): Promise<string[][]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((pg) => {
    const conts = pg.node.Contents();
    const lista: any[] = conts instanceof PDFArray ? conts.asArray().map((r) => doc.context.lookup(r)) : conts ? [conts] : [];
    const bruto = lista.map((c) => Buffer.from(decodePDFRawStream(c as PDFRawStream).decode()).toString("latin1")).join("\n");
    return [...bruto.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map((m) => dec.decode(Buffer.from(m[1], "hex")));
  });
}
async function ler(snap: SnapshotTs, o: Record<string, unknown> = {}) {
  const paginas = await paginasPdf(await gerar(snap, o));
  const itens = paginas.flat();
  return { paginas, itens, texto: itens.join(" ").replace(/\s+/g, " ") };
}
const brl = (c: number) => formatarCentavosBRL(c).replace(/\s/g, " ");
const tem = (t: string, ...trechos: string[]) => { for (const x of trechos) assert.ok(t.includes(x), `faltou: ${x}`); };
const naoTem = (t: string, ...trechos: (string | RegExp)[]) => { for (const x of trechos) assert.ok(typeof x === "string" ? !t.includes(x) : !x.test(t), `não podia aparecer: ${x}`); };

// Nenhum texto passa das margens nem cai em cima de outro (célula de tabela estourando a coluna aparece aqui). Rodapé e marca TESTE ficam de fora.
// Folga de 4 pt: o pdf-lib mede a largura com kerning e desenha sem ele (vale para os três modelos), então uma linha cheia passa uns 2 pt, bem dentro da margem de 50 pt.
async function conferirGeometria(bytes: Uint8Array, rotulo: string) {
  const { items } = await extractTextItems(await getDocumentProxy(new Uint8Array(bytes)));
  items.forEach((pagina, p) => {
    const uteis = pagina.filter((i) => i.str.trim() !== "" && i.y > 70 && i.str !== "TESTE");
    for (const i of uteis) assert.ok(i.x >= ML - 1 && i.x + i.width <= ML + CW + 4, `${rotulo}, página ${p + 1}: fora da margem (${(i.x + i.width).toFixed(1)} > ${(PW - ML).toFixed(1)}): ${i.str}`);
    for (let a = 0; a < uteis.length; a++) for (let b = a + 1; b < uteis.length; b++) {
      const u = uteis[a], v = uteis[b];
      const sobrepoeX = Math.min(u.x + u.width, v.x + v.width) - Math.max(u.x, v.x);
      assert.ok(!(sobrepoeX > 1 && Math.abs(u.y - v.y) < 6), `${rotulo}, página ${p + 1}: textos sobrepostos: "${u.str}" e "${v.str}"`);
    }
  });
}

const FLYNOW = snapshotExemplo(CONTEUDO_FLYNOW, { clienteNome: "ZZTEST Flynow" });
const BELLA = snapshotExemplo(CONTEUDO_BELLA_VIDA, { clienteNome: "ZZTEST Condomínio Bella Vida" });

await caso("TÍTULO, data por extenso e frase do serviço: um, dois e três serviços; horas só quando todos os postos informam a mesma jornada", () => {
  assert.equal(tituloTs(["Limpeza & Conservação"]), "PROPOSTA COMERCIAL: LIMPEZA & CONSERVAÇÃO");
  assert.equal(tituloTs(["Limpeza", "Controle de Acesso"]), "PROPOSTA COMERCIAL: LIMPEZA E CONTROLE DE ACESSO");
  assert.equal(tituloTs(["Limpeza", "Portaria", "Jardinagem", "limpeza"]), "PROPOSTA COMERCIAL: LIMPEZA, PORTARIA E JARDINAGEM");
  assert.equal(dataPorExtenso("2026-11-30"), "30 de novembro de 2026");
  const p = (h: number | null) => ({ horas_semanais: h }) as SnapshotTs["servicos"][number]["postos"][number];
  assert.equal(fraseDoServico({ nome: "Limpeza", postos: [p(44), p(44)] }), "Fornecimento de mão de obra especializada em Limpeza, 44 horas semanais (conforme escala).");
  assert.equal(fraseDoServico({ nome: "Limpeza", postos: [p(44), p(36)] }), "Fornecimento de mão de obra especializada em Limpeza.");
  assert.equal(fraseDoServico({ nome: "Portaria", postos: [p(null)] }), "Fornecimento de mão de obra especializada em Portaria.");
});

await caso("FLYNOW: cabeçalho, número, salário, insalubridade, benefícios, assiduidade e VT 'Sim', equipamentos pelo cliente, preço manual 6.390,00 por extenso, validade 30 dias, um só VALOR MENSAL", async () => {
  const r = await ler(FLYNOW);
  tem(r.texto, "PROPOSTA COMERCIAL: LIMPEZA & CONSERVAÇÃO", "ZZTEST Flynow", "00.000.000/0001-00", "Rua ZZTEST, 100 - Campinas/SP", "ZZTEST Ana", "TESTE-TS-0001/26", "30 de novembro de 2026",
    "Fornecimento de mão de obra especializada em Limpeza & Conservação, 44 horas semanais (conforme escala).", "Auxiliar de", brl(183740), "Insalubridade", brl(32420),
    "Cesta básica", brl(15191), "Refeição: R$ 21,80 por dia", "Vale-transporte: Sim", "Prêmio assiduidade: Sim", "Serão fornecidos pelo cliente", "Fornecidos pela Salmazos",
    "R$ 6.390,00", "(Seis mil, trezentos e noventa reais)", "Validade da proposta: 30 dias corridos, até 30/12/2026.",
    "SALMAZOS – Recrutamento, Seleção e Terceirização de Serviços (desde 2013)", "ZZTEST Vendedor", "Especialista em pessoas", "(19) 99999-0000", "zztest@salmazos.com.br");
  assert.equal(r.itens.filter((x) => x === "VALOR MENSAL").length, 1);
  naoTem(r.texto, "VALOR MENSAL TOTAL", "Supervisão Técnica:", brl(10000), brl(22000), brl(47960), "22 dias");
});

await caso("BELLA VIDA: dois blocos (22.490,00 e 23.500,00), VALOR MENSAL TOTAL 45.990,00 por extenso, equipamentos da lista, escala do posto 24h, benefício do cliente, supervisão técnica", async () => {
  const r = await ler(BELLA);
  tem(r.texto, "PROPOSTA COMERCIAL: LIMPEZA E CONTROLE DE ACESSO", "ZZTEST Condomínio Bella Vida", "Supervisão Técnica:", "ZZTEST Supervisão Técnica",
    "LIMPEZA", "CONTROLE DE ACESSO", "Zelador", "Acúmulo de função", brl(42000), "R$ 22.490,00", "(Vinte e dois mil, quatrocentos e noventa reais)",
    "R$ 23.500,00", "(Vinte e três mil e quinhentos reais)", "R$ 45.990,00", "(Quarenta e cinco mil, novecentos e noventa reais)",
    "celular, lanterna recarregável e livro de ocorrência", "Horas mensais: 730", "12x36, posto", "fornecido pelo cliente", "Sugestão de horário: segunda a sexta, das 07h às 16h48.",
    "Fornecimento de mão de obra especializada em Controle de acesso.");
  assert.equal(r.itens.filter((x) => x === "VALOR MENSAL").length, 2);
  assert.equal(r.itens.filter((x) => x === "VALOR MENSAL TOTAL").length, 1);
  assert.equal(BELLA.total_mensal_centavos, 4599000);
});

await caso("CLÁUSULAS: introdução e as quatro padrão numeradas; cobertura desligada some e a numeração fecha; texto editado substitui o padrão; adicionais seguem a numeração", async () => {
  const ligada = await ler(FLYNOW);
  for (const t of Object.values(CLAUSULAS_PADRAO_TS)) tem(ligada.texto.replace(/ /g, ""), t.replace(/ /g, "").slice(0, 40));
  for (const n of ["1.1", "1.2", "1.3", "1.4"]) assert.ok(ligada.itens.includes(n), n);
  assert.ok(!ligada.itens.includes("1.5"));
  tem(ligada.texto, "Prezados,", "Agradecemos a oportunidade");

  const sem = await ler(snapshotExemplo({ ...CONTEUDO_FLYNOW, clausula_cobertura: false, clausulas_adicionais: ["ZZTEST cláusula extra."], clausulas_padrao: { reajuste: "ZZTEST reajuste combinado." } }));
  naoTem(sem.texto, "Havendo falta", "cobertura do profissional", "data-base");
  tem(sem.texto, "ZZTEST reajuste combinado.", "ZZTEST cláusula extra.");
  for (const n of ["1.1", "1.2", "1.3", "1.4"]) assert.ok(sem.itens.includes(n), n);
  assert.ok(!sem.itens.includes("1.5"));
  assert.equal(CLAUSULAS_PADRAO_TS.reajuste, "Haverá reajuste na data-base da categoria, de acordo com o dissídio ou a convenção coletiva. (Janeiro)");
  tem(ligada.texto.replace(/ /g, ""), "convençãocoletiva.(Janeiro)");
  assert.deepEqual(clausulasDaPropostaTs({ clausula_cobertura: false, clausulas_padrao: { faturamento: "  " } }), [CLAUSULAS_PADRAO_TS.faturamento, CLAUSULAS_PADRAO_TS.encargos, CLAUSULAS_PADRAO_TS.reajuste]);
});

await caso("ESCALA: sem detalhe digitado o PDF mostra o rótulo da lista (em todas as opções, sem estourar a coluna); com detalhe, sai o detalhe", async () => {
  const comPosto = (extra: Record<string, unknown>) => snapshotExemplo({ ...CONTEUDO_LIMPEZA, servicos: [servico("Limpeza", [posto("Auxiliar", 183740, extra)])] });
  for (const { codigo, rotulo } of ESCALAS_TS.filter((x) => x.codigo !== "outra")) {
    const snap = comPosto({ escala: codigo });
    // O rótulo quebra em várias linhas na coluna estreita: compara sem espaços.
    tem((await ler(snap)).texto.replace(/ /g, ""), `Escala:${rotulo}`.replace(/ /g, ""));
    await conferirGeometria(await gerar(snap), codigo);
  }
  const detalhado = await ler(comPosto({ escala: "12x36_noite", escala_texto: "ZZTEST turno" }));
  tem(detalhado.texto, "ZZTEST turno");
  naoTem(detalhado.texto, "12x36 - Noite");
});

await caso("TEXTOS PADRÃO: nenhum cita custo, ganho, margem, operação, insumos nem valores", () => {
  for (const t of [TEXTO_INTRODUTORIO_PADRAO_TS, ...Object.values(CLAUSULAS_PADRAO_TS)]) naoTem(t, /custo|ganho|margem|operação|insumo|R\$|%/i);
});

await caso("SIGILO (LIMPEZA): aparecem salário, benefícios e 3.728,43; NÃO aparecem custo, encargos, 30%, ganho, operação, uniforme em valor nem a liberação do gestor", async () => {
  const liberacao = { justificativa: "ZZTEST cliente estratégico", servicos: [0], liberado_por_id: "g", liberado_por_nome: "ZZTEST Diretora Liberadora", liberado_em: "2026-11-30T12:00:00Z" };
  const snap = snapshotExemplo(CONTEUDO_LIMPEZA, { liberacaoGanho: liberacao });
  assert.deepEqual([snap.custo_total_centavos, snap.servicos[0].postos[0].encargos_centavos, snap.total_mensal_centavos], [286802, 68611, 372843]);
  const r = await ler(snap, { pastaClientes: path.join(process.cwd(), "public", "propostas", "clientes") });
  tem(r.texto, brl(100000), "Refeição", brl(48000), "Cesta básica", brl(15191), "Vale-transporte: Sim", "R$ 3.728,43");
  naoTem(r.texto, "2.868,02", "686,11", "30%", /ganho/i, /custo/i, /encargos em valor/i, /operação/i, /insumos/i, /margem/i, /(?<![\d.])100,00/, /(?<![\d.])250,00/, /(?<![\d.])200,00/,
    "ZZTEST cliente estratégico", "ZZTEST Diretora Liberadora");
  // Nenhuma linha interna do cálculo aparece em valor (só salário, adicionais, benefícios e o preço podem).
  const permitidas = /^(salario|adicional_|beneficio_)/;
  const posto0 = snap.servicos[0].postos[0];
  const liberados = new Set(posto0.linhas.filter((l) => permitidas.test(l.chave)).map((l) => brl(l.valor_centavos)));
  for (const l of posto0.linhas) if (!permitidas.test(l.chave) && l.valor_centavos > 0 && !liberados.has(brl(l.valor_centavos))) naoTem(r.texto, brl(l.valor_centavos).replace("R$ ", ""));
});

await caso("SIGILO: preço manual não revela o calculado; insumos e uniforme com valor continuam sem valor no PDF; quem fornece diferente entre postos sai posto a posto", async () => {
  const snap = snapshotExemplo({ servicos: [servico("Portaria", [
    posto("Porteiro", 200000, { insumos_centavos: 3333, uniforme_epi_centavos: 4444, uniforme_epi_quem_paga: "cliente", operacao_centavos: 5555 }),
    posto("Vigia", 200000, { insumos_centavos: 3333, insumos_quem_paga: "cliente" }),
  ], { preco_manual_centavos: 1000000, justificativa_preco_manual: "ZZTEST motivo interno" })] });
  const r = await ler(snap);
  tem(r.texto, "Porteiro: fornecido pela Salmazos; Vigia: fornecido pelo cliente", "Porteiro: fornecido pelo cliente; Vigia: fornecido pela Salmazos", "R$ 10.000,00");
  naoTem(r.texto, "33,33", "44,44", "55,55", "ZZTEST motivo interno", brl(snap.servicos[0].preco_calculado_centavos), brl(snap.servicos[0].custo_centavos));
});

await caso("SERVIÇO FECHADO: só título, frase e valor; a descrição do custo (interna) não sai", async () => {
  const r = await ler(snapshotExemplo({ servicos: [{ modo: "fechado", nome: "Jardinagem", fechado: { descricao: "ZZTEST custo do fornecedor", custo_centavos: 123456 } }] }));
  tem(r.texto, "JARDINAGEM", "R$ 1.604,93");
  naoTem(r.texto, "ZZTEST custo do fornecedor", "1.234,56", "FUNÇÃO");
});

await caso("CAMPOS NOVOS: validação de texto simples (sem HTML, tamanho máximo, imprimível); snapshot antigo sem eles continua legível", () => {
  const base = { servicos: [servico("Limpeza", [posto("Aux", 150000)])] };
  const ok = (c: Record<string, unknown>) => conteudoTsSchema.safeParse(c).success;
  assert.equal(ok(base), true);
  const noServico = (e: Record<string, unknown>) => ({ servicos: [servico("Limpeza", [posto("Aux", 150000)], e)] });
  const noPosto = (e: Record<string, unknown>) => ({ servicos: [servico("Limpeza", [posto("Aux", 150000, e)])] });
  for (const [monta, max] of [[(v: string) => ({ ...base, supervisao_tecnica: v }), 120], [(v: string) => noPosto({ escala_texto: v }), 80], [(v: string) => noServico({ equipamentos: v }), 300], [(v: string) => noServico({ observacao: v }), 400]] as const) {
    assert.equal(ok(monta("a".repeat(max))), true, `aceita ${max}`);
    assert.equal(ok(monta("a".repeat(max + 1))), false, `recusa ${max + 1}`);
    assert.equal(ok(monta("<b>x</b>")), false, "HTML");
    assert.equal(ok(monta("😀")), false, "não imprimível");
  }
  assert.equal(ok(noServico({ observacao: "linha 1\nlinha 2" })), true);
  assert.equal(ok({ ...base, supervisao_tecnica: "linha 1\nlinha 2" }), false);
  assert.equal(ok(noPosto({ horas_semanais: 169 })), false);
  const antigo = structuredClone(snapshotExemplo(base)) as any;
  for (const k of ["cliente_cnpj", "cliente_endereco", "supervisao_tecnica", "clausulas"]) delete antigo[k];
  delete antigo.servicos[0].equipamentos; delete antigo.servicos[0].observacao; delete antigo.servicos[0].postos[0].horas_semanais;
  assert.equal(snapshotTsSchema.safeParse(antigo).success, true);
});

await caso("GEOMETRIA: nos dois casos e num caso de carga (10 adicionais e benefícios, 20 postos, nomes e textos no limite, palavra sem espaço) nada passa da margem nem se sobrepõe; o cabeçalho da tabela se repete", async () => {
  await conferirGeometria(await gerar(FLYNOW), "Flynow");
  await conferirGeometria(await gerar(BELLA, { teste: true }), "Bella Vida");
  const longo = "Palavramuitocompridasemespacoalgumparaestourarqualquercoluna";
  const cheio = (i: number) => posto(i === 0 ? longo : `Função ZZTEST número ${i + 1} com nome comprido`, 9999999, {
    escala: "outra", escala_texto: "12x36, segunda a domingo, inclusive feriados e pontos facultativos".slice(0, 80), horas_mensais: 744, efetivos: 99,
    adicionais: Array.from({ length: 10 }, (_, k) => ({ tipo: "outro", rotulo: `Adicional ZZTEST de descrição longa número ${k}`, modo: "valor", valor_centavos: 9999999 })),
    beneficios: Array.from({ length: 10 }, (_, k) => ({ tipo: "outro", rotulo: k === 0 ? longo : `Benefício ZZTEST ${k}`, valor_centavos: 9999999, quem_paga: k % 2 ? "cliente" : "salmazos" })),
  });
  const snap = snapshotExemplo({
    supervisao_tecnica: "S".repeat(120),
    servicos: [
      servico(`Serviço ${longo} ${longo}`.slice(0, 120), Array.from({ length: 20 }, (_, i) => cheio(i)), { descricao: "d ".repeat(150).trim(), equipamentos: "equipamento, ".repeat(23).trim(), observacao: "observação ".repeat(36).trim() }),
      servico("Controle de acesso", [posto("Porteiro", 200000)]),
    ],
  });
  const bytes = await gerar(snap, { teste: true });
  await conferirGeometria(bytes, "carga");
  const pgs = await paginasPdf(bytes);
  assert.ok(pgs.filter((p) => p.includes("FUNÇÃO")).length >= 3, "cabeçalho da tabela repetido nas páginas seguintes");
});

await caso("PDF TS: o módulo não lê banco (só o snapshot) e recusa snapshot de outro modelo; marca TESTE só em proposta de teste", async () => {
  assert.doesNotMatch(fs.readFileSync("src/lib/propostaPdfTs.ts", "utf8"), /supabase|createServiceClient|propostaServico/);
  await assert.rejects(() => gerar({ ...FLYNOW, modelo: "MOT" } as unknown as SnapshotTs), /Modelo ainda não disponível/);
  assert.ok((await ler(FLYNOW, { teste: true })).paginas.every((p) => p.includes("TESTE")));
  assert.ok((await ler(FLYNOW)).paginas.every((p) => !p.includes("TESTE")));
});

console.log(`\n${total} verificações OK${process.exitCode ? " (com FALHAS acima)" : ""}`);
