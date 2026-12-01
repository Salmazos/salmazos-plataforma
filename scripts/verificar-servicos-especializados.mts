// Faturamento da "Serviços Especializados" dentro de Faturamento Unidades: quem acessa (página e API), isolamento nos dois sentidos,
// imposto próprio nos cards, validação do cliente, auditoria e as telas atuais sem a migration. Banco em memória (harness-mot): a RLS
// e os privilégios da migration NÃO são exercitados aqui, só o texto do SQL.
// Rodar: node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-servicos-especializados.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { congelarData, AGORA_ISO, novoDb, logar, importar, chamar, auditoria } from "./harness-mot/ambiente.mjs";
import { calcularCards, entradasDosCards, saidasDosCards, FILTROS_INICIAIS } from "../src/lib/faturamentoUnidadesFiltros.ts";

congelarData(AGORA_ISO); // 07/10/2026

const SE = "src/app/api/servicos-especializados";
const HT = "src/app/api/faturamento-hortolandia";
const rotas = async (base: string) => ({
  receber: await importar(`${base}/route.ts`),
  receberId: await importar(`${base}/[id]/route.ts`),
  pagar: await importar(`${base}/saidas/route.ts`),
  pagarId: await importar(`${base}/saidas/[id]/route.ts`),
  imposto: await importar(`${base}/imposto/route.ts`),
});
const R = await rotas(SE);
const H = await rotas(HT);
const Pagina = (await importar("src/app/painel/faturamento-hortolandia/page.tsx")).default;

let n = 0;
const ok = async (nome: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log(`OK ${nome}`); };

const id = (k: number) => `cccccccc-0000-4000-8000-${String(k).padStart(12, "0")}`;
const MM = id(1), SBC = id(2);
const CLI_MM = id(11), CLI_SBC = id(12), CLI_INATIVO = id(13);
const NOVAS = ["servicos_esp_contas_receber", "servicos_esp_contas_pagar", "servicos_esp_impostos_mensais"];
const ANTIGAS = ["contas_receber_hortolandia", "contas_pagar_hortolandia", "faturamento_hortolandia_impostos_mensais"];

function cenario() {
  const db = novoDb();
  logar(db, "dir");
  db.tabelas.unidades = [
    { id: MM, slug: "monte-mor-hortolandia", nome: "Monte Mor / Hortolândia" },
    { id: SBC, slug: "sbc", nome: "São Bernardo do Campo" },
  ];
  for (const p of db.tabelas.analistas_perfil) p.unidade_id = p.unidade_id === "U2" ? SBC : MM;
  db.tabelas.clientes = [
    { id: CLI_MM, nome: "Cliente MM", unidade_id: MM, ativo: true },
    { id: CLI_SBC, nome: "Cliente SBC", unidade_id: SBC, ativo: true },
    { id: CLI_INATIVO, nome: "Cliente Inativo", unidade_id: MM, ativo: false },
  ];
  for (const t of [...NOVAS, ...ANTIGAS]) db.tabelas[t] = [];
  db.tabelas.audit_logs = [];
  return db;
}
// "Liberado de uma só unidade": exceção individual abre o faturamento, mas sem acesso_todas_unidades.
const liberar = (db: any, perfil: string, liberado = true) =>
  db.tabelas.usuario_acesso_customizado.push({ id: `x-${perfil}`, analista_perfil_id: perfil, chave_aba: "faturamento_hortolandia", liberado });

const post = (rota: any, corpo: unknown) => chamar(rota.POST, { metodo: "POST", corpo });
const patch = (rota: any, rid: string, corpo: unknown) => chamar(rota.PATCH, { metodo: "PATCH", params: { id: rid }, corpo });
const apagar = (rota: any, rid: string) => chamar(rota.DELETE, { metodo: "DELETE", params: { id: rid } });
const entrada = (extra: Record<string, unknown> = {}) => ({ cliente_id: CLI_MM, valor: 1000, data_vencimento: "2026-10-20", data_emissao_nf: "2026-10-02", ...extra });
const saida = (extra: Record<string, unknown> = {}) => ({ data_pagamento: "2026-10-03", descricao: "Aluguel", valor: 100, responsavel: "Fulano", ...extra });

const todasAsChamadas = (rid: string): [string, () => Promise<any>][] => [
  ["GET entradas", () => chamar(R.receber.GET)],
  ["POST entrada", () => post(R.receber, entrada())],
  ["PATCH entrada", () => patch(R.receberId, rid, { status: "pago" })],
  ["DELETE entrada", () => apagar(R.receberId, rid)],
  ["GET saídas", () => chamar(R.pagar.GET)],
  ["POST saída", () => post(R.pagar, saida())],
  ["PATCH saída", () => patch(R.pagarId, rid, { valor: 1 })],
  ["DELETE saída", () => apagar(R.pagarId, rid)],
  ["GET imposto", () => chamar(R.imposto.GET, { url: "http://t/api?ano=2026&mes=10" })],
  ["PATCH imposto", () => chamar(R.imposto.PATCH, { metodo: "PATCH", corpo: { ano: 2026, mes: 10, percentual: 5 } })],
];

const pagina = async (sp: Record<string, string>) => (await Pagina({ searchParams: Promise.resolve(sp) })) as any;
const consultasNovas = (db: any) => db.consultas.filter((c: any) => NOVAS.includes(c.tabela));
const EXTRA = (props: any) => (props.opcoesExtras ?? []).map((o: any) => o.nome);

// ── Acesso ──
await ok("sem login: 401 em todas as rotas, sem tocar nas tabelas novas", async () => {
  const db = cenario();
  logar(db, null);
  for (const [nome, f] of todasAsChamadas(id(99))) assert.equal((await f()).status, 401, nome);
  assert.equal(consultasNovas(db).length, 0);
  await assert.rejects(pagina({ empresa: "servicos_especializados" }), /REDIRECT:\/login/);
});

await ok("sócio (acesso a todas as unidades): vê o botão e a empresa abre; sem unidade_id e com a API própria", async () => {
  cenario();
  const unidade = (await pagina({})).props;
  assert.deepEqual(EXTRA(unidade), ["Serviços Especializados"]);
  assert.equal(unidade.opcoesExtras[0].href, "/painel/faturamento-hortolandia?empresa=servicos_especializados");
  assert.equal(unidade.apiBase, "/api/faturamento-hortolandia");
  assert.equal(unidade.unidadeId, MM);
  const se = (await pagina({ empresa: "servicos_especializados" })).props;
  assert.equal(se.apiBase, "/api/servicos-especializados");
  assert.equal(se.unidadeId, null);
  assert.equal(se.usaUnidadeFaturamento, false);
  assert.equal(se.somenteLeitura, false);
  assert.equal(se.nomeUnidade, "Serviços Especializados");
  assert.deepEqual(se.rowsIniciais, []);
  assert.deepEqual(se.saidasIniciais, []);
  assert.equal(se.impostoInicial, null);
});

await ok("liberado de uma só unidade: continua vendo a própria unidade, sem botão; URL direta redireciona sem consultar; API 403", async () => {
  const db = cenario();
  liberar(db, "p-u-sup2");
  logar(db, "sup2");
  const unidade = (await pagina({})).props;
  assert.equal(unidade.unidadeId, SBC);
  assert.equal(unidade.somenteLeitura, true);
  assert.deepEqual(EXTRA(unidade), []);
  db.consultas.length = 0;
  await assert.rejects(pagina({ empresa: "servicos_especializados" }), /REDIRECT:\/painel\/faturamento-hortolandia$/);
  for (const [nome, f] of todasAsChamadas(id(99))) assert.equal((await f()).status, 403, nome);
  assert.equal(consultasNovas(db).length, 0);
});

await ok("sem acesso ao faturamento (analista), e sócio bloqueado por exceção: 403 na API e fora da página", async () => {
  for (const [quem, bloquear] of [["ana", false], ["dir", true]] as const) {
    const db = cenario();
    if (bloquear) liberar(db, "p-u-dir", false);
    logar(db, quem);
    for (const [nome, f] of todasAsChamadas(id(99))) assert.equal((await f()).status, 403, `${quem} ${nome}`);
    await assert.rejects(pagina({ empresa: "servicos_especializados" }), /REDIRECT:\/painel$/);
    assert.equal(consultasNovas(db).length, 0);
  }
});

// ── CRUD, validação e auditoria ──
await ok("entradas, saídas e imposto: criar, editar e excluir, com auditoria própria", async () => {
  const db = cenario();
  const a = await post(R.receber, entrada({ unidade_id: MM, unidade_faturamento: "hortolandia" }));
  assert.equal(a.status, 200, JSON.stringify(a.corpo));
  const linha = db.tabelas.servicos_esp_contas_receber[0];
  assert.equal(linha.criado_por, "u-dir");
  assert.ok(!("unidade_id" in linha) && !("unidade_faturamento" in linha), "campos de unidade são descartados");
  assert.equal((await patch(R.receberId, linha.id, { status: "pago", data_pagamento: "2026-10-07" })).status, 200);
  assert.equal(linha.status, "pago");
  assert.equal((await patch(R.receberId, linha.id, { imposto_percentual_manual: 2 })).status, 200);
  assert.equal(linha.imposto_percentual_manual, 2);
  assert.equal((await apagar(R.receberId, linha.id)).status, 200);

  const s = await post(R.pagar, saida({ unidade_id: MM }));
  assert.equal(s.status, 200, JSON.stringify(s.corpo));
  const sid = s.corpo.data.id;
  assert.equal((await patch(R.pagarId, sid, { valor: 150 })).status, 200);
  assert.equal((await apagar(R.pagarId, sid)).status, 200);

  for (const percentual of [6, 8]) {
    const r = await chamar(R.imposto.PATCH, { metodo: "PATCH", corpo: { ano: 2026, mes: 10, percentual } });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
  }
  assert.equal(db.tabelas.servicos_esp_impostos_mensais.length, 1, "um imposto por mês");
  assert.equal((await chamar(R.imposto.GET, { url: "http://t/api?ano=2026&mes=10" })).corpo.data.percentual, 8);

  const logs = auditoria(db);
  assert.deepEqual(logs.map((l: any) => l.acao), [
    "conta_receber_servicos_esp_criada", "conta_receber_servicos_esp_editada", "conta_receber_servicos_esp_editada",
    "conta_receber_servicos_esp_excluida", "conta_pagar_servicos_esp_criada", "conta_pagar_servicos_esp_editada",
    "conta_pagar_servicos_esp_excluida", "servicos_esp_imposto_definido", "servicos_esp_imposto_definido",
  ]);
  assert.ok(logs.every((l: any) => NOVAS.includes(l.entidade)));
  for (const t of ANTIGAS) assert.equal(db.tabelas[t].length, 0, t);
});

await ok("cliente: vale o das duas unidades; inexistente ou inativo é recusado; lançamento antigo de cliente inativado ainda pode ser baixado", async () => {
  const db = cenario();
  for (const cliente_id of [CLI_MM, CLI_SBC]) assert.equal((await post(R.receber, entrada({ cliente_id }))).status, 200);
  for (const cliente_id of [CLI_INATIVO, id(404)]) {
    const r = await post(R.receber, entrada({ cliente_id }));
    assert.equal(r.status, 400);
    assert.match(r.corpo.error, /inexistente|não encontrado|inativo/i);
  }
  const linha = db.tabelas.servicos_esp_contas_receber[0];
  assert.equal((await patch(R.receberId, linha.id, { cliente_id: CLI_INATIVO })).status, 400);
  db.tabelas.clientes.find((c: any) => c.id === linha.cliente_id).ativo = false;
  assert.equal((await patch(R.receberId, linha.id, { cliente_id: linha.cliente_id, status: "pago" })).status, 200);
});

await ok("validação zod: corpo inválido = 400 e nada gravado", async () => {
  const db = cenario();
  assert.equal((await post(R.receber, { valor: 10 })).status, 400);
  assert.equal((await post(R.receber, entrada({ status: "atrasado" }))).status, 400);
  assert.equal((await post(R.pagar, saida({ responsavel: " " }))).status, 400);
  assert.equal((await chamar(R.imposto.PATCH, { metodo: "PATCH", corpo: { ano: 2026, mes: 13, percentual: 5 } })).status, 400);
  assert.equal((await chamar(R.imposto.GET, { url: "http://t/api?ano=2026&mes=0" })).status, 400);
  for (const t of NOVAS) assert.equal(db.tabelas[t].length, 0, t);
});

// ── Isolamento e cards ──
async function povoar() {
  const db = cenario();
  const criar = async (rota: any, corpo: unknown) => {
    const r = await post(rota, corpo);
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    return r.corpo.data.id as string;
  };
  const impostoDe = async (rota: any, corpo: unknown) => assert.equal((await chamar(rota.PATCH, { metodo: "PATCH", corpo })).status, 200);
  const ids = {
    htEntrada: await criar(H.receber, entrada({ unidade_id: MM, unidade_faturamento: "hortolandia", valor: 5000 })),
    htSaida: await criar(H.pagar, saida({ unidade_id: MM, unidade_faturamento: "hortolandia", valor: 700 })),
    seEntrada: await criar(R.receber, entrada({ valor: 1000 })),
    seExcecao: await criar(R.receber, entrada({ cliente_id: CLI_SBC, valor: 500 })),
    seCancelada: await criar(R.receber, entrada({ valor: 9999, status: "cancelado" })),
    seSaida: await criar(R.pagar, saida({ valor: 100 })),
  };
  assert.equal((await patch(R.receberId, ids.seExcecao, { imposto_percentual_manual: 2 })).status, 200);
  await impostoDe(H.imposto, { unidade_id: MM, ano: 2026, mes: 10, percentual: 10 });
  await impostoDe(R.imposto, { ano: 2026, mes: 10, percentual: 6 });
  return { db, ids };
}
const cards = (p: any) =>
  calcularCards(
    entradasDosCards(p.rowsIniciais, FILTROS_INICIAIS, "2026-10"),
    saidasDosCards(p.saidasIniciais, FILTROS_INICIAIS, "2026-10"),
    p.impostosPorMesInicial
  );

await ok("isolamento: nada da empresa nova aparece nem soma nas unidades, e vice-versa", async () => {
  const { ids } = await povoar();
  const ht = (await pagina({ unidade: MM })).props;
  const sbc = (await pagina({ unidade: SBC })).props;
  const se = (await pagina({ empresa: "servicos_especializados" })).props;
  assert.deepEqual(ht.rowsIniciais.map((r: any) => r.id), [ids.htEntrada]);
  assert.deepEqual(ht.saidasIniciais.map((r: any) => r.id), [ids.htSaida]);
  assert.deepEqual(sbc.rowsIniciais, []);
  assert.deepEqual(sbc.saidasIniciais, []);
  assert.deepEqual(se.rowsIniciais.map((r: any) => r.id).sort(), [ids.seEntrada, ids.seExcecao, ids.seCancelada].sort());
  assert.deepEqual(se.saidasIniciais.map((r: any) => r.id), [ids.seSaida]);
  assert.equal(cards(ht).totalEntrada, 5000);
  assert.equal(cards(ht).totalSaida, 700);
  assert.equal(cards(sbc).totalEntrada, 0);
  const apiHt = await chamar(H.receber.GET, { url: `http://t/api?unidade=${MM}` });
  assert.deepEqual(apiHt.corpo.data.map((r: any) => r.id), [ids.htEntrada]);
  const apiSe = await chamar(R.receber.GET);
  assert.ok(!apiSe.corpo.data.some((r: any) => r.id === ids.htEntrada));
  assert.equal(apiSe.corpo.data.find((r: any) => r.id === ids.seExcecao).clientes.nome, "Cliente SBC");
});

await ok("rotas por id não cruzam: id de uma empresa na rota da outra = 404 e nada muda", async () => {
  const { db, ids } = await povoar();
  const antes = JSON.stringify([...NOVAS, ...ANTIGAS].map((t) => db.tabelas[t]));
  for (const f of [
    () => patch(R.receberId, ids.htEntrada, { status: "pago" }), () => apagar(R.receberId, ids.htEntrada),
    () => patch(R.pagarId, ids.htSaida, { valor: 1 }), () => apagar(R.pagarId, ids.htSaida),
    () => patch(H.receberId, ids.seEntrada, { status: "pago" }), () => apagar(H.receberId, ids.seEntrada),
    () => patch(H.pagarId, ids.seSaida, { valor: 1 }), () => apagar(H.pagarId, ids.seSaida),
  ]) assert.equal((await f()).status, 404);
  assert.equal(JSON.stringify([...NOVAS, ...ANTIGAS].map((t) => db.tabelas[t])), antes);
});

await ok("cards com o imposto próprio: mês 6% (não os 10% da unidade), exceção de 2% e cancelado fora", async () => {
  await povoar();
  const se = (await pagina({ empresa: "servicos_especializados" })).props;
  assert.equal(se.impostoInicial, 6);
  assert.deepEqual(se.impostosPorMesInicial, { "2026-10": 6 });
  const c = cards(se);
  assert.equal(c.totalEntrada, 1500);
  assert.equal(c.totalSaida, 100);
  assert.equal(c.liquido.valor, 940 + 490);
  assert.equal(c.liquido.parcial, false);
  assert.equal(c.saldoLiquido, 1430 - 100);
  const ht = (await pagina({ unidade: MM })).props;
  assert.equal(ht.impostoInicial, 10);
  assert.equal(cards(ht).liquido.valor, 4500);
});

await ok("deep-link ?abrir= segue achando a unidade do lançamento", async () => {
  const { db } = await povoar();
  db.tabelas.contas_receber_hortolandia.push({ ...db.tabelas.contas_receber_hortolandia[0], id: id(500), unidade_id: SBC });
  assert.equal((await pagina({ abrir: id(500) })).props.unidadeId, SBC);
});

// ── Sem a migration ──
await ok("tabelas novas ausentes: unidades funcionam sem consultá-las; a empresa nova mostra erro, não uma tela vazia", async () => {
  const db = cenario();
  for (const t of NOVAS) db.falhas[`${t}.select`] = `relation "public.${t}" does not exist`;
  const unidade = (await pagina({})).props;
  assert.equal(unidade.unidadeId, MM);
  assert.equal(consultasNovas(db).length, 0);
  const erro = console.error;
  console.error = () => {};
  try {
    const el = await pagina({ empresa: "servicos_especializados" });
    assert.equal(el.type, "div");
    assert.equal(el.props.rowsIniciais, undefined);
    assert.match(JSON.stringify(el.props.children), /Não foi possível carregar/);
    assert.equal((await chamar(R.receber.GET)).status, 500);
  } finally {
    console.error = erro;
  }
});

// ── Migration (só o texto: quem aplica é o revisor) ──
await ok("migration: aditiva, idempotente, RLS sem policy, sem anon/authenticated e sem colunas de unidade", () => {
  const sql = readFileSync(new URL("../supabase/migration_servicos_especializados_faturamento.sql", import.meta.url), "utf8");
  const codigo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").toLowerCase();
  assert.match(sql, /APLICADA em 01\/12\/2026/);
  for (const t of NOVAS) {
    assert.ok(codigo.includes(`create table if not exists public.${t}`), t);
    assert.ok(codigo.includes(`alter table public.${t} enable row level security`), t);
  }
  assert.ok(!/create policy|unidade_|_hortolandia|\bdrop\b|\btruncate\b|insert into|\bupdate public/.test(codigo));
  assert.match(codigo, /revoke all on [\s\S]*?from public, anon, authenticated;/);
  assert.match(codigo, /grant select, insert, update, delete[\s\S]*?to service_role;/);
  assert.match(codigo, /unique \(ano, mes\)/);
  assert.match(codigo, /ultimo_lembrete_atraso_em/);
});

console.log(`\n${n} casos OK`);
