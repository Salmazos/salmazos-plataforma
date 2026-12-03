// Entrevista estruturada: (A) edição manual do relatório, restaurar e gerar de novo; (B) "Comentários do recrutador" no fim do roteiro e do relatório.
// Banco em memória (harness-mot): as migrations NÃO são aplicadas aqui (o texto delas tem teste próprio). A "IA" é um fetch falso: nenhuma chamada real.
// Rodar (HARNESS_COMPONENTES_REAIS=1: a página do portal importa componentes com export nomeado):
//   HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-entrevista-relatorio-editado.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error o harness troca este módulo pelo mock em memória
import { createServiceClient } from "@/lib/supabase/server";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { congelarData, AGORA_ISO, novoDb, logar, logarPortal, importar, chamar, auditoria, serializar } from "./harness-mot/ambiente.mjs";

congelarData(AGORA_ISO);
process.env.ANTHROPIC_API_KEY = "chave-falsa-de-teste";

const LIB = await importar("src/lib/entrevistaEstruturada.ts");
const EDICAO = await importar("src/lib/entrevistaRelatorioEdicao.ts");
const REL = await importar("src/lib/entrevistaRelatorio.ts");
const RESUMO = await importar("src/lib/entrevistaResumo.ts");
const PORTAL = await importar("src/lib/entrevistaPortal.ts");
const ROTEIRO = await importar("src/app/api/entrevista-perguntas/route.ts");
const REORDENAR = await importar("src/app/api/entrevista-perguntas/reordenar/route.ts");
const POR_CV = await importar("src/app/api/candidatos-vagas/[id]/entrevista/route.ts");
const ENTREVISTA = await importar("src/app/api/entrevistas/[id]/route.ts");
const FINALIZAR = await importar("src/app/api/entrevistas/[id]/finalizar/route.ts");
const RELATORIO = await importar("src/app/api/entrevistas/[id]/relatorio/route.ts");
const EXPERIENCIAS = await importar("src/app/api/entrevistas/[id]/experiencias/route.ts");
const EXPERIENCIA = await importar("src/app/api/entrevistas/[id]/experiencias/[expId]/route.ts");
const Pagina = (await importar("src/app/portal/(app)/candidato/[id]/page.tsx")).default;

let n = 0;
const ok = async (nome: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log(`OK ${nome}`); };

// ── IA falsa ─────────────────────────────────────────────────────────────────
const chamadasIa: string[] = [];
let iaForaDoAr = false;
globalThis.fetch = (async (url: string, init: { body: string }) => {
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  chamadasIa.push(init.body);
  if (iaForaDoAr) throw new Error("fora do ar");
  const entrada = JSON.parse(JSON.parse(init.body).messages[0].content) as { blocos: { id: string; fatos: string[] }[] };
  const texto = JSON.stringify(Object.fromEntries(entrada.blocos.map((b) => [b.id, `NARRADO ${b.fatos.join(". ")}.`])));
  return new Response(JSON.stringify({ content: [{ type: "text", text: texto }] }), { status: 200 });
}) as unknown as typeof fetch;

// ── Cenário (roteiro lido das próprias migrations) ───────────────────────────
const V1 = "dddddddd-0000-4000-8000-000000000001";
const CAND = "dddddddd-0000-4000-8000-000000000002";
const CV1 = "dddddddd-0000-4000-8000-000000000003";
const CLI = { candidatoVagaId: CV1, clienteId: "C1" };

function cenario() {
  const db = novoDb();
  db.tabelas.vagas = [{ id: V1, unidade_id: "U1", titulo: "Operador A", cliente_id: "C1" }];
  db.tabelas.candidatos = [{ id: CAND, nome_completo: "Fulano ZZTEST da Silva" }];
  db.tabelas.candidatos_vagas = [{ id: CV1, candidato_id: CAND, vaga_id: V1, etapa: "entrevista_salmazos" }];
  db.tabelas.entrevista_perguntas = [];
  let k = 0;
  for (const arquivo of ["supabase/migration_entrevista_estruturada.sql", "supabase/migration_entrevista_comentario_recrutador.sql"]) {
    const re = /^\s*\('([a-z_]+)',\s*'((?:[^']|'')*)',\s*'(\w+)',\s*(\d+),\s*(?:(true),\s*)?(true|false)\)/gm;
    const sql = readFileSync(arquivo, "utf8");
    let m: RegExpExecArray | null;
    while ((m = re.exec(sql))) {
      db.tabelas.entrevista_perguntas.push({
        id: `eeeeeeee-0000-4000-8000-${String(++k).padStart(12, "0")}`, chave: m[1], texto: m[2], tipo_resposta: m[3], ordem: Number(m[4]), ativo: true, visivel_cliente: m[6] === "true",
      });
    }
  }
  db.tabelas.entrevistas_candidato = [];
  db.tabelas.entrevista_respostas = [];
  db.tabelas.entrevista_experiencias = [];
  chamadasIa.length = 0;
  iaForaDoAr = false;
  return db;
}

const linha = (db: any, id: string) => db.tabelas.entrevistas_candidato.find((x: any) => x.id === id);
const porChave = (db: any, chave: string) => db.tabelas.entrevista_respostas.find((r: any) => r.chave === chave);
const patch = (db: any, id: string, valores: Record<string, { sim?: boolean | null; texto?: string | null }>) =>
  chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: { respostas: Object.entries(valores).map(([chave, v]) => ({ id: porChave(db, chave).id, resposta_sim_nao: v.sim ?? null, resposta_texto: v.texto ?? null })) } });
const finalizar = (id: string, corpo?: unknown) => chamar(FINALIZAR.POST, { metodo: "POST", params: { id }, corpo });
const editar = (id: string, texto: unknown) => chamar(RELATORIO.PATCH, { metodo: "PATCH", params: { id }, corpo: { texto } });
const restaurar = (id: string) => chamar(RELATORIO.DELETE, { metodo: "DELETE", params: { id } });

async function emAndamento(db: any, extra: Record<string, { sim?: boolean | null; texto?: string | null }> = {}) {
  logar(db, "ana");
  const ini = await chamar(POR_CV.POST, { metodo: "POST", params: { id: CV1 }, corpo: {} });
  const id = ini.corpo.data.id as string;
  assert.equal((await patch(db, id, { idade: { texto: "28" }, fuma: { sim: true }, bebe: { sim: true, texto: "socialmente" }, ...extra })).status, 200);
  return id;
}
async function finalizada(db: any, extra: Record<string, { sim?: boolean | null; texto?: string | null }> = {}) {
  const id = await emAndamento(db, extra);
  assert.equal((await finalizar(id)).status, 200);
  return id;
}

const COMENTARIO = "Pessoa muito comunicativa.\nCandidata indicada: não usa medicação, 2x  por semana  treina.";

// ═══ Parte A ═════════════════════════════════════════════════════════════════
await ok("A: normalização do texto (CRLF, espaços no fim, no máximo 2 linhas em branco, trim) e o aviso de respostas alteradas", () => {
  assert.equal(EDICAO.normalizarTextoRelatorio("  \r\nTÍTULO   \r\n\r\n\r\n\r\n\r\nLinha  com  espaços \t\rfim\r\n\r\n "), "TÍTULO\n\n\nLinha  com  espaços\nfim");
  const m = EDICAO.respostasMudaramDepoisDaEdicao;
  assert.equal(m("2026-10-07T16:00:00+00:00", "2026-10-07T15:00:00.000Z"), true);
  assert.equal(m("2026-10-07T14:00:00Z", "2026-10-07T15:00:00Z"), false);
  assert.equal(m(null, "2026-10-07T15:00:00Z"), false);
  assert.equal(m("2026-10-07T16:00:00Z", null), false);
});

await ok("A: a 1ª edição grava resumo_ia e guarda o original; a 2ª não sobrescreve o original; texto igual não faz nada; auditoria sem conteúdo; a IA não é chamada", async () => {
  const db = cenario();
  const id = await finalizada(db);
  const gerado = linha(db, id).resumo_ia;
  chamadasIa.length = 0;
  const r = await editar(id, "Primeira edição com hipertensão   \r\n\r\nsegundo parágrafo\r\n");
  assert.equal(r.status, 200);
  assert.equal(linha(db, id).resumo_ia, "Primeira edição com hipertensão\n\nsegundo parágrafo");
  assert.equal(linha(db, id).resumo_original_ia, gerado);
  assert.equal(linha(db, id).resumo_editado_por, "u-ana");
  assert.equal(linha(db, id).resumo_editado_por_nome, "Nome u-ana");
  assert.ok(linha(db, id).resumo_editado_em);
  assert.equal(r.corpo.data.resumo_editado_por_nome, "Nome u-ana");
  assert.equal("resumo_original_ia" in r.corpo.data, false, "o original não precisa ir para a tela");

  assert.equal((await editar(id, "Segunda edição")).status, 200);
  assert.equal(linha(db, id).resumo_original_ia, gerado, "o original continua sendo o texto gerado");

  const antes = auditoria(db).length;
  const igual = await editar(id, "Segunda edição  \r\n");
  assert.equal(igual.status, 200);
  assert.equal(igual.corpo.alterado, false);
  assert.equal(auditoria(db).length, antes, "texto igual: nada é gravado nem auditado");

  const logs = auditoria(db).filter((a: any) => a.acao === "entrevista_relatorio_editado");
  assert.equal(logs.length, 2);
  assert.equal(logs[0].usuario_id, "u-ana");
  assert.deepEqual(Object.keys(logs[0].detalhes).sort(), ["candidato_id", "tamanho"]);
  assert.equal(logs[1].detalhes.tamanho, "Segunda edição".length);
  assert.ok(!JSON.stringify(db.tabelas.audit_logs).includes("hipertensão"), "conteúdo nunca vai para a auditoria");
  assert.equal(chamadasIa.length, 0);
});

await ok("A: restaurar devolve o original e limpa a edição; sem edição não há o que restaurar", async () => {
  const db = cenario();
  const id = await finalizada(db);
  const gerado = linha(db, id).resumo_ia;
  assert.equal((await restaurar(id)).status, 400, "sem edição");
  await editar(id, "Texto humano");
  const r = await restaurar(id);
  assert.equal(r.status, 200);
  assert.equal(linha(db, id).resumo_ia, gerado);
  for (const c of ["resumo_original_ia", "resumo_editado_em", "resumo_editado_por", "resumo_editado_por_nome"]) assert.equal(linha(db, id)[c], null, c);
  assert.ok(auditoria(db).some((a: any) => a.acao === "entrevista_relatorio_restaurado"));
  assert.equal((await restaurar(id)).status, 400, "já restaurado");
});

await ok("A: texto vazio, só espaços, grande demais ou ausente é rejeitado sem gravar; 8000 exatos passa", async () => {
  const db = cenario();
  const id = await finalizada(db);
  const gerado = linha(db, id).resumo_ia;
  for (const ruim of ["", "   \r\n\r\n  ", "a".repeat(8001), undefined, 42]) assert.equal((await editar(id, ruim)).status, 400, String(ruim).slice(0, 20));
  assert.equal(linha(db, id).resumo_ia, gerado);
  assert.equal(linha(db, id).resumo_editado_em, undefined);
  assert.equal((await editar(id, `  ${"a".repeat(8000)}  `)).status, 200, "o limite vale depois do trim");
});

await ok("A: entrevista não finalizada ou sem relatório é rejeitada; sem login 401; outra unidade 404", async () => {
  const db = cenario();
  const aberta = await emAndamento(db);
  const r = await editar(aberta, "x");
  assert.equal(r.status, 400);
  assert.match(r.corpo.error, /finalizada/);
  assert.equal((await restaurar(aberta)).status, 400);
  await finalizar(aberta);
  linha(db, aberta).resumo_ia = null;
  const sem = await editar(aberta, "x");
  assert.equal(sem.status, 400);
  assert.match(sem.corpo.error, /ainda não tem relatório/);
  linha(db, aberta).resumo_ia = "gerado";
  logar(db, null);
  assert.equal((await editar(aberta, "x")).status, 401);
  logar(db, "sup2");
  assert.equal((await editar(aberta, "x")).status, 404, "fora da unidade");
  assert.equal((await restaurar(aberta)).status, 404);
  assert.equal(linha(db, aberta).resumo_ia, "gerado");
});

await ok("A: editar resposta SEM edição manual refaz o relatório (como antes); COM edição manual mantém o texto, grava editada_em e não chama a IA", async () => {
  const db = cenario();
  const id = await finalizada(db);
  chamadasIa.length = 0;
  await patch(db, id, { idade: { texto: "29" } });
  assert.ok(linha(db, id).resumo_ia.includes("29 anos"), "refez sozinho");
  assert.ok(chamadasIa.length > 0);

  await editar(id, "Texto humano");
  const original = linha(db, id).resumo_original_ia;
  chamadasIa.length = 0;
  const r = await patch(db, id, { idade: { texto: "30" } });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, null);
  assert.equal(linha(db, id).resumo_ia, "Texto humano");
  assert.equal(linha(db, id).resumo_original_ia, original);
  assert.equal(linha(db, id).editada_por_nome, "Nome u-ana");
  assert.ok(linha(db, id).editada_em);
  assert.equal(chamadasIa.length, 0);
  const log = auditoria(db).filter((a: any) => a.acao === "entrevista_editada_apos_finalizar").at(-1);
  assert.equal(log.detalhes.resumo_regerado, null);
  assert.equal(log.detalhes.relatorio_editado_mantido, true);
});

await ok("A: experiência alterada ou removida também não sobrescreve o relatório editado", async () => {
  const db = cenario();
  const id = await finalizada(db);
  const nova = await chamar(EXPERIENCIAS.POST, { metodo: "POST", params: { id } });
  const expId = nova.corpo.data.id as string;
  await editar(id, "Texto humano");
  chamadasIa.length = 0;
  const r = await chamar(ENTREVISTA.PATCH, { metodo: "PATCH", params: { id }, corpo: { experiencias: [{ id: expId, empresa: "Acme", cargo: "Operador", atividades: "montagem" }] } });
  assert.equal(r.status, 200);
  assert.equal(linha(db, id).resumo_ia, "Texto humano");
  const rem = await chamar(EXPERIENCIA.DELETE, { metodo: "DELETE", params: { id, expId } });
  assert.equal(rem.status, 200);
  assert.equal(rem.corpo.resumo_ok, null);
  assert.equal(linha(db, id).resumo_ia, "Texto humano");
  assert.equal(chamadasIa.length, 0);
});

await ok("A: um refazer automático nunca atropela a edição, nem se ela for salva no meio do caminho", async () => {
  const db = cenario();
  const id = await finalizada(db);
  // A edição entra entre a limpeza e a gravação do texto novo (outra pessoa salvando enquanto a IA narra).
  db.ganchos = { "entrevista_experiencias.select": () => { Object.assign(linha(db, id), { resumo_ia: "Salvo no meio", resumo_editado_em: AGORA_ISO }); } };
  await RESUMO.regenerarResumoEntrevista(id, createServiceClient());
  assert.equal(linha(db, id).resumo_ia, "Salvo no meio");
  await RESUMO.regenerarResumoEntrevista(id, createServiceClient());
  assert.equal(linha(db, id).resumo_ia, "Salvo no meio");
});

await ok("A: 'Gerar de novo' em relatório editado exige o pedido explícito (409 sem ele) e limpa original e campos de edição", async () => {
  const db = cenario();
  const id = await finalizada(db);
  await editar(id, "Texto humano");
  const sem = await finalizar(id);
  assert.equal(sem.status, 409);
  assert.equal((await finalizar(id, { substituir_edicao: false })).status, 409);
  assert.equal(linha(db, id).resumo_ia, "Texto humano");
  const r = await finalizar(id, { substituir_edicao: true });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.resumo_ok, true);
  assert.ok(linha(db, id).resumo_ia.includes("NARRADO"));
  for (const c of ["resumo_original_ia", "resumo_editado_em", "resumo_editado_por", "resumo_editado_por_nome"]) assert.equal(linha(db, id)[c], null, c);
  assert.equal(auditoria(db).filter((a: any) => a.acao === "entrevista_resumo_regerado").at(-1).detalhes.edicao_manual_substituida, true);
  assert.equal((await finalizar(id)).status, 200, "sem edição, gerar de novo continua livre");
});

await ok("A: se 'Gerar de novo' falhar, o texto editado e o original continuam", async () => {
  const db = cenario();
  const id = await finalizada(db);
  await editar(id, "Texto humano");
  const original = linha(db, id).resumo_original_ia;
  db.falhas["entrevistas_candidato.update"] = "falha de gravação";
  const r = await finalizar(id, { substituir_edicao: true });
  assert.equal(r.corpo.resumo_ok, false);
  delete db.falhas["entrevistas_candidato.update"];
  assert.equal(linha(db, id).resumo_ia, "Texto humano");
  assert.equal(linha(db, id).resumo_original_ia, original);
});

await ok("A: o portal recebe só data, resumo, fumante e revisado (nunca o original nem o nome); a etiqueta muda quando revisado", async () => {
  const db = cenario();
  const id = await finalizada(db);
  db.tabelas.encaminhamentos = [{ id: "99999999-0000-4000-8000-000000000001", cliente_id: "C1", candidato_id: CAND, vaga_id: V1, status: "aguardando" }];
  const pagina = async () => { logarPortal(db, "cli"); return JSON.stringify(serializar(await Pagina({ params: Promise.resolve({ id: "99999999-0000-4000-8000-000000000001" }) }))); };

  const antes = await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI);
  assert.equal(Object.keys(antes).sort().join(), "finalizada_em,fumante,resumo,revisado");
  assert.equal(antes.revisado, false);
  const p1 = await pagina();
  assert.ok(p1.includes("Gerado com apoio de IA") && !p1.includes("revisado pela Salmazos"));

  const gerado = linha(db, id).resumo_ia;
  await editar(id, "Texto revisado para o cliente");
  const depois = await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI);
  assert.deepEqual(depois, { finalizada_em: antes.finalizada_em, resumo: "Texto revisado para o cliente", fumante: true, revisado: true });
  const p2 = await pagina();
  assert.ok(p2.includes("Gerado com apoio de IA e revisado pela Salmazos"));
  assert.ok(p2.includes("Texto revisado para o cliente"));
  assert.ok(!p2.includes("Nome u-ana") && !p2.includes(gerado.slice(0, 40)), "nem nome do analista nem texto original");
});

// ═══ Parte B ═════════════════════════════════════════════════════════════════
await ok("B: a pergunta entra uma vez, por último, e não conta como sem resposta", async () => {
  const db = cenario();
  const id = await emAndamento(db);
  const respostas = db.tabelas.entrevista_respostas.filter((r: any) => r.entrevista_id === id);
  const dela = respostas.filter((r: any) => r.chave === LIB.CHAVE_COMENTARIO_RECRUTADOR);
  assert.equal(dela.length, 1);
  assert.equal(dela[0].ordem, 999);
  assert.equal(Math.max(...respostas.map((r: any) => r.ordem)), 999);
  const vazias = respostas.map((r: any) => ({ ...r, resposta_sim_nao: null, resposta_texto: null }));
  assert.equal(LIB.contarSemResposta(vazias), vazias.length - 1);
});

await ok("B: entrevista finaliza sem comentário e nada aparece no relatório (vazio ou só espaços)", async () => {
  const db = cenario();
  const id = await finalizada(db);
  assert.equal(linha(db, id).status, "finalizada");
  assert.ok(!linha(db, id).resumo_ia.includes("Comentário do recrutador"));
  await patch(db, id, { comentario_recrutador: { texto: "   \n  " } });
  assert.ok(!linha(db, id).resumo_ia.includes("Comentário do recrutador"));
});

await ok("B: comentário preenchido vai por último, exatamente como digitado (só trim e quebra de linha); a IA não o recebe", async () => {
  const db = cenario();
  const id = await finalizada(db, { comentario_recrutador: { texto: `  ${COMENTARIO.replace("\n", "\r\n")}  ` }, cnh: { sim: true, texto: "B" } });
  const texto = linha(db, id).resumo_ia;
  assert.ok(texto.endsWith(`\n\nComentário do recrutador:\n${COMENTARIO}`), texto);
  assert.equal(texto.split("Comentário do recrutador:").length, 2, "uma vez só");
  assert.ok(texto.indexOf("Possui CNH") < texto.indexOf("Comentário do recrutador:"));
  assert.ok(texto.includes("NARRADO"), "o resto continua narrado");
  assert.ok(chamadasIa.length > 0);
  for (const corpo of chamadasIa) for (const trecho of ["comunicativa", "treina", "Comentário", "comentario_recrutador"]) assert.ok(!corpo.includes(trecho), trecho);
  const { blocos } = REL.montarBlocos({ nome: "Ana", cargoVaga: null, respostas: db.tabelas.entrevista_respostas, experiencias: [] });
  assert.ok(!JSON.stringify(blocos).includes("comunicativa"), "não vira fato nem bloco");
  assert.ok(!JSON.stringify(db.tabelas.audit_logs).includes("comunicativa"));
});

await ok("B: com a IA fora do ar (texto fixo) o comentário também vai no fim; interno nunca aparece; só o comentário já gera relatório", async () => {
  const db = cenario();
  iaForaDoAr = true;
  const id = await finalizada(db, { comentario_recrutador: { texto: COMENTARIO } });
  assert.ok(linha(db, id).resumo_ia.endsWith(`Comentário do recrutador:\n${COMENTARIO}`));
  assert.ok(!linha(db, id).resumo_ia.includes("NARRADO"));

  const base = { nome: "Ana", cargoVaga: "Vaga", experiencias: [] };
  const r = { chave: "comentario_recrutador", ordem: 999, tipo_resposta: "texto", visivel_cliente: true, resposta_sim_nao: null, resposta_texto: "Só isto." };
  assert.equal(REL.temConteudoParaRelatorio([r], []), true);
  assert.equal(REL.montarRelatorio({ ...base, respostas: [r] }), "VAGA\n\nAna.\n\nComentário do recrutador:\nSó isto.");
  assert.equal(REL.montarRelatorio({ ...base, respostas: [{ ...r, visivel_cliente: false }] }), "VAGA\n\nAna.");
});

await ok("B: o portal recebe o comentário dentro do resumo (sem campo novo)", async () => {
  const db = cenario();
  await finalizada(db, { comentario_recrutador: { texto: COMENTARIO } });
  const e = await PORTAL.carregarEntrevistaParaCliente(createServiceClient(), CLI);
  assert.ok(e.resumo.endsWith(`Comentário do recrutador:\n${COMENTARIO}`));
  assert.equal(Object.keys(e).sort().join(), "finalizada_em,fumante,resumo,revisado");
});

await ok("B: editar o comentário em entrevista finalizada refaz o relatório só se não houve edição manual", async () => {
  const db = cenario();
  const id = await finalizada(db);
  await patch(db, id, { comentario_recrutador: { texto: "Primeiro comentário." } });
  assert.ok(linha(db, id).resumo_ia.endsWith("Comentário do recrutador:\nPrimeiro comentário."));
  await editar(id, "Texto humano");
  await patch(db, id, { comentario_recrutador: { texto: "Segundo comentário." } });
  assert.equal(linha(db, id).resumo_ia, "Texto humano");
  assert.equal(porChave(db, "comentario_recrutador").resposta_texto, "Segundo comentário.");
  assert.ok(linha(db, id).editada_em);
  assert.ok(!JSON.stringify(db.tabelas.audit_logs).includes("Segundo comentário"), "auditoria sem o conteúdo");
});

await ok("B: no roteiro, pergunta nova entra antes do comentário e reordenar nunca tira o comentário da ordem 999", async () => {
  const db = cenario();
  logar(db, "dir");
  const maior = Math.max(...db.tabelas.entrevista_perguntas.filter((p: any) => p.chave !== "comentario_recrutador").map((p: any) => p.ordem));
  const nova = await chamar(ROTEIRO.POST, { metodo: "POST", corpo: { texto: "Pergunta extra?", tipo_resposta: "texto" } });
  assert.equal(nova.status, 201);
  assert.equal(nova.corpo.data.ordem, maior + 10);
  const comentario = db.tabelas.entrevista_perguntas.find((p: any) => p.chave === "comentario_recrutador");
  const outros = db.tabelas.entrevista_perguntas.filter((p: any) => p !== comentario).map((p: any) => p.id);
  assert.equal((await chamar(REORDENAR.POST, { metodo: "POST", corpo: { ids: [comentario.id, ...outros] } })).status, 200);
  assert.equal(comentario.ordem, 999);
  assert.equal(db.tabelas.entrevista_perguntas.find((p: any) => p.id === outros[0]).ordem, 10);
});

// ═══ Telas (texto do código) ═════════════════════════════════════════════════
await ok("telas: o editor é compartilhado, tem os botões, o aviso, a confirmação e não passa pela IA; o comentário fica depois das experiências", () => {
  const ler = (p: string) => readFileSync(p, "utf8");
  const editor = ler("src/components/EditorRelatorio.tsx");
  for (const trecho of ["Editar", "Gerar de novo", "Restaurar original", "Salvar", "Cancelar", "Editado por", "beforeunload", "pre-line", "substituir_edicao: true",
    "Gerar de novo vai substituir o texto atual (incluindo as suas edições). Continuar?",
    "As respostas foram alteradas depois da sua edição do relatório. O texto abaixo é o que você editou. Para refletir as novas respostas, use Gerar de novo (as edições serão perdidas)."]) {
    assert.ok(editor.includes(trecho), trecho);
  }
  for (const p of ["src/components/ModalEntrevistaEstruturada.tsx", "src/components/EntrevistaPerfil.tsx"]) {
    const src = ler(p);
    assert.match(src, /<EditorRelatorio/, p);
    assert.ok(src.indexOf("<ComentarioRecrutador") > src.indexOf("<EntrevistaExperiencias"), p);
  }
  const campos = ler("src/components/EntrevistaCampos.tsx");
  assert.match(campos, /respostas\.filter\(\(r\) => !ehComentarioRecrutador\(r\)\)/, "não aparece no meio do roteiro");
  assert.match(campos, /Se quiser, registre aqui sua avaliação ou uma observação sobre o candidato\./);
  assert.match(campos, /r\.visivel_cliente \? "Este comentário aparece no relatório enviado ao cliente\."/);
});

console.log(`\n${n} verificações OK`);
