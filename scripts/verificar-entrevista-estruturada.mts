// Entrevista estruturada: roteiro editável (só diretoria), início com ciência do candidato, snapshot das perguntas, respostas, resumo de IA só com o que o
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
const chamadasIa: { corpo: string }[] = [];
let respostaIa: () => string | Error = () => "Candidato de 28 anos, casado, fumante.";
globalThis.fetch = (async (url: string, init: { body: string }) => {
  assert.equal(url, "https://api.anthropic.com/v1/messages", "só a Anthropic é chamada");
  chamadasIa.push({ corpo: init.body });
  const r = respostaIa();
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
  chamadasIa.length = 0;
  respostaIa = () => "Candidato de 28 anos, casado, fumante.";
  return db;
}

const porChave = (db: any, chave: string) => db.tabelas.entrevista_respostas.find((r: any) => r.chave === chave);
const corpoRespostas = (db: any, valores: Record<string, { sim?: boolean | null; texto?: string | null }>) => ({
  respostas: Object.entries(valores).map(([chave, v]) => ({ id: porChave(db, chave).id, resposta_sim_nao: v.sim ?? null, resposta_texto: v.texto ?? null })),
});
async function iniciar(db: any, quem = "ana") {
  logar(db, quem);
  return chamar(POR_CV.POST, { metodo: "POST", params: { id: CV1 }, corpo: { ciente_candidato: true } });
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
await ok("puras: formatar resposta, fumante só se visível, filtro de visibilidade, trava de recomendação, 'fumante' garantido", () => {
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
  assert.equal(LIB.garantirFumanteNoResumo("Tem 28 anos.", true), "Tem 28 anos. Candidato fumante.");
  assert.equal(LIB.garantirFumanteNoResumo("Tem 28 anos, é fumante.", true), "Tem 28 anos, é fumante.");
  assert.equal(LIB.garantirFumanteNoResumo("Tem 28 anos.", false), "Tem 28 anos.");
  assert.match(LIB.TEXTO_CIENTE_CANDIDATO, /COMPARTILHADAS COM O CLIENTE/);
  assert.match(LIB.TEXTO_CIENTE_CANDIDATO, /saúde/);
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
await ok("iniciar: sem a ciência do candidato NÃO começa; com ela, grava o texto exato do servidor e copia as 12 perguntas ativas", async () => {
  const db = cenario();
  logar(db, "ana");
  for (const corpo of [{}, { ciente_candidato: false }, { ciente_candidato: "sim" }]) {
    const r = await chamar(POR_CV.POST, { metodo: "POST", params: { id: CV1 }, corpo });
    assert.equal(r.status, 400, JSON.stringify(corpo));
  }
  assert.equal(db.tabelas.entrevistas_candidato.length, 0);

  const r = await iniciar(db);
  assert.equal(r.status, 201);
  const e = db.tabelas.entrevistas_candidato[0];
  assert.equal(e.candidato_id, CAND);
  assert.equal(e.candidato_vaga_id, CV1);
  assert.equal(e.status, "em_andamento");
  assert.equal(e.ciente_candidato, true);
  assert.equal(e.ciente_texto, LIB.TEXTO_CIENTE_CANDIDATO, "o texto gravado é o do servidor");
  assert.ok(e.ciente_em);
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
  assert.equal((await chamar(POR_CV.POST, { metodo: "POST", params: { id: "00000000-0000-4000-8000-0000000000ff" }, corpo: { ciente_candidato: true } })).status, 404);
  for (const quem of ["ana", "sup1", "dir"]) {
    const d = cenario();
    assert.equal((await iniciar(d, quem)).status, 201, quem);
  }
});

await ok("acesso: outra unidade → 404; usuário do portal → 403; sem sessão → 401 (iniciar, ler, salvar, finalizar, perfil)", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  const alvos: [string, () => Promise<{ status: number }>][] = [
    ["iniciar", () => chamar(POR_CV.POST, { metodo: "POST", params: { id: CV1 }, corpo: { ciente_candidato: true } })],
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

// ── 7. Finalizar e o resumo da IA ────────────────────────────────────────────
await ok("IA: recebe SÓ as perguntas visíveis ao cliente — nunca 'Bebe?', nem a resposta dela, nem o nome do candidato", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, true);
  assert.equal(chamadasIa.length, 1);
  const corpo = chamadasIa[0].corpo;
  assert.ok(!/bebe/i.test(corpo), "pergunta interna fora do prompt");
  assert.ok(!/socialmente/i.test(corpo), "resposta interna fora do prompt");
  assert.ok(!/Fulano|ZZTEST|Silva/i.test(corpo), "sem o nome do candidato");
  assert.ok(corpo.includes("Idade 28"), "visível entra");
  assert.ok(corpo.includes("hipertensão"), "saúde é visível ao cliente (decisão do Ölver) e entra");
  assert.ok(corpo.includes("Possui CNH? Sim — B"));
  const enviado = JSON.parse(corpo);
  assert.equal(enviado.model, "claude-haiku-4-5-20251001", "mesma IA que a plataforma já usa");
  assert.match(enviado.system, /Não dê nota, não recomende contratar/);
  assert.match(enviado.system, /não tire conclusões sobre saúde, família, moradia/);
});

await ok("finalizar: status, data, resumo gravado e 'fumante' garantido pelo código; pergunta sem resposta não vai para a IA", async () => {
  const db = cenario();
  respostaIa = () => "Tem 28 anos e é casado.";
  const id = await entrevistaPreenchida(db);
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  const e = db.tabelas.entrevistas_candidato[0];
  assert.equal(e.status, "finalizada");
  assert.ok(e.finalizada_em);
  assert.equal(e.resumo_ia, "Tem 28 anos e é casado. Candidato fumante.");
  assert.ok(e.resumo_gerado_em);
  assert.equal(r.corpo.data.resumo_ia, e.resumo_ia);
  assert.ok(!chamadasIa[0].corpo.includes("Possui filhos"), "sem resposta, fora do prompt");
  assert.ok(auditoria(db).some((a: any) => a.acao === "entrevista_finalizada" && a.entidade_id === id));
});

await ok("IA: resumo que recomenda ou dá nota NÃO é gravado; IA fora do ar não trava a finalização", async () => {
  const db = cenario();
  respostaIa = () => "Recomendo a contratação: ótimo candidato.";
  const id = await entrevistaPreenchida(db);
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, false);
  assert.equal(db.tabelas.entrevistas_candidato[0].status, "finalizada", "finalizada mesmo assim");
  assert.equal(db.tabelas.entrevistas_candidato[0].resumo_ia, null);

  respostaIa = () => new Error("IA fora do ar");
  const r2 = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r2.status, 200);
  assert.equal(r2.corpo.resumo_ok, false);

  respostaIa = () => "Tem 28 anos e é casado, fumante.";
  const r3 = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r3.corpo.resumo_ok, true, "botão 'Gerar resumo' funciona depois");
  assert.equal(db.tabelas.entrevistas_candidato[0].resumo_ia, "Tem 28 anos e é casado, fumante.");
  assert.ok(auditoria(db).some((a: any) => a.acao === "entrevista_resumo_regerado"));
});

await ok("IA: entrevista sem nenhuma resposta visível não chama a IA", async () => {
  const db = cenario();
  const ini = await iniciar(db);
  const id = ini.corpo.data.id;
  await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { bebe: { sim: true, texto: "socialmente" } }) });
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.status, 200);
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

await ok("IA: primeira resposta barrada → UMA segunda tentativa com o prompt reforçado; se passar, é gravada (sem nada na primeira, o aviso não vai)", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  let k = 0;
  respostaIa = () => (k++ === 0 ? "Recomendo contratar: ótimo candidato." : "Tem 28 anos e é casado, fumante.");
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.corpo.resumo_ok, true);
  assert.equal(chamadasIa.length, 2);
  assert.ok(!chamadasIa[0].corpo.includes("a versão anterior foi recusada"), "1ª tentativa sem o aviso");
  assert.ok(chamadasIa[1].corpo.includes(LIB.AVISO_REFORCO_RESUMO), "2ª tentativa com o aviso");
  assert.ok(!/bebe|socialmente/i.test(chamadasIa[1].corpo), "a regra de privacidade vale também na 2ª tentativa");
  assert.equal(db.tabelas.entrevistas_candidato[0].resumo_ia, "Tem 28 anos e é casado, fumante.");
});

await ok("IA: barrada nas DUAS tentativas → sem resumo, finalizada mesmo assim, só 2 chamadas; resposta limpa de primeira = 1 chamada", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  respostaIa = () => "Nota 8 para este candidato.";
  const r = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r.corpo.resumo_ok, false);
  assert.equal(chamadasIa.length, 2, "uma tentativa extra, nunca mais que isso");
  assert.equal(db.tabelas.entrevistas_candidato[0].status, "finalizada");
  assert.equal(db.tabelas.entrevistas_candidato[0].resumo_ia, null);

  chamadasIa.length = 0;
  respostaIa = () => "Tem 28 anos e é casado, fumante.";
  const r2 = await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.equal(r2.corpo.resumo_ok, true);
  assert.equal(chamadasIa.length, 1, "limpa de primeira: sem custo extra");
});

await ok("IA: o log leva SÓ o nome da regra (nunca o texto do resumo, que pode ter dado do candidato)", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  respostaIa = () => "Recomendo contratar o candidato com hipertensão.";
  const logs: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  try { await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } }); } finally { console.error = original; }
  const barrados = logs.filter((l) => l.includes("resumo barrado pela regra"));
  assert.equal(barrados.length, 2, "uma linha por tentativa");
  assert.ok(barrados.every((l) => l.includes("recomendacao")), "o nome da regra");
  assert.ok(logs.every((l) => !/hipertens|contratar o candidato/i.test(l)), "nenhum trecho do resumo no log");
});

// ── 8. Edição depois de finalizar ────────────────────────────────────────────
await ok("editar depois de finalizar: permitido, refaz o resumo e audita quem/quando SEM copiar o conteúdo das respostas", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  chamadasIa.length = 0;
  respostaIa = () => "Tem 31 anos e é casado, fumante.";

  logar(db, "sup1");
  const r = await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { idade: { texto: "31" }, saude_medicacao: { sim: false } }) });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, true);
  assert.equal(chamadasIa.length, 1, "resumo refeito");
  assert.ok(chamadasIa[0].corpo.includes("Idade 31"));
  assert.ok(!chamadasIa[0].corpo.includes("hipertensão"), "o resumo novo parte das respostas novas");
  const e = db.tabelas.entrevistas_candidato[0];
  assert.equal(e.resumo_ia, "Tem 31 anos e é casado, fumante.");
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

await ok("editar depois de finalizar com a IA fora do ar: o resumo antigo é APAGADO (nunca fica texto velho para o cliente)", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  assert.ok(db.tabelas.entrevistas_candidato[0].resumo_ia);
  respostaIa = () => new Error("fora do ar");
  const r = await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: corpoRespostas(db, { cnh: { sim: false } }) });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, false);
  assert.equal(db.tabelas.entrevistas_candidato[0].resumo_ia, null);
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

await ok("portal: o cliente vê as respostas e o resumo das perguntas VISÍVEIS (inclusive saúde e fumante) e NUNCA 'Bebe?'", async () => {
  const db = cenario();
  const id = await entrevistaPreenchida(db);
  await chamar(FINALIZAR.POST, { metodo: "POST", params: { id } });
  const e = await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI);
  assert.ok(e);
  assert.equal(e.fumante, true);
  assert.equal(e.resumo, "Candidato de 28 anos, casado, fumante.");
  const perguntas = e.respostas.map((r: any) => r.pergunta);
  assert.ok(!perguntas.some((p: string) => /bebe/i.test(p)), "pergunta interna fora");
  assert.ok(!JSON.stringify(e).includes("socialmente"), "resposta interna fora");
  assert.ok(perguntas.includes("Fuma?"));
  assert.deepEqual(e.respostas.find((r: any) => /saúde/.test(r.pergunta)), { pergunta: "Possui algum problema de saúde? Faz uso de medicação controlada?", resposta: "Sim — hipertensão" });
  assert.deepEqual(e.respostas.find((r: any) => r.pergunta === "Idade"), { pergunta: "Idade", resposta: "28" });
  assert.ok(!perguntas.includes("Possui filhos?"), "sem resposta não aparece");
  assert.equal(Object.keys(e).sort().join(), "finalizada_em,fumante,respostas,resumo", "nada além do necessário (sem ids, sem quem entrevistou)");
});

await ok("portal (alcance): só a entrevista da CANDIDATURA pedida; a de outra vaga do mesmo candidato nunca aparece", async () => {
  const db = cenarioPortal();
  entrevistaPronta(db, CV1, "RESUMO DA VAGA 1", "28", "2026-10-01T10:00:00.000Z");
  entrevistaPronta(db, CV2, "RESUMO DA OUTRA VAGA", "99", "2026-10-09T10:00:00.000Z"); // MAIS NOVA, mas de outra candidatura/cliente
  const svc = createServiceClient();
  const e1 = await PORTAL.carregarEntrevistaParaCliente(svc, { candidatoVagaId: CV1, clienteId: "C1" });
  assert.equal(e1.resumo, "RESUMO DA VAGA 1", "a mais nova do candidato (outra vaga) NÃO vale");
  assert.deepEqual(e1.respostas, [{ pergunta: "Idade", resposta: "28" }]);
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
  assert.deepEqual(e.respostas.find((r: any) => r.pergunta === "Idade"), { pergunta: "Idade", resposta: "40" });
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
  assert.ok(ok1.includes("Candidato de 28 anos, casado, fumante."));
  assert.ok(ok1.includes("Fumante"));
  assert.ok(!ok1.includes("RESUMO DA OUTRA VAGA") && !ok1.includes("RESUMO DE VAGA SEM CLIENTE"), "nada de outra candidatura");
  assert.ok(!/bebe/i.test(ok1) && !ok1.includes("socialmente"), "interna nunca chega à tela");
  assert.ok(ok1.includes("hipertensão"), "saúde é visível ao cliente por decisão do negócio");

  for (const [nome, e] of [["sem entrevista", E_SEM_ENTREVISTA], ["encaminhamento sem vaga", E_SEM_VAGA], ["vaga de outro cliente", E_OUTRO_CLIENTE], ["vaga sem cliente", E_VAGA_SEM_CLIENTE]] as const) {
    const texto = await pagina(e);
    assert.ok(!texto.includes("Entrevista com a Salmazos"), `${nome}: a seção não aparece`);
    assert.ok(!texto.includes("RESUMO DA OUTRA VAGA") && !texto.includes("RESUMO DE VAGA SEM CLIENTE") && !texto.includes("Candidato de 28 anos"), `${nome}: nenhum conteúdo de entrevista`);
  }
});

await ok("portal: a página passa cvId + cliente logado ao carregador (nenhuma consulta direta às tabelas) e a lib confere vagas.cliente_id com a FK explícita", () => {
  const pagina = readFileSync("src/app/portal/(app)/candidato/[id]/page.tsx", "utf8");
  assert.match(pagina, /const entrevista = cvId\s*\? await carregarEntrevistaParaCliente\(service, \{ candidatoVagaId: cvId, clienteId: clienteUsuario\.cliente_id \}\)\s*: null;/);
  assert.ok(!/carregarEntrevistaParaCliente\(service, c\.id\)/.test(pagina), "não é mais por candidato");
  assert.ok(!/entrevista_respostas|entrevistas_candidato|visivel_cliente/.test(pagina), "a página não toca nas tabelas nem no marcador");
  const lib = readFileSync("src/lib/entrevistaPortal.ts", "utf8");
  assert.match(lib, /\.eq\("visivel_cliente", true\)/);
  assert.match(lib, /filtrarVisiveisAoCliente\(/);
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
  const ia = ler("src/lib/entrevistaResumo.ts");
  assert.match(ia, /api\.anthropic\.com/);
  assert.ok(!/openai|gemini|google/i.test(ia), "sem serviço de IA novo");
  assert.ok(!/nome_completo|candidatos"/.test(ia), "o resumo nem lê o nome do candidato");
  assert.match(ler("src/components/CandidatoCard.tsx"), /ModalEntrevistaEstruturada/);
  assert.match(ler("src/components/VagaDetalheClient.tsx"), /ModalEntrevistaEstruturada/);
  assert.match(ler("src/components/CandidatoPerfilTabs.tsx"), /EntrevistaPerfil/);
  assert.match(ler("src/components/SidebarMenu.tsx"), /entrevista-roteiro-config[^\n]*requireFullAccess: true/);
  assert.match(ler("src/app/painel/entrevista-roteiro-config/page.tsx"), /PAPEIS_FULL_ACCESS/);
  assert.match(ler("src/components/ModalEntrevistaEstruturada.tsx"), /TEXTO_CIENTE_CANDIDATO/);
});

console.log(`\n${n} verificações OK`);
