// Cliente com duas vagas de MESMO título: etiqueta (data, posições, tipo, status) onde a vaga é escolhida ou decidida, aviso e bloqueio no
// modal do analista quando a vaga não está aberta, e mensagem do servidor que identifica a vaga. Rotas e telas reais contra o banco em
// memória do harness; nada toca produção.
// react-test-renderer NÃO é dependência do projeto: instalar só para rodar (npm i --no-save react-test-renderer).
// Rodar: HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-indicacao-vaga-etiqueta.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { congelarData, logar, logarPortal, importar, chamar } from "./harness-mot/ambiente.mjs";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { novoDbIndicacao, solicitacaoBase, ID } from "./harness-mot/ambiente-indicacao.mjs";
import { etiquetaVaga, mensagemVagaNaoAberta, vagaNaoAberta } from "@/lib/vagaEtiqueta";
import ModalIndicacoesCandidato from "@/components/ModalIndicacoesCandidato";
import IndicacaoSemVagaAcoes from "@/components/IndicacaoSemVagaAcoes";
import PaginaPortalIndicar from "@/app/portal/(app)/indicar-candidato/page";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
congelarData();
const R = {
  lista: await importar("src/app/api/solicitacoes-indicacao-candidato/route.ts"),
  porId: await importar("src/app/api/solicitacoes-indicacao-candidato/[id]/route.ts"),
  decisao: await importar("src/app/api/solicitacoes-indicacao-candidato/[id]/decisao/route.ts"),
  direcionar: await importar("src/app/api/solicitacoes-indicacao-candidato/[id]/direcionar/route.ts"),
  elegiveis: await importar("src/app/api/solicitacoes-indicacao-candidato/[id]/vagas-elegiveis/route.ts"),
  portalVagas: await importar("src/app/api/portal/vagas-ativas/route.ts"),
};
let n = 0;
const ok = async (nome: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log(`OK ${nome}`); };
const MOT = "mao_obra_temporaria";

// Duas "Controlador de Acesso" do mesmo cliente: a de 12/11 (aberta) e a de 13/11 (pausada, a da indicação).
function cenario(statusDaIndicada = "pausada") {
  const db = novoDbIndicacao();
  // No banco real toda vaga tem data e posições; o banco em memória só devolve a coluna que a linha tiver.
  db.tabelas.vagas.forEach((v: any) => Object.assign(v, { created_at: "2026-10-01T12:00:00+00:00", num_posicoes: 1 }));
  const base = { titulo: "Controlador de Acesso", observacoes: "INTERNO", salario: "R$ 9.999,00", responsavel: "Analista X" };
  const mudar = (id: string, extra: Record<string, unknown>) => Object.assign(db.tabelas.vagas.find((v: any) => v.id === id), base, extra);
  mudar(ID.V_MOT_A, { created_at: "2026-11-13T12:00:00+00:00", num_posicoes: 1, status: statusDaIndicada });
  mudar(ID.V_MOT_B, { created_at: "2026-11-12T12:00:00+00:00", num_posicoes: 3, status: "aberta" });
  db.tabelas.solicitacoes_indicacao_candidato = [solicitacaoBase({ id: ID.S_PEND })];
  return db;
}

await ok("helper: dd/mm/aaaa em Brasília, 1 e várias posições, tipo de serviço, status só quando não é aberta", () => {
  const v = { created_at: "2026-11-13T12:00:00+00:00", num_posicoes: 1, tipo_servico: MOT, status: "pausada" };
  assert.equal(etiquetaVaga(v), "criada em 13/11/2026 · 1 posição · Mão de Obra Temporária · Pausada");
  assert.equal(etiquetaVaga({ ...v, status: "aberta", num_posicoes: 3, tipo_servico: "terceirizacao" }), "criada em 13/11/2026 · 3 posições · Terceirização");
  assert.equal(etiquetaVaga({ ...v, status: "fechada", tipo_servico: "recrutamento_selecao" }), "criada em 13/11/2026 · 1 posição · Recrutamento e Seleção · Fechada");
  assert.match(etiquetaVaga({ ...v, status: "cancelada" }), /Cancelada$/);
  assert.equal(etiquetaVaga({ created_at: "2026-11-13T01:00:00+00:00", num_posicoes: 2 }), "criada em 12/11/2026 · 2 posições", "portal: sem tipo nem status");
  assert.equal(etiquetaVaga({}), "", "sem dado não inventa texto");
  assert.deepEqual(["aberta", "pausada", "fechada", "cancelada", undefined].map((status) => vagaNaoAberta({ status })), [false, true, true, true, false]);
});

await ok("mensagem: título, data, status em destaque e o caminho (reabrir ESSA vaga em Editar > Status)", () => {
  const m = mensagemVagaNaoAberta({ titulo: "Controlador de Acesso", created_at: "2026-11-13T12:00:00+00:00", status: "pausada" });
  assert.equal(m, "A vaga desta indicação (Controlador de Acesso, criada em 13/11/2026) está PAUSADA. Reabra ESSA vaga (Abrir vaga > Editar > Status > Aberta) antes de aprovar. Atenção: pode haver outra vaga com o mesmo nome.");
});

await ok("servidor: aprovar com a vaga pausada/fechada/cancelada = 409 com título, data e status; nada é criado; recusar segue permitido", async () => {
  for (const [status, rotulo] of [["pausada", "PAUSADA"], ["fechada", "FECHADA"], ["cancelada", "CANCELADA"]]) {
    const db = cenario(status);
    const antes = JSON.stringify(db.tabelas);
    logar(db, "dir");
    const r = await chamar(R.decisao.POST, { metodo: "POST", params: { id: ID.S_PEND }, corpo: { acao: "aprovar", data_fim: "2027-01-31" } });
    assert.equal(r.status, 409);
    for (const t of ["Controlador de Acesso", "13/11/2026", rotulo, "Editar > Status > Aberta"]) assert.ok(r.corpo.error.includes(t), `${status}: faltou ${t} em ${r.corpo.error}`);
    assert.equal(JSON.stringify(db.tabelas), antes);
    const rec = await chamar(R.decisao.POST, { metodo: "POST", params: { id: ID.S_PEND }, corpo: { acao: "recusar", motivo: "Vaga encerrada" } });
    assert.equal(rec.status, 200, JSON.stringify(rec.corpo));
  }
});

const CAMPOS_TELA = { titulo: "Controlador de Acesso", tipo_servico: MOT, created_at: "2026-11-13T12:00:00+00:00", num_posicoes: 1, status: "pausada" };
await ok("rotas do analista (lista, por id, direcionar) trazem data, posições e status; elegíveis traz data e posições", async () => {
  const db = cenario();
  logar(db, "dir");
  assert.deepEqual((await chamar(R.lista.GET, { url: "http://t/api?status=pendente" })).corpo.data[0].vagas, CAMPOS_TELA);
  assert.deepEqual((await chamar(R.porId.GET, { params: { id: ID.S_PEND } })).corpo.data.vagas, CAMPOS_TELA);
  Object.assign(db.tabelas.solicitacoes_indicacao_candidato[0], { vaga_id: null, tipo_servico: MOT, sem_vaga_origem: true });
  const el = await chamar(R.elegiveis.GET, { params: { id: ID.S_PEND } });
  const b = el.corpo.data.find((v: any) => v.id === ID.V_MOT_B);
  assert.deepEqual([b.created_at, b.num_posicoes, b.tipo_servico], ["2026-11-12T12:00:00+00:00", 3, MOT]);
  const d = await chamar(R.direcionar.POST, { metodo: "POST", params: { id: ID.S_PEND }, corpo: { vaga_id: ID.V_MOT_B } });
  assert.equal(d.status, 200, JSON.stringify(d.corpo));
  // O banco em memória não monta o embed na resposta de um update: o que o direcionar/criar-vaga pedem é conferido no código.
  for (const rota of ["direcionar", "criar-vaga"]) {
    assert.ok(fs.readFileSync(`src/app/api/solicitacoes-indicacao-candidato/[id]/${rota}/route.ts`, "utf8").includes('"*, vagas(titulo, tipo_servico, created_at, num_posicoes, status)"'), rota);
  }
});

const respostaPortal = async () => {
  const db = cenario("aberta");
  logar(db, "dir"); logarPortal(db, "cli");
  return chamar(R.portalVagas.GET, {});
};
await ok("portal: só os campos que o cliente já vê (nada de observações, salário, responsável, status)", async () => {
  const r = await respostaPortal();
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.ok(r.corpo.data.length >= 2);
  for (const v of r.corpo.data) assert.deepEqual(Object.keys(v).sort(), ["cidade", "created_at", "estado", "id", "num_posicoes", "tipo_servico", "titulo"]);
});

// ── Telas renderizadas ──
function folhas(no: any): string {
  if (no == null) return "";
  if (typeof no === "string") return no;
  if (Array.isArray(no)) return no.map(folhas).join("");
  return folhas(no.children);
}
const texto = (r: TestRenderer.ReactTestRenderer) => folhas(r.toJSON());
const botao = (r: TestRenderer.ReactTestRenderer, t: string) => r.root.findAll((x) => x.type === "button").find((b) => b.children.filter((c) => typeof c === "string").join("").includes(t));
const links = (r: TestRenderer.ReactTestRenderer) => r.root.findAll((x) => typeof x.type !== "string" && x.props.href === `/painel/vagas/${ID.V_MOT_A}`);
async function montar(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(el); });
  return r;
}
const responder = (rotas: (url: string) => unknown) => {
  (globalThis as any).fetch = async (url: string) => ({ ok: true, status: 200, json: async () => rotas(url) });
};
async function montarModal(vagas: Record<string, unknown>, extra: Record<string, unknown> = {}, duplicados: unknown[] = []) {
  const item = { ...solicitacaoBase({ id: ID.S_PEND, curriculo_url: null }), vagas, ...extra };
  responder((url) => (url.includes("buscar-duplicados") ? { duplicados } : { data: [item] }));
  return montar(React.createElement(ModalIndicacoesCandidato, { isOpen: true, onClose: () => {}, onAprovado: () => {} }));
}

await ok("modal, vaga pausada: aviso no topo, 'Abrir vaga', aprovar desabilitado com explicação, Recusar liberado", async () => {
  const r = await montarModal(CAMPOS_TELA);
  const alerta = r.root.findAll((x) => x.type === "div" && x.props.role === "alert");
  assert.equal(alerta.length, 1);
  const t = texto(r);
  assert.ok(t.includes(mensagemVagaNaoAberta(CAMPOS_TELA)));
  assert.ok(t.indexOf("está PAUSADA") < t.indexOf("Maria Souza"), "o aviso vem antes do nome do candidato");
  assert.ok(t.includes("criada em 13/11/2026 · 1 posição · Mão de Obra Temporária · Pausada"));
  assert.equal(links(r).length, 2, "'Abrir vaga' no aviso e na linha da vaga");
  const aprovar = botao(r, "Aprovar e registrar candidato")!;
  assert.equal(aprovar.props.disabled, true);
  assert.equal(aprovar.props.title, mensagemVagaNaoAberta(CAMPOS_TELA));
  assert.ok(t.includes("Aprovar está bloqueado"));
  assert.equal(botao(r, "Recusar")!.props.disabled, false);
});

await ok("modal, vaga pausada com telefone duplicado: vincular e criar novo também não aprovam", async () => {
  const r = await montarModal(CAMPOS_TELA, {}, [{ candidato_id: "c9", candidato_nome: "Maria Souza", etapa_kanban: "triagem", criterio: "telefone" }]);
  await act(async () => { botao(r, "Vincular a este")!.props.onClick(); });
  assert.equal(botao(r, "Confirmar vínculo")!.props.disabled, true);
  await act(async () => { botao(r, "Cancelar")!.props.onClick(); });
  await act(async () => { botao(r, "Criar novo mesmo assim")!.props.onClick(); });
  await act(async () => { r.root.findByProps({ type: "checkbox" }).props.onChange({ target: { checked: true } }); });
  assert.equal(botao(r, "Sim, criar novo")!.props.disabled, true);
});

await ok("modal, vaga aberta: sem aviso, etiqueta sem status, aprovar liberado", async () => {
  const r = await montarModal({ ...CAMPOS_TELA, status: "aberta" });
  assert.equal(r.root.findAll((x) => x.type === "div" && x.props.role === "alert").length, 0);
  assert.ok(texto(r).includes("criada em 13/11/2026 · 1 posição · Mão de Obra Temporária"));
  assert.ok(!texto(r).includes("Pausada"));
  assert.equal(botao(r, "Aprovar e registrar candidato")!.props.disabled, false);
  assert.equal(links(r).length, 1);
});

await ok("modal, indicação já decidida com vaga fechada: etiqueta sim, aviso de reabrir não", async () => {
  const r = await montarModal({ ...CAMPOS_TELA, status: "fechada" }, { status: "aprovada" });
  assert.ok(texto(r).includes("Fechada"));
  assert.ok(!texto(r).includes("Reabra ESSA vaga"));
});

await ok("'Direcionar': cada opção traz a etiqueta e a escolhida repete abaixo do seletor", async () => {
  const el = (id: string, dia: string, posicoes: number) => ({ id, titulo: "Controlador de Acesso", cidade: null, estado: null, tipo_servico: MOT, created_at: `2026-11-${dia}T12:00:00+00:00`, num_posicoes: posicoes });
  responder(() => ({ data: [el("v12", "12", 3), el("v13", "13", 1)] }));
  const r = await montar(React.createElement(IndicacaoSemVagaAcoes, { item: { id: "s1", candidato_nome: "Beatriz", vaga_id: null, tipo_servico: MOT }, onAtualizado: () => {} }));
  await act(async () => { botao(r, "Direcionar para vaga existente")!.props.onClick(); });
  const opcoes = r.root.findAll((x) => x.type === "option").map((o) => o.children.join(""));
  assert.deepEqual(opcoes.slice(1), ["Controlador de Acesso · criada em 12/11/2026 · 3 posições · Mão de Obra Temporária", "Controlador de Acesso · criada em 13/11/2026 · 1 posição · Mão de Obra Temporária"]);
  await act(async () => { r.root.findByType("select").props.onChange({ target: { value: "v13" } }); });
  assert.ok(texto(r).includes("Vaga escolhida: Controlador de Acesso · criada em 13/11/2026 · 1 posição"));
});

await ok("portal: o seletor diferencia as duas vagas por data e posições, sem tipo nem status", async () => {
  const { corpo } = await respostaPortal();
  responder(() => corpo);
  const r = await montar(React.createElement(PaginaPortalIndicar));
  const opcoes = r.root.findAll((x) => x.type === "option").map((o) => o.children.join("")).filter((t) => t.startsWith("Controlador"));
  assert.deepEqual(opcoes, [
    "Controlador de Acesso — Monte Mor/SP · criada em 12/11/2026 · 3 posições",
    "Controlador de Acesso — Monte Mor/SP · criada em 13/11/2026 · 1 posição",
  ]);
});

console.log(`\n${n} verificações OK`);
