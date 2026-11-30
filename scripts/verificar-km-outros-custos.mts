// Quilometragem: "outros_custos" é a lista jsonb de custos do dia (o schema tratava como número e nada com custo era salvo).
// Valida o schema e as rotas de criar, editar e relatório PDF contra o banco em memória do harness; nada toca o Supabase real.
// Rodar: node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-km-outros-custos.mts
import assert from "node:assert/strict";
import { extractText, getDocumentProxy } from "unpdf";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { novoDb, logar, importar, chamar } from "./harness-mot/ambiente.mjs";
import { parseBody, kmRegistroCreateSchema, kmRegistroUpdateSchema } from "@/lib/schemas";

const R = {
  lista: await importar("src/app/api/km/registros/route.ts"),
  id: await importar("src/app/api/km/registros/[id]/route.ts"),
  pdf: await importar("src/app/api/km/relatorio-pdf/route.ts"),
};

let n = 0;
const ok = async (nome: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log(`OK ${nome}`); };

const ANALISTA = "cccccccc-0000-4000-8000-000000000001";
const URL_OK = "https://exemplo.supabase.co/storage/v1/object/public/km-comprovantes/a/b/1_recibo%20almo%C3%A7o.pdf";
const custo = (extra: Record<string, unknown> = {}) => ({ tipo: "Alimentação", descricao: "Almoço", valor: 32, ...extra });
// Os dois custos do vídeo do Edivan.
const DO_VIDEO = [custo(), { tipo: "Pedágio", descricao: "pagamento", valor: 25.6 }];
const base = { analista_id: ANALISTA, data: "2026-10-07", km_inicial: 100, km_final: 150, tipo_servico: "visita", valor_por_km: 1.2 };

const criar = (extra: Record<string, unknown>) => parseBody(kmRegistroCreateSchema, { ...base, ...extra });
const editar = (corpo: unknown) => parseBody(kmRegistroUpdateSchema, corpo);
const dados = <T,>(r: { success: true; data: T } | { success: false; error: string }): T => {
  assert.ok(r.success, r.success ? "" : r.error);
  return r.data;
};
const recusa = (outros_custos: unknown) => {
  for (const r of [criar({ outros_custos }), editar({ outros_custos })]) {
    assert.equal(r.success, false, `deveria recusar ${JSON.stringify(outros_custos)?.slice(0, 120)}`);
    assert.match((r as { error: string }).error, /^outros_custos/);
  }
};

// ── Schema ───────────────────────────────────────────────────────────────────
await ok("lista dos 2 custos do vídeo passa e não vira número", () => {
  assert.deepEqual(dados(criar({ outros_custos: DO_VIDEO })).outros_custos, DO_VIDEO);
});
await ok("null passa e continua null", () => {
  assert.equal(dados(criar({ outros_custos: null })).outros_custos, null);
  assert.equal(dados(editar({ outros_custos: null })).outros_custos, null);
});
await ok("campo ausente passa e continua ausente", () => {
  assert.equal(dados(criar({})).outros_custos, undefined);
  assert.equal(dados(editar({ status: "enviado" })).outros_custos, undefined);
});
await ok("PATCH só com outros_custos (depois do upload dos comprovantes)", () => {
  const lista = [custo({ comprovante_url: URL_OK }), DO_VIDEO[1]];
  assert.deepEqual(dados(editar({ outros_custos: lista })), { outros_custos: lista });
});
await ok("valor em texto numérico é convertido, descrição vazia passa e chave estranha é descartada", () => {
  assert.deepEqual(dados(criar({ outros_custos: [custo({ descricao: "", valor: "32.5", file: {}, extra: 1 })] })).outros_custos, [custo({ descricao: "", valor: 32.5 })]);
});
await ok("limites aceitos: 20 itens e valor 100000", () => {
  dados(criar({ outros_custos: Array.from({ length: 20 }, () => custo({ valor: 100000 })) }));
});
await ok("recusa número solto, texto e objeto no lugar da lista", () => {
  for (const v of [57.6, "57,60", custo()]) recusa(v);
});
await ok("recusa item sem tipo, tipo vazio ou longo, descrição ausente ou longa", () => {
  recusa([{ descricao: "x", valor: 1 }]);
  recusa([custo({ tipo: "" })]);
  recusa([custo({ tipo: "x".repeat(51) })]);
  recusa([{ tipo: "Outro", valor: 1 }]);
  recusa([custo({ descricao: "x".repeat(201) })]);
});
await ok("recusa valor negativo, zero, texto, vazio, ausente ou acima do teto", () => {
  for (const valor of [-1, 0, "abc", "32,00", "", null, undefined, 100001, "Infinity"]) recusa([custo({ valor })]);
});
await ok("recusa mais de 20 itens", () => recusa(Array.from({ length: 21 }, () => custo())));
await ok("recusa comprovante_url com http, javascript:, sem protocolo ou longa demais", () => {
  for (const comprovante_url of ["http://exemplo.com/a.pdf", "javascript:alert(1)", " https://exemplo.com/a", "exemplo.com/a.pdf", "", `https://x.co/${"a".repeat(500)}`]) {
    recusa([custo({ comprovante_url })]);
  }
});

// ── Rotas ────────────────────────────────────────────────────────────────────
function cenario() {
  const db = novoDb();
  db.tabelas.analistas_perfil.find((p: { user_id: string }) => p.user_id === "u-ana").id = ANALISTA;
  db.tabelas.km_registros = [];
  db.tabelas.km_visitas = [];
  logar(db, "ana");
  return db;
}
const POST = (corpo: unknown) => chamar(R.lista.POST, { metodo: "POST", corpo });
const PATCH = (id: string, corpo: unknown) => chamar(R.id.PATCH, { metodo: "PATCH", params: { id }, corpo });

await ok("rota: cria o registro com a lista, edita só os custos e apaga com null", async () => {
  const db = cenario();
  const r = await POST({ ...base, outros_custos: DO_VIDEO });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  assert.deepEqual(db.tabelas.km_registros[0].outros_custos, DO_VIDEO);
  const id = db.tabelas.km_registros[0].id;

  const comUrl = [custo({ comprovante_url: URL_OK }), DO_VIDEO[1]];
  assert.equal((await PATCH(id, { outros_custos: comUrl })).status, 200);
  assert.deepEqual(db.tabelas.km_registros[0].outros_custos, comUrl);

  assert.equal((await PATCH(id, { status: "enviado" })).status, 200);
  assert.deepEqual(db.tabelas.km_registros[0].outros_custos, comUrl);

  assert.equal((await PATCH(id, { outros_custos: null })).status, 200);
  assert.equal(db.tabelas.km_registros[0].outros_custos, null);
});
await ok("rota: recusa número solto com 400 e não grava", async () => {
  const db = cenario();
  assert.equal((await POST({ ...base, outros_custos: 57.6 })).status, 400);
  assert.equal(db.tabelas.km_registros.length, 0);
});
await ok("rota do PDF: soma a lista em Outros Custos e no Total Geral", async () => {
  const db = cenario();
  db.tabelas.km_registros = [{ id: "r1", analista_id: ANALISTA, data: "2026-10-07", km_inicial: 100, km_final: 150, km_rodados: 50, tipo_servico: "visita", valor_por_km: 1.2, valor_total: 60, outros_custos: DO_VIDEO, status: "enviado" }];
  const res = await R.pdf.POST(new Request("http://t/api/km/relatorio-pdf", { method: "POST", body: JSON.stringify({ analista_id: ANALISTA }) }));
  assert.equal(res.status, 200);
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(await res.arrayBuffer())), { mergePages: true });
  assert.match(text, /R\$ 57,60/);
  assert.match(text, /R\$ 117,60/);
});

console.log(`\n${n} casos OK`);
