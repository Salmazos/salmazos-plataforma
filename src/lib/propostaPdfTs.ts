import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";
import { BLACK, CW, DARK, LIGHT_GRAY, ML, PW, YELLOW } from "@/lib/pdfWriter";
import { Escritor, carregarLogoCabecalho, carregarLogosClientes, desenharGradeClientes, formatarDataBr, quebrar, type OpcoesPdfProposta } from "@/lib/propostaPdf";
import { desenharFaixaValor } from "@/lib/propostaPdfMot";
import { ASSINATURA_MOT } from "@/lib/propostaMot";
import { itensAdicionais } from "@/lib/propostaModelos";
import { formatarCentavosBRL, valorPorExtensoBRL } from "@/lib/propostaMotCalculo";
import { ESCALAS_TS, type SnapshotTs } from "@/lib/propostaTs";
import { paragrafosDesenhaveis, textoDesenhavel } from "@/lib/propostaTexto";
import { numeroComRevisao } from "@/lib/propostas";
import { ENDERECOS_RODAPE_PROPOSTA, PASTA_CABECALHO_PROPOSTA, PASTA_CLIENTES_PROPOSTA } from "@/lib/propostaAssets";

// PDF da proposta de Terceirização. MESMO visual do MOT e do R&S (cabeçalho, marca d'água, marca TESTE, rodapé, fontes, cores, faixa de valor, assinatura e grade
// de clientes). Sai só do snapshot da revisão.
//
// SIGILO: o PDF vai para o cliente. Do snapshot (que tem custo, encargos, ganho, operação e liberação) só se lê o que está listado aqui: salário, adicionais,
// benefícios, quem fornece equipamentos e uniforme, textos livres e o PREÇO de cada serviço. Nunca desenhar nada a partir de percorrer as linhas inteiras.

type ServicoSnap = SnapshotTs["servicos"][number];
type PostoSnap = ServicoSnap["postos"][number];

const limpar = textoDesenhavel;
const TAM = 9;
const ENTRELINHA = 11.5;
const RECUO = 4;
const TAM_TEXTO = 10.5;
const COLUNAS = [
  { rotulo: "FUNÇÃO", w: 99 },
  { rotulo: "EFETIVOS", w: 54 },
  { rotulo: "SALÁRIO", w: 78 },
  { rotulo: "ADICIONAIS", w: 124 },
  { rotulo: "BENEFÍCIOS", w: CW - 99 - 54 - 78 - 124 },
];
export const TEXTO_FORNECIDO_CLIENTE = "fornecido pelo cliente";

const brl = (centavos: number) => limpar(formatarCentavosBRL(centavos));

export function dataPorExtenso(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

// "A", "A E B", "A, B E C". Nomes repetidos entram uma vez só.
export function tituloTs(nomes: string[]): string {
  const unicos = [...new Map(nomes.map((n) => [n.trim().toLocaleUpperCase("pt-BR"), n.trim().toLocaleUpperCase("pt-BR")])).values()];
  const lista = unicos.length <= 1 ? unicos.join("") : `${unicos.slice(0, -1).join(", ")} E ${unicos[unicos.length - 1]}`;
  return `PROPOSTA COMERCIAL: ${lista}`;
}

// A frase só cita as horas quando TODOS os postos do serviço informam a mesma jornada semanal: nada é deduzido das horas mensais.
export function fraseDoServico(s: Pick<ServicoSnap, "nome" | "postos">): string {
  const horas = new Set(s.postos.map((p) => p.horas_semanais));
  const unica = horas.size === 1 ? [...horas][0] : null;
  return `Fornecimento de mão de obra especializada em ${s.nome}${unica ? `, ${unica} horas semanais (conforme escala)` : ""}.`;
}

interface Linha {
  texto: string;
  font: PDFFont;
}
const linhasDe = (texto: string, font: PDFFont, largura: number): Linha[] => quebrar(texto, font, TAM, largura - 2 * RECUO).map((t) => ({ texto: t, font }));

// "Rótulo: valor" numa linha quando cabe; senão o valor vai inteiro para a linha de baixo (nunca "R$" separado do número).
function itemDaCelula(e: Escritor, rotulo: string, valor: string, largura: number): Linha[] {
  const junto = limpar(`${rotulo}: ${valor}`);
  if (e.regular.widthOfTextAtSize(junto, TAM) <= largura - 2 * RECUO) return [{ texto: junto, font: e.regular }];
  return [...linhasDe(`${rotulo}:`, e.regular, largura), ...linhasDe(valor, e.regular, largura)];
}

const itensDoPosto = (p: PostoSnap, prefixo: "adicional_" | "beneficio_") => p.linhas.filter((l) => l.chave.startsWith(prefixo));

function celulasDoPosto(e: Escritor, p: PostoSnap): Linha[][] {
  const [cFuncao, , , cAdic, cBenef] = COLUNAS;
  const escala = p.escala_texto ?? ESCALAS_TS.find((x) => x.codigo === p.escala)?.rotulo ?? p.escala;
  const funcao = [...linhasDe(p.funcao, e.bold, cFuncao.w), ...linhasDe(`Escala: ${escala}`, e.regular, cFuncao.w), ...linhasDe(`Horas mensais: ${p.horas_mensais}`, e.regular, cFuncao.w)];

  const adicionais = itensDoPosto(p, "adicional_");
  const comValor = adicionais.filter((l) => l.tipo !== "assiduidade").flatMap((l) => itemDaCelula(e, l.rotulo, brl(l.valor_centavos), cAdic.w));
  const beneficios = itensDoPosto(p, "beneficio_").flatMap((l) =>
    itemDaCelula(e, l.rotulo, l.fornecido_pelo_cliente ? TEXTO_FORNECIDO_CLIENTE : l.tipo === "vale_transporte" ? "Sim"
      : l.valor_dia_centavos ? `${brl(l.valor_dia_centavos)} por dia` : brl(l.valor_centavos), cBenef.w));
  // O prêmio assiduidade é cadastrado como adicional, mas para o cliente aparece entre os benefícios, sem valor.
  const assiduidade = adicionais.some((l) => l.tipo === "assiduidade") ? itemDaCelula(e, "Prêmio assiduidade", "Sim", cBenef.w) : [];
  const todosBeneficios = [...beneficios, ...assiduidade];
  const vazio = [{ texto: "—", font: e.regular }];

  return [
    funcao,
    [{ texto: String(p.efetivos), font: e.regular }],
    [{ texto: brl(p.salario_centavos), font: e.regular }],
    comValor.length ? comValor : vazio,
    todosBeneficios.length ? todosBeneficios : vazio,
  ];
}

const alturaDaLinha = (celulas: Linha[][]) => Math.max(...celulas.map((c) => c.length)) * ENTRELINHA + 2 * RECUO;
const ALTURA_CABECALHO_TABELA = ENTRELINHA + 2 * RECUO;

function cabecalhoDaTabela(e: Escritor) {
  const topo = e.y;
  let x = ML;
  for (const col of COLUNAS) {
    e.page.drawRectangle({ x, y: topo - ALTURA_CABECALHO_TABELA, width: col.w, height: ALTURA_CABECALHO_TABELA, color: YELLOW, borderColor: LIGHT_GRAY, borderWidth: 0.6 });
    e.page.drawText(limpar(col.rotulo), { x: x + RECUO, y: topo - RECUO - TAM * 0.9, size: TAM, font: e.bold, color: BLACK });
    x += col.w;
  }
  e.y = topo - ALTURA_CABECALHO_TABELA;
}

function linhaDaTabela(e: Escritor, celulas: Linha[][]) {
  const altura = alturaDaLinha(celulas);
  if (!e.cabe(altura)) {
    e.novaPagina(false);
    cabecalhoDaTabela(e);
  }
  const topo = e.y;
  let x = ML;
  COLUNAS.forEach((col, i) => {
    e.page.drawRectangle({ x, y: topo - altura, width: col.w, height: altura, borderColor: LIGHT_GRAY, borderWidth: 0.6 });
    celulas[i].forEach((l, k) => e.page.drawText(l.texto, { x: x + RECUO, y: topo - RECUO - TAM * 0.9 - k * ENTRELINHA, size: TAM, font: l.font, color: DARK }));
    x += col.w;
  });
  e.y = topo - altura;
}

// Faixa preta do título do serviço, que cresce quando o nome ocupa mais de uma linha (a faixaTitulo do R&S tem uma linha só).
const TAM_TITULO = 11;
// Folga maior à direita: a medida do pdf-lib considera kerning e o desenho não; em maiúsculas negritas a diferença cresce.
const linhasDoTitulo = (e: Escritor, nome: string) => quebrar(nome.toLocaleUpperCase("pt-BR"), e.bold, TAM_TITULO, CW - 44);
const alturaDoTitulo = (linhas: number) => 24 + (linhas - 1) * 14;
function tituloDoServico(e: Escritor, nome: string) {
  const linhas = linhasDoTitulo(e, nome);
  const altura = alturaDoTitulo(linhas.length);
  e.page.drawRectangle({ x: ML, y: e.y + 4 - altura, width: CW, height: altura, color: BLACK });
  linhas.forEach((l, i) => e.page.drawText(l, { x: ML + 8, y: e.y - 12 - i * 14, size: TAM_TITULO, font: e.bold, color: YELLOW }));
  e.y -= altura + 10;
}

// Quem fornece (equipamentos/produtos ou uniforme e EPIs). Postos do mesmo serviço com respostas diferentes saem um a um.
function textoDeQuemFornece(postos: PostoSnap[], chave: "insumos" | "uniforme_epi", frase: (cliente: boolean) => string): string {
  const doCliente = postos.map((p) => p.linhas.find((l) => l.chave === chave)?.fornecido_pelo_cliente === true);
  if (doCliente.every((c) => c === doCliente[0])) return frase(doCliente[0]);
  return postos.map((p, i) => `${p.funcao}: ${doCliente[i] ? TEXTO_FORNECIDO_CLIENTE : "fornecido pela Salmazos"}`).join("; ");
}

// Rótulo e valor depois da tabela; "lista" e observação respeitam as quebras de linha digitadas.
function camposDoServico(s: ServicoSnap): [string, string][] {
  const campos: [string, string][] = [];
  if (s.postos.length > 0) campos.push(["EQUIPAMENTOS/PRODUTOS", textoDeQuemFornece(s.postos, "insumos", (c) => (c ? "Serão fornecidos pelo cliente" : "Serão fornecidos pela Salmazos"))]);
  if (s.equipamentos) campos.push([s.postos.length > 0 ? "Itens" : "EQUIPAMENTOS/PRODUTOS", paragrafosDesenhaveis(s.equipamentos).join("; ")]);
  if (s.postos.length > 0) campos.push(["Uniforme e EPIs", textoDeQuemFornece(s.postos, "uniforme_epi", (c) => (c ? "Fornecidos pelo cliente" : "Fornecidos pela Salmazos"))]);
  paragrafosDesenhaveis(s.observacao).forEach((par, i) => campos.push([i === 0 ? "Observação" : " ", par]));
  return campos;
}

// "Rótulo: valor" como o e.campo do R&S, mas medindo o rótulo letra a letra: com kerning a medida fica menor que o desenho e o valor cola no rótulo
// ("EQUIPAMENTOS/PRODUTOS:Serão").
const rotuloComEspaco = (rotulo: string) => `${limpar(rotulo)}: `;
const larguraDoRotulo = (e: Escritor, rotulo: string) => [...rotuloComEspaco(rotulo)].reduce((s, c) => s + e.bold.widthOfTextAtSize(c, TAM_TEXTO), 0);
const linhasDoCampo = (e: Escritor, rotulo: string, valor: string) => quebrar(valor, e.regular, TAM_TEXTO, CW - larguraDoRotulo(e, rotulo));
function campo(e: Escritor, rotulo: string, valor: string) {
  linhasDoCampo(e, rotulo, valor).forEach((linha, i) => {
    e.garantirEspaco(TAM_TEXTO + 4);
    if (i === 0) e.page.drawText(rotuloComEspaco(rotulo), { x: ML, y: e.y, size: TAM_TEXTO, font: e.bold, color: DARK });
    e.page.drawText(linha, { x: ML + larguraDoRotulo(e, rotulo), y: e.y, size: TAM_TEXTO, font: e.regular, color: DARK });
    e.y -= PASSO_CAMPO;
  });
}

const PASSO_CAMPO = TAM_TEXTO * 1.45;
const alturaDosCampos = (e: Escritor, campos: [string, string][]) => campos.reduce((soma, [r, v]) => soma + linhasDoCampo(e, r, v).length * PASSO_CAMPO, 0);
const ALTURA_FAIXA_VALOR = 56;
// Menor área útil de uma página sem o cabeçalho grande (A4 menos a faixa compacta e o rodapé de 4 linhas).
const ALTURA_UTIL_PAGINA = 700;

function desenharServico(e: Escritor, s: ServicoSnap, unico: boolean) {
  const linhas = s.postos.map((p) => celulasDoPosto(e, p));
  const campos = camposDoServico(s);
  const frase = fraseDoServico(s);
  const alturaTexto = (t: string) => quebrar(t, e.regular, TAM_TEXTO, CW).length * PASSO_CAMPO;
  // Serviço que cabe numa página vai INTEIRO para ela (tabela, quem fornece e valor juntos). Maior que isso: título, descrição, cabeçalho da tabela e a primeira
  // linha não se separam, e a tabela segue repetindo o cabeçalho.
  const topoDoTexto = alturaDoTitulo(linhasDoTitulo(e, s.nome).length) + 10 + alturaTexto(frase) + (s.descricao ? alturaTexto(`Escopo: ${s.descricao}`) : 0);
  const fecho = alturaDosCampos(e, campos) + ALTURA_FAIXA_VALOR;
  const tabela = linhas.length ? 2 + ALTURA_CABECALHO_TABELA + linhas.reduce((soma, l) => soma + alturaDaLinha(l), 0) + 14 : 6;
  const inteiro = topoDoTexto + tabela + fecho;
  const abertura = topoDoTexto + (linhas.length ? ALTURA_CABECALHO_TABELA + alturaDaLinha(linhas[0]) + 8 : fecho);
  if (!e.cabe(inteiro <= ALTURA_UTIL_PAGINA ? inteiro : abertura)) e.novaPagina(false);

  tituloDoServico(e, s.nome);
  e.paragrafo(frase);
  if (s.descricao) e.paragrafo(`Escopo: ${s.descricao}`);
  if (linhas.length) {
    e.espaco(2);
    cabecalhoDaTabela(e);
    for (const l of linhas) linhaDaTabela(e, l);
    e.espaco(14);
  } else e.espaco(6);
  // O fecho do serviço (quem fornece, observação e o valor) vai junto: o valor não fica sozinho numa página.
  if (!e.cabe(fecho)) e.novaPagina(false);
  for (const [rotulo, valor] of campos) campo(e, rotulo, valor);
  desenharFaixaValor(e, "VALOR MENSAL", s.preco_centavos, valorPorExtensoBRL(s.preco_centavos), unico);
  e.espaco(22);
}

// Título centralizado como o e.centralizado, mas com folga lateral (mesma razão da faixa do serviço: kerning em maiúsculas).
function tituloDoDocumento(e: Escritor, titulo: string) {
  for (const linha of quebrar(titulo, e.bold, 13, CW - 40)) {
    e.garantirEspaco(17);
    e.page.drawText(linha, { x: (PW - e.bold.widthOfTextAtSize(linha, 13)) / 2, y: e.y, size: 13, font: e.bold, color: BLACK });
    e.y -= 13 * 1.4;
  }
}

export async function gerarPdfPropostaTs(snap: SnapshotTs, opcoes: OpcoesPdfProposta = {}): Promise<Uint8Array> {
  if (snap.modelo !== "TS") throw new Error("Modelo ainda não disponível.");
  const doc = await PDFDocument.create();
  doc.setTitle(`Proposta ${snap.numero}`);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const bytesCabecalho = await carregarLogoCabecalho(opcoes.pastaCabecalho ?? PASTA_CABECALHO_PROPOSTA);
  const logoCabecalho = bytesCabecalho ? await doc.embedPng(bytesCabecalho) : null;
  const rodape = (opcoes.enderecosRodape ?? ENDERECOS_RODAPE_PROPOSTA).map(limpar).filter(Boolean);
  const e = new Escritor(doc, regular, bold, logoCabecalho, rodape, true, opcoes.teste === true);

  e.novaPagina(true);
  tituloDoDocumento(e, tituloTs(snap.servicos.map((s) => s.nome)));
  e.espaco(8);
  campo(e, "Cliente", snap.cliente_nome);
  if (snap.cliente_cnpj) campo(e, "CNPJ", snap.cliente_cnpj);
  if (snap.cliente_endereco) campo(e, "Endereço", snap.cliente_endereco);
  if (snap.aos_cuidados) campo(e, "A/C", snap.aos_cuidados);
  if (snap.supervisao_tecnica) campo(e, "Supervisão Técnica", snap.supervisao_tecnica);
  campo(e, "Nº da proposta", numeroComRevisao(snap.numero, snap.revisao));
  campo(e, "Data", dataPorExtenso(snap.data_emissao));
  e.espaco(10 + PASSO_CAMPO);

  e.textoLivre(snap.texto_introdutorio);
  e.espaco(10);

  const varios = snap.servicos.length > 1;
  for (const s of snap.servicos) desenharServico(e, s, !varios);
  if (varios) {
    e.espaco(-14);
    desenharFaixaValor(e, "VALOR MENSAL TOTAL", snap.total_mensal_centavos, snap.total_mensal_extenso, true);
    e.espaco(22);
  }

  snap.clausulas.forEach((texto, i) => e.item(`1.${i + 1}`, texto));
  for (const item of itensAdicionais(snap.clausulas_adicionais, snap.clausulas.length + 1)) e.item(item.numero, item.texto);

  const assinatura = [
    { texto: ASSINATURA_MOT[0], font: bold },
    { texto: snap.vendedor_nome, font: regular },
    ...(snap.vendedor_cargo ? [{ texto: snap.vendedor_cargo, font: regular }] : []),
    ...(snap.vendedor_telefone ? [{ texto: snap.vendedor_telefone, font: regular }] : []),
    ...(snap.vendedor_email ? [{ texto: snap.vendedor_email, font: regular }] : []),
  ];
  e.blocoValidadeEAssinatura(`Validade da proposta: ${snap.validade_dias} dias corridos, até ${formatarDataBr(snap.validade_ate)}.`, assinatura, 24);

  await desenharGradeClientes(e, await carregarLogosClientes(opcoes.pastaClientes ?? PASTA_CLIENTES_PROPOSTA), true);
  return doc.save();
}
