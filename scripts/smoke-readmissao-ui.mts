// Smoke das telas da Readmissão (modal, botão, link público). Sem navegador: react-test-renderer (mesmo esquema de smoke-ferias-ui.mts).
// Rodar: HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/smoke-readmissao-ui.mts
import assert from "node:assert/strict";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import ModalReadmitir from "@/components/ModalReadmitir";
import FuncionariosPageClient from "@/components/FuncionariosPageClient";
import PassoRevisao from "@/components/admissao/PassoRevisao";
import AdmissaoFormClient from "@/components/admissao/AdmissaoFormClient";
import { DOCUMENTOS_ADMISSAO } from "@/lib/admissaoDocumentos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).document = { activeElement: null, addEventListener() {}, removeEventListener() {}, body: { appendChild() {}, style: {} } };
(globalThis as any).window = { addEventListener() {}, removeEventListener() {}, scrollTo() {}, location: { origin: "http://t" }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
let total = 0;
async function caso(nome: string, fn: () => Promise<void>) {
  try { await fn(); total++; console.log(`OK    ${nome}`); }
  catch (e) { console.log(`FALHA ${nome}\n      ${(e as Error).stack}`); process.exitCode = 1; }
}
const h = React.createElement;
const txt = (n: any): string => n.children.map((c: any) => (typeof c === "string" ? c : txt(c))).join("");
const botoes = (r: TestRenderer.ReactTestRenderer, t: string) => r.root.findAll((n) => n.type === "button" && txt(n).includes(t));
const criar = async (el: React.ReactElement) => { let r!: TestRenderer.ReactTestRenderer; await act(async () => { r = TestRenderer.create(el); }); return r; };

let chamadas: { url: string; corpo: any }[] = [];
let resposta: (url: string) => unknown = () => ({});
(globalThis as any).fetch = async (url: string, init?: RequestInit) => {
  chamadas.push({ url: String(url), corpo: init?.body ? JSON.parse(String(init.body)) : undefined });
  return new Response(JSON.stringify(resposta(String(url))), { status: 200 });
};

const CLIENTES = [{ id: "c1", nome: "ZZTEST Cliente", entidade_contratante: "recrutamento_selecao_terceirizacao" }];

await caso("modal: entidade vem do cliente, caixa de envio marcada, só confirma completo", async () => {
  chamadas = [];
  resposta = () => ({ data: { admissaoId: "n1", url: "http://t/admissao/zz", whatsappUrl: "https://wa.me/1", emailEnviado: false, documentosCopiados: 3 } });
  const r = await criar(h(ModalReadmitir, { funcionario: { id: "f1", nome_completo: "ZZTEST" }, clientes: CLIENTES, onClose: () => {} }));
  const confirmar = () => botoes(r, "Confirmar readmissão")[0];
  const caixa = r.root.find((n) => n.type === "input" && n.props.type === "checkbox");
  assert.equal(caixa.props.checked, true);
  assert.equal(confirmar().props.disabled, true);
  const selects = () => r.root.findAll((n) => n.type === "select");
  const escolher = async (i: number, v: string) => { await act(async () => { selects()[i].props.onChange({ target: { value: v } }); }); };
  const porTexto = (t: string) => selects().findIndex((s) => txt(s).includes(t));
  await escolher(porTexto("ZZTEST Cliente"), "c1");
  assert.equal(selects()[porTexto("CNPJ") >= 0 ? porTexto("CNPJ") : selects().length - 1].props.value, "recrutamento_selecao_terceirizacao");
  await escolher(porTexto("Terceirização"), "terceirizacao");
  await escolher(porTexto("Turno A"), "Turno A");
  await act(async () => { r.root.find((n) => n.type === "input" && n.props.placeholder === "Ex: Auxiliar de Produção").props.onChange({ target: { value: "Operador" } }); });
  const moeda = r.root.find((n) => (n.type as any)?.name === "CampoMoeda");
  await act(async () => { moeda.props.onChange(2500); });
  const horario = r.root.find((n) => (n.type as any)?.name === "SeletorHorarioIniciarAdmissao");
  await act(async () => { horario.props.onChange("08h às 17h"); });
  await act(async () => { r.root.find((n) => n.type === "input" && n.props.type === "date").props.onChange({ target: { value: "2026-12-20" } }); });
  await act(async () => { caixa.props.onChange({ target: { checked: false } }); });
  assert.equal(confirmar().props.disabled, false);
  await act(async () => { await confirmar().props.onClick(); });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, "/api/funcionarios/f1/readmitir");
  assert.equal(chamadas[0].corpo.enviar_link, false);
  assert.equal(chamadas[0].corpo.turno, "Turno A");
  const tela = JSON.stringify(r.toJSON());
  assert.ok(tela.includes("ainda não foi enviado"));
  assert.ok(!tela.includes("Enviar via WhatsApp"), "desmarcado não oferece WhatsApp");
});

await caso("lista: botão só em desligado com admissão e com permissão", async () => {
  const base = { cliente_id: "c1", empresa: "ZZTEST Cliente", cargo: "Operador", data_admissao: "2025-01-01", tipo_servico: "terceirizacao", turno: null, faltas_cadastro: [] as string[], clientes: { nome: "ZZTEST Cliente" } };
  const funcionarios = [
    { ...base, id: "f1", nome_completo: "ZZTEST Desligada", status: "desligado", admissao_id: "a1" },
    { ...base, id: "f2", nome_completo: "ZZTEST Manual", status: "desligado", admissao_id: null },
    { ...base, id: "f3", nome_completo: "ZZTEST Ativa", status: "ativo", admissao_id: "a3" },
  ];
  for (const [pode, esperado] of [[true, 1], [false, 0]] as const) {
    const r = await criar(h(FuncionariosPageClient as any, { funcionariosIniciais: funcionarios, clientes: CLIENTES, clientesFiltro: CLIENTES, podeReadmitir: pode }));
    const status = r.root.findAll((n) => n.type === "select" && txt(n).includes("Desligado"))[0];
    await act(async () => { status.props.onChange({ target: { value: "todos" } }); });
    assert.equal(botoes(r, "Readmitir").length, esperado);
  }
});

const revisao = (extra: Record<string, unknown>) => h(PassoRevisao as any, {
  form: {}, sexo: "F", isMotorista: false, possuiDependentes: false, dependentes: [], documentos: DOCUMENTOS_ADMISSAO.map((d) => ({ id: d.tipo_documento, tipo_documento: d.tipo_documento, status: "enviado", storage_path: "x", obrigatorio: d.obrigatorio })), valeTransporte: {}, situacaoTrabalhista: {},
  lgpdAceite: true, setLgpdAceite: () => {}, onEnviar: () => {}, enviando: false, ...extra,
});

await caso("revisão: readmissão só envia com 'Conferi meus dados'; admissão comum não mostra a caixa", async () => {
  const botaoEnviar = (r: TestRenderer.ReactTestRenderer) => r.root.findAll((n) => n.type === "button" && /Enviar/.test(txt(n))).at(-1)!;
  let r = await criar(revisao({ exigeConferencia: true, conferiDados: false }));
  assert.equal(botaoEnviar(r).props.disabled, true);
  assert.equal(r.root.findAll((n) => n.props["data-conferi-dados"] !== undefined).length, 1);
  r = await criar(revisao({ exigeConferencia: true, conferiDados: true }));
  assert.equal(botaoEnviar(r).props.disabled, false);
  r = await criar(revisao({}));
  assert.equal(r.root.findAll((n) => n.props["data-conferi-dados"] !== undefined).length, 0);
  assert.equal(botaoEnviar(r).props.disabled, false);
});

await caso("link público: readmissão reabre no passo 1 com o aviso; depois de conferida segue a regra normal", async () => {
  const dados = (conferido: boolean, readmissao: boolean) => ({ data: {
    admissao: { id: "n1", status: "em_preenchimento", modalidade: "MOT", funcao: "Operador", candidatos: { nome_completo: "ZZTEST", cargo_pretendido: null }, vagas: null, readmissao, conferido },
    dados_pessoais: { nome_completo: "ZZTEST", cpf: "00000000000" }, dependentes: [], documentos: [{ id: "d1", tipo_documento: "cpf", status: "rejeitado", storage_path: "x", obrigatorio: true }], vale_transporte: null,
  } });
  const passoUm = (r: TestRenderer.ReactTestRenderer) => r.root.findAll((n) => (n.type as any)?.name === "PassoDadosPessoais").length;
  resposta = () => dados(false, true);
  let r = await criar(h(AdmissaoFormClient as any, { token: "zz" }));
  assert.equal(passoUm(r), 1);
  assert.equal(r.root.findAll((n) => n.props["data-aviso-readmissao"] !== undefined).length, 1);
  resposta = () => dados(false, false);
  r = await criar(h(AdmissaoFormClient as any, { token: "zz" }));
  assert.equal(passoUm(r), 0, "admissão comum em andamento continua pulando");
  assert.equal(r.root.findAll((n) => n.props["data-aviso-readmissao"] !== undefined).length, 0);
});

console.log(`\n${total} casos OK`);
