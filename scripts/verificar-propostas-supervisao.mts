// "Supervisão Técnica" (opcional, digitada) no cabeçalho do PDF do MOT e da Terceirização. Rotas reais sobre o banco em memória do harness; nada toca o Supabase.
// Rodar: HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-propostas-supervisao.mts
import assert from "node:assert/strict";
import crypto from "node:crypto";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { extractTextItems, getDocumentProxy } from "unpdf";
import * as rotaLista from "@/app/api/comercial/propostas/route";
import * as rotaId from "@/app/api/comercial/propostas/[id]/route";
import * as rotaSit from "@/app/api/comercial/propostas/[id]/situacao/route";
import * as rotaPdf from "@/app/api/comercial/propostas/[id]/pdf/route";
import * as rotaPreviaMot from "@/app/api/comercial/propostas/mot/previa/route";
import * as rotaPreviaTs from "@/app/api/comercial/propostas/ts/previa/route";
import CamposPropostaMot, { camposMotDeProposta, camposMotPadrao, conteudoMotDoForm } from "@/components/propostas/CamposPropostaMot";
import { camposTsPadrao, conteudoTsDoForm } from "@/components/propostas/CamposPropostaTs";
import { MAX_SUPERVISAO_TECNICA } from "@/lib/propostaClausulas";
import { FUNCAO_MOT_PADRAO, conteudoMotSchema, montarSnapshotMot, snapshotMotSchema } from "@/lib/propostaMot";
import { conteudoRsSchema } from "@/lib/propostaModelos";
import { MAX_SUPERVISAO_TS, conteudoTsSchema, snapshotTsSchema } from "@/lib/propostaTs";
import { limparConteudoModelo } from "@/lib/propostaModelosSalvos";
import { PARAMETROS_MOT_INICIAIS } from "@/lib/propostaMotCalculo";
import { PARAMETROS_TS_INICIAIS } from "@/lib/propostaTsCalculo";
import { gerarPdfPropostaMot } from "@/lib/propostaPdfMot";
import { gerarPdfPropostaTs } from "@/lib/propostaPdfTs";
import { criarDb } from "../scripts/harness-mot/memdb.mjs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let total = 0;
async function caso(nome: string, fn: () => Promise<void> | void) {
  try { await fn(); total++; console.log(`OK    ${nome}`); }
  catch (e) { console.log(`FALHA ${nome}\n      ${(e as Error).message.split("\n").join("\n      ")}`); process.exitCode = 1; }
}

const U = "11111111-1111-4111-8111-111111111111", DC = "44444444-4444-4444-8444-444444444444";
const EMP = "55555555-5555-4555-8555-000000000001", EMP_TESTE = "55555555-5555-4555-8555-000000000002";
const NOME = "ZZTEST Carla Nunes";
const ROTULO = "Supervisão Técnica:";

function novoDb() {
  const linha = (a: Record<string, unknown>, teste: boolean, d: any) => {
    const agora = new Date().toISOString();
    const n = d.tabelas.propostas.length + 1;
    const nova = {
      id: crypto.randomUUID(), numero: `${teste ? "TESTE" : "DC"}-${a.p_modelo}-${String(n).padStart(4, "0")}/26`, modelo: a.p_modelo, ano: 2026, sequencial: n, revisao_atual: 0, situacao: "rascunho",
      unidade_id: a.p_unidade_id, vendedor_id: a.p_vendedor_id, empresa_visitada_id: a.p_empresa_visitada_id, oportunidade_id: a.p_oportunidade_id, cliente_nome: a.p_cliente_nome, aos_cuidados: a.p_aos_cuidados,
      conteudo: a.p_conteudo, template_versao: a.p_template_versao, validade_dias: a.p_validade_dias, validade_ate: null, valor_estimado: null, enviada_em: null, created_at: agora, updated_at: agora, teste,
    };
    d.tabelas.propostas.push(nova);
    return { data: structuredClone(nova), error: null };
  };
  const db: any = criarDb({
    analistas_perfil: [{ id: DC, user_id: "u-dc", nome_completo: "Diretora Comercial", email: "dc@salmazos.com.br", telefone: "(19) 99999-0000", cargo: "Especialista em pessoas", nivel_acesso: "diretoria", unidade_id: U, acesso_todas_unidades: true, perfil_comercial: true, ativo: true }],
    usuario_acesso_customizado: [],
    empresas_visitadas: [{ id: EMP, nome: "Pastifício Selmi", cliente_id: null, unidade_id: U }, { id: EMP_TESTE, nome: "Cliente de homologação", cliente_id: null, unidade_id: U }],
    empresas_teste: [{ empresa_id: EMP_TESTE, marcado_por: DC, created_at: "2026-11-20T10:00:00Z" }],
    empresa_contatos: [], oportunidades: [], lembretes: [], oportunidade_interacoes: [], propostas: [], proposta_revisoes: [], proposta_historico: [], audit_logs: [],
    proposta_mot_parametros: [{ id: "m1", vigente_desde: "2026-01-01", ...PARAMETROS_MOT_INICIAIS }],
    proposta_ts_parametros: [{ id: "t1", vigente_desde: "2026-01-01", ...PARAMETROS_TS_INICIAIS, ganho_padrao_bp: 3000 }],
  });
  const ultima = (d: any, t: string) => ({ data: d.tabelas[t].slice(-1).map((l: any) => structuredClone(l)), error: null });
  db.rpcs = {
    criar_proposta: (a: any, d: any) => linha(a, false, d), criar_proposta_teste: (a: any, d: any) => linha(a, true, d),
    parametros_mot_vigentes: (_a: unknown, d: any) => ultima(d, "proposta_mot_parametros"), parametros_ts_vigentes: (_a: unknown, d: any) => ultima(d, "proposta_ts_parametros"),
  };
  db.imutaveis = ["proposta_revisoes", "proposta_historico"];
  return db;
}
async function chamar(db: any, fn: (...a: any[]) => Promise<Response>, { metodo = "GET", url = "http://x/api", corpo, id }: { metodo?: string; url?: string; corpo?: unknown; id?: string } = {}) {
  db.usuario = { id: "u-dc", email: "dc@t.local", app_metadata: { role: "analista" } };
  globalThis.__DB__ = db;
  globalThis.__PENDENTES__ = [];
  const req = Object.assign(new Request(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) }), { nextUrl: new URL(url) });
  const r = await fn(req, { params: Promise.resolve({ id }) });
  await Promise.all(globalThis.__PENDENTES__ ?? []);
  const tipo = r.headers.get("content-type") ?? "";
  return { status: r.status, body: (tipo.includes("json") ? await r.json() : new Uint8Array(await r.arrayBuffer())) as any };
}

type M = "MOT" | "TS";
const conteudo = (m: M, extra: Record<string, unknown> = {}): Record<string, unknown> =>
  m === "MOT" ? { funcoes: [{ ...FUNCAO_MOT_PADRAO, salario_centavos: 200000 }], ...extra }
  : { servicos: [{ modo: "postos", nome: "Limpeza", postos: [{ funcao: "Auxiliar de Limpeza", escala: "44h", horas_mensais: 220, efetivos: 1, salario_centavos: 200000 }] }], ...extra };
const criar = (db: any, m: M, extra: Record<string, unknown> = {}, empresa = EMP) => chamar(db, rotaLista.POST, { metodo: "POST", corpo: { modelo: m, empresa_visitada_id: empresa, aos_cuidados: "ZZTEST Ana", conteudo: conteudo(m, extra) } });
const proposta = (db: any, id: string) => db.tabelas.propostas.find((p: any) => p.id === id);
const editar = (db: any, id: string, m: M, extra: Record<string, unknown>) => chamar(db, rotaId.PATCH, { metodo: "PATCH", id, corpo: { updated_at: proposta(db, id).updated_at, conteudo: conteudo(m, extra) } });
const enviar = (db: any, id: string) => chamar(db, rotaSit.POST, { metodo: "POST", id, corpo: { para: "enviada" } });
const pdf = (db: any, id: string, rev?: number) => chamar(db, rotaPdf.GET, { id, url: `http://x/api${rev === undefined ? "" : `?rev=${rev}`}` });
const snapDa = (db: any, id: string, rev: number) => db.tabelas.proposta_revisoes.find((r: any) => r.proposta_id === id && r.revisao === rev).conteudo;

// Itens de texto da 1ª página, com posição e altura (tamanho da letra).
async function cabecalho(bytes: Uint8Array) {
  const { items } = await extractTextItems(await getDocumentProxy(new Uint8Array(bytes)));
  const pagina = items[0].filter((i) => i.str.trim() !== "");
  const todos = items.flat().map((i) => i.str).join(" ");
  const de = (rotulo: string) => pagina.find((i) => i.str.trim() === rotulo);
  return { pagina, todos, de };
}
const ys = (c: Awaited<ReturnType<typeof cabecalho>>, ...rotulos: string[]) => rotulos.map((r) => { const i = c.de(r); assert.ok(i, `rótulo ${r}`); return i!.y; });
const perto = (a: number, b: number, o: string) => assert.ok(Math.abs(a - b) < 0.05, `${o}: ${a} x ${b}`);
// Com o campo: logo abaixo do A/C, com o mesmo passo das outras linhas, e o Nº da proposta desce uma linha.
async function conferirCom(bytes: Uint8Array, nome = NOME) {
  const c = await cabecalho(bytes);
  assert.ok(c.todos.includes(nome), "nome digitado");
  const [ac, sup, num, data] = ys(c, "A/C:", ROTULO, "Nº da proposta:", "Data:");
  assert.ok(ac > sup && sup > num && num > data, `ordem: ${[ac, sup, num, data]}`);
  perto(ac - sup, num - data, "passo acima");
  perto(sup - num, num - data, "passo abaixo");
  const rotulo = c.de(ROTULO)!, outro = c.de("Nº da proposta:")!;
  perto(rotulo.x, outro.x, "mesma margem");
  perto(rotulo.height, outro.height, "mesmo tamanho");
  const valor = c.pagina.find((i) => i.str === nome)!;
  perto(valor.y, rotulo.y, "valor na linha do rótulo");
  assert.ok(valor.x >= rotulo.x + rotulo.width, "valor depois do rótulo, sem sobrepor");
}
// Sem o campo: nem o rótulo, nem buraco: do A/C ao Nº da proposta há UMA linha, igual à do Nº para a Data.
async function conferirSem(bytes: Uint8Array) {
  const c = await cabecalho(bytes);
  assert.ok(!c.todos.includes("Supervisão Técnica") && !c.todos.includes(NOME), "sem a linha");
  const [ac, num, data] = ys(c, "A/C:", "Nº da proposta:", "Data:");
  perto(ac - num, num - data, "sem espaço em branco");
}

const PDF_DE = { MOT: (s: any) => gerarPdfPropostaMot(snapshotMotSchema.parse(s)), TS: (s: any) => gerarPdfPropostaTs(snapshotTsSchema.parse(s)) } as const;
const SCHEMA = { MOT: conteudoMotSchema, TS: conteudoTsSchema } as const;

for (const m of ["MOT", "TS"] as const) {
  await caso(`${m}: sem o campo (ausente, vazio ou só espaços) cria, pré-visualiza, revisa e envia; o PDF sai sem a linha e sem buraco; o vendedor nunca preenche a linha sozinho`, async () => {
    for (const extra of [{}, { supervisao_tecnica: "" }, { supervisao_tecnica: "    " }, { supervisao_tecnica: null }]) {
      const db = novoDb();
      const previa = m === "MOT"
        ? await chamar(db, rotaPreviaMot.POST, { metodo: "POST", corpo: { salarios_centavos: [200000] } })
        : await chamar(db, rotaPreviaTs.POST, { metodo: "POST", corpo: { conteudo: conteudo(m, extra) } });
      assert.equal(previa.status, 200, JSON.stringify(previa.body));
      const r = await criar(db, m, extra);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      const id = r.body.data.id;
      await conferirSem((await pdf(db, id)).body);
      assert.equal((await editar(db, id, m, extra)).status, 200);
      assert.equal((await enviar(db, id)).status, 200);
      assert.ok(!snapDa(db, id, 0).supervisao_tecnica, "snapshot sem o campo");
      await conferirSem((await pdf(db, id, 0)).body);
    }
  });
  await caso(`${m}: preenchido aparece logo abaixo do A/C no rascunho e na revisão; fica no snapshot; mudar ou apagar vale só para a revisão nova e as anteriores não mudam`, async () => {
    const db = novoDb();
    const r = await criar(db, m);
    const id = r.body.data.id;
    assert.equal((await enviar(db, id)).status, 200); // Rev. 0 sem o campo (como as propostas anteriores)
    const rev0 = structuredClone(snapDa(db, id, 0));
    assert.equal((await editar(db, id, m, { supervisao_tecnica: `  ${NOME}  ` })).status, 200);
    assert.equal(snapDa(db, id, 1).supervisao_tecnica, NOME);
    await conferirCom((await pdf(db, id, 1)).body);
    const rev1 = structuredClone(snapDa(db, id, 1));
    assert.equal((await editar(db, id, m, { supervisao_tecnica: "" })).status, 200);
    assert.ok(!snapDa(db, id, 2).supervisao_tecnica);
    await conferirSem((await pdf(db, id, 2)).body);
    await conferirSem((await pdf(db, id, 0)).body);
    await conferirCom((await pdf(db, id, 1)).body);
    assert.deepEqual([snapDa(db, id, 0), snapDa(db, id, 1)], [rev0, rev1]);
    // rascunho preenchido, inclusive em empresa de teste (marca TESTE continua)
    const teste = await criar(db, m, { supervisao_tecnica: NOME }, EMP_TESTE);
    assert.equal(teste.status, 201, JSON.stringify(teste.body));
    const bytes = (await pdf(db, teste.body.data.id)).body;
    await conferirCom(bytes);
    assert.ok((await cabecalho(bytes)).pagina.some((i) => i.str === "TESTE"), "marca TESTE");
  });
  await caso(`${m}: revisão ANTIGA (snapshot sem a chave) continua válida e sai sem a linha`, async () => {
    const db = novoDb();
    const id = (await criar(db, m)).body.data.id;
    assert.equal((await enviar(db, id)).status, 200);
    const antigo = structuredClone(snapDa(db, id, 0));
    delete antigo.supervisao_tecnica;
    assert.ok(!("supervisao_tecnica" in antigo));
    await conferirSem(await PDF_DE[m](antigo));
  });
  await caso(`${m}: mesma validação (opcional, até ${MAX_SUPERVISAO_TECNICA}, uma linha, sem HTML, só o que o PDF imprime) no schema do servidor; nome longo quebra sem passar da margem; o modelo salvo guarda e aceita vazio`, async () => {
    const ok = (v: unknown) => SCHEMA[m].safeParse(conteudo(m, { supervisao_tecnica: v })).success;
    for (const v of [undefined, null, "", "   ", "a".repeat(120)]) assert.equal(ok(v), true, JSON.stringify(v));
    for (const v of ["a".repeat(121), "linha 1\nlinha 2", "<b>x</b>", "😀", 5]) assert.equal(ok(v), false, JSON.stringify(v));
    const db = novoDb();
    const recusada = await criar(db, m, { supervisao_tecnica: "linha 1\nlinha 2" });
    assert.equal(recusada.status, 400);
    assert.match(recusada.body.error, /supervisão técnica/i);
    assert.equal(db.tabelas.propostas.length, 0);
    const longo = await criar(db, m, { supervisao_tecnica: "ZZTEST Nome Muito Comprido ".repeat(5).slice(0, 120) });
    const c = await cabecalho((await pdf(db, longo.body.data.id)).body);
    for (const i of c.pagina) assert.ok(i.x + i.width <= 595.28 - 50 + 4, `fora da margem: ${i.str}`);
    const com = limparConteudoModelo(m, conteudo(m, { supervisao_tecnica: NOME }));
    assert.ok(com.ok && com.conteudo.supervisao_tecnica === NOME);
    for (const extra of [{}, { supervisao_tecnica: "" }]) {
      const sem = limparConteudoModelo(m, conteudo(m, extra));
      assert.ok(sem.ok && !sem.conteudo.supervisao_tecnica);
    }
  });
}

await caso("MOT anterior a 24/11 (snapshot com cargo do vendedor e sem o campo): continua SEM a linha; nada é deduzido do vendedor", async () => {
  const antigo = montarSnapshotMot({
    numero: "TESTE-MOT-0001/26", revisao: 0, templateVersao: 1, dataEmissao: "2026-11-21", validadeDias: 15, validadeAte: "2026-12-06", clienteNome: "ZZTEST Cliente", aosCuidados: "ZZTEST Ana",
    conteudo: { funcoes: [{ ...FUNCAO_MOT_PADRAO, salario_centavos: 100000 }], cargo_supervisao: "ZZTEST Coordenadora" }, vendedorNome: "ZZTEST Vendedor", vendedorCargo: "Especialista", vendedorTelefone: null,
    parametros: { vigente_desde: "2026-11-19", ...PARAMETROS_MOT_INICIAIS },
  });
  assert.equal("supervisao_tecnica" in antigo, false);
  const c = await cabecalho(await gerarPdfPropostaMot(antigo));
  assert.ok(!c.todos.includes("Supervisão Técnica") && !c.todos.includes("ZZTEST Coordenadora"));
});
await caso("R&S não muda: o conteúdo do R&S descarta o campo; as regras de tamanho são as mesmas na tela (MOT e TS)", () => {
  assert.equal("supervisao_tecnica" in conteudoRsSchema.parse({ supervisao_tecnica: NOME }), false);
  assert.equal(MAX_SUPERVISAO_TS, MAX_SUPERVISAO_TECNICA);
});
await caso("TELA: o campo 'Supervisão Técnica (opcional)' do MOT começa vazio, tem o limite do servidor e vai nulo quando vazio ou só com espaços; a proposta gravada reabre com o valor (TS e MOT)", async () => {
  assert.equal(camposMotPadrao().supervisao_tecnica, "");
  assert.equal(camposTsPadrao().supervisao_tecnica, "");
  for (const v of ["", "   "]) {
    assert.equal(conteudoMotDoForm({ ...camposMotPadrao(), supervisao_tecnica: v }).supervisao_tecnica, null);
    assert.equal(conteudoTsDoForm({ ...camposTsPadrao(), supervisao_tecnica: v }, { gestor: true }).supervisao_tecnica, null);
  }
  assert.equal(conteudoMotDoForm({ ...camposMotPadrao(), supervisao_tecnica: ` ${NOME} ` }).supervisao_tecnica, NOME);
  assert.equal(camposMotDeProposta({ aos_cuidados: null, validade_dias: 15, conteudo: { supervisao_tecnica: NOME } as any }).supervisao_tecnica, NOME);
  (globalThis as any).fetch = async () => new Response(JSON.stringify({ data: null }), { status: 200 });
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(React.createElement(CamposPropostaMot, { valor: camposMotPadrao(), onChange: () => {} })); });
  const campo = r.root.findAll((n) => n.type === "input" && n.props["data-campo"] === "supervisao_tecnica");
  assert.equal(campo.length, 1);
  assert.deepEqual([campo[0].props.value, campo[0].props.maxLength, campo[0].props.required], ["", MAX_SUPERVISAO_TECNICA, undefined]);
  assert.ok(r.root.findAll((n) => n.type === "label" && n.children.join("") === "Supervisão Técnica (opcional)").length === 1);
  await act(async () => { r.unmount(); });
});

console.log(`\n${total} casos OK${process.exitCode ? " (houve FALHAS)" : ""}`);
