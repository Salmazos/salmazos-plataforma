// Botão "Lançar em Faturamento Unidades" na tela Rescisões: pré-preenchimento (guia entra, pensão/farmácia não), gate (tela e API),
// aviso "já lançada" com "Abrir mesmo assim", gravação do rescisao_id e saída que não muda quando a rescisão é editada.
// Rotas, página e componentes reais contra o banco em memória do harness; nada toca produção.
// react-test-renderer NÃO é dependência do projeto: instalar só para rodar (npm i --no-save react-test-renderer).
// Rodar: HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-rescisao-lancar-faturamento.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { congelarData, novoDb, logar, importar, chamar, usuario, USUARIOS, auditoria, F_D1 } from "./harness-mot/ambiente.mjs";
import { lancamentoSaidaDaRescisao } from "../src/lib/rescisaoFaturamento";

const req = createRequire(import.meta.url);
const React = req("react");
const TestRenderer = req("react-test-renderer");
const { act } = TestRenderer;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

congelarData();
const R = {
  dados: await importar("src/app/api/rescisoes/[id]/lancamento-faturamento/route.ts"),
  saidas: await importar("src/app/api/faturamento-hortolandia/saidas/route.ts"),
  saida: await importar("src/app/api/faturamento-hortolandia/saidas/[id]/route.ts"),
  editar: await importar("src/app/api/rescisoes/[id]/route.ts"),
};
const Pagina = (await importar("src/app/painel/rescisoes/page.tsx")).default;
const Tela = (await importar("src/components/RescisoesPageClient.tsx")).default;
let n = 0;
const ok = async (nome: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log(`OK ${nome}`); };

const U1 = "11111111-0000-4000-8000-000000000001"; // Monte Mor/Hortolândia (usa unidade de faturamento)
const U2 = "22222222-0000-4000-8000-000000000002"; // SBC
const RES = "cccccccc-0000-4000-8000-000000000001";
const RES_SBC = "cccccccc-0000-4000-8000-000000000002";
const SEM_ABA = "u-dir-sem-aba"; // diretoria com a aba de faturamento bloqueada individualmente
const SO_VE = "u-sup-faturamento"; // supervisor com a aba liberada, mas sem todas as unidades
USUARIOS.semAba = usuario(SEM_ABA, "diretoria");
USUARIOS.soVe = usuario(SO_VE, "supervisor");

function montarDb() {
  const db = novoDb();
  db.tabelas.unidades = [{ id: U1, slug: "monte-mor-hortolandia", nome: "Monte Mor" }, { id: U2, slug: "sbc", nome: "SBC" }];
  for (const p of db.tabelas.analistas_perfil) p.unidade_id = p.unidade_id === "U1" ? U1 : U2;
  db.tabelas.analistas_perfil.push(
    { id: "p-semaba", user_id: SEM_ABA, unidade_id: U1, acesso_todas_unidades: true },
    { id: "p-sove", user_id: SO_VE, unidade_id: U1, acesso_todas_unidades: false },
  );
  db.tabelas.usuario_acesso_customizado = [
    { analista_perfil_id: "p-semaba", chave_aba: "faturamento_hortolandia", liberado: false },
    { analista_perfil_id: "p-sove", chave_aba: "faturamento_hortolandia", liberado: true },
  ];
  const base = db.tabelas.rescisoes[0];
  const linha = { ...base, funcionario_id: F_D1, empresa: "Cliente Um", valor_rescisao: 1500.1, valor_guia: 200.2, data_pagamento_rescisao: "2026-10-09",
    data_pagamento_guia: "2026-10-20", pensao: 300, farmacia: 50 };
  db.tabelas.rescisoes = [{ ...linha, id: RES, unidade_id: U1 }, { ...linha, id: RES_SBC, unidade_id: U2 }];
  db.tabelas.contas_pagar_hortolandia = [];
  return db;
}
const saidas = (db: any) => db.tabelas.contas_pagar_hortolandia;
const R_BASE = { empresa: "Cliente Um", valor_rescisao: 1500.1, data_pagamento_rescisao: "2026-10-09", valor_guia: 200.2 as number | null, funcionarios: { nome_completo: "Ana Teste" } };

// ── Pré-preenchimento
await ok("com guia: data da rescisão, valor rescisão+guia e descrição 'Rescisão + Guia'", () => {
  assert.deepEqual(lancamentoSaidaDaRescisao(R_BASE), { data_pagamento: "2026-10-09", descricao: "Rescisão + Guia Ana Teste (Cliente Um)", valor: 1700.3 });
});
await ok("sem guia (vazia ou 0): só a rescisão", () => {
  for (const guia of [null, 0]) {
    assert.deepEqual(lancamentoSaidaDaRescisao({ ...R_BASE, valor_guia: guia }), { data_pagamento: "2026-10-09", descricao: "Rescisão Ana Teste (Cliente Um)", valor: 1500.1 });
  }
});
await ok("pensão e farmácia ficam fora do valor", () => {
  assert.equal(lancamentoSaidaDaRescisao({ ...R_BASE, pensao: 999, farmacia: 999 } as any).valor, 1700.3);
});

// ── Gate
await ok("página: botão só para quem tem a aba de faturamento E vê todas as unidades", async () => {
  const db = montarDb();
  for (const [quem, esperado] of [["dir", true], ["semAba", false], ["soVe", false], ["sup1", false]] as const) {
    logar(db, quem);
    assert.equal((await Pagina()).props.podeLancarFaturamento, esperado, quem);
  }
});
const consultar = (id: string) => chamar(R.dados.GET, { params: { id } });
const corpoSaida = (extra: Record<string, unknown> = {}) => ({
  data_pagamento: "2026-10-09", descricao: "Rescisão X", valor: 10, responsavel: "Ölver", unidade_faturamento: "hortolandia", unidade_id: U1, ...extra,
});
const lancar = (corpo: unknown) => chamar(R.saidas.POST, { metodo: "POST", corpo });

await ok("API recusa sem login, sem a aba, sem todas as unidades e sem papel", async () => {
  const db = montarDb();
  logar(db, null);
  assert.equal((await consultar(RES)).status, 401);
  for (const quem of ["semAba", "soVe", "sup1", "ana"]) {
    logar(db, quem);
    assert.equal((await consultar(RES)).status, 403, `GET ${quem}`);
    assert.equal((await lancar(corpoSaida({ rescisao_id: RES }))).status, 403, `POST ${quem}`);
  }
  assert.equal(saidas(db).length, 0);
});
await ok("API devolve a unidade da RESCISÃO (não a do usuário) e se usa unidade de faturamento", async () => {
  const db = montarDb(); logar(db, "dir");
  assert.deepEqual((await consultar(RES)).corpo.data, { unidade_id: U1, usa_unidade_faturamento: true, ja_lancada: false });
  assert.deepEqual((await consultar(RES_SBC)).corpo.data, { unidade_id: U2, usa_unidade_faturamento: false, ja_lancada: false });
  assert.equal((await consultar("cccccccc-0000-4000-8000-0000000000ff")).status, 404);
});
await ok("falha na conferência de duplicidade vira erro, nunca 'ainda não lançada'", async () => {
  const db = montarDb(); logar(db, "dir");
  db.falhas["contas_pagar_hortolandia.select"] = "column does not exist";
  assert.equal((await consultar(RES)).status, 500);
});

// ── Gravação e duplicidade
await ok("lançamento grava rescisao_id (e audita); passa a constar como já lançada", async () => {
  const db = montarDb(); logar(db, "dir");
  assert.equal((await lancar(corpoSaida({ rescisao_id: RES }))).status, 200);
  assert.equal(saidas(db)[0].rescisao_id, RES);
  assert.equal(saidas(db)[0].unidade_id, U1);
  assert.equal(auditoria(db).find((a: any) => a.acao === "conta_pagar_hortolandia_criada").detalhes.rescisao_id, RES);
  assert.equal((await consultar(RES)).corpo.data.ja_lancada, true);
  assert.equal((await consultar(RES_SBC)).corpo.data.ja_lancada, false);
});
await ok("saída digitada à mão continua sem a coluna; rescisão de outra unidade ou inexistente é recusada", async () => {
  const db = montarDb(); logar(db, "dir");
  assert.equal((await lancar(corpoSaida())).status, 200);
  assert.equal("rescisao_id" in saidas(db)[0], false);
  assert.equal((await lancar(corpoSaida({ rescisao_id: RES_SBC }))).status, 400);
  assert.equal((await lancar(corpoSaida({ rescisao_id: "cccccccc-0000-4000-8000-0000000000ff" }))).status, 400);
  assert.equal((await lancar(corpoSaida({ rescisao_id: "abc" }))).status, 400);
  assert.equal(saidas(db).length, 1);
});
await ok("editar a saída não troca o vínculo; editar a rescisão não altera a saída", async () => {
  const db = montarDb(); logar(db, "dir");
  await lancar(corpoSaida({ rescisao_id: RES }));
  const id = saidas(db)[0].id;
  assert.equal((await chamar(R.saida.PATCH, { metodo: "PATCH", corpo: { valor: 20, rescisao_id: RES_SBC }, params: { id } })).status, 200);
  assert.equal(saidas(db)[0].rescisao_id, RES);
  const antes = { ...saidas(db)[0] };
  const r = await chamar(R.editar.PATCH, { metodo: "PATCH", corpo: { valor_rescisao: 9999, data_pagamento_rescisao: "2026-11-01" }, params: { id: RES } });
  assert.equal(r.status, 200);
  assert.deepEqual(saidas(db)[0], antes);
});

// ── Tela (componentes reais; fetch cai nas rotas reais)
const enviados: any[] = [];
(globalThis as any).fetch = async (url: string, init: any = {}) => {
  const corpo = init.body ? JSON.parse(init.body) : undefined;
  let r;
  const m = url.match(/^\/api\/rescisoes\/([^/]+)\/lancamento-faturamento$/);
  if (m) r = await consultar(m[1]);
  else if (url === "/api/faturamento-hortolandia/saidas") { enviados.push(corpo); r = await lancar(corpo); }
  else throw new Error(`fetch inesperado: ${url}`);
  return { ok: r.status < 400, status: r.status, json: async () => r.corpo };
};
const texto = (no: any): string => (typeof no === "string" ? no : Array.isArray(no) ? no.map(texto).join("") : no ? texto(no.children ?? []) : "");
const botao = (tela: any, rotulo: string) => tela.root.findAll((x: any) => x.type === "button" && x.children.join("") === rotulo)[0];
const clicar = async (tela: any, rotulo: string) => {
  await act(async () => { await botao(tela, rotulo).props.onClick({ stopPropagation() {} }); await new Promise((r) => setTimeout(r, 10)); });
};
const campo = (tela: any, tipo: string) => tela.root.findAll((x: any) => x.type === "input" && x.props.type === tipo);
const linhaTela = { id: RES, funcionario_id: F_D1, ...R_BASE, data_desligamento: "2026-09-26", modalidade: "pedido_demissao", faturado: false, aso_documento_path: null, data_pagamento_guia: null, pensao: 300, farmacia: 50 };
const abrirTela = async (pode: boolean) => {
  let tela: any;
  await act(async () => { tela = TestRenderer.create(React.createElement(Tela, { rescisoesIniciais: [linhaTela], clientes: [], podeLancarFaturamento: pode })); });
  return tela;
};
const BOTAO = "Lançar em Faturamento Unidades";
const AVISO = "Esta rescisão já foi lançada em Faturamento Unidades.";

await ok("tela sem o gate: sem botão e sem coluna", async () => {
  const tela = await abrirTela(false);
  assert.equal(botao(tela, BOTAO), undefined);
  assert.equal(tela.root.findAll((x: any) => x.type === "th").length, 10);
});
await ok("tela: modal pré-preenchido, responsável e unidade de faturamento em branco, salva com rescisao_id; depois avisa e deixa abrir mesmo assim", async () => {
  const db = montarDb(); logar(db, "dir");
  const tela = await abrirTela(true);
  await clicar(tela, BOTAO);
  assert.equal(campo(tela, "date").at(-1).props.value, "2026-10-09");
  const textos = campo(tela, "text");
  assert.ok(textos.some((x: any) => x.props.value === "Rescisão + Guia Ana Teste (Cliente Um)"));
  assert.ok(textos.some((x: any) => x.props.value === "1.700,30"));
  const responsavel = textos.find((x: any) => x.props.placeholder === "Quem autorizou/efetuou o pagamento");
  assert.equal(responsavel.props.value, "");
  await clicar(tela, "Salvar");
  assert.ok(texto(tela.toJSON()).includes("Informe o responsável."));
  await act(async () => { responsavel.props.onChange({ target: { value: "Ölver" } }); });
  await clicar(tela, "Salvar");
  assert.ok(texto(tela.toJSON()).includes("Escolha a unidade de faturamento"));
  const seletor = tela.root.findAll((x: any) => x.type === "select").at(-1);
  await act(async () => { seletor.props.onChange({ target: { value: "monte_mor" } }); });
  await clicar(tela, "Salvar");
  assert.deepEqual(enviados.at(-1), { data_pagamento: "2026-10-09", descricao: "Rescisão + Guia Ana Teste (Cliente Um)", valor: 1700.3, responsavel: "Ölver", unidade_faturamento: "monte_mor", unidade_id: U1, rescisao_id: RES });
  assert.equal(saidas(db)[0].rescisao_id, RES);
  assert.ok(texto(tela.toJSON()).includes("Lançamento criado em Faturamento Unidades."));
  assert.equal(botao(tela, "Salvar"), undefined);

  await clicar(tela, BOTAO);
  assert.ok(texto(tela.toJSON()).includes(AVISO));
  assert.ok(texto(tela.toJSON()).includes("Editar a rescisão não altera a saída já lançada."));
  assert.equal(botao(tela, "Salvar"), undefined, "modal não abre sozinho");
  await clicar(tela, "Abrir mesmo assim");
  assert.ok(botao(tela, "Salvar"));
  assert.equal(texto(tela.toJSON()).includes(AVISO), false);
  assert.equal(saidas(db).length, 1);
});

// ── Migração
await ok("migração: marcada como aplicada, coluna anulável com FK SET NULL, índice e SQL de reverter", () => {
  const sql = fs.readFileSync("supabase/migration_contas_pagar_rescisao_id.sql", "utf8");
  assert.match(sql, /^-- APLICADA em produção/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS rescisao_id uuid REFERENCES public\.rescisoes\(id\) ON DELETE SET NULL;/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS/);
  assert.doesNotMatch(sql, /NOT NULL/);
  assert.match(sql, /-- ALTER TABLE .* DROP COLUMN IF EXISTS rescisao_id;/);
});

console.log(`\n${n} verificações OK`);
process.exit(0);
