// Faturamento da "Serviços Especializados" (inclui o controle por serviço/orçamento e o lucro de cada serviço) dentro de Faturamento Unidades: quem acessa (página e API), isolamento nos dois sentidos,
// imposto próprio nos cards, validação do cliente, auditoria e as telas atuais sem a migration. Banco em memória (harness-mot): a RLS
// e os privilégios da migration NÃO são exercitados aqui, só o texto do SQL.
// Rodar: node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-servicos-especializados.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { congelarData, AGORA_ISO, novoDb, logar, importar, chamar, auditoria } from "./harness-mot/ambiente.mjs";
import { calcularCards, entradasDosCards, saidasDosCards, filtrarEntradas, filtrarSaidas, FILTROS_INICIAIS } from "../src/lib/faturamentoUnidadesFiltros.ts";
import { calcularLucroPorServico, destaqueDoServico } from "../src/lib/servicosEspecializadosLucro.ts";

congelarData(AGORA_ISO); // 07/10/2026

const SE = "src/app/api/servicos-especializados";
const HT = "src/app/api/faturamento-hortolandia";
const rotas = async (base: string) => ({
  receber: await importar(`${base}/route.ts`),
  servicos: base === SE ? await importar(`${base}/servicos/route.ts`) : null,
  servicosId: base === SE ? await importar(`${base}/servicos/[id]/route.ts`) : null,
  tipos: base === SE ? await importar(`${base}/tipos/route.ts`) : null,
  tiposId: base === SE ? await importar(`${base}/tipos/[id]/route.ts`) : null,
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
const NOVAS_SERV = ["servicos_esp_tipos", "servicos_esp_servicos"];
const TIPO_ELE = id(21), TIPO_ROC = id(22);
const SERV_MM = id(31), SERV_SBC = id(32);
const SERV_DO = (cliente: unknown) => (cliente === CLI_SBC ? SERV_SBC : SERV_MM);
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
  db.tabelas.servicos_esp_tipos = [
    { id: TIPO_ELE, nome: "Elétrica", ativo: true },
    { id: TIPO_ROC, nome: "Roçagem", ativo: true },
  ];
  db.tabelas.servicos_esp_servicos = [
    { id: SERV_MM, nome: "Orçamento elétrico", tipo_id: TIPO_ELE, cliente_id: CLI_MM, valor_orcado: 600, situacao: "em_andamento", observacoes: null },
    { id: SERV_SBC, nome: "Roçagem do terreno", tipo_id: TIPO_ROC, cliente_id: CLI_SBC, valor_orcado: 900, situacao: "em_andamento", observacoes: null },
  ];
  db.tabelas.audit_logs = [];
  return db;
}
// "Liberado de uma só unidade": exceção individual abre o faturamento, mas sem acesso_todas_unidades.
const liberar = (db: any, perfil: string, liberado = true) =>
  db.tabelas.usuario_acesso_customizado.push({ id: `x-${perfil}`, analista_perfil_id: perfil, chave_aba: "faturamento_hortolandia", liberado });

const post = (rota: any, corpo: unknown) => chamar(rota.POST, { metodo: "POST", corpo });
const patch = (rota: any, rid: string, corpo: unknown) => chamar(rota.PATCH, { metodo: "PATCH", params: { id: rid }, corpo });
const apagar = (rota: any, rid: string) => chamar(rota.DELETE, { metodo: "DELETE", params: { id: rid } });
// Lançamento novo sempre vai com o serviço (obrigatório); sem dizer qual, entra no do cliente (MM ou SBC).
const entrada = (extra: Record<string, unknown> = {}) => {
  const e: Record<string, unknown> = { cliente_id: CLI_MM, valor: 1000, data_vencimento: "2026-10-20", data_emissao_nf: "2026-10-02", ...extra };
  return { servico_id: SERV_DO(e.cliente_id), ...e };
};
const saida = (extra: Record<string, unknown> = {}) => ({ servico_id: SERV_MM, data_pagamento: "2026-10-03", descricao: "Aluguel", valor: 100, responsavel: "Fulano", ...extra });

const novoServico = (extra: Record<string, unknown> = {}) => ({ nome: "Novo serviço", tipo_id: TIPO_ELE, cliente_id: CLI_MM, valor_orcado: 500, ...extra });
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
  ["GET serviços", () => chamar(R.servicos.GET)],
  ["POST serviço", () => post(R.servicos, novoServico())],
  ["PATCH serviço", () => patch(R.servicosId, rid, { situacao: "concluido" })],
  ["DELETE serviço", () => apagar(R.servicosId, rid)],
  ["GET tipos", () => chamar(R.tipos.GET)],
  ["POST tipo", () => post(R.tipos, { nome: "Hidráulica" })],
  ["PATCH tipo", () => patch(R.tiposId, rid, { ativo: false })],
  ["DELETE tipo", () => apagar(R.tiposId, rid)],
];

const pagina = async (sp: Record<string, string>) => (await Pagina({ searchParams: Promise.resolve(sp) })) as any;
const consultasNovas = (db: any) => db.consultas.filter((c: any) => [...NOVAS, ...NOVAS_SERV].includes(c.tabela));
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

// ════════════════════════════════════════════════════════════════════════════════════════════
// Serviço/orçamento: obrigatoriedade, lançamentos antigos, tipos, lucro por serviço
// ════════════════════════════════════════════════════════════════════════════════════════════
const perto = (a: number | null, b: number, msg = "") => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${msg} ${a} != ${b}`);
const naoMudou = (db: any) => JSON.stringify([...NOVAS, ...NOVAS_SERV].map((t) => db.tabelas[t]));

await ok("serviço é obrigatório em entrada e saída NOVAS (e tem que existir, não estar cancelado e ser do cliente da entrada)", async () => {
  const db = cenario();
  const { servico_id: _a, ...entradaSemServico } = entrada();
  const { servico_id: _b, ...saidaSemServico } = saida();
  assert.equal((await post(R.receber, entradaSemServico)).status, 400);
  assert.equal((await post(R.pagar, saidaSemServico)).status, 400);
  assert.equal((await post(R.receber, entrada({ servico_id: "nao-e-uuid" }))).status, 400);
  assert.equal((await post(R.receber, entrada({ servico_id: id(404) }))).status, 400);
  assert.equal((await post(R.pagar, saida({ servico_id: id(404) }))).status, 400);
  const mismatch = await post(R.receber, entrada({ cliente_id: CLI_SBC, servico_id: SERV_MM }));
  assert.equal(mismatch.status, 400);
  assert.match(mismatch.corpo.error, /cliente do servi/i);
  db.tabelas.servicos_esp_servicos.find((s: any) => s.id === SERV_MM).situacao = "cancelado";
  assert.equal((await post(R.receber, entrada())).status, 400);
  assert.equal((await post(R.pagar, saida())).status, 400);
  assert.equal(db.tabelas.servicos_esp_contas_receber.length + db.tabelas.servicos_esp_contas_pagar.length, 0, "nada gravado");
  db.tabelas.servicos_esp_servicos.find((s: any) => s.id === SERV_MM).situacao = "em_andamento";
  assert.equal((await post(R.receber, entrada())).status, 200);
  assert.equal((await post(R.pagar, saida())).status, 200);
  assert.equal(db.tabelas.servicos_esp_contas_receber[0].servico_id, SERV_MM);
  assert.equal(db.tabelas.servicos_esp_contas_pagar[0].servico_id, SERV_MM);
});

await ok("lançamento antigo sem serviço só salva depois de escolher o serviço (inclusive baixar a entrada); a exclusão não exige", async () => {
  const db = cenario();
  const antigaSaida = { id: id(700), data_pagamento: "2026-10-03", descricao: "Material", valor: 100, responsavel: "Fulano", servico_id: null };
  const antigaEntrada = { id: id(701), cliente_id: CLI_MM, valor: 1000, data_vencimento: "2026-10-20", data_emissao_nf: "2026-10-02", status: "pendente", servico_id: null };
  db.tabelas.servicos_esp_contas_pagar.push(antigaSaida);
  db.tabelas.servicos_esp_contas_receber.push(antigaEntrada, { ...antigaEntrada, id: id(702) });
  const antes = naoMudou(db);

  const semEscolher = await patch(R.pagarId, id(700), { valor: 1 });
  assert.equal(semEscolher.status, 400);
  assert.match(semEscolher.corpo.error, /Escolha o servi/i);
  assert.equal((await patch(R.receberId, id(701), { status: "pago", data_pagamento: "2026-10-07" })).status, 400, "baixar também é edição");
  assert.equal((await patch(R.receberId, id(701), { imposto_percentual_manual: 2 })).status, 400);
  assert.equal((await patch(R.pagarId, id(700), { servico_id: null })).status, 400, "não dá para tirar o serviço");
  assert.equal((await patch(R.receberId, id(701), { servico_id: SERV_SBC, status: "pago" })).status, 400, "serviço de outro cliente");
  assert.equal((await patch(R.pagarId, id(700), { servico_id: id(404) })).status, 400);
  assert.equal(naoMudou(db), antes, "nenhuma tentativa recusada gravou algo");

  assert.equal((await patch(R.receberId, id(701), { servico_id: SERV_MM, status: "pago", data_pagamento: "2026-10-07" })).status, 200);
  assert.equal(db.tabelas.servicos_esp_contas_receber[0].servico_id, SERV_MM);
  assert.equal(db.tabelas.servicos_esp_contas_receber[0].status, "pago");
  assert.equal((await patch(R.receberId, id(701), { valor: 900 })).status, 200, "depois de ligado, edita sem reenviar o serviço");
  assert.equal((await patch(R.pagarId, id(700), { servico_id: SERV_MM, valor: 90 })).status, 200);
  assert.equal((await patch(R.pagarId, id(700), { valor: 80 })).status, 200);
  assert.equal((await apagar(R.receberId, id(702))).status, 200, "excluir um lançamento antigo continua possível");
});

await ok("caso do Ölver: orçamento 600, custos 115,70, imposto 6% -> bruto 484,30, imposto 36 e lucro 448,30; total fecha com os cards", async () => {
  const db = cenario();
  assert.equal((await chamar(R.imposto.PATCH, { metodo: "PATCH", corpo: { ano: 2026, mes: 10, percentual: 6 } })).status, 200);
  const e = await post(R.receber, entrada({ valor: 600 }));
  assert.equal(e.status, 200, JSON.stringify(e.corpo));
  assert.equal((await patch(R.receberId, e.corpo.data.id, { status: "pago", data_pagamento: "2026-10-21" })).status, 200);
  for (const [valor, descricao] of [[100, "Fios"], [15.7, "Disjuntor"]] as const) {
    assert.equal((await post(R.pagar, saida({ valor, descricao }))).status, 200);
  }
  const se = (await pagina({ empresa: "servicos_especializados" })).props;
  const r = calcularLucroPorServico(se.servicosIniciais, se.rowsIniciais, se.saidasIniciais, se.impostosPorMesInicial);
  const l = r.linhas[se.servicosIniciais.findIndex((s: any) => s.id === SERV_MM)];
  perto(l.entradas, 600); perto(l.recebido, 600); perto(l.aReceber, 0);
  perto(l.custos, 115.7); perto(l.imposto, 36); perto(l.lucroBruto, 484.3); perto(l.lucro, 448.3);
  assert.equal(l.entradasSemImposto, 0);
  const c = cards(se);
  perto(r.total.entradas, c.totalEntrada); perto(r.total.custos, c.totalSaida);
  perto(r.total.lucro, c.saldoLiquido, "lucro total = Saldo Líquido dos cards");
  assert.equal(db.tabelas.servicos_esp_servicos.length, 2);
});

await ok("sem período: cada serviço acumula todos os meses; com período: só o recorte, e a linha 'Sem serviço' e o TOTAL fecham com os cards", async () => {
  const db = cenario();
  const imp = async (mes: number, percentual: number) => assert.equal((await chamar(R.imposto.PATCH, { metodo: "PATCH", corpo: { ano: 2026, mes, percentual } })).status, 200);
  await imp(10, 6); await imp(11, 5);
  const criar = async (rota: any, corpo: unknown) => { const r = await post(rota, corpo); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo.data.id as string; };
  // Serviço MM: orçamento e custo em outubro, mais um custo em novembro e um recebimento que só vence em dezembro (emitido em novembro).
  const pagoOut = await criar(R.receber, entrada({ valor: 600 }));
  await patch(R.receberId, pagoOut, { status: "pago", data_pagamento: "2026-10-21" });
  await criar(R.receber, entrada({ valor: 300, data_vencimento: "2026-12-10", data_emissao_nf: "2026-11-20" }));
  await criar(R.pagar, saida({ valor: 115.7, data_pagamento: "2026-10-05" }));
  await criar(R.pagar, saida({ valor: 50, data_pagamento: "2026-11-15" }));
  // Serviço SBC: exceção de 2% no lançamento + uma entrada cancelada (não é faturamento).
  const exc = await criar(R.receber, entrada({ cliente_id: CLI_SBC, valor: 900, data_vencimento: "2026-10-25", data_emissao_nf: "2026-10-10" }));
  await patch(R.receberId, exc, { imposto_percentual_manual: 2 });
  await criar(R.receber, entrada({ cliente_id: CLI_SBC, valor: 9999, status: "cancelado" }));
  // Lançamentos antigos (sem serviço), gravados direto como já estão no banco.
  db.tabelas.servicos_esp_contas_pagar.push({ id: id(710), data_pagamento: "2026-10-08", descricao: "Antiga", valor: 70, responsavel: "X", servico_id: null });
  db.tabelas.servicos_esp_contas_receber.push({ id: id(711), cliente_id: CLI_MM, valor: 200, data_vencimento: "2026-10-15", data_emissao_nf: "2026-10-01", status: "pendente", servico_id: null });

  const se = (await pagina({ empresa: "servicos_especializados" })).props;
  const idx = (sid: string) => se.servicosIniciais.findIndex((s: any) => s.id === sid);

  // Acumulado (sem período): tudo do serviço, de qualquer mês, numa linha só.
  const ac = calcularLucroPorServico(se.servicosIniciais, se.rowsIniciais, se.saidasIniciais, se.impostosPorMesInicial);
  const mm = ac.linhas[idx(SERV_MM)];
  perto(mm.recebido, 600); perto(mm.aReceber, 300); perto(mm.entradas, 900);
  perto(mm.custos, 165.7); perto(mm.imposto, 36 + 15); perto(mm.lucroBruto, 734.3); perto(mm.lucro, 683.3);
  const sbc = ac.linhas[idx(SERV_SBC)];
  perto(sbc.entradas, 900, "cancelada fora"); perto(sbc.imposto, 18, "exceção de 2% vence o mês"); perto(sbc.lucro, 882);
  perto(ac.semServico.entradas, 200); perto(ac.semServico.custos, 70); perto(ac.semServico.lucro, 200 - 12 - 70);
  perto(ac.total.entradas, 900 + 900 + 200);

  // Com período (mês de outubro, mesma regra dos cards: entrada por vencimento, saída por data de pagamento).
  const periodo = { tipo: "mes" as const, chave: "2026-10" };
  const entradasP = filtrarEntradas(se.rowsIniciais, { busca: "", clienteId: "todos", periodo, base: "vencimento" }).filter((r: any) => r.status !== "cancelado");
  const saidasP = filtrarSaidas(se.saidasIniciais, { busca: "", responsavel: "todos", periodo });
  const pr = calcularLucroPorServico(se.servicosIniciais, entradasP, saidasP, se.impostosPorMesInicial);
  const mmP = pr.linhas[idx(SERV_MM)];
  perto(mmP.entradas, 600); perto(mmP.custos, 115.7); perto(mmP.lucro, 600 - 36 - 115.7);
  perto(pr.semServico.lucro, 200 - 12 - 70);
  const c = cards(se); // cards de outubro de 2026 (mês corrente congelado), sem filtro nenhum
  perto(pr.total.entradas, c.totalEntrada, "TOTAL entradas = card"); perto(pr.total.custos, c.totalSaida, "TOTAL custos = card");
  perto(pr.total.lucro, c.saldoLiquido, "TOTAL lucro = Saldo Líquido");
  perto(pr.total.lucro, 564 + 882 + 188 - 185.7);
  assert.equal(c.liquido.parcial, false);
  // O total é a soma das linhas (nenhum lançamento some nem aparece duas vezes).
  perto(pr.total.lucro, pr.linhas.reduce((s: number, x: any) => s + (x.lucro ?? 0), pr.semServico.lucro ?? 0));
});

await ok("lucro: imposto desconhecido não é assumido (lucro nulo, bruto calculado); serviço de fora da lista cai em 'Sem serviço'; cancelada não conta", () => {
  const serv = [{ id: "a", situacao: "em_andamento" as const }];
  const e = (extra: object) => ({ servicoId: "a", valor: 1000, status: "pendente" as const, impostoPercentualManual: null, dataEmissaoNf: "2026-10-02", ...extra });
  const r = calcularLucroPorServico(serv, [e({}), e({ dataEmissaoNf: null }), e({ servicoId: "fantasma", valor: 40 }), e({ status: "cancelado", valor: 5000 })], [{ servicoId: "a", valor: 100 }], { "2026-10": 10 });
  perto(r.linhas[0].entradas, 2000); perto(r.linhas[0].lucroBruto, 1900);
  assert.equal(r.linhas[0].entradasSemImposto, 1);
  assert.equal(r.linhas[0].lucro, null);
  assert.equal(r.total.lucro, null);
  perto(r.semServico.entradas, 40); perto(r.semServico.imposto, 4);
  assert.equal(calcularLucroPorServico([], [], [], {}).total.lucro, 0);
});

await ok("destaque: concluído com valor a receber ou sem nenhuma entrada; os demais não", () => {
  const linha = (extra: object) => ({ ...calcularLucroPorServico([], [], [], {}).total, ...extra });
  assert.equal(destaqueDoServico("concluido", linha({ qtdEntradas: 1, aReceber: 50 })), "a_receber");
  assert.equal(destaqueDoServico("concluido", linha({ qtdEntradas: 0 })), "sem_entrada");
  assert.equal(destaqueDoServico("concluido", linha({ qtdEntradas: 2, aReceber: 0, recebido: 100 })), null);
  assert.equal(destaqueDoServico("em_andamento", linha({ qtdEntradas: 0 })), null);
  assert.equal(destaqueDoServico("cancelado", linha({ qtdEntradas: 1, aReceber: 50 })), null);
});

await ok("tipos: nome único sem diferenciar maiúscula; inativar; tipo em uso não apaga; sem uso apaga; serviço novo só com tipo ativo", async () => {
  const db = cenario();
  assert.equal((await post(R.tipos, { nome: "elétrica" })).status, 409);
  assert.equal((await post(R.tipos, { nome: "  ROÇAGEM " })).status, 409);
  assert.equal((await post(R.tipos, { nome: "  " })).status, 400);
  const h = await post(R.tipos, { nome: "Hidráulica" });
  assert.equal(h.status, 200, JSON.stringify(h.corpo));
  const hid = h.corpo.data.id;
  assert.equal(h.corpo.data.ativo, true);
  assert.equal((await patch(R.tiposId, hid, { nome: "roçagem" })).status, 409);
  assert.equal((await patch(R.tiposId, hid, { nome: "Hidráulica e gás" })).status, 200);
  assert.equal((await patch(R.tiposId, hid, { nome: "HIDRÁULICA E GÁS" })).status, 200, "renomear só a caixa do próprio tipo");
  assert.equal((await patch(R.tiposId, id(404), { ativo: false })).status, 404);

  const emUso = await apagar(R.tiposId, TIPO_ELE);
  assert.equal(emUso.status, 409);
  assert.match(emUso.corpo.error, /em uso/i);
  assert.ok(db.tabelas.servicos_esp_tipos.some((t: any) => t.id === TIPO_ELE), "tipo em uso continua lá");
  assert.equal((await patch(R.tiposId, TIPO_ELE, { ativo: false })).status, 200, "em uso pode ser inativado");
  assert.equal((await post(R.servicos, novoServico({ tipo_id: TIPO_ELE }))).status, 400, "tipo inativo não vale para serviço novo");
  assert.equal((await patch(R.servicosId, SERV_MM, { nome: "Orçamento elétrico (reforma)" })).status, 200, "serviço que já usa o tipo inativo continua editável");
  assert.equal((await patch(R.tiposId, TIPO_ELE, { ativo: true })).status, 200);
  assert.equal((await apagar(R.tiposId, hid)).status, 200, "sem uso, apaga");
  assert.ok(!db.tabelas.servicos_esp_tipos.some((t: any) => t.id === hid));
  const acoes = auditoria(db).map((l: any) => l.acao).filter((a: string) => a.startsWith("servicos_esp_tipo"));
  assert.deepEqual(acoes, ["servicos_esp_tipo_criado", "servicos_esp_tipo_editado", "servicos_esp_tipo_editado", "servicos_esp_tipo_editado", "servicos_esp_tipo_editado", "servicos_esp_tipo_excluido"]);
});

await ok("serviços: validação, cliente ativo, exclusão só sem lançamentos, cancelar com lançamentos, troca de cliente travada com entradas", async () => {
  const db = cenario();
  for (const ruim of [{ nome: "" }, { nome: "  " }, { tipo_id: undefined }, { tipo_id: "x" }, { cliente_id: undefined }, { valor_orcado: 0 }, { valor_orcado: -5 }, { valor_orcado: "abc" }, { situacao: "arquivado" }]) {
    assert.equal((await post(R.servicos, novoServico(ruim))).status, 400, JSON.stringify(ruim));
  }
  assert.equal((await post(R.servicos, novoServico({ cliente_id: CLI_INATIVO }))).status, 400);
  assert.equal((await post(R.servicos, novoServico({ tipo_id: id(404) }))).status, 400);
  const criado = await post(R.servicos, novoServico({ cliente_id: CLI_SBC, observacoes: "  obs  " }));
  assert.equal(criado.status, 200, JSON.stringify(criado.corpo));
  assert.equal(criado.corpo.data.situacao, "em_andamento");
  assert.equal(criado.corpo.data.observacoes, "obs");
  assert.equal(criado.corpo.data.criado_por, "u-dir");
  const novoId = criado.corpo.data.id;
  assert.equal((await chamar(R.servicos.GET)).corpo.data.find((s: any) => s.id === novoId).clientes.nome, "Cliente SBC");

  // Sem lançamento: exclui.
  assert.equal((await apagar(R.servicosId, novoId)).status, 200);
  assert.equal((await apagar(R.servicosId, novoId)).status, 404);

  // Com saída apenas: cliente troca (saída não tem cliente), mas não exclui.
  assert.equal((await post(R.pagar, saida({ servico_id: SERV_MM }))).status, 200);
  const trocou = await patch(R.servicosId, SERV_MM, { cliente_id: CLI_SBC });
  assert.equal(trocou.status, 200, JSON.stringify(trocou.corpo));
  assert.equal((await patch(R.servicosId, SERV_MM, { cliente_id: CLI_MM })).status, 200);
  const semExcluir = await apagar(R.servicosId, SERV_MM);
  assert.equal(semExcluir.status, 409);
  assert.match(semExcluir.corpo.error, /cancel/i);

  // Com entrada: o cliente trava (e o resto continua editável), nada de excluir; cancelar pode.
  const ent = await post(R.receber, entrada({ valor: 600 }));
  assert.equal(ent.status, 200);
  const bloqueada = await patch(R.servicosId, SERV_MM, { cliente_id: CLI_SBC });
  assert.equal(bloqueada.status, 409);
  assert.equal(db.tabelas.servicos_esp_servicos.find((s: any) => s.id === SERV_MM).cliente_id, CLI_MM);
  assert.equal((await patch(R.servicosId, SERV_MM, { cliente_id: CLI_MM, valor_orcado: 650 })).status, 200, "mesmo cliente não é troca");
  assert.equal((await apagar(R.servicosId, SERV_MM)).status, 409);
  assert.equal((await patch(R.servicosId, SERV_MM, { situacao: "cancelado" })).status, 200);
  assert.equal((await patch(R.servicosId, id(404), { situacao: "concluido" })).status, 404);

  // Serviço cancelado depois: não recebe lançamento novo, mas a entrada que já era dele ainda pode ser baixada.
  assert.equal((await post(R.receber, entrada())).status, 400);
  assert.equal((await patch(R.receberId, ent.corpo.data.id, { status: "pago", data_pagamento: "2026-10-21" })).status, 200);
  const acoes = auditoria(db).map((l: any) => l.acao).filter((a: string) => a.startsWith("servicos_esp_servico"));
  assert.ok(acoes.includes("servicos_esp_servico_criado") && acoes.includes("servicos_esp_servico_editado") && acoes.includes("servicos_esp_servico_excluido"));
});

await ok("página: a empresa recebe serviços e tipos; as unidades não recebem nada disso; sem as tabelas novas a tela atual segue de pé com um aviso", async () => {
  const db = cenario();
  const se = (await pagina({ empresa: "servicos_especializados" })).props;
  assert.deepEqual(se.servicosIniciais.map((s: any) => s.id).sort(), [SERV_MM, SERV_SBC].sort());
  assert.deepEqual(se.tiposIniciais.map((t: any) => t.nome).sort(), ["Elétrica", "Roçagem"]);
  assert.equal(se.servicosIniciais.find((s: any) => s.id === SERV_MM).clienteNome, "Cliente MM");
  assert.equal(se.servicosIniciais.find((s: any) => s.id === SERV_MM).valorOrcado, 600);
  assert.equal(se.servicosIndisponivel, false);
  const unidade = (await pagina({})).props;
  assert.equal(unidade.servicosIniciais, undefined);
  assert.equal(unidade.tiposIniciais, undefined);

  assert.equal((await post(R.receber, entrada())).status, 200);
  for (const t of NOVAS_SERV) db.falhas[`${t}.select`] = `relation "public.${t}" does not exist`;
  const erro = console.error;
  console.error = () => {};
  try {
    const sem = (await pagina({ empresa: "servicos_especializados" })).props;
    assert.equal(sem.servicosIndisponivel, true);
    assert.equal(sem.servicosIniciais, undefined);
    assert.equal(sem.rowsIniciais.length, 1, "entradas e saídas continuam aparecendo");
    assert.equal((await pagina({ unidade: MM })).props.unidadeId, MM);
  } finally {
    console.error = erro;
  }
});

await ok("migration dos serviços: APLICADA em 01/12/2026, só aditiva, servico_id nulo, 2 tipos iniciais, RLS sem policy e sem anon/authenticated", () => {
  const sql = readFileSync(new URL("../supabase/migration_servicos_especializados_servicos.sql", import.meta.url), "utf8");
  const codigo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").toLowerCase();
  assert.match(sql.split("\n").slice(0, 3).join("\n"), /APLICADA em 01\/12\/2026/);
  for (const t of NOVAS_SERV) {
    assert.ok(codigo.includes(`create table if not exists public.${t}`), t);
    assert.ok(codigo.includes(`alter table public.${t} enable row level security`), t);
  }
  assert.match(codigo, /add column if not exists servico_id uuid null references public\.servicos_esp_servicos\(id\)/);
  assert.equal((codigo.match(/add column if not exists servico_id/g) ?? []).length, 2);
  assert.ok(!/servico_id uuid not null/.test(codigo), "a coluna dos lançamentos é NULLABLE");
  assert.match(codigo, /valor_orcado\s+numeric not null check \(valor_orcado > 0\)/);
  assert.match(codigo, /check \(situacao in \('em_andamento', 'concluido', 'cancelado'\)\)/);
  assert.match(codigo, /create unique index if not exists servicos_esp_tipos_nome_unico on public\.servicos_esp_tipos \(lower\(btrim\(nome\)\)\)/);
  assert.match(codigo, /values \('elétrica'\), \('roçagem'\)\s+on conflict do nothing/);
  assert.ok(!/create policy|\bdrop\b|\btruncate\b|\bdelete from\b|\bupdate public|_hortolandia|unidade_/.test(codigo));
  assert.ok(!/alter table public\.servicos_esp_contas_(receber|pagar)\s+(alter|drop|rename)/.test(codigo), "não altera coluna existente");
  assert.match(codigo, /revoke all on [\s\S]*?from public, anon, authenticated;/);
  assert.match(codigo, /grant select, insert, update, delete[\s\S]*?to service_role;/);
});

console.log(`\n${n} casos OK`);
