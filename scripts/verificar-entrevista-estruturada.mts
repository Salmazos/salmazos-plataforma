// Entrevista estruturada: roteiro editável (só diretoria), início direto nas perguntas (sem ciência do candidato), snapshot das perguntas, respostas, resumo de IA só com o que o
// cliente pode ver, edição depois de finalizar (auditada) e portal sem nenhuma resposta interna. Banco em memória (harness-mot): RLS e privilégios da
// migration NÃO são exercitados aqui, só o texto do SQL. A "IA" é um fetch falso: nenhuma chamada real, nenhum custo. O roteiro de teste é lido da
// PRÓPRIA migration (o que o banco vai ter de verdade).
// Rodar (HARNESS_COMPONENTES_REAIS=1: a página do portal importa componentes com export nomeado, que o stub não tem):
//   HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-entrevista-estruturada.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error o harness troca este módulo pelo mock em memória
import { createServiceClient } from "@/lib/supabase/server";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { congelarData, AGORA_ISO, novoDb, logar, logarPortal, importar, chamar, auditoria, serializar } from "./harness-mot/ambiente.mjs";

congelarData(AGORA_ISO);
process.env.ANTHROPIC_API_KEY = "chave-falsa-de-teste";

const sql = readFileSync("supabase/migration_entrevista_estruturada.sql", "utf8");
const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

const LIB = await importar("src/lib/entrevistaEstruturada.ts");
const PORTAL = await importar("src/lib/entrevistaPortal.ts");
const ROTEIRO = await importar("src/app/api/entrevista-perguntas/route.ts");
const ROTEIRO_ID = await importar("src/app/api/entrevista-perguntas/[id]/route.ts");
const REORDENAR = await importar("src/app/api/entrevista-perguntas/reordenar/route.ts");
const POR_CV = await importar("src/app/api/candidatos-vagas/[id]/entrevista/route.ts");
const ENTREVISTA = await importar("src/app/api/entrevistas/[id]/route.ts");
const FINALIZAR = await importar("src/app/api/entrevistas/[id]/finalizar/route.ts");
const POR_CANDIDATO = await importar("src/app/api/candidatos/[id]/entrevistas/route.ts");
const Pagina = (await importar("src/app/portal/(app)/candidato/[id]/page.tsx")).default;

let n = 0;
const ok = async (nome: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log(`OK ${nome}`); };

// ── IA falsa ─────────────────────────────────────────────────────────────────
// A IA do relatório recebe {"blocos":[{"id","fatos":[...]}]} (fatos de cada parágrafo) e devolve {"<id>": "<parágrafo narrado>"}.
// A "narração" falsa só junta os fatos (todas as palavras, números e datas vêm deles) e põe a marca NARRADO para os testes distinguirem do texto fixo.
type EntradaIa = { blocos: { id: string; fatos: string[] }[] };
// Experiência: abre no padrão da Salmazos ("Trabalhou na empresa X como Y, durante T, no período de A a B."), que a validação exige. Cirurgia Sim: leva "recente".
const abreExperiencia = (fatos: string[]) => {
  const pega = (p: string) => fatos.find((f) => f.startsWith(p))?.slice(p.length);
  const periodo = pega("Período: de ");
  const tempo = pega("Tempo na empresa: ");
  return `Trabalhou na empresa ${pega("Empresa: ")} como ${pega("Cargo: ")}${tempo ? `, durante ${tempo}` : ""}${periodo ? `, no período de ${periodo}` : ""}. `;
};
const narracao = (e: EntradaIa) =>
  JSON.stringify(Object.fromEntries(e.blocos.map((b) => [b.id, `${b.id.startsWith("exp_") ? abreExperiencia(b.fatos) : ""}${b.fatos.some((f) => f.includes("Fez cirurgia RECENTE?")) ? "Cirurgia recente. " : ""}NARRADO ${b.fatos.join(". ")}.`])));
const chamadasIa: { corpo: string }[] = [];
let respostaIa: (entrada: EntradaIa) => string | Error = narracao;
globalThis.fetch = (async (url: string, init: { body: string }) => {
  assert.equal(url, "https://api.anthropic.com/v1/messages", "só a Anthropic é chamada");
  chamadasIa.push({ corpo: init.body });
  const r = respostaIa(JSON.parse(JSON.parse(init.body).messages[0].content));
  if (r instanceof Error) throw r;
  return new Response(JSON.stringify({ content: [{ type: "text", text: r }] }), { status: 200 });
}) as unknown as typeof fetch;

// ── Cenário ──────────────────────────────────────────────────────────────────
const V1 = "dddddddd-0000-4000-8000-000000000001";
const CAND = "dddddddd-0000-4000-8000-000000000002";
const CV1 = "dddddddd-0000-4000-8000-000000000003";

function cenario() {
  const db = novoDb();
  db.tabelas.vagas = [{ id: V1, unidade_id: "U1", titulo: "Operador A", cliente_id: "C1" }];
  db.tabelas.candidatos = [{ id: CAND, nome_completo: "Fulano ZZTEST da Silva" }];
  db.tabelas.candidatos_vagas = [{ id: CV1, candidato_id: CAND, vaga_id: V1, etapa: "entrevista_salmazos" }];
  db.tabelas.entrevista_perguntas = [];
  const re = /^\s*\('([a-z_]+)',\s*'((?:[^']|'')*)',\s*'(\w+)',\s*(\d+),\s*(true|false)\)/gm;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(sql))) {
    db.tabelas.entrevista_perguntas.push({
      id: `eeeeeeee-0000-4000-8000-${String(++k).padStart(12, "0")}`, chave: m[1], texto: m[2].replace(/''/g, "'"), tipo_resposta: m[3],
      ordem: Number(m[4]), ativo: true, visivel_cliente: m[5] === "true",
    });
  }
  db.tabelas.entrevistas_candidato = [];
  db.tabelas.entrevista_respostas = [];
  db.tabelas.entrevista_experiencias = [];
  chamadasIa.length = 0;
  respostaIa = narracao;
  return db;
}

const porChave = (db: any, chave: string) => db.tabelas.entrevista_respostas.find((r: any) => r.chave === chave);
const corpoRespostas = (db: any, valores: Record<string, { sim?: boolean | null; texto?: string | null }>) => ({
  respostas: Object.entries(valores).map(([chave, v]) => ({ id: porChave(db, chave).id, resposta_sim_nao: v.sim ?? null, resposta_texto: v.texto ?? null })),
});
async function iniciar(db: any, quem = "ana") {
  logar(db, quem);
  return chamar(POR_CV.POST, { metodo: "POST", params: { id: CV1 }, corpo: {} });
}
// Entrevista completa: idade, fuma (sim), bebe (sim, "socialmente" — interna), saúde (sim, "hipertensão"), CNH (sim, "B").
async function entrevistaPreenchida(db: any) {
  const ini = await iniciar(db);
  const id = ini.corpo.data.id as string;
  const pat = await chamar(ENTREVISTA.PATCH, {
    metodo: "PATCH", params: { id },
    corpo: corpoRespostas(db, {
      idade: { texto: "28" }, fuma: { sim: true }, bebe: { sim: true, texto: "socialmente" },
      saude_medicacao: { sim: true, texto: "hipertensão" }, cnh: { sim: true, texto: "B" }, estado_civil: { texto: "casado" },
    }),
  });
  assert.equal(pat.status, 200);
  return id;
}

// ── Ajudantes do relatório ───────────────────────────────────────────────────
const REL = await importar("src/lib/entrevistaRelatorio.ts");
const LIB_REL = REL;
const PER = await importar("src/lib/entrevistaPeriodo.ts");
const RIA = await importar("src/lib/entrevistaRelatorioIa.ts");
const EXP_COLECAO = await importar("src/app/api/entrevistas/[id]/experiencias/route.ts");
const EXP_ITEM = await importar("src/app/api/entrevistas/[id]/experiencias/[expId]/route.ts");
const UUID_FALSO = "00000000-0000-4000-8000-0000000000ff";

// O roteiro de teste vem da PRÓPRIA migration do relatório também (reside, cursos, ultimo_registro): só vale para entrevistas iniciadas depois dela.
const sqlRelatorio = readFileSync("supabase/migration_entrevista_relatorio.sql", "utf8");
const ativoRelatorio = sqlRelatorio.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
function cenarioRelatorio() {
  const db = cenario();
  const re = /^\s*\('([a-z_]+)',\s*'((?:[^']|'')*)',\s*'(\w+)',\s*(\d+),\s*(true|false)\)/gm;
  let m: RegExpExecArray | null;
  let k = 100;
  while ((m = re.exec(ativoRelatorio))) {
    db.tabelas.entrevista_perguntas.push({
      id: `eeeeeeee-0000-4000-8000-${String(++k).padStart(12, "0")}`, chave: m[1], texto: m[2].replace(/''/g, "'"), tipo_resposta: m[3],
      ordem: Number(m[4]), ativo: true, visivel_cliente: m[5] === "true",
    });
  }
  db.tabelas.entrevista_perguntas.push({
    id: `eeeeeeee-0000-4000-8000-${String(++k).padStart(12, "0")}`, chave: "ultimo_registro", texto: "Qual foi seu último registro em carteira?", tipo_resposta: "texto",
    ordem: 125, ativo: true, visivel_cliente: true,
  });
  return db;
}

const EXP1 = {
  empresa: "Metalúrgica Acme", cargo: "Operador de máquinas", remuneracao: "R$ 2.100", atividades: "Operava prensa e conferia peças",
  motivo_saida: "Fim do contrato de experiência", inicio: "14/03/2022", fim: "18/07/2025",
};
const EXP2 = { empresa: "Transportadora Beta", cargo: "Auxiliar de carga", remuneracao: "R$ 1.800", atividades: "Carga e descarga", motivo_saida: "Mudou de cidade", inicio: "01/2021", fim: "06/2021" };

const addExp = async (id: string) => (await chamar(EXP_COLECAO.POST, { metodo: "POST", params: { id } })).corpo.data as { id: string };
const patchExp = (id: string, itens: Record<string, unknown>[]) => chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: { experiencias: itens } });
const exps = (db: any) => db.tabelas.entrevista_experiencias;
// Entrevista em andamento com as respostas de sempre e duas experiências preenchidas (EXP1, EXP2).
async function entrevistaComExperiencias(db: any) {
  const id = await entrevistaPreenchida(db);
  const a = await addExp(id);
  const b = await addExp(id);
  assert.equal((await patchExp(id, [{ id: a.id, ...EXP1 }, { id: b.id, ...EXP2 }])).status, 200);
  return { id, a: a.id, b: b.id };
}
async function comLogs(fn: () => Promise<void>): Promise<string[]> {
  const logs: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  try { await fn(); } finally { console.error = original; }
  return logs;
}

// ── 1. A migration ───────────────────────────────────────────────────────────
await ok("migration: cabeçalho APLICADA em 02/12/2026, 3 tabelas, RLS sem policy, só service_role, LF", () => {
  assert.equal(sql.split("\n")[0], "-- APLICADA em 02/12/2026 pelo revisor.");
  for (const t of ["entrevista_perguntas", "entrevistas_candidato", "entrevista_respostas"]) {
    assert.ok(ativo.includes(`create table if not exists public.${t}`), t);
    assert.ok(new RegExp(`alter table public\\.${t} enable row level security`).test(ativo), `RLS ${t}`);
  }
  assert.ok(!/create policy/i.test(ativo), "nenhuma policy: só o service role acessa");
  assert.match(ativo, /revoke all on table public\.entrevista_perguntas, public\.entrevistas_candidato, public\.entrevista_respostas from public, anon, authenticated;/);
  assert.match(ativo, /grant select, insert, update, delete on table [^;]* to service_role;/);
  assert.ok(!/to (anon|authenticated)/i.test(ativo.replace(/revoke[^;]*;/gi, "")), "nenhum grant a anon/authenticated");
  assert.ok(!sql.includes("\r"));
});

await ok("migration: 12 perguntas iniciais, SÓ 'bebe' interna, 'Fuma?' visível; nada destrutivo; uma em andamento por candidatura", () => {
  const db = cenario();
  const p = db.tabelas.entrevista_perguntas;
  assert.equal(p.length, 12);
  assert.deepEqual(p.filter((x: any) => !x.visivel_cliente).map((x: any) => x.chave), ["bebe"]);
  assert.equal(p.find((x: any) => x.chave === "fuma").tipo_resposta, "sim_nao");
  assert.equal(p.find((x: any) => x.chave === "bebe").tipo_resposta, "sim_nao_texto");
  assert.deepEqual(p.map((x: any) => x.ordem), [...p.map((x: any) => x.ordem)].sort((a: number, b: number) => a - b));
  assert.match(ativo, /create unique index if not exists entrevistas_candidato_uma_em_andamento\s+on public\.entrevistas_candidato \(candidato_vaga_id\) where status = 'em_andamento'/);
  assert.match(ativo, /check \(ciente_candidato = true and ciente_texto is not null and ciente_em is not null\)/);
  assert.ok(!/\bdrop (table|column)\b|\btruncate\b|delete from|alter table public\.(candidatos|candidatos_vagas|vagas)\b/i.test(ativo), "aditiva");
  assert.match(ativo, /on conflict \(chave\) do nothing/);
});

// ── 2. Funções puras ─────────────────────────────────────────────────────────
await ok("puras: formatar resposta, fumante só se visível, filtro de visibilidade, trava de recomendação", () => {
  const r = (extra: any) => ({ id: "x", entrevista_id: "e", pergunta_id: null, ordem: 1, chave: null, pergunta_texto: "P?", tipo_resposta: "sim_nao_texto", visivel_cliente: true, resposta_sim_nao: null, resposta_texto: null, ...extra });
  assert.equal(LIB.formatarResposta(r({ resposta_sim_nao: true, resposta_texto: "2 filhos" })), "Sim — 2 filhos");
  assert.equal(LIB.formatarResposta(r({ resposta_sim_nao: false })), "Não");
  assert.equal(LIB.formatarResposta(r({ tipo_resposta: "texto", resposta_texto: "28" })), "28");
  assert.equal(LIB.formatarResposta(r({})), "");
  assert.equal(LIB.candidatoFumante([r({ chave: "fuma", resposta_sim_nao: true })]), true);
  assert.equal(LIB.candidatoFumante([r({ chave: "fuma", resposta_sim_nao: true, visivel_cliente: false })]), false, "interna não conta");
  assert.equal(LIB.candidatoFumante([r({ chave: "fuma", resposta_sim_nao: false })]), false);
  assert.equal(LIB.filtrarVisiveisAoCliente([r({ visivel_cliente: false }), r({})]).length, 1);
  assert.equal(LIB.resumoViolaRegras("Recomendo a contratação do candidato."), true);
  assert.equal(LIB.resumoViolaRegras("Nota 8 para o candidato."), true);
  assert.equal(LIB.resumoViolaRegras("Tem 28 anos, é casado e possui CNH categoria B."), false);
  assert.equal(LIB.TEXTO_CIENTE_CANDIDATO, undefined, "o texto de ciência saiu do código");
});

// ── 3. Roteiro (diretoria) ───────────────────────────────────────────────────
await ok("roteiro: analista lê só as ativas; só diretoria/superuser edita; portal (cliente) é barrado", async () => {
  const db = cenario();
  logar(db, "ana");
  assert.equal((await chamar(ROTEIRO.GET, { url: "http://t/api/entrevista-perguntas" })).corpo.data.length, 12);
  assert.equal((await chamar(ROTEIRO.GET, { url: "http://t/api/entrevista-perguntas?todas=1" })).status, 403);
  assert.equal((await chamar(ROTEIRO.POST, { metodo: "POST", corpo: { texto: "X?", tipo_resposta: "texto" } })).status, 403);
  const alvo = db.tabelas.entrevista_perguntas[0].id;
  assert.equal((await chamar(ROTEIRO_ID.PATCH, { metodo: "PATCH", params: { id: alvo }, corpo: { ativo: false } })).status, 403);
  assert.equal((await chamar(ROTEIRO_ID.DELETE, { metodo: "DELETE", params: { id: alvo } })).status, 403);
  assert.equal((await chamar(REORDENAR.POST, { metodo: "POST", corpo: { ids: [alvo] } })).status, 403);
  logar(db, "sup1");
  assert.equal((await chamar(ROTEIRO.POST, { metodo: "POST", corpo: { texto: "X?", tipo_resposta: "texto" } })).status, 403, "supervisor não edita o roteiro");
  logar(db, "cli");
  assert.equal((await chamar(ROTEIRO.GET, { url: "http://t/api/entrevista-perguntas" })).status, 403, "usuário do portal não lê o roteiro");
  logar(db, null);
  assert.equal((await chamar(ROTEIRO.GET, { url: "http://t/api/entrevista-perguntas" })).status, 401);
});

await ok("roteiro: diretoria inclui (visível por padrão, no fim), edita, desativa, reordena e exclui — tudo auditado", async () => {
  const db = cenario();
  logar(db, "dir");
  const nova = await chamar(ROTEIRO.POST, { metodo: "POST", corpo: { texto: "  Aceita viajar?  ", tipo_resposta: "sim_nao" } });
  assert.equal(nova.status, 201);
  assert.equal(nova.corpo.data.texto, "Aceita viajar?");
  assert.equal(nova.corpo.data.visivel_cliente, true, "padrão: o cliente vê");
  assert.equal(nova.corpo.data.ordem, 130);
  assert.equal((await chamar(ROTEIRO.POST, { metodo: "POST", corpo: { texto: "   ", tipo_resposta: "sim_nao" } })).status, 400);
  assert.equal((await chamar(ROTEIRO.POST, { metodo: "POST", corpo: { texto: "Y?", tipo_resposta: "inventado" } })).status, 400);

  const interna = await chamar(ROTEIRO.POST, { metodo: "POST", corpo: { texto: "Pergunta interna?", tipo_resposta: "texto", visivel_cliente: false } });
  assert.equal(interna.corpo.data.visivel_cliente, false);

  const todas = (await chamar(ROTEIRO.GET, { url: "http://t/api/entrevista-perguntas?todas=1" })).corpo.data;
  assert.equal(todas.length, 14);

  const id = nova.corpo.data.id;
  assert.equal((await chamar(ROTEIRO_ID.PATCH, { metodo: "PATCH", params: { id }, corpo: { ativo: false } })).corpo.data.ativo, false);
  assert.equal((await chamar(ROTEIRO_ID.PATCH, { metodo: "PATCH", params: { id }, corpo: {} })).status, 400, "sem nada para alterar");
  assert.equal((await chamar(ROTEIRO_ID.PATCH, { metodo: "PATCH", params: { id: "00000000-0000-4000-8000-0000000000ff" }, corpo: { ativo: true } })).status, 404);

  logar(db, "ana");
  assert.equal((await chamar(ROTEIRO.GET, { url: "http://t/api/entrevista-perguntas" })).corpo.data.length, 13, "a desativada não aparece para o analista");

  logar(db, "dir");
  const ids = todas.map((p: any) => p.id).reverse();
  assert.equal((await chamar(REORDENAR.POST, { metodo: "POST", corpo: { ids } })).status, 200);
  const depois = (await chamar(ROTEIRO.GET, { url: "http://t/api/entrevista-perguntas?todas=1" })).corpo.data;
  assert.deepEqual(depois.map((p: any) => p.id), ids);
  assert.deepEqual(depois.map((p: any) => p.ordem), ids.map((_: string, i: number) => (i + 1) * 10));
  assert.equal((await chamar(REORDENAR.POST, { metodo: "POST", corpo: { ids: [ids[0], ids[0]] } })).status, 400, "id repetido");
  assert.equal((await chamar(REORDENAR.POST, { metodo: "POST", corpo: { ids: ["00000000-0000-4000-8000-0000000000ff"] } })).status, 400, "id desconhecido");

  assert.equal((await chamar(ROTEIRO_ID.DELETE, { metodo: "DELETE", params: { id } })).status, 200);
  assert.equal(db.tabelas.entrevista_perguntas.some((p: any) => p.id === id), false);

  const acoes = auditoria(db).map((a: any) => a.acao);
  for (const a of ["entrevista_pergunta_criada", "entrevista_pergunta_editada", "entrevista_roteiro_reordenado", "entrevista_pergunta_excluida"]) assert.ok(acoes.includes(a), a);
});

// ── 4. Iniciar ───────────────────────────────────────────────────────────────
await ok("iniciar: começa SEM exigir ciência (corpo vazio) e grava ciente_candidato=false, texto e data nulos, mesmo que o navegador mande 'ciente_candidato: true'; copia as 12 perguntas ativas", async () => {
  const db = cenario();
  logar(db, "ana");
  const forcado = await chamar(POR_CV.POST, { metodo: "POST", params: { id: CV1 }, corpo: { ciente_candidato: true, ciente_texto: "inventado", ciente_em: "2020-01-01T00:00:00Z" } });
  assert.equal(forcado.status, 201, "corpo com campos de ciência é ignorado, não rejeitado");
  assert.equal(db.tabelas.entrevistas_candidato.length, 1);
  assert.equal(db.tabelas.entrevistas_candidato[0].ciente_candidato, false, "nunca grava ciência que ninguém confirmou");
  db.tabelas.entrevistas_candidato.length = 0; db.tabelas.entrevista_respostas.length = 0;

  const r = await iniciar(db);
  assert.equal(r.status, 201);
  const e = db.tabelas.entrevistas_candidato[0];
  assert.equal(e.candidato_id, CAND);
  assert.equal(e.candidato_vaga_id, CV1);
  assert.equal(e.status, "em_andamento");
  assert.equal(e.ciente_candidato, false);
  assert.equal(e.ciente_texto, null);
  assert.equal(e.ciente_em, null);
  assert.equal(e.iniciada_por, "u-ana");
  assert.equal(e.iniciada_por_nome, "Nome u-ana");
  assert.equal(db.tabelas.entrevista_respostas.length, 12);
  assert.equal(porChave(db, "bebe").visivel_cliente, false);
  assert.equal(porChave(db, "fuma").visivel_cliente, true);
  assert.equal(r.corpo.data.respostas.length, 12, "o analista vê TODAS, inclusive a interna");
  assert.ok(auditoria(db).some((a: any) => a.acao === "entrevista_iniciada" && a.entidade_id === e.id));
});

await ok("iniciar: segunda vez retoma a em andamento (sem duplicar); corrida entre duas pessoas cai na mesma entrevista", async () => {
  const db = cenario();
  const a = await iniciar(db);
  const b = await iniciar(db, "sup1");
  assert.equal(b.status, 200);
  assert.equal(b.corpo.retomada, true);
  assert.equal(b.corpo.data.id, a.corpo.data.id);
  assert.equal(db.tabelas.entrevistas_candidato.length, 1);
  assert.equal(db.tabelas.entrevista_respostas.length, 12);

  const db2 = cenario();
  db2.unicos = { entrevistas_candidato: ["candidato_vaga_id"] };
  db2.ganchos = { "entrevistas_candidato.insert": async () => { db2.tabelas.entrevistas_candidato.push({ id: "dddddddd-0000-4000-8000-0000000000aa", candidato_id: CAND, candidato_vaga_id: CV1, status: "em_andamento" }); } };
  const c = await iniciar(db2);
  assert.equal(c.status, 200);
  assert.equal(c.corpo.data.id, "dddddddd-0000-4000-8000-0000000000aa");
});

await ok("iniciar: roteiro vazio recusa; candidatura inexistente 404; quem inicia = qualquer papel com acesso à vaga (analista, supervisor, diretoria)", async () => {
  const db = cenario();
  db.tabelas.entrevista_perguntas.forEach((p: any) => { p.ativo = false; });
  assert.equal((await iniciar(db)).status, 400);
  db.tabelas.entrevista_perguntas.forEach((p: any) => { p.ativo = true; });
  logar(db, "ana");
  assert.equal((await chamar(POR_CV.POST, { metodo: "POST", params: { id: "00000000-0000-4000-8000-0000000000ff" }, corpo: {} })).status, 404);
  for (const quem of ["ana", "sup1", "dir"]) {
    const d = cenario();
    assert.equal((await iniciar(d, quem)).status, 201, quem);
  }
});

await ok("acesso: outra unidade → 404; usuário do portal → 403; sem sessão → 401 (iniciar, ler, salvar, finalizar, perfil)", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  const alvos: [string, () => Promise<{ status: number }>][] = [
    ["iniciar", () => chamar(POR_CV.POST, { metodo: "POST", params: { id: CV1 }, corpo: {} })],
    ["listar por candidatura", () => chamar(POR_CV.GET, { params: { id: CV1 } })],
    ["ler", () => chamar(ENTREVISTA.GET, { params: { id } })],
    ["salvar", () => chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { idade: { texto: "99" } }) })],
    ["finalizar", () => chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })],
  ];
  for (const [nome, fn] of alvos) {
    logar(db, "sup2"); // supervisor da unidade U2; a vaga é da U1
    assert.equal((await fn()).status, 404, `sup2 ${nome}`);
    logar(db, "cli");
    assert.equal((await fn()).status, 403, `cliente ${nome}`);
    logar(db, null);
    assert.equal((await fn()).status, 401, `anônimo ${nome}`);
  }
  assert.equal(porChave(db, "idade").resposta_texto, "28", "nada foi alterado pelos acessos negados");
  assert.equal(chamadasIa.length, 0, "negado nunca chama a IA");
  logar(db, "cli");
  assert.equal((await chamar(ENTREVISTA.GET, { params: { id: "00000000-0000-4000-8000-0000000000ff" } })).status, 403);
  logar(db, "ana");
  assert.equal((await chamar(ENTREVISTA.GET, { params: { id: "00000000-0000-4000-8000-0000000000ff" } })).status, 404);
});

// ── 5. Snapshot ──────────────────────────────────────────────────────────────
await ok("snapshot: editar, desativar ou apagar a pergunta do roteiro NÃO muda a entrevista já iniciada", async () => {
  const db = cenario();
  await iniciar(db);
  const antes = JSON.stringify(db.tabelas.entrevista_respostas);
  logar(db, "dir");
  const fuma = db.tabelas.entrevista_perguntas.find((p: any) => p.chave === "fuma").id;
  const bebe = db.tabelas.entrevista_perguntas.find((p: any) => p.chave === "bebe").id;
  await chamar(ROTEIRO_ID.PATCH, { metodo: "PATCH", params: { id: fuma }, corpo: { texto: "Fumante habitual?", visivel_cliente: false } });
  await chamar(ROTEIRO_ID.PATCH, { metodo: "PATCH", params: { id: bebe }, corpo: { visivel_cliente: true } });
  await chamar(ROTEIRO_ID.DELETE, { metodo: "DELETE", params: { id: fuma } });
  assert.equal(JSON.stringify(db.tabelas.entrevista_respostas), antes, "respostas intactas");
  assert.equal(porChave(db, "fuma").pergunta_texto, "Fuma?");
  assert.equal(porChave(db, "fuma").visivel_cliente, true, "o marcador congelado vale: ligar/desligar depois não expõe nem esconde o que já foi respondido");
  assert.equal(porChave(db, "bebe").visivel_cliente, false);
  // Uma entrevista NOVA já usa o roteiro novo.
  const d2 = (await chamar(POR_CV.GET, { params: { id: CV1 } })).corpo.data;
  assert.equal(d2.length, 1);
});

// ── 6. Respostas ─────────────────────────────────────────────────────────────
await ok("respostas: o tipo da pergunta manda (sem texto em Sim/Não, sem Sim/Não em texto); resposta de outra entrevista é recusada", async () => {
  const db = cenario();
  const ini = await iniciar(db);
  const id = ini.corpo.data.id;
  const r = await chamar(ENTREVISTA.PATCH, {
    metodo: "PATCH", params: { id },
    corpo: corpoRespostas(db, { idade: { sim: true, texto: "  28  " }, fuma: { sim: true, texto: "lixo" }, bebe: { sim: true, texto: "socialmente" } }),
  });
  assert.equal(r.status, 200);
  assert.equal(porChave(db, "idade").resposta_sim_nao, null, "pergunta de texto ignora Sim/Não");
  assert.equal(porChave(db, "idade").resposta_texto, "28", "texto aparado");
  assert.equal(porChave(db, "fuma").resposta_texto, null, "pergunta Sim/Não ignora texto");
  assert.equal(porChave(db, "fuma").resposta_sim_nao, true);
  assert.equal(porChave(db, "bebe").resposta_texto, "socialmente");
  assert.equal(chamadasIa.length, 0, "em andamento não chama a IA");
  assert.equal(auditoria(db).filter((a: any) => a.acao === "entrevista_editada_apos_finalizar").length, 0, "autosave não polui a auditoria");

  const estranha = { respostas: [{ id: "00000000-0000-4000-8000-0000000000ff", resposta_sim_nao: true }] };
  assert.equal((await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: estranha })).status, 400);
  assert.equal((await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: { respostas: [] } })).status, 400);
  const longa = { respostas: [{ id: porChave(db, "idade").id, resposta_texto: "x".repeat(1001) }] };
  assert.equal((await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: longa })).status, 400);
});

// ── 7. Finalizar e o relatório ───────────────────────────────────────────────
// Textos que o relatório NUNCA pode ter (o texto é neutro quanto a gênero). Todo relatório gerado neste arquivo passa por esta conferência.
const PROIBIDAS = /candidat[oa]|desligad[oa]/i;
const relatoriosGerados: string[] = [];
const conferir = (texto: string) => { relatoriosGerados.push(texto); return texto; };

let ordemR = 0;
const R = (chave: string, tipo: "sim_nao" | "texto" | "sim_nao_texto", v: { sim?: boolean | null; texto?: string | null }, visivel = true) => ({
  id: `r-${chave}`, entrevista_id: "e", pergunta_id: null, ordem: ++ordemR, chave, pergunta_texto: chave, tipo_resposta: tipo, visivel_cliente: visivel,
  resposta_sim_nao: v.sim ?? null, resposta_texto: v.texto ?? null,
});
const X = (id: string, o: Record<string, unknown>) => ({
  id, empresa: null, cargo: null, remuneracao: null, atividades: null, motivo_saida: null, inicio: null, inicio_so_mes: false, inicio_so_ano: false, fim: null, fim_so_mes: false, fim_so_ano: false, ...o,
});
const montar = (dados: Record<string, unknown>) => conferir(REL.montarRelatorio({ nome: "Fulana de Tal", cargoVaga: null, respostas: [], experiencias: [], ...dados }));

const MODELO1_ESPERADO = [
  "COSTUREIRA",
  "",
  "Driele Mota Barbosa, 35 anos, solteira, sem filhos, não fuma. Informou que não possui problemas de saúde e não faz uso de medicação controlada.",
  "Reside em Santa Bárbara d'Oeste no bairro Planalto do Sol.",
  "",
  "Trabalho sem registro (diária ou freelancer): realiza entregas pelo Mercado Livre.",
  "",
  "Trabalhou na empresa Fazzolin como Costureira, durante 3 anos e 4 meses, no período de 14/03/2022 a 18/07/2025. Responsável pela operação de máquinas de costura (reta e overloque) na confecção e acabamento de peças, seguindo os padrões de qualidade e produtividade da linha.",
  "Remuneração mensal: R$ 2.173,00.",
  "Motivo da saída: corte de funcionários.",
  "",
  "Trabalhou na empresa RENDHAC Têxtil como Costureira, durante 6 meses, no período de 21/09/2020 a 01/04/2021. Responsável pela costura de capa de botijão, capa de cozinha, operação de máquina overloque e corte de tecidos.",
  "Motivo da saída: queda de produção.",
  "",
  "Trabalhou na empresa Fort Bag (Santa Bárbara d'Oeste) como Costureira, durante 1 ano e 5 meses, no período de 16/08/2018 a 13/01/2020. Responsável pela costura e montagem de big bags, atuando no fechamento e reforço de embalagens industriais de grande porte em máquinas específicas.",
  "Motivo da saída: corte de funcionários.",
].join("\n");

const MODELO1_EXPERIENCIAS = [
  { empresa: "Fort Bag (Santa Bárbara d'Oeste)", cargo: "Costureira", atividades: "Responsável pela costura e montagem de big bags, atuando no fechamento e reforço de embalagens industriais de grande porte em máquinas específicas", motivo_saida: "corte de funcionários", inicio: "16/08/2018", fim: "13/01/2020" },
  { empresa: "RENDHAC Têxtil", cargo: "Costureira", atividades: "Responsável pela costura de capa de botijão, capa de cozinha, operação de máquina overloque e corte de tecidos", motivo_saida: "queda de produção", inicio: "21/09/2020", fim: "01/04/2021" },
  { empresa: "Fazzolin", cargo: "Costureira", remuneracao: "2173", atividades: "Responsável pela operação de máquinas de costura (reta e overloque) na confecção e acabamento de peças, seguindo os padrões de qualidade e produtividade da linha", motivo_saida: "corte de funcionários", inicio: "14/03/2022", fim: "18/07/2025" },
];

await ok("relatório (Modelo 1): o sistema monta o texto com os dados como digitados; mais recente primeiro; tempo 3 anos e 4 meses / 6 meses / 1 ano e 5 meses; 'bebe' fora", () => {
  const respostas = [
    R("idade", "texto", { texto: "35" }), R("estado_civil", "texto", { texto: "Solteira" }), R("filhos", "sim_nao_texto", { sim: false }), R("fuma", "sim_nao", { sim: false }),
    R("bebe", "sim_nao_texto", { sim: true, texto: "socialmente" }, false), R("saude_medicacao", "sim_nao_texto", { sim: false }),
    R("reside", "texto", { texto: "Santa Bárbara d'Oeste no bairro Planalto do Sol" }), R("trabalho_sem_registro", "sim_nao_texto", { sim: true, texto: "realiza entregas pelo Mercado Livre" }),
  ];
  const experiencias = MODELO1_EXPERIENCIAS.map((e, i) => {
    const ini = PER.interpretarPeriodo(e.inicio).valor;
    const fim = PER.interpretarPeriodo(e.fim).valor;
    return X(`x${i}`, { ...e, inicio: ini.iso, inicio_so_mes: ini.soMes, inicio_so_ano: ini.soAno, fim: fim.iso, fim_so_mes: fim.soMes, fim_so_ano: fim.soAno });
  });
  const texto = montar({ nome: "Driele Mota Barbosa", cargoVaga: "Costureira", respostas, experiencias });
  assert.equal(texto, MODELO1_ESPERADO);
  assert.ok(!/bebe|socialmente/i.test(texto));
});

const MODELO2_ESPERADO = [
  "TECELÃO",
  "",
  "Rodrigo Ewalt Yek, 45 anos, divorciado, sem filhos, não fuma. Informou que não possui problemas de saúde e não faz uso de medicação controlada.",
  "Reside em Santa Bárbara d'Oeste – Conjunto Roberto Romano.",
  "",
  "Formação | Conhecimentos: Ensino médio completo pela E.E.P.S.G. Profª Luzia Baruque Kirche. Possui cursos de aperfeiçoamento em Tecelão Mata (Tavex Brasil), Prático de Controladoria, Prático de Gestão Empresarial e Negócios (FIESP e CIESP) e Informática Básica.",
  "",
  "Trabalho sem registro (diária ou freelancer): Atua atualmente como Freelancer, realizando Serviços Gerais em Metalúrgica, com diária de R$ 120,00.",
  "",
  "Trabalhou na empresa Covolan Indústria Têxtil Ltda como Tecelão III, durante 10 meses, no período de 02/10/2024 a 12/08/2025. Suas atividades envolviam a operação e monitoramento de teares industriais na fabricação de tecidos.",
  "Remuneração mensal: R$ 3.500,00.",
  "Motivo da saída: precisou sair por motivos pessoais.",
  "",
  "Trabalhou na empresa Nicoletti Indústria Têxtil como Tecelão, durante 8 meses, no período de 02/2023 a 10/2023. Suas atividades envolviam a preparação e operação de teares.",
  "Remuneração mensal: R$ 2.600,00.",
  "Motivo da saída: corte de funcionários.",
  "",
  "Trabalhou na empresa Tecelagem Jolitex Ltda como Tecelão, durante 5 meses, no período de 28/03/2022 a 16/08/2022. Suas atividades envolviam a operação de teares na produção de artigos têxteis.",
  "Remuneração: R$ 13,05 por hora.",
  "Motivo da saída: distância e encerramento de contrato temporário.",
  "",
  "Possui CNH categorias A/B e veículo próprio.",
].join("\n");

await ok("relatório (Modelo 2): formação, trabalho sem registro, datas só mm/aaaa, remuneração como digitada e CNH + veículo no último parágrafo", () => {
  const respostas = [
    R("idade", "texto", { texto: "45" }), R("estado_civil", "texto", { texto: "Divorciado" }), R("filhos", "sim_nao_texto", { sim: false }), R("fuma", "sim_nao", { sim: false }),
    R("saude_medicacao", "sim_nao_texto", { sim: false }), R("reside", "texto", { texto: "Santa Bárbara d'Oeste – Conjunto Roberto Romano" }),
    R("escolaridade", "texto", { texto: "Ensino médio completo pela E.E.P.S.G. Profª Luzia Baruque Kirche" }),
    R("cursos", "texto", { texto: "Possui cursos de aperfeiçoamento em Tecelão Mata (Tavex Brasil), Prático de Controladoria, Prático de Gestão Empresarial e Negócios (FIESP e CIESP) e Informática Básica." }),
    R("trabalho_sem_registro", "sim_nao_texto", { sim: true, texto: "Atua atualmente como Freelancer, realizando Serviços Gerais em Metalúrgica, com diária de R$ 120,00" }),
    R("cnh", "sim_nao_texto", { sim: true, texto: "A/B" }), R("veiculo_proprio", "sim_nao", { sim: true }),
  ];
  const experiencias = [
    X("a", { empresa: "Tecelagem Jolitex Ltda", cargo: "Tecelão", remuneracao: "R$ 13,05 por hora", atividades: "Suas atividades envolviam a operação de teares na produção de artigos têxteis", motivo_saida: "distância e encerramento de contrato temporário", inicio: "2022-03-28", fim: "2022-08-16" }),
    X("b", { empresa: "Nicoletti Indústria Têxtil", cargo: "Tecelão", remuneracao: "2600", atividades: "Suas atividades envolviam a preparação e operação de teares", motivo_saida: "corte de funcionários", inicio: "2023-02-01", inicio_so_mes: true, fim: "2023-10-01", fim_so_mes: true }),
    X("c", { empresa: "Covolan Indústria Têxtil Ltda", cargo: "Tecelão III", remuneracao: "3500", atividades: "Suas atividades envolviam a operação e monitoramento de teares industriais na fabricação de tecidos", motivo_saida: "precisou sair por motivos pessoais", inicio: "2024-10-02", fim: "2025-08-12" }),
  ];
  assert.equal(montar({ nome: "Rodrigo Ewalt Yek", cargoVaga: "Tecelão", respostas, experiencias }), MODELO2_ESPERADO);
});

await ok("relatório: abertura e frases soltas — fuma, idade, filhos, saúde, cirurgia e 'mora com' aparecem (quando visíveis e respondidas); 'bebe' nunca, nem visível por engano", () => {
  const base = [R("idade", "texto", { texto: "28 anos" }), R("estado_civil", "texto", { texto: "CASADO" })];
  const fuma = montar({ nome: "Ana", respostas: [...base, R("fuma", "sim_nao", { sim: true })] });
  assert.ok(fuma.startsWith("Ana, 28 anos, casado, é fumante."), fuma);
  assert.ok(montar({ nome: "Ana", respostas: [...base, R("fuma", "sim_nao", { sim: false })] }).includes("28 anos, casado, não fuma."));
  assert.ok(!/vício/.test(montar({ nome: "Ana", respostas: base })), "sem resposta de 'fuma', a frase some (nunca se afirma sem a resposta)");
  const bebeVisivel = montar({ nome: "Ana", respostas: [...base, R("bebe", "sim_nao_texto", { sim: true, texto: "todo dia" }, true), R("fuma", "sim_nao", { sim: false })] });
  assert.ok(!/bebe|bebid|todo dia|álcool/i.test(bebeVisivel), "bebe não entra em hipótese nenhuma");
  assert.ok(montar({ nome: "Ana", respostas: [R("idade", "texto", { texto: "35" })] }).startsWith("Ana, 35 anos."), "só número ganha 'anos'");
  const filhos = (v: { sim?: boolean | null; texto?: string | null }) => montar({ nome: "Ana", respostas: [R("filhos", "sim_nao_texto", v)] });
  assert.equal(filhos({ sim: false }), "Ana, sem filhos.");
  assert.equal(filhos({ sim: true, texto: "3" }), "Ana, 3 filhos.");
  assert.equal(filhos({ sim: true, texto: "1" }), "Ana, 1 filho.");
  assert.equal(filhos({ sim: true, texto: "3 filhos" }), "Ana, 3 filhos.");
  assert.equal(filhos({ sim: true }), "Ana, possui filhos.");
  const saude = (v: { sim?: boolean | null; texto?: string | null }) => montar({ nome: "Ana", respostas: [R("saude_medicacao", "sim_nao_texto", v)] });
  assert.equal(saude({ sim: true, texto: "diabetes" }), "Ana. Informou problema de saúde ou uso de medicação controlada: diabetes.");
  assert.equal(saude({ sim: true }), "Ana. Informou problema de saúde ou uso de medicação controlada, sem detalhar.");
  const soltas = (rs: any[]) => montar({ nome: "Ana", respostas: rs });
  assert.equal(soltas([R("cirurgia_recente", "sim_nao_texto", { sim: false })]), "Ana. Informou que não fez cirurgia recente.");
  assert.equal(soltas([R("cirurgia_recente", "sim_nao_texto", { sim: true, texto: "apendicite em 2025" })]), "Ana. Informou que fez cirurgia recente: apendicite em 2025.");
  assert.equal(soltas([R("cirurgia_recente", "sim_nao_texto", { sim: true })]), "Ana. Informou que fez cirurgia recente.");
  assert.equal(soltas([R("mora_com", "texto", { texto: "a esposa e dois filhos" })]), "Ana. Mora com a esposa e dois filhos.");
  assert.equal(soltas([R("mora_com", "texto", { texto: "Mora com a mãe." })]), "Ana. Mora com a mãe.", "não repete 'Mora com'");
});

await ok("relatório: pergunta marcada como INTERNA some (fuma, saúde, cirurgia, mora com, reside, CNH...), mesmo que alguém entregue a resposta por engano", () => {
  const rs = [
    R("idade", "texto", { texto: "30" }), R("fuma", "sim_nao", { sim: true }, false), R("saude_medicacao", "sim_nao_texto", { sim: true, texto: "asma" }, false),
    R("cirurgia_recente", "sim_nao_texto", { sim: true, texto: "joelho" }, false), R("mora_com", "texto", { texto: "sozinho" }, false), R("reside", "texto", { texto: "Centro" }, false),
    R("cnh", "sim_nao_texto", { sim: true, texto: "B" }, false), R("veiculo_proprio", "sim_nao", { sim: true }, false), R("ultimo_registro", "texto", { texto: "Empresa Z" }, false),
    R("escolaridade", "texto", { texto: "Médio" }, false), R("trabalho_sem_registro", "sim_nao_texto", { sim: true, texto: "diária" }, false),
  ];
  const texto = montar({ nome: "Ana", respostas: rs });
  assert.equal(texto, "Ana, 30 anos.");
  for (const dado of ["asma", "joelho", "sozinho", "Centro", "Empresa Z", "Médio", "diária", "fumante", "CNH"]) assert.ok(!texto.includes(dado), dado);
});

await ok("relatório: formação, trabalho sem registro, último registro e CNH/veículo em todos os casos", () => {
  assert.equal(montar({ nome: "Ana", respostas: [R("escolaridade", "texto", { texto: "Ensino médio completo" })] }), "Ana.\n\nFormação | Conhecimentos: Ensino médio completo.");
  assert.equal(montar({ nome: "Ana", respostas: [R("cursos", "texto", { texto: "Informática básica" })] }), "Ana.\n\nFormação | Conhecimentos: Informática básica.");
  assert.equal(montar({ nome: "Ana", respostas: [R("trabalho_sem_registro", "sim_nao_texto", { sim: true })] }), "Ana.\n\nPossui trabalho sem registro.");
  assert.equal(montar({ nome: "Ana", respostas: [R("trabalho_sem_registro", "sim_nao_texto", { sim: false, texto: "x" })] }), "Ana.", "Não: omite");
  assert.equal(montar({ nome: "Ana", respostas: [R("ultimo_registro", "texto", { texto: "Empresa Z, em 2024." })] }), "Ana.\n\nÚltimo registro em carteira: Empresa Z, em 2024.");
  const hab = (cnh: any, veic: any) => montar({ nome: "Ana", respostas: [...(cnh ? [R("cnh", "sim_nao_texto", cnh)] : []), ...(veic ? [R("veiculo_proprio", "sim_nao", veic)] : [])] }).split("\n\n").pop();
  assert.equal(hab({ sim: true, texto: "B" }, { sim: true }), "Possui CNH categoria B e veículo próprio.");
  assert.equal(hab({ sim: true, texto: "B" }, { sim: false }), "Possui CNH categoria B, mas não possui veículo próprio.");
  for (const digitado of ["B", "CNH B", "Tipo B", "cnh categoria b", "B."]) assert.equal(hab({ sim: true, texto: digitado }, { sim: true }), "Possui CNH categoria B e veículo próprio.", digitado);
  for (const digitado of ["A/B", "A e B", "A, B", "CNH A/B", "Tipo A e B"]) assert.equal(hab({ sim: true, texto: digitado }, { sim: true }), "Possui CNH categorias A/B e veículo próprio.", digitado);
  assert.equal(hab({ sim: true, texto: "B" }, null), "Possui CNH categoria B.");
  assert.equal(hab({ sim: true, texto: "C e E" }, { sim: true }), "Possui CNH categorias C/E e veículo próprio.", "'E' maiúsculo é a categoria E");
  assert.equal(hab({ sim: true, texto: "B vencida" }, { sim: true }), "Possui CNH B vencida e veículo próprio.", "texto livre: como digitado, sem repetir CNH");
  assert.equal(hab({ sim: true, texto: "CNH vencida" }, null), "Possui CNH vencida.");
  assert.equal(hab({ sim: true }, { sim: true }), "Possui CNH e veículo próprio.");
  assert.equal(hab({ sim: false }, { sim: true }), "Não possui CNH, mas possui veículo próprio.");
  assert.equal(hab({ sim: false }, { sim: false }), "Não possui CNH nem veículo próprio.");
  assert.equal(hab({ sim: false }, null), "Não possui CNH.");
  assert.equal(hab(null, { sim: true }), "Possui veículo próprio.");
  assert.equal(montar({ nome: "Ana", respostas: [] }), "Ana.");
});

await ok("relatório: experiência — sem datas, fim vazio ('até o momento'), mm/aaaa, atividades vazias, remuneração só número, ordem da mais recente para a mais antiga", () => {
  const um = (o: Record<string, unknown>) => montar({ nome: "Ana", experiencias: [X("x", { empresa: "Acme", cargo: "Auxiliar", ...o })] }).split("\n\n").pop();
  assert.equal(um({ atividades: "Responsável pela limpeza" }), "Trabalhou na empresa Acme como Auxiliar. Responsável pela limpeza.", "sem datas: omite o trecho");
  assert.equal(um({}), "Trabalhou na empresa Acme como Auxiliar.", "atividades vazias: sem sobra");
  assert.equal(um({ inicio: "2023-03-01", inicio_so_mes: true }), "Trabalhou na empresa Acme como Auxiliar desde 03/2023, até o momento.");
  assert.equal(um({ inicio: "2023-03-15" }), "Trabalhou na empresa Acme como Auxiliar desde 15/03/2023, até o momento.");
  assert.equal(um({ inicio: "2023-03-01", inicio_so_mes: true, fim: "2023-09-01", fim_so_mes: true }), "Trabalhou na empresa Acme como Auxiliar, durante 6 meses, no período de 03/2023 a 09/2023.");
  assert.equal(um({ fim: "2023-09-01", fim_so_mes: true }), "Trabalhou na empresa Acme como Auxiliar.", "só o fim: sem início não dá para dizer o período");
  assert.equal(um({ remuneracao: "1300" }), "Trabalhou na empresa Acme como Auxiliar.\nRemuneração mensal: R$ 1.300,00.");
  assert.equal(um({ remuneracao: "1.300", motivo_saida: "Fim do contrato" }), "Trabalhou na empresa Acme como Auxiliar.\nRemuneração mensal: R$ 1.300,00.\nMotivo da saída: Fim do contrato.");
  assert.equal(um({ remuneracao: "13,05 por hora" }), "Trabalhou na empresa Acme como Auxiliar.\nRemuneração: R$ 13,05 por hora.", "por hora: não é 'mensal'");
  assert.equal(um({ remuneracao: "120 diária" }), "Trabalhou na empresa Acme como Auxiliar.\nRemuneração: R$ 120,00 diária.");
  assert.equal(um({ remuneracao: "a combinar" }), "Trabalhou na empresa Acme como Auxiliar.\nRemuneração mensal: a combinar.", "valor não entendido fica como digitado");
  for (const [digitado, esperado] of [
    ["1300", "R$ 1.300,00"], ["1300 reais", "R$ 1.300,00"], ["R$1300", "R$ 1.300,00"], ["R$ 1300", "R$ 1.300,00"], ["R$ 1.300", "R$ 1.300,00"], ["1.300,50", "R$ 1.300,50"],
    ["1300,5", "R$ 1.300,50"], ["2173", "R$ 2.173,00"], ["1234567", "R$ 1.234.567,00"], ["R$ 2.100", "R$ 2.100,00"], ["1300.50", "R$ 1.300,50"], ["1300.", "R$ 1.300,00"],
    ["13,05 por hora", "R$ 13,05 por hora"], ["120 diária", "R$ 120,00 diária"], ["R$ 120 ao dia", "R$ 120,00 ao dia"], ["800 semanal", "R$ 800,00 semanal"],
    ["a combinar", "a combinar"], ["2 mil", "2 mil"], ["salário mínimo", "salário mínimo"], ["1300 + comissão", "1300 + comissão"], ["1 milhão", "1 milhão"],
  ] as const) assert.equal(REL.formatarRemuneracao(digitado), esperado, digitado);
  assert.equal(REL.linhaRemuneracao("1.300,00"), "Remuneração mensal: R$ 1.300,00.");
  assert.equal(REL.linhaRemuneracao("R$ 120 ao dia"), "Remuneração: R$ 120,00 ao dia.");

  const ordem = montar({
    nome: "Ana",
    experiencias: [
      X("sem", { empresa: "SemData", cargo: "C" }),
      X("velha", { empresa: "Velha", cargo: "C", inicio: "2015-01-01", fim: "2016-01-01" }),
      X("atual", { empresa: "Atual", cargo: "C", inicio: "2024-01-01" }),
      X("recente", { empresa: "Recente", cargo: "C", inicio: "2019-01-01", fim: "2022-01-01" }),
    ],
  });
  assert.deepEqual([...ordem.matchAll(/empresa (\w+)/g)].map((m) => m[1]), ["Atual", "Recente", "Velha", "SemData"]);
});

await ok("período: interpretar dd/mm/aaaa e mm/aaaa, recusar o resto; tempo arredondado (15 dias sobe um mês); fim antes do início", () => {
  assert.deepEqual(PER.interpretarPeriodo("14/03/2022"), { ok: true, valor: { iso: "2022-03-14", soMes: false, soAno: false } });
  assert.deepEqual(PER.interpretarPeriodo("3/2022"), { ok: true, valor: { iso: "2022-03-01", soMes: true, soAno: false } });
  assert.deepEqual(PER.interpretarPeriodo("03/2022"), { ok: true, valor: { iso: "2022-03-01", soMes: true, soAno: false } });
  assert.deepEqual(PER.interpretarPeriodo("  "), { ok: true, valor: null });
  for (const ruim of ["31/02/2022", "13/2022", "00/2022", "32/01/2022", "abc", "1/1/22", "14-03-2022", "14/03/1800"]) assert.equal(PER.interpretarPeriodo(ruim).ok, false, ruim);
  assert.equal(PER.formatarData("2022-03-14", false), "14/03/2022");
  assert.equal(PER.formatarData("2022-03-01", true), "03/2022");
  const t = (a: string, b: string) => PER.formatarTempo(PER.mesesEntre(PER.interpretarPeriodo(a).valor, PER.interpretarPeriodo(b).valor));
  assert.equal(t("14/03/2022", "18/07/2025"), "3 anos e 4 meses");
  assert.equal(t("21/09/2020", "01/04/2021"), "6 meses");
  assert.equal(t("16/08/2018", "13/01/2020"), "1 ano e 5 meses");
  assert.equal(t("01/01/2020", "14/01/2020"), "menos de 1 mês", "14 dias");
  assert.equal(t("01/01/2020", "16/01/2020"), "1 mês", "15 dias ou mais sobe");
  assert.equal(t("01/01/2020", "01/01/2021"), "1 ano");
  assert.equal(t("01/01/2020", "01/01/2022"), "2 anos");
  assert.equal(t("01/2020", "01/2021"), "1 ano", "só mês: diferença de meses");
  assert.equal(t("02/2023", "10/2023"), "8 meses");
  assert.ok(PER.fimAntesDoInicio(PER.interpretarPeriodo("10/05/2022").valor, PER.interpretarPeriodo("09/05/2022").valor));
  assert.ok(!PER.fimAntesDoInicio(PER.interpretarPeriodo("10/05/2022").valor, PER.interpretarPeriodo("05/2022").valor), "mesmo mês, só mês: não é erro");
  assert.ok(PER.fimAntesDoInicio(PER.interpretarPeriodo("05/2022").valor, PER.interpretarPeriodo("04/2022").valor));
});

await ok("período só com o ano: '1998' e ' 1998 ' valem (1º de janeiro + marca de ano); '98', '1800', '2999', 'abril de 2022', '2 anos' são recusados; fim antes do início respeita a menor precisão", () => {
  const p = (t: string) => PER.interpretarPeriodo(t).valor;
  assert.deepEqual(PER.interpretarPeriodo("1998"), { ok: true, valor: { iso: "1998-01-01", soMes: false, soAno: true } });
  assert.deepEqual(PER.interpretarPeriodo(" 1998 "), { ok: true, valor: { iso: "1998-01-01", soMes: false, soAno: true } });
  assert.deepEqual(PER.interpretarPeriodo("03/2022"), { ok: true, valor: { iso: "2022-03-01", soMes: true, soAno: false } });
  assert.deepEqual(PER.interpretarPeriodo("14/03/2022"), { ok: true, valor: { iso: "2022-03-14", soMes: false, soAno: false } });
  for (const ruim of ["98", "1800", "1949", "2999", "abril de 2022", "2 anos", "199", "19988", "1998.", "ano 1998", "-1998"]) assert.equal(PER.interpretarPeriodo(ruim).ok, false, ruim);
  assert.equal(PER.interpretarPeriodo("1950").ok, true, "1950 é o menor ano aceito");
  assert.equal(PER.interpretarPeriodo("2030", 2030).ok, true, "o ano atual vale");
  assert.equal(PER.interpretarPeriodo("2031", 2030).ok, false, "depois do ano atual não");
  assert.equal(PER.interpretarPeriodo("").ok && PER.interpretarPeriodo("").valor === null, true, "vazio continua sendo 'sem data'");
  assert.match(PER.MENSAGEM_PERIODO_INVALIDO, /Use dd\/mm\/aaaa, mm\/aaaa ou só o ano com 4 números/);

  assert.deepEqual(["1998", "03/2022", "14/03/2022"].map((t) => PER.precisaoDe(p(t))), ["ano", "mes", "dia"]);
  assert.equal(PER.formatarData("1998-01-01", false, true), "1998");
  assert.equal(PER.formatarData("1998-01-01", true, false), "01/1998");
  assert.equal(PER.formatarData("2022-03-14", false), "14/03/2022", "sem o 3º argumento continua valendo");

  assert.ok(PER.fimAntesDoInicio(p("2022"), p("2021")));
  assert.ok(!PER.fimAntesDoInicio(p("2022"), p("2022")));
  assert.ok(!PER.fimAntesDoInicio(p("2022"), p("03/2022")), "ano contra ano: mesmo ano não é erro");
  assert.ok(!PER.fimAntesDoInicio(p("14/03/2022"), p("2022")));
  assert.ok(PER.fimAntesDoInicio(p("14/03/2022"), p("2021")));
  assert.ok(PER.fimAntesDoInicio(p("05/2022"), p("04/2022")), "mês contra mês");
  assert.ok(!PER.fimAntesDoInicio(p("10/05/2022"), p("05/2022")));

  assert.equal(PER.tempoCalculavel(p("03/2022"), p("10/2022")), true);
  assert.equal(PER.tempoCalculavel(p("14/03/2022"), p("18/07/2025")), true);
  assert.equal(PER.tempoCalculavel(p("1998"), p("10/2022")), false);
  assert.equal(PER.tempoCalculavel(p("03/2022"), p("2022")), false);
  assert.equal(PER.tempoCalculavel(p("1998"), p("2022")), false);
});

await ok("relatório com o ano: período na precisão digitada; tempo SÓ com dia ou mês nos dois lados ('1998 a 2022' sem 'durante'); fim vazio + início ano = 'desde 1998, até o momento'", () => {
  const um = (o: Record<string, unknown>) => montar({ nome: "Ana", experiencias: [X("x", { empresa: "Acme", cargo: "Auxiliar", ...o })] }).split("\n\n").pop();
  const base = "Trabalhou na empresa Acme como Auxiliar";
  assert.equal(um({ inicio: "1998-01-01", inicio_so_ano: true, fim: "2022-01-01", fim_so_ano: true }), `${base}, no período de 1998 a 2022.`);
  assert.equal(um({ inicio: "2015-01-01", inicio_so_ano: true, fim: "2018-06-01", fim_so_mes: true }), `${base}, no período de 2015 a 06/2018.`, "início ano + fim mês: sem tempo");
  assert.equal(um({ inicio: "2015-01-01", inicio_so_ano: true, fim: "2018-06-14" }), `${base}, no período de 2015 a 14/06/2018.`, "início ano + fim dia: sem tempo");
  assert.equal(um({ inicio: "2020-03-01", inicio_so_mes: true, fim: "2022-01-01", fim_so_ano: true }), `${base}, no período de 03/2020 a 2022.`, "início mês + fim ano: sem tempo");
  assert.equal(um({ inicio: "2020-03-14", fim: "2022-01-01", fim_so_ano: true }), `${base}, no período de 14/03/2020 a 2022.`);
  assert.equal(um({ inicio: "2022-03-01", inicio_so_mes: true, fim: "2022-10-01", fim_so_mes: true }), `${base}, durante 7 meses, no período de 03/2022 a 10/2022.`, "mês e mês: com tempo");
  assert.equal(um({ inicio: "2022-03-14", fim: "2025-07-18" }), `${base}, durante 3 anos e 4 meses, no período de 14/03/2022 a 18/07/2025.`);
  assert.equal(um({ inicio: "1998-01-01", inicio_so_ano: true }), `${base} desde 1998, até o momento.`);
  assert.equal(um({ inicio: "1998-01-01", inicio_so_ano: true, atividades: "Responsável pela limpeza", remuneracao: "1300" }), `${base} desde 1998, até o momento. Responsável pela limpeza.\nRemuneração mensal: R$ 1.300,00.`);
  assert.equal(um({ fim: "2022-01-01", fim_so_ano: true }), `${base}.`, "só o fim: continua sem período");

  // Ordem: mais recente primeiro pela data guardada; empate verdadeiro mantém a ordem digitada.
  const ordem = montar({
    nome: "Ana",
    experiencias: [
      X("c", { empresa: "Antiga", cargo: "C", inicio: "2000-01-01", inicio_so_ano: true, fim: "2005-01-01", fim_so_ano: true }),
      X("z1", { empresa: "Empate1", cargo: "C", inicio: "2008-01-01", inicio_so_ano: true, fim: "2010-01-01", fim_so_ano: true }),
      X("z2", { empresa: "Empate2", cargo: "C", inicio: "2008-01-01", inicio_so_ano: true, fim: "2010-01-01", fim_so_ano: true }),
      X("a", { empresa: "Atual", cargo: "C", inicio: "2024-01-01", inicio_so_ano: true }),
      X("m", { empresa: "Meio", cargo: "C", inicio: "2012-05-01", inicio_so_mes: true, fim: "2018-01-01", fim_so_ano: true }),
    ],
  });
  assert.deepEqual([...ordem.matchAll(/empresa (\w+)/g)].map((m) => m[1]), ["Atual", "Meio", "Empate1", "Empate2", "Antiga"]);
  assert.ok(!/durante/.test(ordem), "nenhuma delas tem tempo calculável");
});

await ok("relatório fluxo (Modelo 1 pela API): finalizar com a IA fora do ar sai com os textos digitados, no padrão; resumo_ia e resumo_gerado_em gravados", async () => {
  const db = cenarioRelatorio();
  db.tabelas.vagas[0].titulo = "Costureira";
  db.tabelas.candidatos[0].nome_completo = "Driele Mota Barbosa";
  const ini = await iniciar(db);
  const id = ini.corpo.data.id as string;
  const pat = await chamar(ENTREVISTA.PATCH, {
    metodo: "PATCH", params: { id },
    corpo: corpoRespostas(db, {
      idade: { texto: "35" }, estado_civil: { texto: "Solteira" }, filhos: { sim: false }, fuma: { sim: false }, bebe: { sim: true, texto: "socialmente" }, saude_medicacao: { sim: false },
      reside: { texto: "Santa Bárbara d'Oeste no bairro Planalto do Sol" }, trabalho_sem_registro: { sim: true, texto: "realiza entregas pelo Mercado Livre" },
    }),
  });
  assert.equal(pat.status, 200);
  for (const e of MODELO1_EXPERIENCIAS) {
    const x = await addExp(id);
    assert.equal((await patchExp(id, [{ id: x.id, ...e }])).status, 200);
  }
  respostaIa = () => new Error("IA fora do ar");
  const logs = await comLogs(async () => {
    const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
    assert.equal(r.status, 200);
    assert.equal(r.corpo.resumo_ok, true, "o relatório sai mesmo com a IA fora do ar");
  });
  const e = db.tabelas.entrevistas_candidato[0];
  assert.equal(e.status, "finalizada");
  assert.equal(conferir(e.resumo_ia), MODELO1_ESPERADO);
  assert.ok(e.resumo_gerado_em);
  assert.equal(chamadasIa.length, 1, "uma única chamada à IA para todos os textos");
  assert.ok(logs.every((l) => !/Fazzolin|costura|Mercado|Driele/i.test(l)), "o log não leva conteúdo");
});

await ok("relatório fluxo: a IA fora do ar não impede nada — sai o texto fixo; 'é fumante' vem do sistema (sem 'Candidato fumante' no fim); 'bebe' nunca", async () => {
  const db = cenarioRelatorio();
  db.tabelas.candidatos[0].nome_completo = "Fulano ZZTEST da Silva";
  const id = await entrevistaPreenchida(db);
  respostaIa = () => new Error("IA fora do ar");
  const logs = await comLogs(async () => {
    const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
    assert.equal(r.status, 200);
    assert.equal(r.corpo.resumo_ok, true);
    assert.equal(r.corpo.data.resumo_ia, db.tabelas.entrevistas_candidato[0].resumo_ia);
  });
  const e = db.tabelas.entrevistas_candidato[0];
  assert.equal(e.status, "finalizada");
  assert.ok(e.finalizada_em);
  assert.equal(conferir(e.resumo_ia), "OPERADOR A\n\nFulano ZZTEST da Silva, 28 anos, casado, é fumante. Informou problema de saúde ou uso de medicação controlada: hipertensão.\n\nPossui CNH categoria B.");
  assert.ok(!e.resumo_ia.includes("Candidato fumante"));
  assert.ok(!/bebe|socialmente/i.test(e.resumo_ia));
  assert.equal(chamadasIa.length, 1, "uma única chamada (e, fora do ar, sem segunda tentativa)");
  assert.deepEqual(logs, ["[entrevistaRelatorio] IA indisponível: textos fixos mantidos"], "log só com o aviso");
  assert.ok(e.resumo_gerado_em);
  assert.ok(auditoria(db).some((a: any) => a.acao === "entrevista_finalizada" && a.entidade_id === id));
});

await ok("IA: recebe os FATOS de cada parágrafo (nome incluído), um bloco por parágrafo, e NADA interno: 'Bebe?' nunca vai; prompt com as regras; texto narrado entra no relatório", async () => {
  const db = cenarioRelatorio();
  db.tabelas.candidatos[0].nome_completo = "Fulano ZZTEST da Silva";
  const { id } = await entrevistaComExperiencias(db);
  await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { trabalho_sem_registro: { sim: true, texto: "Diária de pedreiro" } }) });
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.status, 200);
  assert.equal(chamadasIa.length, 1, "UMA chamada para todos os blocos");
  const enviado = JSON.parse(chamadasIa[0].corpo);
  assert.equal(enviado.model, "claude-haiku-4-5-20251001", "mesma IA que a plataforma já usa");
  assert.ok(enviado.max_tokens >= 2000);
  const entrada = JSON.parse(enviado.messages[0].content);
  assert.deepEqual(entrada.blocos.map((b: { id: string }) => b.id), ["abertura", "sem_registro_e_carteira", "exp_1", "exp_2"], "CNH e veículo são texto fixo: não vão à IA");
  const bloco = (bid: string) => entrada.blocos.find((b: { id: string }) => b.id === bid).fatos;
  assert.deepEqual(bloco("abertura"), [
    "Nome: Fulano ZZTEST da Silva", "Idade: 28 anos", "Estado civil: casado", "Fumo: é fumante",
    "Respondeu SIM à pergunta combinada sobre problema de saúde ou uso de medicação controlada. Detalhe informado: hipertensão.",
  ]);
  assert.deepEqual(entrada.blocos.find((b: { id: string }) => b.id === "abertura").instrucoes, [LIB_REL.INSTRUCAO_SAUDE_COMBINADA], "a pergunta combinada leva a instrução extra");
  assert.equal(entrada.blocos.find((b: { id: string }) => b.id === "exp_1").instrucoes, undefined);
  assert.deepEqual(bloco("sem_registro_e_carteira"), ["Trabalho sem registro (diária ou freelancer): sim, detalhe: Diária de pedreiro"]);
  assert.deepEqual(bloco("exp_1"), [
    "Empresa: Metalúrgica Acme", "Cargo: Operador de máquinas", "Período: de 14/03/2022 a 18/07/2025", "Tempo na empresa: 3 anos e 4 meses",
    "Atividades: Operava prensa e conferia peças",
  ]);
  const tudo: string = enviado.messages[0].content; // só o que vai à IA como pedido
  for (const proibido of ["Remuneração", "2.100", "2100", "1.800", "Motivo da saída", "Fim do contrato de experiência", "Mudou de cidade", "CNH", "Veículo", "Reside", "Santa Bárbara"]) assert.ok(!tudo.includes(proibido), `a IA não recebe: ${proibido}`);
  assert.ok(!/bebe|socialmente|álcool|bebid/i.test(tudo), "pergunta interna fora do que vai à IA");
  assert.ok(!tudo.includes("Operador A"), "o título (cargo da vaga) não passa pela IA");
  assert.ok(!/bebe|álcool|bebid/i.test(enviado.system), "nem o prompt fala da pergunta interna");
  for (const regra of [
    "terceira pessoa", "sem tom de formulário, sem barras", "informou que", "relatou que", "contou que", "SOMENTE os fatos recebidos", "Não omita nenhum fato recebido",
    "visicula", "exatamente como recebidos", "Não avalie a pessoa", 'Nunca use "o candidato" nem "a candidata"', "Trabalhou na empresa X como Y",
    "Rodrigo Ewalt Yek, 45 anos, divorciado, sem filhos.", "Covolan Indústria Têxtil Ltda", "Suas atividades envolviam", "Era responsável por", "Atuava na", "SOMENTE o que foi digitado", "Atualmente", "Formação | Conhecimentos:",
  ]) assert.ok(enviado.system.includes(regra), `o prompt traz: ${regra}`);
  for (const velho of ["A remuneração era de", "Saiu da empresa por", "O motivo da saída foi"]) assert.ok(!enviado.system.includes(velho), `o prompt não pede mais: ${velho}`);
  const texto = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(texto.startsWith("OPERADOR A\n\nNARRADO Nome: Fulano ZZTEST da Silva. Idade: 28 anos."), "título fixo e depois a narração da IA");
  assert.ok(texto.includes("NARRADO Empresa: Metalúrgica Acme. Cargo: Operador de máquinas. Período: de 14/03/2022 a 18/07/2025. Tempo na empresa: 3 anos e 4 meses."));
  assert.ok(texto.includes("Atividades: Operava prensa e conferia peças.\nRemuneração mensal: R$ 2.100,00.\nMotivo da saída: Fim do contrato de experiência."), "remuneração e motivo são linhas fixas abaixo da narração");
  assert.ok(texto.endsWith("Possui CNH categoria B."), "CNH fixa no fim");
  assert.equal(texto.split("\n\n").length, 6, "título + 5 parágrafos, um por bloco");
});

// Reprova só o bloco `alvo`: devolve a narração boa de todos, com o texto do alvo alterado por `estraga`.
const narracaoComBloco = (alvo: string, estraga: (t: string) => string) => (e: EntradaIa) => {
  const o = JSON.parse(narracao(e));
  if (o[alvo]) o[alvo] = estraga(o[alvo]);
  return JSON.stringify(o);
};

await ok("IA: bloco com número novo, empresa trocada, palavra capitalizada nova, palavra proibida, 'candidato/candidata', bebida, 'ela/ele' ou recomendação cai no TEXTO FIXO; os outros blocos seguem narrados; 2ª tentativa só do reprovado; o log leva só id e regra", async () => {
  const casos: { nome: string; estraga: (t: string) => string; regra: string }[] = [
    { nome: "número novo", estraga: (t) => `${t} Trabalhava em 7 turnos.`, regra: "numeros" },
    { nome: "número a menos", estraga: (t) => t.replaceAll("3 anos e 4 meses", "muito tempo").replace("Tempo na empresa", "Tempo"), regra: "numeros" },
    { nome: "empresa trocada", estraga: (t) => t.replaceAll("Metalúrgica Acme", "Metalúrgica Zeta"), regra: "literal_ausente" },
    { nome: "período mudado de forma", estraga: (t) => t.replaceAll("14/03/2022", "14 de março de 2022"), regra: "numeros" },
    { nome: "palavra capitalizada nova", estraga: (t) => `${t} Atendia clientes da Mercedes.`, regra: "palavra_nova" },
    { nome: "candidato", estraga: (t) => `${t} O candidato era pontual.`, regra: "candidato" },
    { nome: "candidata", estraga: (t) => `${t} A candidata chegava cedo.`, regra: "candidato" },
    { nome: "desligado", estraga: (t) => `${t} Foi desligado da empresa.`, regra: "desligado" },
    { nome: "bebida", estraga: (t) => `${t} Gostava de bebida nos fins de semana.`, regra: "bebida" },
    { nome: "ela/ele", estraga: (t) => `${t} Ela gostava do trabalho.`, regra: "genero_pronome" },
    { nome: "recomendação", estraga: (t) => `${t} Recomendo a pessoa para a vaga.`, regra: "recomendacao" },
    { nome: "tamanho", estraga: (t) => `${t} ${"e ainda fazia outras coisas importantes na empresa ".repeat(20)}`, regra: "tamanho" },
  ];
  for (const c of casos) {
    const db = cenarioRelatorio();
    const { id } = await entrevistaComExperiencias(db);
    respostaIa = narracaoComBloco("exp_1", c.estraga);
    const logs = await comLogs(async () => { assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).corpo.resumo_ok, true); });
    const texto = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
    assert.ok(texto.includes("Trabalhou na empresa Metalúrgica Acme como Operador de máquinas, durante 3 anos e 4 meses, no período de 14/03/2022 a 18/07/2025. Operava prensa e conferia peças."), `${c.nome}: o bloco reprovado vira o texto fixo`);
    assert.ok(!/Mercedes|Zeta|turnos|Recomendo|bebida|candidat|desligad|Ela gostava|muito tempo|14 de março|outras coisas/i.test(texto), `${c.nome}: nada do texto reprovado fica`);
    assert.ok(texto.includes("NARRADO Nome: Fulano") || texto.includes("NARRADO Nome:"), `${c.nome}: o bloco da abertura segue narrado`);
    assert.ok(texto.includes("NARRADO Empresa: Transportadora Beta"), `${c.nome}: o outro bloco de experiência segue narrado`);
    assert.equal(chamadasIa.length, 2, `${c.nome}: segunda tentativa`);
    const segunda = JSON.parse(JSON.parse(chamadasIa[1].corpo).messages[0].content);
    assert.deepEqual(segunda.blocos.map((b: { id: string }) => b.id), ["exp_1"], `${c.nome}: a 2ª tentativa leva só o reprovado`);
    assert.match(JSON.parse(chamadasIa[1].corpo).system, /ATENÇÃO: a versão anterior destes blocos foi recusada/);
    assert.deepEqual(logs.map((l) => l.replace(/^\[entrevistaRelatorio\] narração recusada \(tentativa (\d)\), bloco (\w+), regra: /, "$1 $2 ")), [`1 exp_1 ${c.regra}`, `2 exp_1 ${c.regra}`], c.nome);
    assert.ok(logs.every((l) => !/Acme|Mercedes|Zeta|Fulano|prensa/i.test(l)), `${c.nome}: log sem conteúdo`);
  }
});

await ok("IA: bloco reprovado na 1ª vez e aprovado na 2ª usa a narração da 2ª tentativa; quem foi aprovado na 1ª não é enviado de novo", async () => {
  const db = cenarioRelatorio();
  const { id } = await entrevistaComExperiencias(db);
  let chamada = 0;
  respostaIa = (e) => { chamada++; return chamada === 1 ? narracaoComBloco("exp_2", (t) => `${t} Foram 9 dias.`)(e) : narracao(e); };
  const logs = await comLogs(async () => { await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } }); });
  const texto = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(texto.includes("NARRADO Empresa: Transportadora Beta"), "narração da 2ª tentativa");
  assert.ok(!texto.includes("9 dias") && !texto.includes("06/2021. Carga e descarga."));
  assert.equal(chamadasIa.length, 2);
  assert.deepEqual(JSON.parse(JSON.parse(chamadasIa[1].corpo).messages[0].content).blocos.map((b: { id: string }) => b.id), ["exp_2"]);
  assert.equal(logs.length, 1);
});

await ok("IA: resposta inválida (não é JSON, bloco faltando, JSON de lista) ou IA fora do ar = relatório inteiro no texto fixo, o relatório sai, e 'Gerar relatório' refaz depois", async () => {
  const db = cenarioRelatorio();
  const { id } = await entrevistaComExperiencias(db);
  const finalizar = async () => (await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).corpo;
  const final = () => conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  const regras = (logs: string[]) => logs.map((l) => l.slice(l.lastIndexOf(" ") + 1));
  const TODOS_FIXOS = (t: string) => !t.includes("NARRADO") && t.includes("Trabalhou na empresa Metalúrgica Acme") && t.includes("Informou problema de saúde ou uso de medicação controlada: hipertensão.");

  respostaIa = () => "Aqui está o resumo: tudo certo.";
  let logs = await comLogs(async () => { assert.equal((await finalizar()).resumo_ok, true); });
  assert.ok(TODOS_FIXOS(final()));
  assert.equal(chamadasIa.length, 2, "tentou de novo uma vez só");
  assert.ok(regras(logs).every((r) => r === "json_invalido") && logs.length === 6, "3 blocos x 2 tentativas, só o nome da regra");

  chamadasIa.length = 0;
  respostaIa = (e) => JSON.stringify({ [e.blocos[0].id]: "NARRADO só um" });
  logs = await comLogs(async () => { await finalizar(); });
  assert.ok(regras(logs).includes("vazio"), "bloco que a IA não devolveu = vazio");
  assert.ok(final().includes("Trabalhou na empresa Metalúrgica Acme"));

  respostaIa = () => JSON.stringify([{ id: "abertura", texto: "x" }]);
  logs = await comLogs(async () => { await finalizar(); });
  assert.ok(TODOS_FIXOS(final()));
  assert.ok(regras(logs).every((r) => r === "json_invalido" || r === "vazio"), "lista no lugar do objeto: nenhum bloco aprovado");

  chamadasIa.length = 0;
  respostaIa = () => new Error("IA fora do ar");
  logs = await comLogs(async () => { assert.equal((await finalizar()).resumo_ok, true); });
  assert.ok(TODOS_FIXOS(final()) && final().includes("Metalúrgica Acme"));
  assert.equal(chamadasIa.length, 1, "fora do ar: sem segunda tentativa");
  assert.ok(logs.length === 1 && !/IA fora do ar|prensa/i.test(logs[0]), "log só com o aviso, sem conteúdo nem mensagem de erro");

  respostaIa = narracao;
  assert.equal((await finalizar()).resumo_ok, true);
  assert.ok(final().includes("NARRADO Empresa: Metalúrgica Acme"), "o botão 'Gerar relatório' refaz com a IA de volta");
  assert.ok(auditoria(db).some((a: any) => a.acao === "entrevista_resumo_regerado"));
});

await ok("IA (validação direta): correção de ortografia é aceita (Hortolanida -> Hortolândia, visicula -> vesícula) e nome novo fora da tolerância não; palavra do próprio fato (inclusive 'descarte') passa", () => {
  const blocosDe = (respostas: any[], experiencias: any[] = []) => REL.montarBlocos({ nome: "Ana Souza", cargoVaga: null, respostas, experiencias }).blocos;
  const resid = blocosDe([R("cursos", "texto", { texto: "Curso de soldagem na escola Senai Hortolanida" })]).find((b: any) => b.id === "formacao");
  const valida = (b: any, t: string) => RIA.validarNarracoes([b], JSON.stringify({ [b.id]: t }));
  assert.deepEqual(valida(resid, "Fez curso de soldagem na escola Senai Hortolândia.").recusas, [], "correção ortográfica de cidade aceita");
  assert.deepEqual(valida(resid, "Fez curso de soldagem na escola Senai Hortolanida.").recusas, [], "como digitado também passa");
  assert.deepEqual(valida(resid, "Fez curso de soldagem na escola Senai Campinas.").recusas.map((r: any) => r.motivo), ["palavra_nova"], "cidade nova (longe demais) é recusada");
  assert.deepEqual(valida(resid, "Fez curso de soldagem na escola Senai Hortolândia. Estudou lá com Zé.").recusas.map((r: any) => r.motivo), ["palavra_nova"]);
  assert.deepEqual(valida(resid, "Formação | Conhecimentos: Fez curso de soldagem na escola Senai Hortolanida.").recusas.map((r: any) => r.motivo), ["rotulo_repetido"], "o rótulo é fixo: a IA não o repete");
  assert.deepEqual(valida(resid, "Formação  |  conhecimentos  fez curso de soldagem na escola Senai Hortolanida.").recusas.map((r: any) => r.motivo), ["rotulo_repetido"], "mesmo com espaço e caixa diferentes");
  const abertura = blocosDe([R("cirurgia_recente", "sim_nao_texto", { sim: true, texto: "retirada da visicula em 2024" })]).find((b: any) => b.id === "abertura");
  assert.deepEqual(valida(abertura, "Ana Souza informou que fez cirurgia recente, a retirada da vesícula em 2024.").recusas, [], "visicula -> vesícula aceito (e o número 2024 mantido)");
  assert.deepEqual(valida(abertura, "Ana Souza informou que fez cirurgia recente, a retirada da vesícula em 2023.").recusas.map((r: any) => r.motivo), ["numeros"]);
  assert.deepEqual(valida(abertura, "Informou que fez cirurgia recente, a retirada da vesícula em 2024.").recusas.map((r: any) => r.motivo), ["literal_ausente"], "o nome da pessoa tem que aparecer");
  const rec = blocosDe([], [X("x", { empresa: "Reciclagem Verde", cargo: "Auxiliar", atividades: "Responsável pelo descarte de resíduos da produção" })]).find((b: any) => b.id === "exp_1");
  assert.deepEqual(valida(rec, "Trabalhou na empresa Reciclagem Verde como Auxiliar. Suas atividades envolviam o descarte de resíduos gerados na produção.").recusas, [], "'descarte' solta não é recomendação");
  assert.deepEqual(valida(rec, "Trabalhou na empresa reciclagem verde como auxiliar. Cuidava do descarte de resíduos.").recusas, [], "empresa e cargo sem diferença de maiúsculas");
  assert.deepEqual(valida(rec, "Trabalhou na empresa Reciclagem Verde como Auxiliar. Cuidava do descarte de resíduos. Recomendo.").recusas.map((r: any) => r.motivo), ["recomendacao"]);
  const cand = blocosDe([], [X("y", { empresa: "Agência", cargo: "Atendente", atividades: "Atendia candidatos em processos seletivos" })]).find((b: any) => b.id === "exp_1");
  assert.deepEqual(valida(cand, "Trabalhou na empresa Agência como Atendente. Atendia candidatos em processos seletivos.").recusas, [], "a palavra que já está no fato digitado não é do relatório da IA");
  assert.deepEqual(RIA.validarNarracoes([rec], "```json\n" + JSON.stringify({ exp_1: "Trabalhou na empresa Reciclagem Verde como Auxiliar. Cuidava do descarte." }) + "\n```").recusas, [], "JSON dentro de ``` também é lido");
});

await ok("fatos: pergunta INTERNA some dos fatos (e do texto fixo); 'bebe', mesmo respondida Sim e entregue por engano, nunca vira fato; campo de experiência sem valor não vira fato", () => {
  const rs = [
    R("idade", "texto", { texto: "30" }), R("fuma", "sim_nao", { sim: true }, false), R("saude_medicacao", "sim_nao_texto", { sim: true, texto: "asma" }, false),
    R("cirurgia_recente", "sim_nao_texto", { sim: true, texto: "joelho" }, false), R("mora_com", "texto", { texto: "sozinho" }, false), R("reside", "texto", { texto: "Centro" }, false),
    R("cnh", "sim_nao_texto", { sim: true, texto: "B" }, false), R("ultimo_registro", "texto", { texto: "Empresa Z" }, false),
    R("bebe", "sim_nao_texto", { sim: true, texto: "cerveja aos domingos" }, true),
  ];
  const { blocos } = REL.montarBlocos({ nome: "Ana", cargoVaga: "Auxiliar", respostas: rs, experiencias: [] });
  assert.deepEqual(blocos.map((b: any) => b.id), ["abertura"], "só a abertura (nome e idade) sobrou");
  assert.deepEqual(blocos[0].fatos, ["Nome: Ana", "Idade: 30 anos"]);
  const tudo = JSON.stringify(blocos);
  for (const dado of ["asma", "joelho", "sozinho", "Centro", "Empresa Z", "fumante", "CNH", "cerveja", "domingos", "bebe"]) assert.ok(!tudo.includes(dado), dado);
  const comExp = REL.montarBlocos({ nome: null, cargoVaga: null, respostas: [], experiencias: [X("e", { empresa: "Acme", cargo: "Aux" })] }).blocos[0];
  assert.ok(!JSON.stringify(comExp).includes("Remuneração"), "campo sem valor (interno) não vira fato");
});

await ok("IA: entrevista sem nenhuma resposta visível nem experiência não gera relatório nem chama a IA", async () => {
  const db = cenario();
  const ini = await iniciar(db);
  const id = ini.corpo.data.id;
  await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { bebe: { sim: true, texto: "socialmente" } }) });
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, true);
  assert.equal(chamadasIa.length, 0);
  assert.equal(db.tabelas.entrevistas_candidato[0].resumo_ia, null);
});

// ── 7b. Trava de palavras (resumoViolaRegras) e segunda tentativa ─────────────
const BARRADOS = [
  "Recomendo contratar o candidato.",
  "Recomendamos a contratação do candidato.",
  "Não contratar.",
  "NÃO CONTRATAR",
  "nao contratar",
  "Não  contratar.",
  "O candidato deve ser contratado.",
  "Não deve ser contratada.",
  "Contratar o candidato é uma boa ideia.",
  "Contratação recomendada.",
  "Contrate.",
  "Indicado para a vaga.",
  "Está apto para a função.",
  "Perfil ideal para o cargo.",
  "Nota 8.",
  "Nota: 7,5 para o candidato.",
  "Avaliação 8/10.",
  "Pontuação alta.",
  "Bom candidato.",
  "Ótimo candidato para a empresa.",
  "Sugiro aprovar.",
  "Candidato não recomendado.",
  "Deve ser descartado.",
  "Recomendo descartar o candidato.",
];
const PASSAM = [
  "Trabalhou até o fim da contratação temporária.",
  "Possui carta de recomendação do último empregador.",
  "Foi indicada para o emprego por uma amiga.",
  "Foi recomendada por uma colega para a empresa.",
  "Foi contratado como auxiliar de produção em 2021.",
  "Atuou na contratação de novos funcionários no RH.",
  "Era responsável pela contratação temporária de operadores.",
  "Saiu porque o contrato terminou.",
  "Foi aprovado em processo seletivo anterior.",
  "Tirou nota máxima no curso.",
  "Tem 28 anos, é casado e possui CNH categoria B.",
  "Última remuneração de R$ 2.100 por mês.",
  "Saiu para cuidar do filho.",
  "Mora com a esposa e dois filhos.",
  "Era responsável pelo descarte de resíduos da produção.",
  "Fazia o descarte do material hospitalar.",
  "Emitia nota fiscal e conferia o estoque.",
];

await ok(`trava: ${BARRADOS.length} frases de recomendação/decisão/nota são BARRADAS (com a regra certa), com ou sem acento e maiúsculas`, () => {
  for (const f of BARRADOS) assert.equal(LIB.resumoViolaRegras(f), true, `deveria barrar: ${f}`);
  const regra = (t: string) => LIB.regraViolada(t);
  assert.equal(regra("Recomendo contratar o candidato."), "recomendacao");
  assert.equal(regra("Não contratar."), "nao_contratar");
  assert.equal(regra("O candidato deve ser contratado."), "decisao_contratar");
  assert.equal(regra("Indicado para a vaga."), "adequado_para_vaga");
  assert.equal(regra("Perfil ideal para o cargo."), "perfil_ideal");
  assert.equal(regra("Nota 8."), "nota");
  assert.equal(regra("Bom candidato."), "adjetivo_candidato");
  assert.equal(regra("Candidato não recomendado."), "recomendado");
});

await ok(`trava: ${PASSAM.length} frases legítimas (fatos ditos pelo candidato) PASSAM — inclusive "contratação temporária" e "carta de recomendação"`, () => {
  for (const f of PASSAM) assert.equal(LIB.resumoViolaRegras(f), false, `deveria passar: ${f} (regra: ${LIB.regraViolada(f)})`);
  assert.equal(LIB.regraViolada("Tem 28 anos."), null);
});

await ok("trava: falso positivo CONHECIDO e aceito ('tirou nota 10 no ENEM' é barrado; o analista gera de novo) e normalização de acento", () => {
  assert.equal(LIB.resumoViolaRegras("Tirou nota 10 no ENEM."), true);
  assert.equal(LIB.normalizarParaRegras("NÃO Contratação Ótimo"), "nao contratacao otimo");
  assert.ok(LIB.REGRAS_RESUMO.every((r: any) => r.nome && r.padrao instanceof RegExp));
  assert.equal(new Set(LIB.REGRAS_RESUMO.map((r: any) => r.nome)).size, LIB.REGRAS_RESUMO.length, "nomes de regra únicos (vão para o log)");
});

// ── 8. Edição depois de finalizar ────────────────────────────────────────────
await ok("editar depois de finalizar: permitido, refaz o relatório e audita quem/quando SEM copiar o conteúdo das respostas", async () => {
  const db = cenarioRelatorio();
  const id = await entrevistaPreenchida(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  chamadasIa.length = 0;
  respostaIa = () => new Error("IA fora do ar");

  logar(db, "sup1");
  const r = await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { idade: { texto: "31" }, saude_medicacao: { sim: false } }) });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, true);
  assert.equal(chamadasIa.length, 1, "o relatório é refeito (aqui com a IA fora do ar, sem segunda tentativa)");
  const e = db.tabelas.entrevistas_candidato[0];
  assert.equal(conferir(e.resumo_ia), "OPERADOR A\n\nFulano ZZTEST da Silva, 31 anos, casado, é fumante. Informou que não possui problemas de saúde e não faz uso de medicação controlada.\n\nPossui CNH categoria B.");
  assert.ok(!e.resumo_ia.includes("hipertensão"), "o relatório novo parte das respostas novas");
  assert.equal(e.editada_por, "u-sup1");
  assert.equal(e.editada_por_nome, "Nome u-sup1");
  assert.ok(e.editada_em);
  assert.equal(e.status, "finalizada");

  const log = auditoria(db).find((a: any) => a.acao === "entrevista_editada_apos_finalizar");
  assert.ok(log);
  assert.equal(log.usuario_id, "u-sup1");
  assert.deepEqual(log.detalhes.perguntas_alteradas.sort(), ["Possui algum problema de saúde? Faz uso de medicação controlada?", "Idade"].sort());
  assert.ok(!/hipertens|\b31\b|\b28\b/.test(JSON.stringify(log.detalhes)), "auditoria não guarda dado de saúde");

  // Salvar sem mudar nada não audita nem gasta IA.
  chamadasIa.length = 0;
  const n0 = auditoria(db).length;
  await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { idade: { texto: "31" } }) });
  assert.equal(chamadasIa.length, 0);
  assert.equal(auditoria(db).length, n0);
});

await ok("editar depois de finalizar com a IA fora do ar: o relatório é refeito com os textos digitados (nunca fica o antigo)", async () => {
  const db = cenarioRelatorio();
  const { id } = await entrevistaComExperiencias(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.ok(conferir(db.tabelas.entrevistas_candidato[0].resumo_ia).includes("NARRADO Empresa: Metalúrgica Acme"), "versão com a IA");
  respostaIa = () => new Error("fora do ar");
  const r = await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { cnh: { sim: false } }) });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, true);
  const texto = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(texto.includes("Operava prensa e conferia peças.") && !texto.includes("NARRADO"), "textos fixos");
  assert.ok(texto.includes("Não possui CNH.") && !texto.includes("Possui CNH B"), "o dado novo já está lá");
});

await ok("relatório: o texto antigo é APAGADO antes de gerar o novo (durante a chamada da IA já não existe texto velho para o cliente)", async () => {
  const db = cenarioRelatorio();
  const { id } = await entrevistaComExperiencias(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.ok(db.tabelas.entrevistas_candidato[0].resumo_ia);
  let visto: unknown = "a IA não foi chamada";
  respostaIa = (e) => { visto = db.tabelas.entrevistas_candidato[0].resumo_ia; return narracao(e); };
  await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { cnh: { sim: false } }) });
  assert.equal(visto, null);
  assert.ok(conferir(db.tabelas.entrevistas_candidato[0].resumo_ia).includes("Não possui CNH") && !conferir(db.tabelas.entrevistas_candidato[0].resumo_ia).includes("NARRADO CNH"));
});

// ── 9. Portal: alcance = a candidatura do cliente ─────────────────────────────
const CLI = { candidatoVagaId: CV1, clienteId: "C1" };
const V2 = "dddddddd-0000-4000-8000-000000000011"; // vaga de OUTRO cliente (C2)
const V3 = "dddddddd-0000-4000-8000-000000000012"; // vaga do C1 sem entrevista
const V4 = "dddddddd-0000-4000-8000-000000000013"; // vaga SEM cliente cadastrado
const CV2 = "dddddddd-0000-4000-8000-000000000004";
const CV3 = "dddddddd-0000-4000-8000-000000000005";
const CV4 = "dddddddd-0000-4000-8000-000000000006";

function cenarioPortal() {
  const db = cenario();
  db.tabelas.vagas.push(
    { id: V2, unidade_id: "U1", titulo: "Vaga do outro cliente", cliente_id: "C2" },
    { id: V3, unidade_id: "U1", titulo: "Vaga sem entrevista", cliente_id: "C1" },
    { id: V4, unidade_id: "U1", titulo: "Vaga sem cliente", cliente_id: null },
  );
  db.tabelas.candidatos_vagas.push(
    { id: CV2, candidato_id: CAND, vaga_id: V2, etapa: "entrevista_cliente" },
    { id: CV3, candidato_id: CAND, vaga_id: V3, etapa: "entrevista_cliente" },
    { id: CV4, candidato_id: CAND, vaga_id: V4, etapa: "entrevista_cliente" },
  );
  return db;
}
// Entrevista finalizada "de mentira" direto no banco em memória (para as outras candidaturas), com UMA resposta visível.
function entrevistaPronta(db: any, cvId: string, resumo: string, idade: string, finalizadaEm: string) {
  const eid = `ffffffff-0000-4000-8000-${String(db.tabelas.entrevistas_candidato.length + 1).padStart(12, "0")}`;
  db.tabelas.entrevistas_candidato.push({
    id: eid, candidato_id: CAND, candidato_vaga_id: cvId, status: "finalizada", ciente_candidato: true, ciente_texto: "x", ciente_em: finalizadaEm,
    finalizada_em: finalizadaEm, resumo_ia: resumo,
  });
  db.tabelas.entrevista_respostas.push({
    id: `ffffffff-0000-4000-8000-${String(900 + db.tabelas.entrevista_respostas.length).padStart(12, "0")}`, entrevista_id: eid, pergunta_id: null, ordem: 10, chave: "idade",
    pergunta_texto: "Idade", tipo_resposta: "texto", visivel_cliente: true, resposta_sim_nao: null, resposta_texto: idade,
  });
  return eid;
}

await ok("portal: o cliente vê SOMENTE o relatório e as etiquetas: nenhuma pergunta, resposta ou experiência é devolvida; 'Bebe?' nunca", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  respostaIa = () => new Error("IA fora do ar");
  await comLogs(async () => { await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } }); });
  const e = await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI);
  assert.ok(e);
  assert.equal(e.fumante, true, "a etiqueta 'Fumante' continua vindo (boolean calculado no servidor)");
  assert.equal(e.resumo, "OPERADOR A\n\nFulano ZZTEST da Silva, 28 anos, casado, é fumante. Informou problema de saúde ou uso de medicação controlada: hipertensão.\n\nPossui CNH categoria B.");
  assert.equal(Object.keys(e).sort().join(), "finalizada_em,fumante,resumo,revisado", "só relatório, data e etiquetas (sem respostas, sem experiências, sem ids)");
  assert.ok(!("respostas" in e) && !("experiencias" in e));
  const tudo = JSON.stringify(e);
  for (const proibido of ["Fuma?", "Idade", "Possui algum problema de saúde?", "Sim —", "Metalúrgica Acme", "Transportadora Beta", "Operava prensa", "Carga e descarga", "R$ 2.100", "Fim do contrato", "Mudou de cidade", "socialmente", "Bebe", "bebe", "pergunta", "resposta"]) assert.ok(!tudo.includes(proibido), `o portal não devolve: ${proibido}`);
});

await ok("portal: etiqueta 'Fumante' só quando a resposta 'fuma' é Sim E visível ao cliente; 'Não', sem resposta ou interna = sem etiqueta; entrevista sem relatório = null (nunca respostas soltas)", async () => {
  const db = cenarioPortal();
  entrevistaPronta(db, CV1, "RELATORIO A", "28", "2026-10-01T10:00:00.000Z");
  const eid = db.tabelas.entrevistas_candidato.find((x: any) => x.candidato_vaga_id === CV1).id;
  const fuma = (sim: boolean | null, visivel: boolean) => db.tabelas.entrevista_respostas.push({ id: `ffffffff-0000-4000-8000-${String(800 + db.tabelas.entrevista_respostas.length).padStart(12, "0")}`, entrevista_id: eid, pergunta_id: null, ordem: 1, chave: "fuma", pergunta_texto: "Fuma?", tipo_resposta: "sim_nao", visivel_cliente: visivel, resposta_sim_nao: sim, resposta_texto: null });
  const svc = createServiceClient();
  const alvo = { candidatoVagaId: CV1, clienteId: "C1" };
  assert.equal((await PORTAL.carregarEntrevistaParaCliente(svc, alvo)).fumante, false, "sem resposta");
  fuma(true, false);
  assert.equal((await PORTAL.carregarEntrevistaParaCliente(svc, alvo)).fumante, false, "Sim, mas interna: nunca");
  db.tabelas.entrevista_respostas.pop();
  fuma(false, true);
  assert.equal((await PORTAL.carregarEntrevistaParaCliente(svc, alvo)).fumante, false, "Não");
  db.tabelas.entrevista_respostas.pop();
  fuma(true, true);
  assert.equal((await PORTAL.carregarEntrevistaParaCliente(svc, alvo)).fumante, true, "Sim e visível");
  for (const vazio of [null, "", "   \n "]) {
    db.tabelas.entrevistas_candidato.find((x: any) => x.id === eid).resumo_ia = vazio;
    assert.equal(await PORTAL.carregarEntrevistaParaCliente(svc, alvo), null, `relatório vazio (${JSON.stringify(vazio)}): a seção não aparece`);
  }
});

await ok("portal (alcance): só a entrevista da CANDIDATURA pedida; a de outra vaga do mesmo candidato nunca aparece", async () => {
  const db = cenarioPortal();
  entrevistaPronta(db, CV1, "RESUMO DA VAGA 1", "28", "2026-10-01T10:00:00.000Z");
  entrevistaPronta(db, CV2, "RESUMO DA OUTRA VAGA", "99", "2026-10-09T10:00:00.000Z"); // MAIS NOVA, mas de outra candidatura/cliente
  const svc = createServiceClient();
  const e1 = await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV1, clienteId: "C1" });
  assert.equal(e1.resumo, "RESUMO DA VAGA 1", "a mais nova do candidato (outra vaga) NÃO vale");
  assert.equal("respostas" in e1, false, "só o relatório");
  const e2 = await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV2, clienteId: "C2" });
  assert.equal(e2.resumo, "RESUMO DA OUTRA VAGA", "cada cliente vê a da própria candidatura");
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV3, clienteId: "C1" }), null, "candidatura sem entrevista: a seção não aparece");
});

await ok("portal (alcance): candidatura de OUTRO cliente, vaga SEM cliente, candidatura inexistente/ausente = null ('ambíguo não mostra')", async () => {
  const db = cenarioPortal();
  entrevistaPronta(db, CV1, "R1", "28", "2026-10-01T10:00:00.000Z");
  entrevistaPronta(db, CV2, "R2", "99", "2026-10-02T10:00:00.000Z");
  entrevistaPronta(db, CV4, "R4", "77", "2026-10-03T10:00:00.000Z");
  const svc = createServiceClient();
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV2, clienteId: "C1" }), null, "vaga é do C2, quem pede é o C1");
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV1, clienteId: "C2" }), null, "vaga é do C1, quem pede é o C2");
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV4, clienteId: "C1" }), null, "vaga sem cliente cadastrado");
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: "00000000-0000-4000-8000-0000000000ff", clienteId: "C1" }), null, "inexistente");
  for (const vazio of [null, undefined, ""]) assert.equal(await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: vazio as any, clienteId: "C1" }), null);
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV1, clienteId: "" }), null);
});

await ok("portal (alcance): em andamento não aparece; na MESMA candidatura vale a finalizada mais recente", async () => {
  const db = cenario();
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI), null, "sem entrevista");
  const id = await entrevistaPreenchida(db);
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI), null, "em andamento não vai ao cliente");
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  db.tabelas.entrevistas_candidato.find((x: any) => x.id === id).finalizada_em = "2026-10-01T10:00:00.000Z";
  entrevistaPronta(db, CV1, "NOVA ENTREVISTA DA MESMA CANDIDATURA", "40", "2026-10-05T10:00:00.000Z");
  const e = await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI);
  assert.equal(e.resumo, "NOVA ENTREVISTA DA MESMA CANDIDATURA");
});

await ok("portal (página): identifica a candidatura pelo encaminhamento do cliente logado; sem vaga, vaga de outro cliente, sem cliente ou sem entrevista = seção ausente", async () => {
  const db = cenarioPortal();
  const id = await entrevistaPreenchida(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  entrevistaPronta(db, CV2, "RESUMO DA OUTRA VAGA", "99", "2026-10-09T10:00:00.000Z");
  entrevistaPronta(db, CV4, "RESUMO DE VAGA SEM CLIENTE", "77", "2026-10-09T10:00:00.000Z");
  const enc = (n: number, vaga: string | null) => ({ id: `99999999-0000-4000-8000-${String(n).padStart(12, "0")}`, cliente_id: "C1", candidato_id: CAND, vaga_id: vaga, status: "aguardando" });
  const E_OK = enc(1, V1), E_SEM_ENTREVISTA = enc(2, V3), E_SEM_VAGA = enc(3, null), E_OUTRO_CLIENTE = enc(4, V2), E_VAGA_SEM_CLIENTE = enc(5, V4);
  db.tabelas.encaminhamentos = [E_OK, E_SEM_ENTREVISTA, E_SEM_VAGA, E_OUTRO_CLIENTE, E_VAGA_SEM_CLIENTE];
  logarPortal(db, "cli");
  const pagina = async (e: { id: string }) => JSON.stringify(serializar(await Pagina({ params: Promise.resolve({ id: e.id }) })));

  const ok1 = await pagina(E_OK);
  assert.ok(ok1.includes("Entrevista com a Salmazos"));
  assert.ok(ok1.includes("NARRADO Nome: Fulano ZZTEST da Silva. Idade: 28 anos"));
  assert.ok(ok1.includes("Gerado com apoio de IA"));
  assert.ok(ok1.includes("Fumante"));
  assert.ok(!ok1.includes("RESUMO DA OUTRA VAGA") && !ok1.includes("RESUMO DE VAGA SEM CLIENTE"), "nada de outra candidatura");
  assert.ok(!/bebe/i.test(ok1) && !ok1.includes("socialmente"), "interna nunca chega à tela");
  assert.ok(ok1.includes("hipertensão"), "o relatório traz a saúde (visível ao cliente por decisão do negócio)");
  for (const sumiu of ["Experiências profissionais", "Possui algum problema de saúde?", "Fuma?", "Metalúrgica Acme", "Transportadora Beta", "Remuneração", "Motivo da saída", "Relatório da entrevista"]) assert.ok(!ok1.includes(sumiu), `a tela do cliente não mostra mais: ${sumiu}`);

  for (const [nome, e] of [["sem entrevista", E_SEM_ENTREVISTA], ["encaminhamento sem vaga", E_SEM_VAGA], ["vaga de outro cliente", E_OUTRO_CLIENTE], ["vaga sem cliente", E_VAGA_SEM_CLIENTE]] as const) {
    const texto = await pagina(e);
    assert.ok(!texto.includes("Entrevista com a Salmazos"), `${nome}: a seção não aparece`);
    assert.ok(!texto.includes("RESUMO DA OUTRA VAGA") && !texto.includes("RESUMO DE VAGA SEM CLIENTE") && !texto.includes("28 anos, casado"), `${nome}: nenhum conteúdo de entrevista`);
  }
});

await ok("portal: a página passa cvId + cliente logado ao carregador (nenhuma consulta direta às tabelas) e a lib confere vagas.cliente_id com a FK explícita", () => {
  const pagina = readFileSync("src/app/portal/(app)/candidato/[id]/page.tsx", "utf8");
  assert.match(pagina, /const entrevista = cvId\s*\? await carregarEntrevistaParaCliente\(service, \{ candidatoVagaId: cvId, clienteId: clienteUsuario\.cliente_id \}\)\s*: null;/);
  assert.ok(!/carregarEntrevistaParaCliente\(service, c\.id\)/.test(pagina), "não é mais por candidato");
  assert.ok(!/entrevista_respostas|entrevistas_candidato|visivel_cliente/.test(pagina), "a página não toca nas tabelas nem no marcador");
  const lib = readFileSync("src/lib/entrevistaPortal.ts", "utf8");
  assert.match(lib, /\.eq\("visivel_cliente", true\)/);
  assert.ok(!/entrevista_experiencias|pergunta_texto|resposta_texto|formatarResposta|experienciasVisiveisAoCliente/.test(lib.replace(/\/\/.*$/gm, "")), "a lib não lê nem devolve perguntas, textos de resposta ou experiências");
  assert.match(lib, /\.eq\("chave", "fuma"\)/);
  assert.ok(!/CAMPOS_EXPERIENCIA|ROTULO_CAMPO_EXPERIENCIA|entrevista\.respostas|entrevista\.experiencias/.test(pagina), "a página não desenha mais respostas nem experiências");
  assert.match(lib, /\.eq\("candidato_vaga_id", alvo\.candidatoVagaId\)/);
  assert.match(lib, /vagas!candidatos_vagas_vaga_id_fkey\(cliente_id\)/);
  assert.match(lib, /clienteDaVaga !== alvo\.clienteId/);
  assert.ok(!/vagas\(/.test(lib.replace(/\/\/.*$/gm, "")), "nunca o embed implícito vagas(...)");
});

// ── 10. Perfil do candidato ──────────────────────────────────────────────────
await ok("perfil: a aba lista as entrevistas com TODAS as respostas; quem é de outra unidade não vê nada", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  for (const quem of ["ana", "sup1", "dir"]) {
    logar(db, quem);
    const r = await chamar(POR_CANDIDATO.GET, { params: { id: CAND } });
    assert.equal(r.status, 200, quem);
    assert.equal(r.corpo.data.length, 1, quem);
    assert.equal(r.corpo.data[0].vaga_titulo, "Operador A");
    assert.equal(r.corpo.data[0].respostas.length, 12, "o analista vê todas, a interna também");
    assert.ok(r.corpo.data[0].respostas.some((x: any) => x.chave === "bebe" && x.resposta_texto === "socialmente"));
  }
  logar(db, "sup2");
  assert.deepEqual((await chamar(POR_CANDIDATO.GET, { params: { id: CAND } })).corpo.data, [], "outra unidade");
  logar(db, "cli");
  assert.equal((await chamar(POR_CANDIDATO.GET, { params: { id: CAND } })).status, 403);
  logar(db, null);
  assert.equal((await chamar(POR_CANDIDATO.GET, { params: { id: CAND } })).status, 401);
});

// ── 11. Fonte ────────────────────────────────────────────────────────────────
await ok("fonte: cada rota tem o seu gate; FK explícita; IA sem serviço novo; telas ligadas (Kanban, vaga, perfil, menu da diretoria)", () => {
  const ler = (p: string) => readFileSync(p, "utf8");
  for (const p of ["src/app/api/entrevista-perguntas/route.ts", "src/app/api/entrevista-perguntas/[id]/route.ts", "src/app/api/entrevista-perguntas/reordenar/route.ts"]) {
    assert.match(ler(p), /checarPapelFullAccess/, p);
  }
  assert.match(ler("src/app/api/candidatos-vagas/[id]/entrevista/route.ts"), /checarAcessoCandidatoVaga/);
  assert.match(ler("src/app/api/candidatos/[id]/entrevistas/route.ts"), /resolverUnidadeUsuario/);
  assert.match(ler("src/lib/entrevistaAcesso.ts"), /checarAcessoCandidatoVaga/);
  for (const p of ["src/app/api/entrevistas/[id]/route.ts", "src/app/api/entrevistas/[id]/finalizar/route.ts"]) assert.match(ler(p), /abrirEntrevista/, p);
  for (const p of ["src/app/api/candidatos-vagas/[id]/entrevista/route.ts", "src/app/api/candidatos/[id]/entrevistas/route.ts", "src/lib/entrevistaAcesso.ts"]) {
    const f = ler(p).replace(/\/\/.*$/gm, "");
    assert.ok(!/vagas\(/.test(f), `${p}: nunca o embed implícito vagas(...)`);
    assert.match(f, /vagas!candidatos_vagas_vaga_id_fkey/, p);
  }
  const ia = ler("src/lib/entrevistaRelatorioIa.ts").replace(/^\s*\/\/.*$/gm, "");
  assert.match(ia, /api\.anthropic\.com/);
  assert.ok(!/openai|gemini|google/i.test(ia), "sem serviço de IA novo");
  assert.ok(!/nome_completo|candidatos"/.test(ia), "a IA do relatório nem lê o nome do candidato");
  const resumoLib = ler("src/lib/entrevistaResumo.ts").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/vagas\(/.test(resumoLib), "nunca o embed implícito vagas(...)");
  assert.match(resumoLib, /vagas!candidatos_vagas_vaga_id_fkey/);
  assert.match(ler("src/components/CandidatoCard.tsx"), /ModalEntrevistaEstruturada/);
  assert.match(ler("src/components/VagaDetalheClient.tsx"), /ModalEntrevistaEstruturada/);
  assert.match(ler("src/components/CandidatoPerfilTabs.tsx"), /EntrevistaPerfil/);
  assert.match(ler("src/components/SidebarMenu.tsx"), /entrevista-roteiro-config[^\n]*requireFullAccess: true/);
  assert.match(ler("src/app/painel/entrevista-roteiro-config/page.tsx"), /PAPEIS_FULL_ACCESS/);
  assert.match(ler("src/components/ModalEntrevistaEstruturada.tsx"), /criarEntrevista/);
});

// ── 12. Experiências profissionais ───────────────────────────────────────────
await ok("sem ciência: a tela abre direto nas perguntas (sem aviso, caixinha ou botão travado), nenhum código grava ciente_candidato=true, e a entrevista antiga com ciência continua lida", async () => {
  const modal = readFileSync("src/components/ModalEntrevistaEstruturada.tsx", "utf8");
  for (const proibido of [/Antes de começar/, /type="checkbox"/, /TEXTO_CIENTE/, /ciente_candidato/, /Iniciar entrevista/, /setCiente/]) assert.ok(!proibido.test(modal), String(proibido));
  assert.match(modal, /Tentar de novo/);
  assert.match(modal, /Fazer nova entrevista/);
  assert.match(modal, /<EditorRelatorio/);
  assert.match(modal, /body: "\{\}"/);
  assert.ok(!/TEXTO_CIENTE_CANDIDATO/.test(readFileSync("src/lib/entrevistaEstruturada.ts", "utf8")));
  const rota = readFileSync("src/app/api/candidatos-vagas/[id]/entrevista/route.ts", "utf8");
  assert.ok(!/ciente_candidato:\s*true/.test(rota), "a rota não grava true");
  assert.match(rota, /ciente_candidato: false,\s+ciente_texto: null,\s+ciente_em: null/);
  const schemas = readFileSync("src/lib/schemas.ts", "utf8");
  assert.ok(!/ciente_candidato:\s*true/.test(schemas));
  assert.match(schemas, /entrevistaIniciarSchema = z\.object\(\{\}\);/);
  const perfil = readFileSync("src/components/EntrevistaPerfil.tsx", "utf8");
  assert.match(perfil, /\{e\.ciente_em \? .* : ""\}/, "o perfil só fala de ciência quando há registro");

  // Entrevista antiga (com ciência gravada) continua sendo lida igualzinho.
  const db = cenario();
  logar(db, "ana");
  db.tabelas.entrevistas_candidato.push({
    id: "ffffffff-0000-4000-8000-0000000000a1", candidato_id: CAND, candidato_vaga_id: CV1, status: "finalizada",
    ciente_candidato: true, ciente_texto: "Texto antigo de ciência", ciente_em: "2026-10-01T10:00:00Z", finalizada_em: "2026-10-01T11:00:00Z", resumo_ia: "Relatório antigo.",
    created_at: "2026-10-01T10:00:00Z",
  });
  const lida = await chamar(POR_CV.GET, { params: { id: CV1 } });
  assert.equal(lida.status, 200);
  assert.equal(lida.corpo.data[0].ciente_candidato, true);
  assert.equal(lida.corpo.data[0].ciente_texto, "Texto antigo de ciência");
  assert.equal(lida.corpo.data[0].ciente_em, "2026-10-01T10:00:00Z");
  assert.equal(lida.corpo.data[0].resumo_ia, "Relatório antigo.");
});

await ok("experiências: adicionar cria linha vazia no fim, ordem crescente; a leitura devolve as experiências ao analista (inclusive em branco)", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  const a = await addExp(id);
  const b = await addExp(id);
  assert.deepEqual(exps(db).map((x: any) => x.ordem), [1, 2]);
  assert.ok(exps(db).every((x: any) => x.entrevista_id === id && x.empresa == null));
  const lida = (await chamar(ENTREVISTA.GET, { params: { id } })).corpo.data;
  assert.deepEqual(lida.experiencias.map((x: any) => x.id), [a.id, b.id]);
  const porCand = (await chamar(POR_CANDIDATO.GET, { params: { id: CAND } })).corpo.data;
  assert.equal(porCand[0].experiencias.length, 2);
  const porCv = (await chamar(POR_CV.GET, { params: { id: CV1 } })).corpo.data;
  assert.equal(porCv[0].experiencias.length, 2);
});

await ok("experiências acesso: adicionar, editar e remover — outra unidade 404, portal 403, sem sessão 401; nada é alterado", async () => {
  const db = cenario();
  const { id, a } = await entrevistaComExperiencias(db);
  const alvos: [string, () => Promise<{ status: number }>][] = [
    ["adicionar", () => chamar(EXP_COLECAO.POST, { metodo: "POST", params: { id } })],
    ["editar", () => patchExp(id, [{ id: a, cargo: "Invadido" }])],
    ["remover", () => chamar(EXP_ITEM.DELETE, { metodo: "DELETE", params: { id, expId: a } })],
  ];
  for (const [nome, fn] of alvos) {
    logar(db, "sup2");
    assert.equal((await fn()).status, 404, `sup2 ${nome}`);
    logar(db, "cli");
    assert.equal((await fn()).status, 403, `cliente ${nome}`);
    logar(db, null);
    assert.equal((await fn()).status, 401, `anônimo ${nome}`);
  }
  assert.equal(exps(db).length, 2);
  assert.equal(exps(db).find((x: any) => x.id === a).cargo, EXP1.cargo);
  logar(db, "ana");
  assert.equal((await chamar(EXP_COLECAO.POST, { metodo: "POST", params: { id: UUID_FALSO } })).status, 404);
  assert.equal((await chamar(EXP_ITEM.DELETE, { metodo: "DELETE", params: { id, expId: UUID_FALSO } })).status, 404, "experiência inexistente");
});

await ok("experiências: uma experiência de OUTRA entrevista não pode ser editada nem removida por esta", async () => {
  const db = cenarioPortal();
  const { id } = await entrevistaComExperiencias(db);
  const outra = entrevistaPronta(db, CV2, "R2", "99", "2026-10-09T10:00:00.000Z");
  db.tabelas.entrevista_experiencias.push({ id: "ffffffff-0000-4000-8000-0000000000aa", entrevista_id: outra, ordem: 1, ...EXP1 });
  assert.equal((await patchExp(id, [{ id: "ffffffff-0000-4000-8000-0000000000aa", cargo: "X" }])).status, 400);
  assert.equal((await chamar(EXP_ITEM.DELETE, { metodo: "DELETE", params: { id, expId: "ffffffff-0000-4000-8000-0000000000aa" } })).status, 404);
  assert.equal(exps(db).find((x: any) => x.id === "ffffffff-0000-4000-8000-0000000000aa").cargo, EXP1.cargo);
});

await ok("experiências: máximo de 15 por entrevista (a 16ª é recusada) e limite de tamanho de cada campo", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  const criadas: string[] = [];
  for (let i = 0; i < 15; i++) criadas.push((await addExp(id)).id);
  const r16 = await chamar(EXP_COLECAO.POST, { metodo: "POST", params: { id } });
  assert.equal(r16.status, 400);
  assert.match(r16.corpo.error, /15/);
  assert.equal(exps(db).length, 15);
  assert.equal((await patchExp(id, Array.from({ length: 16 }, () => ({ id: UUID_FALSO, cargo: "x" })))).status, 400, "mais de 15 itens no corpo");

  const x = criadas[0];
  for (const [campo, limite] of [["empresa", 200], ["cargo", 200], ["remuneracao", 100], ["atividades", 1000], ["motivo_saida", 500]] as const) {
    assert.equal((await patchExp(id, [{ id: x, [campo]: "a".repeat(limite + 1) }])).status, 400, `${campo} acima de ${limite}`);
    assert.equal((await patchExp(id, [{ id: x, [campo]: "a".repeat(limite) }])).status, 200, `${campo} no limite de ${limite}`);
  }
});

await ok("experiências: editar só mexe nos campos enviados; texto vazio limpa o campo; sem mudança não audita nem gasta IA", async () => {
  const db = cenario();
  const { id, a } = await entrevistaComExperiencias(db);
  await patchExp(id, [{ id: a, cargo: "  Líder de turno  " }]);
  const x = exps(db).find((l: any) => l.id === a);
  assert.equal(x.cargo, "Líder de turno", "aparado");
  assert.equal(x.empresa, EXP1.empresa, "campo ausente não mexe");
  await patchExp(id, [{ id: a, motivo_saida: "   " }]);
  assert.equal(exps(db).find((l: any) => l.id === a).motivo_saida, null, "vazio limpa");
  assert.equal(chamadasIa.length, 0, "em andamento não usa a IA");
  assert.equal((await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: { respostas: [], experiencias: [] } })).status, 400, "nada para salvar");
});

await ok("experiências finalizar: linha totalmente em branco é DESCARTADA; zero experiências é permitido; o que tem conteúdo fica", async () => {
  const db = cenario();
  const { id, a } = await entrevistaComExperiencias(db);
  await addExp(id); // em branco
  await addExp(id); // em branco
  assert.equal(exps(db).length, 4);
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.status, 200);
  assert.deepEqual(exps(db).map((x: any) => x.id).sort(), [a, exps(db).find((x: any) => x.id !== a).id].sort());
  assert.equal(exps(db).length, 2);
  assert.ok(exps(db).every((x: any) => x.empresa));
  const log = auditoria(db).find((l: any) => l.acao === "entrevista_finalizada");
  assert.equal(log.detalhes.experiencias_em_branco_descartadas, 2);

  const db2 = cenario();
  const id2 = await entrevistaPreenchida(db2);
  await addExp(id2);
  const r2 = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id: id2 } });
  assert.equal(r2.status, 200);
  assert.equal(exps(db2).length, 0, "só havia linha em branco");
  const db3 = cenario();
  const id3 = await entrevistaPreenchida(db3);
  assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id: id3 } })).status, 200, "zero experiências");
});

await ok("experiências finalizar: linha com resposta mas SEM empresa ou cargo BLOQUEIA (400, mensagem clara com a posição, nada muda, IA não é chamada)", async () => {
  const db = cenario();
  const { id, a, b } = await entrevistaComExperiencias(db);
  await patchExp(id, [{ id: a, cargo: "" }, { id: b, empresa: "" }]);
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.status, 400);
  assert.match(r.corpo.error, /As experiências 1, 2 têm resposta, mas falta empresa ou cargo/);
  assert.ok(!r.corpo.error.includes("Metalúrgica") && !r.corpo.error.includes("Transportadora"), "a mensagem não repete dado");
  assert.equal(db.tabelas.entrevistas_candidato[0].status, "em_andamento");
  assert.equal(exps(db).length, 2, "nada foi descartado");
  assert.equal(chamadasIa.length, 0);

  await patchExp(id, [{ id: a, cargo: EXP1.cargo }]);
  const r1 = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r1.status, 400);
  assert.match(r1.corpo.error, /^A experiência 2 tem resposta/);

  // Só o motivo de saída preenchido também é "com resposta, sem empresa e cargo".
  await patchExp(id, [{ id: b, empresa: EXP2.empresa }, { id: a, empresa: "", cargo: "", remuneracao: "", atividades: "", motivo_saida: "Demitido" }]);
  assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).status, 400);

  await patchExp(id, [{ id: a, empresa: EXP1.empresa, cargo: EXP1.cargo }]);
  assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).status, 200, "completas, finaliza");
});

await ok("experiências relatório: só com experiências (sem nenhuma resposta visível) ainda gera o relatório; linha em branco fica de fora; sem atividades a IA não é chamada; sem nada, nem relatório", async () => {
  const db = cenario();
  const ini = await iniciar(db);
  const id = ini.corpo.data.id as string;
  assert.equal(ini.corpo.data.experiencias.length, 0);
  const a = await addExp(id);
  await patchExp(id, [{ id: a.id, empresa: "Só Empresa", cargo: "Só Cargo" }]);
  await addExp(id); // em branco
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(chamadasIa.length, 1, "a IA narra só a abertura; experiência sem atividades vai em texto fixo");
  assert.equal(conferir(db.tabelas.entrevistas_candidato[0].resumo_ia), "OPERADOR A\n\nNARRADO Nome: Fulano ZZTEST da Silva.\n\nTrabalhou na empresa Só Empresa como Só Cargo.");
  const db2 = cenario();
  const id2 = (await iniciar(db2)).corpo.data.id as string;
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id: id2 } });
  assert.equal(chamadasIa.length, 0);
  assert.equal(db2.tabelas.entrevistas_candidato[0].resumo_ia, null);
});

await ok("período nas rotas: dd/mm/aaaa ou mm/aaaa (grava o dia e a marca 'só mês'), fim vazio = até o momento, inválido e fim antes do início = 400, linha só com datas bloqueia", async () => {
  const db = cenarioRelatorio();
  const id = await entrevistaPreenchida(db);
  const x = await addExp(id);
  const linha = () => exps(db).find((l: any) => l.id === x.id);

  assert.equal((await patchExp(id, [{ id: x.id, empresa: "E", cargo: "C", inicio: "14/03/2022", fim: "18/07/2025" }])).status, 200);
  assert.deepEqual([linha().inicio, linha().inicio_so_mes, linha().fim, linha().fim_so_mes], ["2022-03-14", false, "2025-07-18", false]);
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "03/2022", fim: "" }])).status, 200);
  assert.deepEqual([linha().inicio, linha().inicio_so_mes, linha().fim, linha().fim_so_mes], ["2022-03-01", true, null, false], "fim vazio limpa e zera a marca");
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "03/2022", fim: "08/2022" }])).status, 200);
  assert.deepEqual([linha().inicio, linha().inicio_so_mes, linha().fim, linha().fim_so_mes], ["2022-03-01", true, "2022-08-01", true]);

  const antes = JSON.stringify(linha());
  const ruim = await patchExp(id, [{ id: x.id, inicio: "31/02/2022" }]);
  assert.equal(ruim.status, 400);
  assert.match(ruim.corpo.error, /Experiência 1: início inválido\. Use dd\/mm\/aaaa, mm\/aaaa ou só o ano com 4 números\./);
  const ruim2 = await patchExp(id, [{ id: x.id, fim: "98" }]);
  assert.equal(ruim2.status, 400);
  assert.match(ruim2.corpo.error, /Experiência 1: fim inválido/);
  const ordem = await patchExp(id, [{ id: x.id, inicio: "10/05/2022", fim: "09/05/2022" }]);
  assert.equal(ordem.status, 400);
  assert.match(ordem.corpo.error, /a data de fim é anterior à de início/);
  assert.equal(JSON.stringify(linha()), antes, "nada foi gravado");
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "10/05/2022", fim: "05/2022" }])).status, 200, "mesmo mês, um lado só mês: não é erro");

  // Só datas (sem empresa/cargo) é "linha com resposta": bloqueia; sem nenhuma data, finaliza normalmente.
  const y = await addExp(id);
  await patchExp(id, [{ id: y.id, inicio: "01/2020" }]);
  const bloqueada = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(bloqueada.status, 400);
  assert.match(bloqueada.corpo.error, /A experiência 2 tem resposta, mas falta empresa ou cargo/);
  await patchExp(id, [{ id: y.id, empresa: "Outra", cargo: "Outro" }]);
  assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).status, 200, "período é opcional");
  assert.match(conferir(db.tabelas.entrevistas_candidato[0].resumo_ia), /Trabalhou na empresa Outra como Outro desde 01\/2020, até o momento\./);

  // Edição depois de finalizar: a auditoria leva só o NOME do campo, nunca a data.
  logar(db, "sup1");
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "15/03/2022" }])).status, 200);
  const log = auditoria(db).filter((l: any) => l.acao === "entrevista_editada_apos_finalizar").pop();
  assert.deepEqual(log.detalhes.experiencias_alteradas, [{ posicao: 1, campos: ["inicio"] }]);
  assert.ok(!/2022|2020/.test(JSON.stringify(log.detalhes)), "auditoria sem datas");
});

await ok("período só com o ano nas rotas: grava 1º de janeiro + *_so_ano (nunca junto com *_so_mes); trocar a precisão zera a marca anterior; recusa '98', '1800', '2999'; fim antes do início respeita o ano; relatório, analista e portal mostram '1998'", async () => {
  const db = cenarioRelatorio();
  const id = await entrevistaPreenchida(db);
  const x = await addExp(id);
  const linha = () => exps(db).find((l: any) => l.id === x.id);
  const marcas = () => [linha().inicio, linha().inicio_so_mes, linha().inicio_so_ano, linha().fim, linha().fim_so_mes, linha().fim_so_ano];
  const nuncaJuntas = () => exps(db).every((l: any) => !(l.inicio_so_mes && l.inicio_so_ano) && !(l.fim_so_mes && l.fim_so_ano));

  assert.equal((await patchExp(id, [{ id: x.id, empresa: "E", cargo: "C", inicio: "1998", fim: " 2022 " }])).status, 200);
  assert.deepEqual(marcas(), ["1998-01-01", false, true, "2022-01-01", false, true]);
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "03/2022" }])).status, 200);
  assert.deepEqual(marcas(), ["2022-03-01", true, false, "2022-01-01", false, true], "de ano para mês: zera a marca de ano");
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "14/03/2022", fim: "" }])).status, 200);
  assert.deepEqual(marcas(), ["2022-03-14", false, false, null, false, false], "de mês para dia, e fim vazio limpa as duas marcas");
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "1999", fim: "2001" }])).status, 200);
  assert.deepEqual(marcas(), ["1999-01-01", false, true, "2001-01-01", false, true]);
  assert.ok(nuncaJuntas());

  const antes = JSON.stringify(linha());
  for (const ruim of ["98", "1800", "2999", "abril de 2022", "2 anos"]) {
    const r = await patchExp(id, [{ id: x.id, inicio: ruim }]);
    assert.equal(r.status, 400, ruim);
    assert.match(r.corpo.error, /Experiência 1: início inválido\. Use dd\/mm\/aaaa, mm\/aaaa ou só o ano com 4 números\./);
  }
  const ruimFim = await patchExp(id, [{ id: x.id, fim: "98" }]);
  assert.equal(ruimFim.status, 400);
  assert.match(ruimFim.corpo.error, /Experiência 1: fim inválido\. Use dd\/mm\/aaaa, mm\/aaaa ou só o ano com 4 números\./);
  const ordem = await patchExp(id, [{ id: x.id, inicio: "2022", fim: "2021" }]);
  assert.equal(ordem.status, 400);
  assert.match(ordem.corpo.error, /a data de fim é anterior à de início/);
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "2022", fim: "03/2022" }])).status, 200, "ano contra ano: mesmo ano não é erro");
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "14/03/2022", fim: "2022" }])).status, 200, "dia contra ano: mesmo ano não é erro");
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "14/03/2022", fim: "2021" }])).status, 400, "fim em ano anterior ao do início");
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "1999", fim: "2001" }])).status, 200);
  assert.equal(JSON.stringify(linha()), antes, "recusas não gravaram nada e o estado final é o de antes");

  // Salvar de novo o mesmo valor não é mudança (não audita nem gasta IA).
  const logsAntes = auditoria(db).length;
  await patchExp(id, [{ id: x.id, inicio: "1999", fim: "2001" }]);
  assert.equal(auditoria(db).length, logsAntes);

  assert.equal((await patchExp(id, [{ id: x.id, inicio: "1998", fim: "2022" }])).status, 200);
  assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).status, 200);
  const relatorio = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(relatorio.includes("Trabalhou na empresa E como C, no período de 1998 a 2022."), relatorio);
  assert.ok(!/Tempo na empresa/.test(relatorio), "só com o ano não há tempo na empresa");

  const portal = await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI);
  assert.equal("experiencias" in portal, false, "o cliente não recebe experiências, só o relatório");
  const analista = (await chamar(ENTREVISTA.GET, { params: { id } })).corpo.data.experiencias[0];
  assert.deepEqual([analista.inicio, analista.inicio_so_ano, analista.fim, analista.fim_so_ano], ["1998-01-01", true, "2022-01-01", true]);

  // Edição depois de finalizar: a auditoria leva só o NOME do campo, nunca o ano.
  logar(db, "sup1");
  assert.equal((await patchExp(id, [{ id: x.id, inicio: "1999" }])).status, 200);
  const log = auditoria(db).filter((l: any) => l.acao === "entrevista_editada_apos_finalizar").pop();
  assert.deepEqual(log.detalhes.experiencias_alteradas, [{ posicao: 1, campos: ["inicio"] }]);
  assert.ok(!/1998|1999|2022/.test(JSON.stringify(log.detalhes)), "auditoria sem datas");
  assert.ok(conferir(db.tabelas.entrevistas_candidato[0].resumo_ia).includes("no período de 1999 a 2022."));
  assert.ok(nuncaJuntas());
});

await ok("período só com o ano: o ano aparece como '1998' na tela (campo de edição e leitura do perfil; o portal mostra só o relatório); placeholder novo; servidor usa a mensagem única", () => {
  const ler = (p: string) => readFileSync(p, "utf8");
  const campos = ler("src/components/EntrevistaCampos.tsx");
  assert.match(campos, /formatarData\(x\.inicio, x\.inicio_so_mes, x\.inicio_so_ano\)/);
  assert.match(campos, /formatarData\(x\.fim, x\.fim_so_mes, x\.fim_so_ano\)/);
  const exp = ler("src/components/EntrevistaExperiencias.tsx");
  assert.match(exp, /Início: dd\/mm\/aaaa, mm\/aaaa ou aaaa/);
  assert.match(exp, /Fim: dd\/mm\/aaaa, mm\/aaaa ou aaaa \(vazio = até o momento\)/);
  assert.match(exp, /x\.inicio_so_ano/);
  assert.ok(!/x\.inicio_so_ano/.test(ler("src/app/portal/(app)/candidato/[id]/page.tsx")), "o portal não desenha mais cartões de experiência");
  assert.match(ler("src/app/api/entrevistas/[id]/route.ts"), /MENSAGEM_PERIODO_INVALIDO/);
  assert.match(ler("src/lib/entrevistaDados.ts"), /inicio_so_ano, fim, fim_so_mes, fim_so_ano/);
  assert.ok(!/Use dd\/mm\/aaaa ou mm\/aaaa/.test(ler("src/app/api/entrevistas/[id]/route.ts")), "a mensagem antiga saiu");
});

await ok("experiências visibilidade: mapa ÚNICO (com 'periodo'), todos TRUE; campo marcado FALSE NÃO vai à IA, NÃO vai ao relatório e NÃO vai ao portal", async () => {
  assert.deepEqual(Object.keys(LIB.VISIBILIDADE_CAMPO_EXPERIENCIA).sort(), [...LIB.CAMPOS_EXPERIENCIA, "periodo"].sort());
  assert.ok(Object.values(LIB.VISIBILIDADE_CAMPO_EXPERIENCIA).every((v: unknown) => v === true), "decisão do negócio: todos visíveis");

  // Puras, com mapa explícito.
  const mapa = { ...LIB.VISIBILIDADE_CAMPO_EXPERIENCIA, remuneracao: false, motivo_saida: false, periodo: false };
  const lista = [{ id: "1", entrevista_id: "e", ordem: 1, ...EXP1, inicio: "2022-03-14", inicio_so_mes: false, inicio_so_ano: false, fim: "2025-07-18", fim_so_mes: false, fim_so_ano: false }];
  assert.deepEqual(LIB.experienciasVisiveisAoCliente(lista, mapa), [
    { empresa: EXP1.empresa, cargo: EXP1.cargo, remuneracao: null, atividades: EXP1.atividades, motivo_saida: null, inicio: null, inicio_so_mes: false, inicio_so_ano: false, fim: null, fim_so_mes: false, fim_so_ano: false },
  ]);
  const branco = { id: "1", entrevista_id: "e", ordem: 1, empresa: null, cargo: null, remuneracao: "R$ 5", atividades: null, motivo_saida: null, inicio: "2020-01-01", inicio_so_mes: true, inicio_so_ano: false, fim: null, fim_so_mes: false, fim_so_ano: false };
  assert.deepEqual(LIB.experienciasVisiveisAoCliente([branco], { ...mapa, remuneracao: false }), [], "só sobrou campo escondido = linha some");

  // De ponta a ponta: troca UMA linha do mapa e o servidor (IA, relatório e portal) obedece.
  const original = { ...LIB.VISIBILIDADE_CAMPO_EXPERIENCIA };
  try {
    Object.assign(LIB.VISIBILIDADE_CAMPO_EXPERIENCIA, { remuneracao: false, motivo_saida: false, periodo: false, atividades: false });
    const db = cenarioRelatorio();
    const { id } = await entrevistaComExperiencias(db);
    await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
    assert.equal(chamadasIa.length, 1);
    const enviadoOculto: string = JSON.parse(chamadasIa[0].corpo).messages[0].content;
    for (const escondido of ["R$", "Fim do contrato", "Mudou de cidade", "Operava prensa", "Carga e descarga", "2022", "2025", "2021", "Tempo na empresa"]) assert.ok(!enviadoOculto.includes(escondido), `campo escondido não vai à IA: ${escondido}`);
    const relatorio = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
    assert.ok(!relatorio.includes("R$") && !relatorio.includes("Fim do contrato") && !relatorio.includes("Mudou de cidade"), "relatório sem remuneração nem motivo");
    assert.ok(!/2022|2025|2021|durante|desde/.test(relatorio), "relatório sem período");
    assert.ok(!relatorio.includes("Operava prensa") && !relatorio.includes("Carga e descarga"), "relatório sem atividades");
    assert.ok(relatorio.includes("Trabalhou na empresa Metalúrgica Acme como Operador de máquinas.") && relatorio.includes("Transportadora Beta"), "relatório com os campos visíveis");
    const portal = await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI);
    const texto = JSON.stringify(portal);
    assert.ok(!texto.includes("R$") && !texto.includes("Fim do contrato") && !texto.includes("Mudou de cidade") && !texto.includes("Operava prensa") && !texto.includes("2022"), "portal sem os campos escondidos");
    assert.equal("experiencias" in portal, false, "o cliente não recebe experiências, só o relatório");
    // O analista continua vendo tudo (é o dado dele).
    const analista = (await chamar(ENTREVISTA.GET, { params: { id } })).corpo.data.experiencias[0];
    assert.equal(analista.remuneracao, "R$ 2.100");
    assert.equal(analista.inicio, "2022-03-14");
  } finally {
    Object.assign(LIB.VISIBILIDADE_CAMPO_EXPERIENCIA, original);
  }
  assert.ok(Object.values(LIB.VISIBILIDADE_CAMPO_EXPERIENCIA).every((v: unknown) => v === true), "mapa restaurado");
});

await ok("experiências portal: o cliente NÃO recebe cartões de experiência (só o relatório); experiência de outra candidatura nunca aparece", async () => {
  const db = cenarioPortal();
  const { id } = await entrevistaComExperiencias(db);
  await addExp(id); // em branco: descartada ao finalizar
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  const outra = entrevistaPronta(db, CV2, "R2", "99", "2026-10-09T10:00:00.000Z");
  db.tabelas.entrevista_experiencias.push({ id: "ffffffff-0000-4000-8000-0000000000bb", entrevista_id: outra, ordem: 1, empresa: "EMPRESA DE OUTRA VAGA", cargo: "Cargo X", remuneracao: null, atividades: null, motivo_saida: null });
  const svc = createServiceClient();
  const e1 = await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV1, clienteId: "C1" });
  assert.equal(Object.keys(e1).sort().join(), "finalizada_em,fumante,resumo,revisado", "só relatório, data e etiquetas");
  assert.ok(!("experiencias" in e1) && !("respostas" in e1));
  assert.ok(!JSON.stringify(e1).includes("OUTRA VAGA"));
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV2, clienteId: "C1" }), null, "vaga de outro cliente");

  const enc = { id: "99999999-0000-4000-8000-000000000001", cliente_id: "C1", candidato_id: CAND, vaga_id: V1, status: "aguardando" };
  db.tabelas.encaminhamentos = [enc];
  logarPortal(db, "cli");
  const pagina = JSON.stringify(serializar(await Pagina({ params: Promise.resolve({ id: enc.id }) })));
  assert.ok(pagina.includes("Entrevista com a Salmazos") && pagina.includes("Gerado com apoio de IA"));
  assert.ok(!pagina.includes("Experiências profissionais"), "os cartões de experiência não existem mais na tela do cliente");
  assert.ok(pagina.includes(e1.resumo.split("\n")[0]), "o relatório aparece");
  assert.ok(!pagina.includes("OUTRA VAGA"));
  assert.ok(!/bebe/i.test(pagina) && !pagina.includes("socialmente"));
});

await ok("experiências portal: em andamento nada aparece; entrevista sem experiências continua devolvendo só o relatório", async () => {
  const db = cenario();
  const { id } = await entrevistaComExperiencias(db);
  assert.equal(await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI), null, "em andamento");
  const db2 = cenario();
  const id2 = await entrevistaPreenchida(db2);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id: id2 } });
  const e = await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI);
  assert.equal(Object.keys(e).sort().join(), "finalizada_em,fumante,resumo,revisado");
  void id;
});

await ok("experiências edição depois de finalizar: refaz o relatório, grava quem editou, e a auditoria leva SÓ posição e nomes dos campos (nunca valores nem empresa)", async () => {
  const db = cenarioRelatorio();
  const { id, a, b } = await entrevistaComExperiencias(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  chamadasIa.length = 0;
  logar(db, "sup1");
  const r = await patchExp(id, [{ id: b, cargo: "Motorista de caminhão", remuneracao: "R$ 3.333" }, { id: a, empresa: EXP1.empresa }]);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, true);
  assert.equal(chamadasIa.length, 1, "relatório refeito");
  const e = db.tabelas.entrevistas_candidato[0];
  const texto = conferir(e.resumo_ia);
  assert.ok(texto.includes("Motorista de caminhão") && texto.includes("R$ 3.333"), "o relatório novo parte dos dados novos");
  assert.ok(!texto.includes("Auxiliar de carga"), "e não dos antigos");
  assert.equal(e.editada_por, "u-sup1");
  assert.ok(e.editada_em);
  const log = auditoria(db).find((l: any) => l.acao === "entrevista_editada_apos_finalizar");
  assert.ok(log);
  assert.deepEqual(log.detalhes.experiencias_alteradas, [{ posicao: 2, campos: ["cargo", "remuneracao"] }]);
  assert.deepEqual(log.detalhes.perguntas_alteradas, []);
  const bruto = JSON.stringify(log.detalhes);
  for (const dado of ["Motorista", "3.333", "Transportadora", "Metalúrgica", "Acme", "Auxiliar", "R$", "2022", "2025"]) assert.ok(!bruto.includes(dado), `auditoria sem "${dado}"`);

  chamadasIa.length = 0;
  const n0 = auditoria(db).length;
  await patchExp(id, [{ id: b, cargo: "Motorista de caminhão" }]);
  assert.equal(chamadasIa.length, 0, "sem mudança não gasta IA");
  assert.equal(auditoria(db).length, n0, "nem audita");
});

await ok("experiências edição depois de finalizar: não deixa a experiência sem empresa ou cargo (400); remover é explícito, refaz o relatório e audita só a posição", async () => {
  const db = cenarioRelatorio();
  const { id, a, b } = await entrevistaComExperiencias(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  chamadasIa.length = 0;
  const r = await patchExp(id, [{ id: a, cargo: "" }]);
  assert.equal(r.status, 400);
  assert.match(r.corpo.error, /^A experiência 1 tem resposta/);
  assert.equal(exps(db).find((x: any) => x.id === a).cargo, EXP1.cargo, "nada gravado");
  assert.equal(chamadasIa.length, 0);

  // Omitir a experiência num PATCH NÃO a apaga.
  await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { idade: { texto: "29" } }) });
  assert.equal(exps(db).length, 2);

  chamadasIa.length = 0;
  logar(db, "sup1");
  const del = await chamar(EXP_ITEM.DELETE, { metodo: "DELETE", params: { id, expId: a } });
  assert.equal(del.status, 200);
  assert.equal(del.corpo.resumo_ok, true);
  assert.equal(exps(db).length, 1);
  assert.equal(exps(db)[0].id, b);
  assert.equal(chamadasIa.length, 1);
  assert.ok(!chamadasIa[0].corpo.includes("Operava prensa"), "a removida não vai mais à IA");
  const texto = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(!texto.includes("Metalúrgica Acme") && texto.includes("Transportadora Beta"), "a removida some do relatório");
  assert.equal(db.tabelas.entrevistas_candidato[0].editada_por, "u-sup1");
  const log = auditoria(db).filter((l: any) => l.acao === "entrevista_editada_apos_finalizar").pop();
  assert.deepEqual(log.detalhes.experiencias_removidas, [1]);
  assert.ok(!/Metal|Acme|Operador|2\.100/.test(JSON.stringify(log.detalhes)), "auditoria sem conteúdo");

  // Remover linha em branco de entrevista finalizada não é edição de conteúdo: sem IA e sem auditoria.
  const vazia = await addExp(id);
  chamadasIa.length = 0;
  const n0 = auditoria(db).length;
  assert.equal((await chamar(EXP_ITEM.DELETE, { metodo: "DELETE", params: { id, expId: vazia.id } })).status, 200);
  assert.equal(chamadasIa.length, 0);
  assert.equal(auditoria(db).length, n0);
});

await ok("experiências edição depois de finalizar com a IA fora do ar: o relatório sai com os textos digitados (nunca fica o antigo)", async () => {
  const db = cenarioRelatorio();
  const { id, a } = await entrevistaComExperiencias(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.ok(db.tabelas.entrevistas_candidato[0].resumo_ia.includes("NARRADO Empresa: Metalúrgica Acme"));
  respostaIa = () => new Error("fora do ar");
  const r = await patchExp(id, [{ id: a, cargo: "Outro cargo" }]);
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, true);
  const texto = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(texto.includes("Outro cargo") && texto.includes("Operava prensa e conferia peças.") && !texto.includes("NARRADO"));
  respostaIa = () => new Error("fora do ar");
  const del = await chamar(EXP_ITEM.DELETE, { metodo: "DELETE", params: { id, expId: a } });
  assert.equal(del.status, 200);
  assert.equal(del.corpo.resumo_ok, true);
  assert.ok(!conferir(db.tabelas.entrevistas_candidato[0].resumo_ia).includes("Outro cargo"));
});

await ok("experiências: apagar a entrevista leva as experiências junto (cascade só no banco; aqui, o texto da migration) e 'Gerar relatório' converte para o padrão novo", async () => {
  const sqlExp = readFileSync("supabase/migration_entrevista_experiencias.sql", "utf8");
  assert.match(sqlExp, /entrevista_id\s+uuid not null references public\.entrevistas_candidato\(id\) on delete cascade/);
  const db = cenarioRelatorio();
  const { id, a } = await entrevistaComExperiencias(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  // Entrevista antiga: guarda o resumo livre da IA de antes.
  db.tabelas.entrevistas_candidato[0].resumo_ia = "Resumo livre antigo da IA.";
  await patchExp(id, [{ id: a, cargo: "Cargo novo" }]);
  assert.ok(!db.tabelas.entrevistas_candidato[0].resumo_ia.includes("Resumo livre antigo"), "a edição já troca o texto antigo");
  db.tabelas.entrevistas_candidato[0].resumo_ia = "Resumo livre antigo da IA.";
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.corpo.resumo_ok, true);
  const texto = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(texto.startsWith("OPERADOR A\n\n") && texto.includes("Cargo novo"));
  assert.ok(!texto.includes("Resumo livre antigo"));
});

await ok("experiências fonte: cada rota nova tem o gate; mapa de visibilidade definido num único lugar; telas e portal ligados", () => {
  const ler = (p: string) => readFileSync(p, "utf8");
  for (const p of ["src/app/api/entrevistas/[id]/experiencias/route.ts", "src/app/api/entrevistas/[id]/experiencias/[expId]/route.ts"]) {
    assert.match(ler(p), /abrirEntrevista/, p);
    assert.ok(!/vagas\(/.test(ler(p).replace(/\/\/.*$/gm, "")), p);
  }
  // O mapa é definido numa única linha de código; ninguém mais decide visibilidade de campo.
  const arquivos = ["src/lib/entrevistaEstruturada.ts", "src/lib/entrevistaPortal.ts", "src/lib/entrevistaResumo.ts", "src/lib/entrevistaDados.ts", "src/app/portal/(app)/candidato/[id]/page.tsx",
    "src/components/EntrevistaExperiencias.tsx", "src/components/ModalEntrevistaEstruturada.tsx", "src/components/EntrevistaPerfil.tsx"];
  const definicoes = arquivos.filter((p) => /VISIBILIDADE_CAMPO_EXPERIENCIA\s*:\s*Record/.test(ler(p)));
  assert.deepEqual(definicoes, ["src/lib/entrevistaEstruturada.ts"]);
  assert.ok(!/VISIBILIDADE_CAMPO_EXPERIENCIA/.test(ler("src/lib/entrevistaPortal.ts")) && !/VISIBILIDADE_CAMPO_EXPERIENCIA/.test(ler("src/lib/entrevistaResumo.ts")), "portal e IA passam pelas funções, não pelo mapa cru");
  assert.ok(!/entrevista_experiencias|experienciasVisiveisAoCliente/.test(ler("src/lib/entrevistaPortal.ts")), "o portal não lê experiências: só o relatório");
  assert.match(ler("src/lib/entrevistaResumo.ts"), /experienciasVisiveisComId\(/);
  assert.match(ler("src/lib/entrevistaDados.ts"), /entrevista_experiencias/);
  assert.match(ler("src/components/ModalEntrevistaEstruturada.tsx"), /EntrevistaExperiencias/);
  assert.match(ler("src/components/EntrevistaPerfil.tsx"), /EntrevistaExperiencias/);
  assert.match(ler("src/components/EntrevistaPerfil.tsx"), /ExperienciasLeitura/);
  assert.ok(!/entrevista\.experiencias/.test(ler("src/app/portal/(app)/candidato/[id]/page.tsx")), "a página do portal não desenha experiências");
  assert.ok(!/entrevista_experiencias/.test(ler("src/app/portal/(app)/candidato/[id]/page.tsx")), "a página do portal não consulta a tabela");
  assert.match(ler("src/components/EntrevistaExperiencias.tsx"), /window\.confirm/);
  assert.match(ler("src/components/EntrevistaExperiencias.tsx"), /\+ Adicionar experiência/);
});

await ok("fonte da tela: dica discreta do período, botão Copiar relatório, texto com quebras de linha, rótulo 'Relatório da entrevista' e nenhum 'Gerar resumo' sobrando", () => {
  const ler = (p: string) => readFileSync(p, "utf8");
  const exp = ler("src/components/EntrevistaExperiencias.tsx");
  assert.match(exp, /Opcional\. Com o período, o relatório mostra o tempo na empresa\./);
  assert.match(exp, /Início: dd\/mm\/aaaa, mm\/aaaa ou aaaa/);
  assert.match(exp, /\(vazio = até o momento\)/);
  const copiar = ler("src/components/CopiarRelatorio.tsx");
  assert.match(copiar, /Copiar relatório/);
  assert.match(copiar, /Copiado/);
  for (const p of ["src/components/ModalEntrevistaEstruturada.tsx", "src/components/EntrevistaPerfil.tsx"]) {
    const src = ler(p);
    assert.match(src, /<EditorRelatorio/, p);
    assert.match(src, /RELATÓRIO DA ENTREVISTA/, p);
    assert.ok(!/Gerar resumo|Resumo da IA|RESUMO DA IA|Gerando resumo/i.test(src), `${p}: sem "resumo" nos textos de tela`);
  }
  const editor = ler("src/components/EditorRelatorio.tsx");
  assert.match(editor, /<CopiarRelatorio/);
  assert.match(editor, /pre-line/);
  assert.ok(!/Gerar resumo|Resumo da IA|RESUMO DA IA|Gerando resumo/i.test(editor), 'sem "resumo" nos textos de tela');
  assert.match(ler("src/components/ModalEntrevistaEstruturada.tsx"), /Finalizar e gerar relatório/);
  assert.match(ler("src/components/EntrevistaPerfil.tsx"), /Gerar relatório/);
  const portal = ler("src/app/portal/(app)/candidato/[id]/page.tsx");
  assert.match(portal, /whitespace-pre-line/);
  assert.match(portal, /Entrevista com a Salmazos/);
  assert.ok(!/Relatório da entrevista/.test(portal), "o portal mostra só o título, as etiquetas e o relatório (a seção 'Experiências profissionais' que resta na página é a do cadastro do candidato)");
  assert.ok(!/Resumo gerado por IA/.test(portal));
  const lib = ler("src/lib/entrevistaEstruturada.ts");
  assert.ok(!/SISTEMA_RESUMO|garantirFumanteNoResumo|AVISO_REFORCO_RESUMO|Candidato fumante/.test(lib), "o resumo livre da IA e a regra 'Candidato fumante' saíram");
  assert.ok(!/bebe/.test(ler("src/lib/entrevistaRelatorio.ts").replace(/^\s*\/\/.*$/gm, "")), "o módulo do relatório nem conhece a pergunta 'bebe'");
});

await ok(`relatório: nenhum dos ${relatoriosGerados.length} relatórios gerados neste teste contém "candidato", "candidata", "desligado" ou "desligada"`, () => {
  assert.ok(relatoriosGerados.length > 15, `só ${relatoriosGerados.length} relatórios conferidos`);
  for (const t of relatoriosGerados) assert.ok(!PROIBIDAS.test(t), t);
});

await ok("narração (Modelo 1): um texto natural, como a IA de verdade escreveria, passa na validação e entra no relatório; o bloco sem narração segue com o texto fixo", () => {
  const respostas = [
    R("idade", "texto", { texto: "35" }), R("estado_civil", "texto", { texto: "Solteira" }), R("filhos", "sim_nao_texto", { sim: false }), R("fuma", "sim_nao", { sim: false }),
    R("saude_medicacao", "sim_nao_texto", { sim: false }), R("reside", "texto", { texto: "Santa Bárbara d'Oeste no bairro Planalto do Sol" }),
    R("trabalho_sem_registro", "sim_nao_texto", { sim: true, texto: "realiza entregas pelo Mercado Livre" }),
  ];
  const experiencias = MODELO1_EXPERIENCIAS.map((e, i) => {
    const ini = PER.interpretarPeriodo(e.inicio).valor;
    const fim = PER.interpretarPeriodo(e.fim).valor;
    return X(`x${i}`, { ...e, inicio: ini.iso, inicio_so_mes: ini.soMes, inicio_so_ano: ini.soAno, fim: fim.iso, fim_so_mes: fim.soMes, fim_so_ano: fim.soAno });
  });
  const dados = { nome: "Driele Mota Barbosa", cargoVaga: "Costureira", respostas, experiencias };
  const { blocos } = REL.montarBlocos(dados);
  assert.deepEqual(blocos.map((b: any) => b.id), ["abertura", "sem_registro_e_carteira", "exp_1", "exp_2", "exp_3"]);
  const natural: Record<string, string> = {
    abertura: "Driele Mota Barbosa, 35 anos, solteira, sem filhos, não fuma. Informou que não possui problemas de saúde e não faz uso de medicação controlada.",
    sem_registro_e_carteira: "Relatou que realiza entregas pelo Mercado Livre, sem registro em carteira.",
    exp_1: "Trabalhou na empresa Fazzolin como Costureira, durante 3 anos e 4 meses, no período de 14/03/2022 a 18/07/2025. Era responsável pela operação de máquinas de costura reta e overloque na confecção e acabamento de peças, seguindo os padrões de qualidade e produtividade da linha.",
  };
  const { aprovados, recusas } = RIA.validarNarracoes(blocos, JSON.stringify(natural));
  assert.deepEqual(Object.keys(aprovados).sort(), ["abertura", "exp_1", "sem_registro_e_carteira"]);
  assert.deepEqual(recusas.map((r: any) => `${r.id}:${r.motivo}`).sort(), ["exp_2:vazio", "exp_3:vazio"], "só os blocos que a IA não devolveu");
  const texto = conferir(REL.montarRelatorio({ ...dados, narrados: aprovados }));
  const paragrafos = texto.split("\n\n");
  assert.equal(paragrafos[0], "COSTUREIRA");
  assert.equal(paragrafos[1], `${natural.abertura}\nReside em Santa Bárbara d'Oeste no bairro Planalto do Sol.`, "'Reside em' é linha fixa logo abaixo da abertura narrada");
  assert.equal(paragrafos[3], `${natural.exp_1}\nRemuneração mensal: R$ 2.173,00.\nMotivo da saída: corte de funcionários.`, "remuneração e motivo são fixos, abaixo da narração");
  assert.equal(paragrafos.slice(4).join("\n\n"), MODELO1_ESPERADO.split("\n\n").slice(4).join("\n\n"), "as outras duas experiências ficam no texto fixo");
});

await ok("narração (Modelo do Tecelão): formação narrada leva o rótulo fixo na frente; narração que repete o rótulo ou escreve remuneração/motivo/CNH inventados cai no texto fixo", () => {
  const respostas = [
    R("escolaridade", "texto", { texto: "Ensino medio completo" }), R("cursos", "texto", { texto: "informatica basica" }), R("reside", "texto", { texto: "Santa Bárbara d'Oeste" }),
    R("cnh", "sim_nao_texto", { sim: true, texto: "A/B" }), R("veiculo_proprio", "sim_nao", { sim: true }),
  ];
  const experiencias = [X("a", { empresa: "Covolan", cargo: "Tecelão III", atividades: "operava teares", remuneracao: "3500", motivo_saida: "motivos pessoais", inicio: "2024-10-02", fim: "2025-08-12" })];
  const dados = { nome: "Rodrigo Yek", cargoVaga: "Tecelão", respostas, experiencias };
  const { blocos } = REL.montarBlocos(dados);
  assert.deepEqual(blocos.map((b: any) => b.id), ["abertura", "formacao", "exp_1", "cnh_veiculo"]);
  const formacao = blocos.find((b: any) => b.id === "formacao");
  assert.equal(formacao.antes, "Formação | Conhecimentos: ");
  assert.equal(formacao.fixo, "Formação | Conhecimentos: Ensino medio completo. informatica basica.", "reserva: como digitado, com ponto final");
  assert.deepEqual(formacao.fatos, ["Escolaridade: Ensino medio completo", "Cursos e conhecimentos: informatica basica"]);
  assert.equal(blocos.find((b: any) => b.id === "cnh_veiculo").fatos.length, 0, "CNH não vai à IA");
  const natural: Record<string, string> = {
    abertura: "Rodrigo Yek.",
    formacao: "Ensino médio completo e curso de informática básica.",
    exp_1: "Trabalhou na empresa Covolan como Tecelão III, durante 10 meses, no período de 02/10/2024 a 12/08/2025. Suas atividades envolviam a operação de teares.",
  };
  const { aprovados } = RIA.validarNarracoes(blocos, JSON.stringify(natural));
  assert.deepEqual(Object.keys(aprovados).sort(), ["abertura", "exp_1", "formacao"]);
  const texto = conferir(REL.montarRelatorio({ ...dados, narrados: aprovados }));
  assert.equal(texto, [
    "TECELÃO", "",
    "Rodrigo Yek.", "Reside em Santa Bárbara d'Oeste.", "",
    "Formação | Conhecimentos: Ensino médio completo e curso de informática básica.", "",
    "Trabalhou na empresa Covolan como Tecelão III, durante 10 meses, no período de 02/10/2024 a 12/08/2025. Suas atividades envolviam a operação de teares.",
    "Remuneração mensal: R$ 3.500,00.", "Motivo da saída: motivos pessoais.", "",
    "Possui CNH categorias A/B e veículo próprio.",
  ].join("\n"));
  const repetiu = RIA.validarNarracoes(blocos.filter((b: any) => b.fatos.length > 0), JSON.stringify({ ...natural, formacao: "Formação | Conhecimentos: Ensino médio completo." }));
  assert.deepEqual(repetiu.recusas.map((r: any) => `${r.id}:${r.motivo}`), ["formacao:rotulo_repetido"]);
  const comRem = RIA.validarNarracoes(blocos.filter((b: any) => b.fatos.length > 0), JSON.stringify({ ...natural, exp_1: `${natural.exp_1} Recebia R$ 3.500,00.` }));
  assert.deepEqual(comRem.recusas.map((r: any) => r.motivo), ["numeros"], "a IA não escreve a remuneração (número a mais)");
  const semNarracao = conferir(REL.montarRelatorio(dados));
  assert.ok(semNarracao.includes("Formação | Conhecimentos: Ensino medio completo. informatica basica.") && semNarracao.includes("Remuneração mensal: R$ 3.500,00.\nMotivo da saída: motivos pessoais."), "IA fora do ar: mesmo layout");
});

await ok("layout do Tecelão pela rota: com a IA FORA DO AR o relatório sai completo no mesmo layout; com a IA, remuneração e motivo continuam fixos e a IA nunca os recebe", async () => {
  const db = cenarioRelatorio();
  const { id } = await entrevistaComExperiencias(db);
  respostaIa = () => new Error("IA fora do ar");
  await comLogs(async () => { assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).corpo.resumo_ok, true); });
  const fora = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(fora.startsWith("OPERADOR A\n\nFulano"), fora);
  assert.ok(fora.includes("Remuneração mensal: R$ 2.100,00.\nMotivo da saída: Fim do contrato de experiência."), "linhas fixas da 1ª experiência");
  assert.ok(fora.includes("Remuneração mensal: R$ 1.800,00.\nMotivo da saída: Mudou de cidade."), "linhas fixas da 2ª experiência");
  assert.ok(fora.endsWith("Possui CNH categoria B."), "CNH fixa");
  respostaIa = narracao;
  chamadasIa.length = 0;
  assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).status, 200);
  const comIa = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(comIa.includes("Remuneração mensal: R$ 2.100,00.\nMotivo da saída: Fim do contrato de experiência."), comIa);
  for (const chamada of chamadasIa) {
    const corpo: string = JSON.parse(chamada.corpo).messages[0].content;
    assert.ok(!/Remuneração|R\$|Motivo da saída|Fim do contrato|Mudou de cidade/.test(corpo), "a IA nunca recebe remuneração nem motivo");
  }
});

await ok("entrevista nova do cenário do relatório também nasce sem ciência (nenhum caminho grava 'true' sozinho)", async () => {
  const db = cenarioRelatorio();
  await iniciar(db);
  const e = db.tabelas.entrevistas_candidato[0];
  assert.deepEqual([e.ciente_candidato, e.ciente_texto, e.ciente_em], [false, null, null]);
});

// ── Negação inventada pela IA ────────────────────────────────────────────────
const NEGACAO_PALAVRAS = /\b(nao|nem|nunca|nenhum|nenhuma|nenhuns|nenhumas|jamais|sem)\b/g;
const negacoesDe = (t: string) => (LIB.normalizarParaRegras(t).match(NEGACAO_PALAVRAS) ?? []).length;
const blocoDe = (id: string, respostas: any[], experiencias: any[] = []) => REL.montarBlocos({ nome: "Ana Souza", cargoVaga: null, respostas, experiencias }).blocos.find((b: any) => b.id === id);
const validar = (b: any, t: string) => RIA.validarNarracoes([b], JSON.stringify({ [b.id]: t })).recusas.map((r: any) => r.motivo);

await ok("negação: o caso real (Sim + 'pressão alta controlada', a IA escreve 'e não faz uso de medicação controlada') REPROVA e a abertura usa o texto fixo; os outros blocos seguem narrados", async () => {
  const db = cenarioRelatorio();
  db.tabelas.candidatos[0].nome_completo = "Fulano ZZTEST da Silva";
  const id = await entrevistaPreenchida(db);
  await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { saude_medicacao: { sim: true, texto: "pressão alta controlada" } }) });
  const inventado = "Fulano ZZTEST da Silva, 28 anos, casado, é fumante. Informou que possui problema de saúde, apresentando pressão alta controlada, e não faz uso de medicação controlada.";
  respostaIa = (e) => { const o = JSON.parse(narracao(e)); if (o.abertura) o.abertura = inventado; return JSON.stringify(o); };
  const logs = await comLogs(async () => { assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).corpo.resumo_ok, true); });
  const texto = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(texto.includes("Informou problema de saúde ou uso de medicação controlada: pressão alta controlada."), "texto fixo de reserva");
  assert.ok(!/não faz uso/i.test(texto), "a negação inventada não chega ao relatório");
  assert.ok(texto.includes("Possui CNH categoria B."), "os outros blocos seguem (narrados ou fixos)");
  assert.deepEqual(logs.map((l) => l.replace(/^\[entrevistaRelatorio\] narração recusada \(tentativa (\d)\), bloco (\w+), regra: /, "$1 $2 ")), ["1 abertura negacao_nova", "2 abertura negacao_nova"]);
  assert.ok(logs.every((l) => !/pressão|Fulano|medicação/i.test(l)), "log sem conteúdo");
  const enviado = JSON.parse(chamadasIa[0].corpo);
  const ab = JSON.parse(enviado.messages[0].content).blocos.find((b: any) => b.id === "abertura");
  assert.ok(ab.fatos.includes("Respondeu SIM à pergunta combinada sobre problema de saúde ou uso de medicação controlada. Detalhe informado: pressão alta controlada."));
  assert.deepEqual(ab.instrucoes, ["Não afirme, nem negue, separadamente se a pessoa usa medicação ou se tem problema de saúde além do que o detalhe diz. Use só o detalhe."]);
});

await ok("negação: resposta Sim com detalhe e Sim sem detalhe — o fato não tem negação nenhuma (só 'sem detalhar'), com a instrução; a validação direta barra a negação inventada", () => {
  const comDetalhe = blocoDe("abertura", [R("saude_medicacao", "sim_nao_texto", { sim: true, texto: "pressão alta controlada" })]);
  assert.equal(negacoesDe(comDetalhe.fatos.join(" ")), 0, "Sim + detalhe: nenhuma negação nos fatos");
  assert.equal(comDetalhe.fixo, "Ana Souza. Informou problema de saúde ou uso de medicação controlada: pressão alta controlada.");
  assert.deepEqual(comDetalhe.instrucoes, [REL.INSTRUCAO_SAUDE_COMBINADA]);
  assert.deepEqual(validar(comDetalhe, "Ana Souza informou que possui problema de saúde, apresentando pressão alta controlada, e não faz uso de medicação controlada."), ["negacao_nova"]);
  assert.deepEqual(validar(comDetalhe, "Ana Souza informou problema de saúde ou uso de medicação controlada, com pressão alta controlada."), [], "só o detalhe: aceito");
  const semDetalhe = blocoDe("abertura", [R("saude_medicacao", "sim_nao_texto", { sim: true })]);
  assert.deepEqual(semDetalhe.fatos, ["Nome: Ana Souza", "Respondeu SIM à pergunta combinada sobre problema de saúde ou uso de medicação controlada, sem detalhar."]);
  assert.equal(semDetalhe.fixo, "Ana Souza. Informou problema de saúde ou uso de medicação controlada, sem detalhar.");
  assert.deepEqual(semDetalhe.instrucoes, [REL.INSTRUCAO_SAUDE_COMBINADA]);
  assert.deepEqual(validar(semDetalhe, "Ana Souza respondeu sim à pergunta sobre problema de saúde ou uso de medicação controlada, sem detalhar."), [], "o 'sem' do fato permite um 'sem'");
  assert.deepEqual(validar(semDetalhe, "Ana Souza respondeu sim à pergunta sobre problema de saúde ou uso de medicação controlada, sem detalhar, e não faz uso de remédio."), ["negacao_nova"]);
});

await ok("negação: resposta Não — 'não possui problemas de saúde e não faz uso de medicação controlada' é ACEITA (as duas negações são fato); uma terceira reprova", () => {
  const nao = blocoDe("abertura", [R("saude_medicacao", "sim_nao_texto", { sim: false })]);
  assert.deepEqual(nao.fatos, ["Nome: Ana Souza", "Informou que não possui problemas de saúde e não faz uso de medicação controlada."]);
  assert.equal(nao.instrucoes, undefined, "Não: sem instrução extra");
  assert.equal(nao.fixo, "Ana Souza. Informou que não possui problemas de saúde e não faz uso de medicação controlada.");
  assert.deepEqual(validar(nao, "Ana Souza informou que não possui problemas de saúde e não faz uso de medicação controlada."), []);
  assert.deepEqual(validar(nao, "Ana Souza contou que não tem problemas de saúde e não toma medicação controlada."), ["negacao_uso"], "mesma contagem, mas 'não toma' não está nos fatos (só 'não faz uso')");
  assert.deepEqual(validar(nao, "Ana Souza informou que não possui problemas de saúde e não faz o uso de medicação controlada."), [], "'faz o uso' e 'faz uso' são a mesma negação");
  assert.deepEqual(validar(nao, "Ana Souza informou que não possui problemas de saúde, não faz uso de medicação controlada e não possui vícios."), ["negacao_nova"], "negação a mais");
});

await ok("negação: 'sem registro' nos fatos permite um 'sem'; um 'sem' a mais reprova", () => {
  const b = blocoDe("sem_registro_e_carteira", [R("trabalho_sem_registro", "sim_nao_texto", { sim: true, texto: "realiza entregas pelo Mercado Livre" })]);
  assert.equal(negacoesDe(b.fatos.join(" ")), 1, "só o 'sem' do próprio rótulo do fato");
  assert.deepEqual(validar(b, "Relatou que realiza entregas pelo Mercado Livre, atuando sem registro em carteira."), []);
  assert.deepEqual(validar(b, "Relatou que realiza entregas pelo Mercado Livre, atuando sem registro em carteira e sem folga."), ["negacao_nova"]);
  assert.deepEqual(validar(b, "Relatou que realiza entregas pelo Mercado Livre, atuando sem registro em carteira e nunca folga."), ["negacao_nova"]);
});

await ok("negação: 'não faz uso', 'não usa', 'não toma' inventados reprovam em qualquer bloco; se os fatos já trazem essa negação exata, passa", () => {
  const exp = blocoDe("exp_1", [], [X("x", { empresa: "Acme", cargo: "Auxiliar", atividades: "Limpeza geral" })]);
  const base = "Trabalhou na empresa Acme como Auxiliar. Suas atividades envolviam a limpeza geral";
  assert.deepEqual(validar(exp, `${base}.`), []);
  for (const inventada of ["e não faz uso de EPI", "e não usa uniforme", "e não toma café", "e nunca usa luvas", "sem treinamento"]) {
    assert.deepEqual(validar(exp, `${base} ${inventada}.`), ["negacao_nova"], inventada);
  }
  // Com 1 negação já nos fatos o contador não reprova ("não usa" no lugar da mesma negação): a regra do "não faz uso/usa/toma" reprova.
  const comNeg = blocoDe("exp_1", [], [X("y", { empresa: "Acme", cargo: "Auxiliar", atividades: "Limpeza geral, não parava" })]);
  assert.deepEqual(validar(comNeg, `${base}, e não usa luvas.`), ["negacao_uso"], "mesma contagem, mas o 'não usa' é inventado");
  assert.deepEqual(validar(comNeg, `${base}, e não parava.`), [], "a negação que estava nos fatos passa");
  const comUso = blocoDe("exp_1", [], [X("z", { empresa: "Acme", cargo: "Auxiliar", atividades: "Limpeza geral, não usa luvas" })]);
  assert.deepEqual(validar(comUso, `${base}, e não usa luvas.`), [], "o fato digitado já diz 'não usa'");
  // CNH e veículo são texto FIXO e não vão à IA: nada para ela inventar (veículo não respondido nunca vira "não possui veículo").
  const cnh = blocoDe("cnh_veiculo", [R("cnh", "sim_nao_texto", { sim: true, texto: "B" })]);
  assert.equal(cnh.fatos.length, 0, "a IA não recebe a CNH");
  assert.equal(cnh.fixo, "Possui CNH categoria B.", "veículo não respondido: nada sobre veículo");
});

await ok("negação: respostas Sim (cirurgia, filhos, trabalho sem registro) geram fatos sem negação; só o Não traz negação (e é fato)", () => {
  const sim = [
    ["abertura", R("cirurgia_recente", "sim_nao_texto", { sim: true, texto: "apendicite" })],
    ["abertura", R("filhos", "sim_nao_texto", { sim: true, texto: "2" })],
  ] as const;
  for (const [id, r] of sim) assert.equal(negacoesDe(blocoDe(id, [r]).fatos.join(" ")), 0, `${r.chave}: Sim sem negação`);
  assert.equal(negacoesDe(blocoDe("sem_registro_e_carteira", [R("trabalho_sem_registro", "sim_nao_texto", { sim: true })]).fatos.join(" ")), 1, "só o 'sem' do rótulo");
  for (const [id, r] of [["abertura", R("cirurgia_recente", "sim_nao_texto", { sim: false })], ["abertura", R("filhos", "sim_nao_texto", { sim: false })]] as const) {
    assert.ok(negacoesDe(blocoDe(id, [r]).fatos.join(" ")) >= 1, `${r.chave}: Não é negação-fato`);
  }
  // A IA não consegue criar negação em cima de um Sim: cirurgia Sim + "não fez outras" reprova.
  const cir = blocoDe("abertura", [R("cirurgia_recente", "sim_nao_texto", { sim: true, texto: "apendicite em 2024" })]);
  assert.deepEqual(validar(cir, "Ana Souza informou que fez cirurgia recente, de apendicite em 2024, e não fez outras."), ["negacao_nova"]);
  assert.deepEqual(validar(cir, "Ana Souza informou que fez cirurgia recente, de apendicite em 2024."), []);
});

await ok("voz de recrutador é só tom: o prompt abre com a nova frase e mantém as travas; adjetivo de perfil inventado reprova, e o que está nos fatos passa", () => {
  assert.ok(RIA.SISTEMA_NARRACAO.startsWith("Você é um especialista em recrutamento e seleção e redige o relatório de uma entrevista como um recrutador que apresenta a pessoa a um cliente: com voz natural, fluida e profissional."));
  for (const trava of ["SOMENTE os fatos recebidos", "Não avalie a pessoa", "facilidade de aprendizado", "comprometimento", "dedicado", "perfil", "adequado", "só o TOM", "o conteúdo é limitado ao que foi respondido", "NÃO faz, NÃO tem", 'Nunca use "o candidato"']) assert.ok(RIA.SISTEMA_NARRACAO.includes(trava), trava);
  const exp = blocoDe("exp_1", [], [X("x", { empresa: "Acme", cargo: "Auxiliar", atividades: "Limpeza geral" })]);
  const base = "Trabalhou na empresa Acme como Auxiliar. Suas atividades envolviam a limpeza geral";
  for (const inventada of ["com facilidade de aprendizado", "e demonstrava comprometimento", "sendo uma pessoa dedicada", "e tem perfil adequado"]) assert.deepEqual(validar(exp, `${base} ${inventada}.`), ["avaliacao_perfil"], inventada);
  const comPerfil = blocoDe("exp_1", [], [X("y", { empresa: "Acme", cargo: "Auxiliar", atividades: "Atendimento e perfil de clientes" })]);
  assert.deepEqual(validar(comPerfil, "Trabalhou na empresa Acme como Auxiliar. Suas atividades envolviam o atendimento e o perfil de clientes."), [], "palavra que está nos fatos digitados passa");
});

await ok("cirurgia RECENTE: o fato e a instrução levam a palavra; texto sem 'recente' reprova (cirurgia_sem_recente) e sai a reserva com 'recente'; resposta Não segue como estava", async () => {
  const sim = blocoDe("abertura", [R("cirurgia_recente", "sim_nao_texto", { sim: true, texto: "cirurgia de vesícula" })]);
  assert.ok(sim.fatos.includes("Respondeu SIM à pergunta 'Fez cirurgia RECENTE?'. Detalhe: cirurgia de vesícula."));
  assert.deepEqual(sim.instrucoes, [REL.INSTRUCAO_CIRURGIA_RECENTE]);
  assert.ok(REL.INSTRUCAO_CIRURGIA_RECENTE.includes("cirurgia RECENTE"));
  assert.equal(sim.fixo, "Ana Souza. Informou que fez cirurgia recente: cirurgia de vesícula.");
  assert.deepEqual(validar(sim, "Ana Souza relatou que realizou cirurgia de vesícula."), ["cirurgia_sem_recente"]);
  assert.deepEqual(validar(sim, "Ana Souza relatou que realizou cirurgia de vesícula recente."), []);
  const semDetalhe = blocoDe("abertura", [R("cirurgia_recente", "sim_nao_texto", { sim: true })]);
  assert.deepEqual(validar(semDetalhe, "Ana Souza fez uma cirurgia."), ["cirurgia_sem_recente"]);
  assert.deepEqual(validar(semDetalhe, "Ana Souza fez uma cirurgia recente."), []);
  const nao = blocoDe("abertura", [R("cirurgia_recente", "sim_nao_texto", { sim: false })]);
  assert.equal(nao.fixo, "Ana Souza. Informou que não fez cirurgia recente.");
  assert.deepEqual(validar(nao, "Ana Souza informou que não fez cirurgia recente."), []);
  // De ponta a ponta: a IA tira o "recente" -> abertura vai em texto fixo; as outras partes seguem.
  const db = cenarioRelatorio();
  db.tabelas.candidatos[0].nome_completo = "Fulano ZZTEST da Silva";
  const id = await entrevistaPreenchida(db);
  await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { cirurgia_recente: { sim: true, texto: "cirurgia de vesícula" } }) });
  respostaIa = (e) => { const o = JSON.parse(narracao(e)); if (o.abertura) o.abertura = "Fulano ZZTEST da Silva, 28 anos, casado, é fumante. Relatou que realizou cirurgia de vesícula."; return JSON.stringify(o); };
  const logs = await comLogs(async () => { assert.equal((await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } })).corpo.resumo_ok, true); });
  const texto = conferir(db.tabelas.entrevistas_candidato[0].resumo_ia);
  assert.ok(texto.includes("Informou que fez cirurgia recente: cirurgia de vesícula."), "reserva com 'recente'");
  assert.ok(!texto.includes("realizou cirurgia"), "a narração sem 'recente' não chega ao relatório");
  assert.deepEqual(logs.map((l) => l.replace(/^\[entrevistaRelatorio\] narração recusada \(tentativa (\d)\), bloco (\w+), regra: /, "$1 $2 ")), ["1 abertura cirurgia_sem_recente", "2 abertura cirurgia_sem_recente"]);
  const enviado = JSON.parse(chamadasIa[0].corpo);
  assert.ok(JSON.parse(enviado.messages[0].content).blocos.find((b: any) => b.id === "abertura").instrucoes.includes(REL.INSTRUCAO_CIRURGIA_RECENTE), "a instrução vai à IA");
});

await ok("abertura padrão da experiência: 'Trabalhou na empresa X como Y, durante T, no período de A a B.' NESSA ORDEM; ordem invertida, comma faltando e fora do padrão reprovam; sem tempo, só 'no período de A a B'", () => {
  const anos = blocoDe("exp_1", [], [X("x", { empresa: "Tetra Pak", cargo: "Ajudante de Produção", atividades: "operava a linha de embalagem", inicio: "1998-01-01", inicio_so_ano: true, fim: "2024-01-01", fim_so_ano: true })]);
  assert.equal(anos.comeca, "Trabalhou na empresa Tetra Pak como Ajudante de Produção");
  assert.deepEqual(anos.exige, [", no período de 1998 a 2024"], "só o ano: sem 'durante'");
  assert.deepEqual(validar(anos, "Trabalhou na Tetra Pak como Ajudante de Produção de 1998 a 2024."), ["exp_abertura_fora_do_padrao"]);
  assert.deepEqual(validar(anos, "Trabalhou na empresa Tetra Pak como Ajudante de Produção de 1998 a 2024. Suas atividades envolviam a operação da linha de embalagem."), ["exp_periodo_fora_do_padrao"]);
  assert.deepEqual(validar(anos, "Trabalhou na empresa Tetra Pak como Ajudante de Produção, no período de 1998 a 2024. Suas atividades envolviam a operação da linha de embalagem."), [], "tempo omitido: sem 'durante'");
  assert.deepEqual(validar(anos, "trabalhou na empresa tetra pak como ajudante de producao, no periodo de 1998 a 2024. Operava a linha de embalagem."), [], "sem acento e sem diferença de maiúsculas");
  assert.deepEqual(validar(anos, "Em 1998 a 2024, operava a linha de embalagem na empresa Tetra Pak como Ajudante de Produção."), ["exp_abertura_fora_do_padrao"]);
  const completo = blocoDe("exp_1", [], [X("y", { empresa: "Acme", cargo: "Auxiliar", atividades: "Limpeza geral", inicio: "2022-03-14", fim: "2025-07-18" })]);
  assert.deepEqual(completo.exige, [", durante 3 anos e 4 meses, no período de 14/03/2022 a 18/07/2025"]);
  const fim = " Cuidava da limpeza geral.";
  assert.deepEqual(validar(completo, `Trabalhou na empresa Acme como Auxiliar, durante 3 anos e 4 meses, no período de 14/03/2022 a 18/07/2025.${fim}`), [], "ordem correta aceita");
  assert.deepEqual(validar(completo, `Trabalhou na empresa Acme como Auxiliar, no período de 14/03/2022 a 18/07/2025, durante 3 anos e 4 meses.${fim}`), ["exp_periodo_fora_do_padrao"], "ordem invertida reprova");
  assert.deepEqual(validar(completo, `Trabalhou na empresa Acme como Auxiliar, no período de 14/03/2022 a 18/07/2025, por 3 anos e 4 meses.${fim}`), ["exp_periodo_fora_do_padrao"], "falta 'durante T'");
  assert.deepEqual(validar(completo, `Trabalhou na empresa Acme como Auxiliar durante 3 anos e 4 meses, no período de 14/03/2022 a 18/07/2025.${fim}`), ["exp_periodo_fora_do_padrao"], "falta a vírgula antes de 'durante'");
  assert.deepEqual(validar(completo, `Trabalhou na empresa Acme como Auxiliar, durante 3 anos e 4 meses. No período de 14/03/2022 a 18/07/2025, cuidava da limpeza geral.`), ["exp_periodo_fora_do_padrao"], "tem que ser uma sequência só");
  const semPeriodo = blocoDe("exp_1", [], [X("z", { empresa: "Acme", cargo: "Auxiliar", atividades: "Limpeza geral" })]);
  assert.deepEqual(semPeriodo.exige, [], "sem período: não exige 'no período de'");
  assert.deepEqual(validar(semPeriodo, "Trabalhou na empresa Acme como Auxiliar. Cuidava da limpeza geral."), []);
  // Texto fixo de reserva na mesma ordem.
  assert.equal(completo.fixo, "Trabalhou na empresa Acme como Auxiliar, durante 3 anos e 4 meses, no período de 14/03/2022 a 18/07/2025. Limpeza geral.");
  assert.equal(anos.fixo, "Trabalhou na empresa Tetra Pak como Ajudante de Produção, no período de 1998 a 2024. Operava a linha de embalagem.", "tempo omitido no texto fixo: sem 'durante'");
  assert.ok(RIA.SISTEMA_NARRACAO.includes(RIA.REGRA_EXPERIENCIA) && RIA.AVISO_REFORCO_NARRACAO.includes(RIA.REGRA_EXPERIENCIA));
  assert.ok(RIA.REGRA_EXPERIENCIA.includes("Trabalhou na empresa X como Y, durante T, no período de A a B.") && RIA.REGRA_EXPERIENCIA.includes("Nunca inverta: 'no período de A a B, durante T' está errado."));
  assert.ok(RIA.SISTEMA_NARRACAO.includes('"Trabalhou na empresa X como Y, durante T, no período de A a B."'));
  assert.ok(RIA.SISTEMA_NARRACAO.includes("cirurgia recente") && RIA.AVISO_REFORCO_NARRACAO.includes("recente"));
});

await ok("saúde separada: 'saude' Sim com detalhe e 'medicacao' Sim/Não viram fatos próprios; saúde Não e em branco não mencionam nada; a pergunta combinada antiga segue igual", () => {
  const ab = (rs: any[]) => blocoDe("abertura", rs);
  const sSim = ab([R("saude", "sim_nao_texto", { sim: true, texto: "diabetes" })]);
  assert.deepEqual(sSim.fatos, ["Nome: Ana Souza", "Informou que possui diabetes."]);
  assert.equal(sSim.fixo, "Ana Souza. Informou que possui diabetes.");
  assert.deepEqual(sSim.instrucoes, [REL.INSTRUCAO_SAUDE_SEPARADA]);
  const sNao = ab([R("saude", "sim_nao_texto", { sim: false })]);
  assert.deepEqual(sNao.fatos, ["Nome: Ana Souza"], "saúde Não: nada é mencionado");
  assert.equal(sNao.fixo, "Ana Souza.");
  assert.equal(sNao.instrucoes, undefined);
  assert.deepEqual(ab([R("saude", "sim_nao_texto", { sim: null, texto: null })]).fatos, ["Nome: Ana Souza"], "em branco: nada");
  const mSim = ab([R("medicacao", "sim_nao_texto", { sim: true })]);
  assert.deepEqual(mSim.fatos, ["Nome: Ana Souza", "Faz uso de medicação controlada."]);
  assert.equal(mSim.fixo, "Ana Souza. Informou que faz uso de medicação controlada.");
  assert.deepEqual(ab([R("medicacao", "sim_nao_texto", { sim: true, texto: "losartana" })]).fatos, ["Nome: Ana Souza", "Faz uso de medicação controlada: losartana."], "com detalhe");
  const mNao = ab([R("medicacao", "sim_nao_texto", { sim: false })]);
  assert.deepEqual(mNao.fatos, ["Nome: Ana Souza", "Não faz uso de medicação controlada."], "fato explícito");
  assert.equal(mNao.fixo, "Ana Souza. Informou que não faz uso de medicação controlada.");
  assert.deepEqual(ab([R("medicacao", "sim_nao_texto", { sim: null })]).fatos, ["Nome: Ana Souza"], "em branco: nada");
  const juntas = ab([R("saude", "sim_nao_texto", { sim: true, texto: "pressão alta" }), R("medicacao", "sim_nao_texto", { sim: false })]);
  assert.equal(juntas.fixo, "Ana Souza. Informou que possui pressão alta. Informou que não faz uso de medicação controlada.");
  assert.deepEqual(juntas.instrucoes, [REL.INSTRUCAO_SAUDE_SEPARADA], "a instrução não se repete");
  // Entrevistas já finalizadas (pergunta combinada) continuam exatamente como estavam.
  assert.equal(ab([R("saude_medicacao", "sim_nao_texto", { sim: false })]).fixo, "Ana Souza. Informou que não possui problemas de saúde e não faz uso de medicação controlada.");
  assert.equal(ab([R("saude_medicacao", "sim_nao_texto", { sim: true, texto: "hipertensão" })]).fixo, "Ana Souza. Informou problema de saúde ou uso de medicação controlada: hipertensão.");
  assert.deepEqual(ab([R("saude_medicacao", "sim_nao_texto", { sim: true, texto: "hipertensão" })]).instrucoes, [REL.INSTRUCAO_SAUDE_COMBINADA]);
  // Interna continua interna: respostas marcadas como não visíveis nunca entram.
  assert.deepEqual(ab([R("saude", "sim_nao_texto", { sim: true, texto: "asma" }, false), R("medicacao", "sim_nao_texto", { sim: false }, false)]).fatos, ["Nome: Ana Souza"]);
});

await ok("saúde separada: a IA só pode negar medicação se o fato 'Não faz uso de medicação controlada' existir; sem ele reprova; não inventa saúde nem medicação", () => {
  const nao = blocoDe("abertura", [R("medicacao", "sim_nao_texto", { sim: false })]);
  assert.deepEqual(validar(nao, "Ana Souza informou que não faz uso de medicação controlada."), [], "com o fato explícito: aceito");
  assert.deepEqual(validar(nao, "Ana Souza informou que não faz o uso de medicação controlada."), []);
  assert.deepEqual(validar(nao, "Ana Souza informou que não faz uso de medicação controlada e não possui problemas de saúde."), ["negacao_nova"], "a saúde não foi dita: sem negação inventada");
  const soSaude = blocoDe("abertura", [R("saude", "sim_nao_texto", { sim: true, texto: "diabetes" })]);
  assert.deepEqual(validar(soSaude, "Ana Souza informou que possui diabetes e não faz uso de medicação controlada."), ["negacao_nova"], "sem o fato de medicação: reprova");
  assert.deepEqual(validar(soSaude, "Ana Souza informou que possui diabetes e usa medicação controlada."), ["medicacao_inventada"], "nem afirmar medicação sem o fato");
  assert.deepEqual(validar(soSaude, "Ana Souza informou que possui diabetes."), []);
  const semNada = blocoDe("abertura", [R("saude", "sim_nao_texto", { sim: false })]);
  assert.deepEqual(validar(semNada, "Ana Souza informou que não possui problemas de saúde."), ["negacao_nova"], "saúde Não não é mencionada: a IA não pode negar");
  assert.deepEqual(validar(semNada, "Ana Souza tem boa saúde."), ["saude_inventada"]);
  const soMed = blocoDe("abertura", [R("medicacao", "sim_nao_texto", { sim: true, texto: "losartana" })]);
  assert.deepEqual(validar(soMed, "Ana Souza informou que faz uso de medicação controlada: losartana."), []);
  assert.deepEqual(validar(soMed, "Ana Souza informou que faz uso de medicação controlada, losartana, e não faz uso de outros remédios."), ["negacao_nova"]);
  // A pergunta combinada antiga continua aceitando o que aceitava.
  const antiga = blocoDe("abertura", [R("saude_medicacao", "sim_nao_texto", { sim: false })]);
  assert.deepEqual(validar(antiga, "Ana Souza informou que não possui problemas de saúde e não faz uso de medicação controlada."), []);
  assert.ok(RIA.SISTEMA_NARRACAO.includes(RIA.REGRA_NEGACAO));
});

await ok("negação: o prompt e o aviso de reforço trazem a regra nova, palavra por palavra", () => {
  const regra = "Nunca afirme que a pessoa NÃO faz, NÃO tem ou NÃO possui algo se os fatos não disserem isso explicitamente com a palavra 'não' ou 'sem'. Uma resposta 'Sim' a uma pergunta que junta duas coisas não diz nada sobre cada coisa separada: use apenas o detalhe informado, sem completar o que faltou. 'Não fuma' e 'não possui vícios' são coisas diferentes: escreva cada uma SOMENTE se estiver nos fatos, e nunca troque uma pela outra.";
  assert.equal(RIA.REGRA_NEGACAO, regra);
  assert.ok(RIA.SISTEMA_NARRACAO.includes(regra));
  assert.ok(RIA.AVISO_REFORCO_NARRACAO.includes(regra));
});

// ── Estado da entrevista no botão do card ────────────────────────────────────
const ESTADO = await importar("src/lib/entrevistaEstado.ts");
const DADOS = await importar("src/lib/entrevistaDados.ts");

await ok("estado do card: nenhuma / só finalizada / só em andamento / finalizada + em andamento (em andamento manda) / status desconhecido ignorado", () => {
  const f = (status: string, created_at: string) => ({ status, created_at });
  assert.equal(ESTADO.escolherEstadoEntrevista([]), "nenhuma");
  assert.equal(ESTADO.escolherEstadoEntrevista([f("finalizada", "2026-01-01")]), "finalizada");
  assert.equal(ESTADO.escolherEstadoEntrevista([f("em_andamento", "2026-01-01")]), "em_andamento");
  assert.equal(ESTADO.escolherEstadoEntrevista([f("finalizada", "2026-03-01"), f("em_andamento", "2026-01-01")]), "em_andamento");
  assert.equal(ESTADO.escolherEstadoEntrevista([f("em_andamento", "2026-03-01"), f("finalizada", "2026-01-01")]), "em_andamento");
  assert.equal(ESTADO.escolherEstadoEntrevista([f("cancelada", "2026-03-01")]), "nenhuma");
  assert.equal(ESTADO.escolherEstadoEntrevista([f("cancelada", "2026-03-01"), f("finalizada", "2026-01-01")]), "finalizada");
});

await ok("estado do card: consulta em lote = UMA consulta para vários cards, só 3 colunas, id repetido uma vez, cada card com o seu estado", async () => {
  const db = cenario();
  const A = "dddddddd-0000-4000-8000-0000000000a1", B = "dddddddd-0000-4000-8000-0000000000a2", C = "dddddddd-0000-4000-8000-0000000000a3", D = "dddddddd-0000-4000-8000-0000000000a4";
  db.tabelas.entrevistas_candidato = [
    { id: "e1", candidato_id: CAND, candidato_vaga_id: A, status: "finalizada", created_at: "2026-02-01T10:00:00Z", resumo_ia: "SEGREDO" },
    { id: "e2", candidato_id: CAND, candidato_vaga_id: B, status: "em_andamento", created_at: "2026-02-01T10:00:00Z" },
    { id: "e3", candidato_id: CAND, candidato_vaga_id: B, status: "finalizada", created_at: "2026-03-01T10:00:00Z" },
    { id: "e4", candidato_id: CAND, candidato_vaga_id: C, status: "em_andamento", created_at: "2026-02-01T10:00:00Z" },
  ];
  db.consultas.length = 0;
  const mapa = await DADOS.mapEstadoEntrevistaPorCandidatura(createServiceClient(), [A, B, C, D, A]);
  const selecoes = db.consultas.filter((c: { tabela: string; op: string }) => c.tabela === "entrevistas_candidato" && c.op === "select");
  assert.equal(selecoes.length, 1, "uma consulta só, não uma por card");
  assert.equal(db.consultas.length, 1, "nenhuma outra tabela foi consultada");
  assert.deepEqual([...mapa.entries()], [[A, "finalizada"], [B, "em_andamento"], [C, "em_andamento"], [D, "nenhuma"]]);
  assert.ok(!JSON.stringify([...mapa.values()]).includes("SEGREDO"), "só o estado sai, nunca o conteúdo");
  db.consultas.length = 0;
  assert.equal((await DADOS.mapEstadoEntrevistaPorCandidatura(createServiceClient(), [])).size, 0);
  assert.equal(db.consultas.length, 0, "sem cards, nenhuma consulta");
});

await ok("estado do card: colunas pedidas são só candidato_vaga_id, status e created_at; acima de 150 candidaturas vira poucos lotes (nunca um por card)", async () => {
  const pedidos: { colunas: string; ids: string[] }[] = [];
  const falso = { from: (t: string) => { assert.equal(t, "entrevistas_candidato"); return { select: (colunas: string) => ({ in: async (col: string, ids: string[]) => { assert.equal(col, "candidato_vaga_id"); pedidos.push({ colunas, ids }); return { data: [], error: null }; } }) }; } };
  const ids = Array.from({ length: 151 }, (_, i) => `cv-${i}`);
  const mapa = await DADOS.mapEstadoEntrevistaPorCandidatura(falso as never, ids);
  assert.equal(pedidos.length, 2, "151 candidaturas = 2 lotes, não 151 consultas");
  assert.ok(pedidos.every((p) => p.colunas === "candidato_vaga_id, status, created_at"));
  assert.equal(pedidos.reduce((s, p) => s + p.ids.length, 0), 151);
  assert.equal(mapa.size, 151);
  pedidos.length = 0;
  await DADOS.mapEstadoEntrevistaPorCandidatura(falso as never, ids.slice(0, 150));
  assert.equal(pedidos.length, 1, "até 150 candidaturas = exatamente uma consulta");
});

await ok("estado do card: consulta que falha (erro devolvido ou exceção) não derruba nada: mapa vazio e log só com o nome do erro", async () => {
  const comErro = { from: () => ({ select: () => ({ in: async () => ({ data: null, error: { code: "57014", message: "falhou para cv-segredo-123 Fulano" } }) }) }) };
  const quebra = { from: () => ({ select: () => ({ in: async () => { throw new TypeError("fetch failed cv-segredo-123"); } }) }) };
  for (const svc of [comErro, quebra]) {
    let mapa: Map<string, string> | undefined;
    const logs = await comLogs(async () => { mapa = await DADOS.mapEstadoEntrevistaPorCandidatura(svc as never, ["cv-segredo-123", "cv-2"]); });
    assert.equal(mapa?.size, 0, "sem estado: o card mostra o botão padrão");
    assert.equal(ESTADO.estadoOuPadrao(mapa?.get("cv-2") as never), "nenhuma");
    assert.equal(logs.length, 1);
    assert.ok(!/cv-segredo-123|Fulano/.test(logs[0]), `log não leva id nem dado: ${logs[0]}`);
    assert.match(logs[0], /57014|TypeError/);
  }
});

await ok("estado do card: rótulos e cores dos 3 estados", () => {
  assert.equal(ESTADO.ROTULO_BOTAO_ENTREVISTA.nenhuma, "📝 Entrevista estruturada");
  assert.equal(ESTADO.ROTULO_BOTAO_ENTREVISTA.em_andamento, "📝 Entrevista em andamento · continuar");
  assert.equal(ESTADO.ROTULO_BOTAO_ENTREVISTA.finalizada, "✅ Entrevista finalizada · ver relatório");
  assert.match(ESTADO.CLASSE_BOTAO_ENTREVISTA.em_andamento, /orange/);
  assert.match(ESTADO.CLASSE_BOTAO_ENTREVISTA.finalizada, /green/);
  assert.equal(ESTADO.estadoOuPadrao(undefined), "nenhuma");
  assert.equal(ESTADO.estadoOuPadrao("qualquer" as never), "nenhuma");
  assert.equal(ESTADO.estadoOuPadrao("finalizada"), "finalizada");
});

await ok("janela: resposta do GET com erro de servidor = erro (nunca a tela de iniciar); em andamento manda; sem ela vale a finalizada mais recente; nada = cria a entrevista e abre direto nas perguntas", () => {
  const e = (status: string, finalizada_em: string | null, created_at = "2026-01-01") => ({ status, finalizada_em, created_at });
  const erroServidor = ESTADO.interpretarCargaEntrevista(false, { error: "Erro interno" });
  assert.deepEqual(erroServidor, { erro: "Erro interno" });
  assert.deepEqual(ESTADO.interpretarCargaEntrevista(false, null), { erro: ESTADO.MENSAGEM_ERRO_CARGA_ENTREVISTA });
  assert.deepEqual(ESTADO.interpretarCargaEntrevista(true, { semData: 1 }), { erro: ESTADO.MENSAGEM_ERRO_CARGA_ENTREVISTA }, "corpo estranho não vira 'nenhuma entrevista'");
  assert.deepEqual(ESTADO.interpretarCargaEntrevista(true, { data: [] }), { entrevista: null, estado: "nenhuma" });
  const antiga = e("finalizada", "2026-02-01"), nova = e("finalizada", "2026-04-01"), aberta = e("em_andamento", null);
  assert.deepEqual(ESTADO.interpretarCargaEntrevista(true, { data: [antiga, nova] }), { entrevista: nova, estado: "finalizada" });
  assert.deepEqual(ESTADO.interpretarCargaEntrevista(true, { data: [nova, aberta, antiga] }), { entrevista: aberta, estado: "em_andamento" });
});

await ok("janela e telas: fonte do modal (erro sem 'Iniciar', Fazer nova entrevista, callback), do card, da tela da vaga e das duas páginas do servidor", () => {
  const ler = (p: string) => readFileSync(p, "utf8");
  const sem = (s: string) => s.replace(/^\s*\/\/.*$/gm, "");
  const modal = ler("src/components/ModalEntrevistaEstruturada.tsx");
  assert.match(modal, /interpretarCargaEntrevista/);
  assert.match(modal, /falhouCarga/);
  assert.match(modal, /Fazer nova entrevista/);
  assert.ok(!/Antes de começar/.test(modal), "sem aviso de ciência");
  assert.equal((modal.match(/onEstadoMudou\?\.\(/g) ?? []).length >= 4, true, "carga, iniciar, continuar depois e finalizar avisam o card");
  const trechoErro = modal.slice(modal.indexOf("falhouCarga ? ("), modal.indexOf("finalizada ? ("));
  assert.match(trechoErro, /Tentar de novo/);
  assert.ok(!/Iniciar entrevista|criarEntrevista/.test(trechoErro), "a tela de erro só recarrega (Tentar de novo); não cria entrevista sozinha");
  for (const p of ["src/components/CandidatoCard.tsx", "src/components/VagaDetalheClient.tsx"]) {
    const src = ler(p);
    assert.match(src, /onEstadoMudou=\{setEstadoEntrevista\}/, p);
    assert.match(src, /ROTULO_BOTAO_ENTREVISTA/, p);
    assert.match(src, /CLASSE_BOTAO_ENTREVISTA/, p);
  }
  for (const p of ["src/app/painel/page.tsx", "src/app/painel/vagas/[id]/page.tsx"]) {
    const src = sem(ler(p));
    assert.equal((src.match(/mapEstadoEntrevistaPorCandidatura\(/g) ?? []).length, 1, `${p}: uma chamada em lote`);
    assert.ok(!/entrevistas_candidato|entrevista_respostas/.test(src), `${p}: nenhuma consulta de entrevista dentro do map dos cards`);
  }
  // Portal do cliente não recebe o estado nem usa a função em lote.
  for (const p of ["src/app/portal/(app)/candidato/[id]/page.tsx", "src/lib/entrevistaPortal.ts"]) {
    assert.ok(!/entrevista_status|mapEstadoEntrevistaPorCandidatura/.test(ler(p)), p);
  }
});

// ── Redação das linhas fixas quando o analista digita frase pronta (casos reais) ──
const linhaDoRelatorio = (respostas: any[], comeco: string) => montar({ nome: "Ana", respostas }).split("\n").find((l) => l.startsWith(comeco)) ?? "";
const cnhCom = (texto: string | undefined, veiculo: boolean | null) =>
  montar({ nome: "Ana", respostas: [R("cnh", "sim_nao_texto", { sim: true, texto }), ...(veiculo == null ? [] : [R("veiculo_proprio", "sim_nao", { sim: veiculo })])] }).split("\n\n").pop();

await ok("CNH: detalhe digitado como frase não repete 'Possui CNH' (caso real) e as variações", () => {
  assert.equal(cnhCom("Possui CNH B", true), "Possui CNH categoria B e veículo próprio.");
  for (const d of ["B", "categoria B", "cnh b", "Tem a CNH B.", "tem carteira de habilitação categoria B", "HABILITAÇÃO: B", "habilitacao b", "Possui carteira de motorista tipo B", "Possui CNH B e veículo próprio"]) {
    assert.equal(cnhCom(d, true), "Possui CNH categoria B e veículo próprio.", d);
  }
  assert.equal(cnhCom("Tipo AB", true), "Possui CNH categoria AB e veículo próprio.");
  for (const c of ["AB", "AC", "AD", "AE"]) assert.equal(cnhCom(`CNH ${c.toLowerCase()}`, null), `Possui CNH categoria ${c}.`, c);
  assert.equal(cnhCom("A", null), "Possui CNH categoria A.", "'A' sozinho é a categoria, não artigo");
  for (const d of ["", undefined, "Possui CNH", "tem habilitação"]) assert.equal(cnhCom(d, true), "Possui CNH e veículo próprio.", String(d));
  assert.equal(cnhCom("Possui CNH vencida", null), "Possui CNH vencida.");
  assert.equal(cnhCom("Possui CNH B", false), "Possui CNH categoria B, mas não possui veículo próprio.");
});

await ok("Reside: sem repetir o verbo digitado (caso real), com a preposição certa e maiúsculas só em nome de lugar", () => {
  const casos: [string, string][] = [
    ["Mora no bairro vista alegre", "Reside no bairro Vista Alegre."],
    ["Mora em Hortolândia", "Reside em Hortolândia."],
    ["moro no Jardim Amanda - Hortolândia", "Reside no Jardim Amanda - Hortolândia."],
    ["ele reside na rua X", "Reside na rua X."],
    ["Vista Alegre", "Reside em Vista Alegre."],
    ["Reside em Sumaré.", "Reside em Sumaré."],
    ["Ela está morando na vila são pedro", "Reside na vila São Pedro."],
    ["residente no parque dos pinheiros, em campinas", "Reside no parque dos Pinheiros, em campinas."],
    ["Mora atualmente no bairro jardim santa rita de cássia", "Reside atualmente no bairro Jardim Santa Rita de Cássia."],
    ["No bairro vista alegre perto do mercado", "Reside no bairro Vista Alegre perto do mercado."],
    ["mora no bairro são jorge e trabalha perto", "Reside no bairro São Jorge e trabalha perto."],
    ["Moreira César", "Reside em Moreira César."],
    ["mora sozinho em Sumaré", "Reside sozinho em Sumaré."],
    ["Mora há 2 anos no bairro vista alegre", "Reside há 2 anos no bairro Vista Alegre."],
    ["Santa Bárbara d'Oeste no bairro Planalto do Sol", "Reside em Santa Bárbara d'Oeste no bairro Planalto do Sol."],
  ];
  for (const [digitado, esperado] of casos) assert.equal(linhaDoRelatorio([R("reside", "texto", { texto: digitado })], "Reside"), esperado, digitado);
  assert.equal(linhaDoRelatorio([R("idade", "texto", { texto: "30" }), R("reside", "texto", { texto: "mora" })], "Reside"), "", "só o verbo: nenhum lugar inventado");
});

await ok("Formação: verbo do começo vai para a 3ª pessoa no texto fixo e nos fatos da IA (caso real); a IA continua sem poder acrescentar fato", () => {
  const casos: [string, string][] = [
    ["Estudo até o 3º ano completo", "Estudou até o 3º ano completo"],
    ["Estudei até a 8ª série", "Estudou até a 8ª série"],
    ["cursei ensino médio", "Cursou ensino médio"],
    ["Concluí o ensino médio", "Concluiu o ensino médio"],
    ["Estudo na faculdade, 3º semestre", "Estudo na faculdade, 3º semestre"],
    ["Estudo incompleto", "Estudo incompleto"],
    ["Ensino médio completo", "Ensino médio completo"],
  ];
  for (const [digitado, esperado] of casos) {
    const b = REL.montarBlocos({ nome: "Ana", cargoVaga: null, respostas: [R("escolaridade", "texto", { texto: digitado })], experiencias: [] }).blocos.find((x: any) => x.id === "formacao");
    assert.equal(b.fixo, `Formação | Conhecimentos: ${esperado}.`, digitado);
    assert.deepEqual(b.fatos, [`Escolaridade: ${esperado}`], digitado);
  }
  const b = REL.montarBlocos({ nome: "Ana", cargoVaga: null, respostas: [R("escolaridade", "texto", { texto: "Estudo até o 3º ano completo" })], experiencias: [] }).blocos.find((x: any) => x.id === "formacao");
  const motivos = (t: string) => RIA.validarNarracoes([b], JSON.stringify({ formacao: t })).recusas.map((r: any) => r.motivo);
  assert.deepEqual(motivos("Estudou até o 3º ano completo."), []);
  assert.deepEqual(motivos("Estudou até o 3º ano completo na Escola Anchieta."), ["palavra_nova"]);
  assert.deepEqual(motivos("Estudou até o 3º ano completo em 2015."), ["numeros"]);
  assert.ok(RIA.SISTEMA_NARRACAO.includes("Estudou até o"), "o prompt pede a 3ª pessoa");
});

// ── Completude da abertura (caso real: a IA deixou de fora "Mora com esposa e filhos.") ──
const aberturaDe = (respostas: any[]) => REL.montarBlocos({ nome: "Ana", cargoVaga: null, respostas, experiencias: [] }).blocos.find((b: any) => b.id === "abertura");
const recusa = (respostas: any[], texto: string) => RIA.validarNarracoes([aberturaDe(respostas)], JSON.stringify({ abertura: texto })).recusas.map((r: any) => r.motivo).join();

await ok("completude: narrado sem 'Mora com' cai no texto fixo; com tudo, passa; faltando parte da resposta, cai", () => {
  const rs = [R("idade", "texto", { texto: "30" }), R("mora_com", "texto", { texto: "Ele mora com esposa e filhos" })];
  assert.equal(recusa(rs, "Ana, 30 anos."), "omitiu_mora_com");
  assert.equal(recusa(rs, "Ana, 30 anos. Mora com esposa e filhos."), "");
  assert.equal(recusa(rs, "Ana, 30 anos. Informou que mora com a esposa e os filhos."), "");
  assert.equal(recusa(rs, "Ana, 30 anos. Mora com esposa."), "", "metade das palavras basta: só o fato que some por inteiro reprova");
  assert.equal(recusa(rs, "Ana, 30 anos. Mora com amigos."), "omitiu_mora_com", "nenhuma palavra da resposta");
  assert.equal(recusa(rs, "Ana, 30 anos. Tem esposa e filhos."), "omitiu_mora_com", "sem 'mora com'");
  const narrado = REL.montarRelatorio({ nome: "Ana", cargoVaga: null, respostas: rs, experiencias: [], narrados: RIA.validarNarracoes([aberturaDe(rs)], JSON.stringify({ abertura: "Ana, 30 anos." })).aprovados });
  assert.equal(narrado, "Ana, 30 anos. Mora com esposa e filhos.", "reprovado: vale o texto fixo");
});

await ok("completude: o sujeito digitado não se repete no texto fixo nem nos fatos; 'sozinho' e 'na casa dos pais' não viram 'mora com'", () => {
  const casos: [string, string][] = [
    ["Ele mora com esposa e filhos", "Mora com esposa e filhos."],
    ["Ela mora com a mãe.", "Mora com a mãe."],
    ["Moro com meus pais", "Mora com meus pais."],
    ["mora com 2 filhos", "Mora com 2 filhos."],
    ["Com o marido", "Mora com o marido."],
    ["Mora atualmente com a avó", "Mora com a avó."],
    ["Comadre e afilhado", "Mora com Comadre e afilhado."],
    ["Sozinho", "Mora sozinho."],
    ["Mora na casa dos pais", "Mora na casa dos pais."],
  ];
  for (const [digitado, esperado] of casos) {
    const b = aberturaDe([R("mora_com", "texto", { texto: digitado })]);
    assert.equal(b.fixo, `Ana. ${esperado}`, digitado);
    assert.ok(!/mora com (ele|ela|moro|mora)\b/i.test(b.fixo), digitado);
    assert.equal(recusa([R("mora_com", "texto", { texto: digitado })], b.fixo), "", `o próprio texto fixo passa: ${digitado}`);
  }
  assert.deepEqual(aberturaDe([R("mora_com", "texto", { texto: "Ele mora com esposa e filhos" })]).fatos, ["Nome: Ana", "Mora com: esposa e filhos"]);
});

await ok("completude: idade, estado civil, filhos, fumo, saúde, medicação e cirurgia — cada um que sumir derruba a narração", () => {
  const rs = [
    R("idade", "texto", { texto: "30" }), R("estado_civil", "texto", { texto: "Casado" }), R("filhos", "sim_nao_texto", { sim: true, texto: "2" }), R("fuma", "sim_nao", { sim: false }),
    R("saude", "sim_nao_texto", { sim: true, texto: "diabetis" }), R("medicacao", "sim_nao_texto", { sim: false }), R("cirurgia_recente", "sim_nao_texto", { sim: true, texto: "visicula" }),
  ];
  const partes = {
    idade: "Ana, 30 anos,", estado_civil: "casado,", filhos: "2 filhos.", fuma: "Informou que não fuma.",
    saude: "Relatou que possui diabetes.", medicacao: "Não faz uso de medicação controlada.", cirurgia: "Contou que fez cirurgia recente de vesícula.",
  };
  const texto = (sem?: string) => Object.entries(partes).filter(([k]) => k !== sem).map(([, v]) => v).join(" ");
  assert.equal(recusa(rs, texto()), "", "completo (com a ortografia corrigida) passa");
  assert.equal(recusa(rs, texto().replace("2 filhos", "2")), "omitiu_filhos");
  for (const k of ["estado_civil", "fuma", "saude", "medicacao"]) assert.equal(recusa(rs, texto(k)), `omitiu_${k}`, k);
  for (const k of ["idade", "filhos", "cirurgia"]) assert.notEqual(recusa(rs, texto(k)), "", k);
  assert.equal(recusa([R("filhos", "sim_nao_texto", { sim: false })], "Ana, com filhos."), "omitiu_filhos", "negação trocada");
  assert.equal(recusa([R("cirurgia_recente", "sim_nao_texto", { sim: false })], "Ana."), "omitiu_cirurgia");
  assert.equal(recusa([R("fuma", "sim_nao", { sim: true })], "Ana."), "omitiu_fuma");
});

await ok("completude: sem a pergunta mora_com nada muda; o prompt diz que com quem mora é obrigatório e que só o endereço fica de fora", () => {
  const rs = [R("idade", "texto", { texto: "30" }), R("reside", "texto", { texto: "Centro" })];
  assert.equal(recusa(rs, "Ana, 30 anos."), "");
  assert.ok(!aberturaDe(rs).obrigatorios.some((o: any) => o.nome === "mora_com"));
  assert.ok(!JSON.stringify(RIA.montarEntradaIa([aberturaDe(rs)])).includes("obrigatorios"), "a regra não vai à IA");
  assert.match(RIA.SISTEMA_NARRACAO, /Com quem a pessoa mora é OBRIGATÓRIO/);
  assert.match(RIA.SISTEMA_NARRACAO, /Só o ENDEREÇO \(bairro, cidade, rua\) não deve ser escrito/);
  assert.ok(!RIA.SISTEMA_NARRACAO.includes("Não escreva onde a pessoa mora"));
});

// ── Completude não pune reescrita (casos reais da candidata de teste) ──
const REESCRITA = [
  R("idade", "texto", { texto: "23 anos" }), R("estado_civil", "texto", { texto: "Casado" }), R("filhos", "sim_nao_texto", { sim: true, texto: "Possui 4 filhos" }), R("fuma", "sim_nao", { sim: true }),
  R("saude", "sim_nao_texto", { sim: true, texto: "O candidato relatou que possui pressão alta controlada" }),
  R("medicacao", "sim_nao_texto", { sim: true, texto: "toma diariamente losartana" }),
  R("cirurgia_recente", "sim_nao_texto", { sim: true, texto: "Operou do menisco esquerdo" }),
  R("mora_com", "texto", { texto: "Ele mora com esposa e filhos" }),
];
const FLUENTE = {
  inicio: "Ana, 23 anos, casado, possui 4 filhos.",
  saude: "Informou que possui pressão alta controlada.",
  medicacao: "Relatou que faz uso diário de losartana.",
  cirurgia: "Submeteu-se a cirurgia recente do menisco esquerdo.",
  fuma: "É fumante.",
  mora: "Mora com esposa e filhos.",
};
const fluente = (troca: Partial<typeof FLUENTE> = {}) => Object.values({ ...FLUENTE, ...troca }).filter(Boolean).join(" ");

await ok("completude: narrado fluente passa (saúde sem 'candidato relatou', medicação 'uso diário', cirurgia sem 'operou', 'Mora com…', 'possui 4 filhos')", () => {
  assert.equal(recusa(REESCRITA, fluente()), "");
  assert.equal(recusa(REESCRITA, fluente({ medicacao: "Toma losartana todos os dias." })), "");
  assert.equal(recusa(REESCRITA, fluente({ saude: "Contou ter pressão controlada." })), "", "2 de 3 palavras do detalhe");
});

await ok("completude: o fato que some por inteiro reprova (medicação, cirurgia, 'Mora com', problema de saúde); número é obrigatório", () => {
  assert.equal(recusa(REESCRITA, fluente({ medicacao: "" })), "omitiu_medicacao");
  assert.equal(recusa(REESCRITA, fluente({ medicacao: "Faz uso de medicação controlada." })), "omitiu_medicacao", "sem o remédio informado");
  assert.notEqual(recusa(REESCRITA, fluente({ cirurgia: "" })), "");
  assert.equal(recusa(REESCRITA, fluente({ cirurgia: "Fez cirurgia recente." })), "omitiu_cirurgia", "sem nada do detalhe");
  assert.equal(recusa(REESCRITA, fluente({ mora: "" })), "omitiu_mora_com");
  assert.equal(recusa(REESCRITA, fluente({ saude: "" })), "omitiu_saude");
  assert.notEqual(recusa(REESCRITA, fluente({ saude: "Informou que possui problema de saúde." })), "", "nenhuma palavra do detalhe");
  assert.notEqual(recusa(REESCRITA, fluente({ inicio: "Ana, 23 anos, casado, possui filhos." })), "", "sumiu o 4");
});

// ── Texto fixo: frase digitada no detalhe de saúde e filhos depois da vírgula ──
const fixoZZ = (respostas: any[]) => REL.montarBlocos({ nome: "ZZTEST Candidata Reativacao", cargoVaga: null, respostas, experiencias: [] }).blocos[0];

await ok("texto fixo: candidata de teste sem 'candidato relatou' e com 'possui 4 filhos' em minúscula", () => {
  const resto = "Informou que possui pressão alta controlada. Informou que faz uso de medicação controlada: toma diariamente losartana. Informou que fez cirurgia recente: Operou do menisco esquerdo. Mora com esposa e filhos.";
  assert.equal(fixoZZ(REESCRITA).fixo, `ZZTEST Candidata Reativacao, 23 anos, casado, possui 4 filhos, é fumante. ${resto}`);
  assert.equal(fixoZZ(REESCRITA.filter((r: any) => r.chave !== "fuma")).fixo, `ZZTEST Candidata Reativacao, 23 anos, casado, possui 4 filhos. ${resto}`);
  assert.equal(fixoZZ(REESCRITA).obrigatorios.find((o: any) => o.nome === "saude").trechos, "pressão alta controlada", "a conferência usa o detalhe limpo");
});

await ok("texto fixo: variações do detalhe de saúde (nova e combinada antiga) nunca escrevem 'candidato'", () => {
  const de = (chave: string, texto: string) => REL.montarBlocos({ nome: "Ana", cargoVaga: null, respostas: [R(chave, "sim_nao_texto", { sim: true, texto })], experiencias: [] }).blocos[0].fixo;
  for (const t of ["Tenho pressão alta", "Possui pressão alta.", "TEM pressão alta", "A candidata informou que tem pressão alta", "Ela disse que possui pressão alta", "pressão alta"]) {
    assert.equal(de("saude", t), "Ana. Informou que possui pressão alta.", t);
    assert.equal(de("saude_medicacao", t), "Ana. Informou problema de saúde ou uso de medicação controlada: pressão alta.", t);
  }
  assert.equal(de("saude", "Possui diabetes"), "Ana. Informou que possui diabetes.");
  assert.equal(de("saude", "O candidato relatou que sente dores na coluna"), "Ana. Informou que sente dores na coluna.");
  assert.doesNotMatch(de("saude", "Dor que o candidato sente"), /candidat/i);
  assert.equal(de("saude", "Possui"), "Ana. Informou que possui problema de saúde.");
});

// ── "Possui vícios?" separada de "Fuma?" ──
const abre = (respostas: any[]) => REL.montarBlocos({ nome: "Ana", cargoVaga: null, respostas, experiencias: [] }).blocos[0];
const fumo = (sim: boolean) => R("fuma", "sim_nao", { sim });
const vicio = (sim: boolean | null, texto: string | null = null, visivel = true) => R("vicios", "sim_nao_texto", { sim, texto }, visivel);

await ok("vícios: texto fixo — 'é fumante' / 'não fuma' (nunca 'não possui vícios'); Sim com e sem detalhe; Não; sem resposta ou interna = nada", () => {
  assert.equal(abre([fumo(true)]).fixo, "Ana, é fumante.");
  assert.equal(abre([fumo(false)]).fixo, "Ana, não fuma.");
  assert.equal(abre([fumo(false), vicio(true, "jogos de aposta")]).fixo, "Ana, não fuma. Informou que possui vícios: jogos de aposta.");
  assert.equal(abre([vicio(true)]).fixo, "Ana. Informou que possui vícios.");
  assert.equal(abre([fumo(true), vicio(false)]).fixo, "Ana, é fumante. Não possui vícios.");
  assert.doesNotMatch(abre([fumo(false), vicio(null)]).fixo, /vício/);
  assert.doesNotMatch(abre([fumo(false), vicio(true, "jogos", false)]).fixo, /vício|jogos/);
  assert.equal(abre([vicio(false), R("saude", "sim_nao_texto", { sim: true, texto: "asma" })]).fixo, "Ana. Não possui vícios. Informou que possui asma.", "vícios vem antes da saúde, na ordem do roteiro");
});

await ok("vícios: o detalhe sai sem 'o candidato relatou que' e sem repetir 'possui vícios'; 'bebe' nunca aparece", () => {
  for (const t of ["O candidato relatou que possui vício em jogos", "Tem vícios: jogos", "Possui vício de jogos.", "A candidata disse que tem jogos", "jogos"]) {
    assert.equal(abre([vicio(true, t)]).fixo, "Ana. Informou que possui vícios: jogos.", t);
  }
  assert.equal(abre([vicio(true, "Possui vícios")]).fixo, "Ana. Informou que possui vícios.");
  const com = abre([R("bebe", "sim_nao_texto", { sim: true, texto: "cerveja" }, true), fumo(false), vicio(false)]);
  assert.doesNotMatch(JSON.stringify([com.fatos, com.fixo]), /cerveja|bebe/i);
});

await ok("vícios: negações só como fato do sistema — a IA que inventa ou troca 'não fuma' / 'não possui vícios' / 'não bebe' é recusada", () => {
  const motivo = (rs: any[], t: string) => validar(abre(rs), t).join();
  assert.equal(motivo([fumo(false)], "Ana não fuma."), "");
  assert.equal(motivo([fumo(false)], "Ana não é fumante."), "");
  assert.equal(motivo([vicio(false)], "Ana informou que não possui vícios."), "");
  assert.equal(motivo([fumo(false), vicio(false)], "Ana não fuma. Informou que não possui vícios."), "");
  assert.equal(motivo([fumo(true), vicio(false)], "Ana é fumante. Informou que não possui vícios e é fumante."), "", "'é fumante' junto da negação de vícios não é negar o fumo");
  assert.equal(motivo([fumo(false)], "Ana não fuma e não possui vícios."), "negacao_nova");
  assert.equal(motivo([fumo(false)], "Ana não possui vícios."), "negacao_vicio", "trocou o fato");
  assert.equal(motivo([vicio(false)], "Ana não fuma."), "negacao_fumo", "trocou o fato");
  assert.equal(motivo([fumo(true), vicio(false)], "Ana, é fumante, sem vícios, não fuma."), "negacao_nova");
  assert.equal(motivo([fumo(false)], "Ana não bebe."), "bebida");
  assert.equal(motivo([R("idade", "texto", { texto: "30" })], "Ana, 30 anos, sem vícios."), "negacao_nova");
});

await ok("vícios: completude — fumo e vícios omitidos reprovam (Sim com detalhe, Sim sem detalhe, Não)", () => {
  const motivo = (rs: any[], t: string) => validar(abre(rs), t).join();
  assert.equal(motivo([fumo(false), vicio(true, "jogos de aposta")], "Ana não fuma."), "omitiu_vicios");
  assert.equal(motivo([vicio(true, "jogos de aposta")], "Ana informou que possui vícios."), "omitiu_vicios", "sumiu o detalhe");
  assert.equal(motivo([vicio(true, "jogos de aposta")], "Ana contou ter vício em apostas."), "", "metade das palavras basta");
  assert.equal(motivo([vicio(true)], "Ana."), "omitiu_vicios");
  assert.equal(motivo([vicio(true)], "Ana relatou que tem vícios."), "");
  assert.equal(motivo([vicio(false)], "Ana."), "omitiu_vicios");
  assert.equal(motivo([fumo(false), vicio(false)], "Ana informou que não possui vícios."), "omitiu_fuma", "'não possui vícios' não vale por 'não fuma'");
});

await ok("vícios: a IA que omite o vício declarado cai no texto fixo; a instrução e o aviso de reforço citam vícios", () => {
  const blocos = [abre([fumo(false), vicio(true, "jogos")])];
  const { aprovados } = RIA.validarNarracoes(blocos, JSON.stringify({ abertura: "Ana não fuma." }));
  const texto = REL.montarRelatorio({ nome: "Ana", cargoVaga: null, respostas: [fumo(false), vicio(true, "jogos")], experiencias: [], narrados: aprovados });
  assert.equal(texto, "Ana, não fuma. Informou que possui vícios: jogos.");
  assert.match(RIA.SISTEMA_NARRACAO, /Havendo fato sobre vícios/);
  assert.match(RIA.AVISO_REFORCO_NARRACAO, /fumo, vícios/);
  assert.match(RIA.REGRA_NEGACAO, /'Não fuma' e 'não possui vícios'/);
});

await ok("vícios: na tela a dica é 'Quais?' e o aviso do detalhe só aparece nessa pergunta, enquanto visível ao cliente; etiqueta 'Fumante' só vem de 'fuma'", () => {
  const tela = readFileSync("src/components/EntrevistaCampos.tsx", "utf8");
  assert.match(tela, /vicios: "Quais\?"/);
  assert.match(tela, /r\.chave === "vicios" && r\.visivel_cliente && /);
  assert.match(tela, /O detalhe aparece no relatório enviado ao cliente\./);
  const base = { id: "x", entrevista_id: "e", pergunta_id: null, ordem: 1, pergunta_texto: "P?", tipo_resposta: "sim_nao_texto", visivel_cliente: true, resposta_texto: "cigarro" };
  assert.equal(LIB.candidatoFumante([{ ...base, chave: "vicios", resposta_sim_nao: true }]), false);
});

console.log(`\n${n} verificações OK`);
