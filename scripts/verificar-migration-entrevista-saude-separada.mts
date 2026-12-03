// Conteúdo da migration que separa a pergunta de saúde (só o texto do SQL; nada é aplicado e o banco não é tocado). A idempotência é conferida pela
// ESTRUTURA do SQL (upsert por chave única; update guardado); o revisor roda a 2ª vez de verdade.
// Rodar: node --no-warnings scripts/verificar-migration-entrevista-saude-separada.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migration_entrevista_saude_separada.sql", "utf8");
const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
let n = 0;
const ok = (nome: string, fn: () => void) => { fn(); n++; console.log(`OK ${nome}`); };

ok("cabeçalho: aplicada em produção (não rodar de novo), LF, tudo numa transação", () => {
  assert.match(sql.split("\n")[0], /^-- APLICADA em produção em 03\/12\/2026/);
  assert.ok(!sql.includes("\r"));
  assert.match(ativo, /^\s*begin;/m);
  assert.match(ativo, /commit;\s*$/);
});

ok("as duas perguntas novas: chave, texto, tipo sim_nao_texto, ordem 40 e 45, ativas e visíveis ao cliente", () => {
  assert.match(ativo, /\('saude',\s+'Possui algum problema de saúde\?',\s+'sim_nao_texto', 40, true, true\)/);
  assert.match(ativo, /\('medicacao', 'Faz uso de medicação controlada\?', 'sim_nao_texto', 45, true, true\)/);
  assert.match(ativo, /insert into public\.entrevista_perguntas \(chave, texto, tipo_resposta, ordem, ativo, visivel_cliente\)/);
});

ok("idempotência: 'on conflict (chave) do update' (chave é única na migration base) e o update da antiga só age se ainda estiver ativa", () => {
  assert.match(ativo, /on conflict \(chave\) do update/);
  for (const campo of ["texto", "tipo_resposta", "ordem", "ativo", "visivel_cliente"]) assert.match(ativo, new RegExp(`${campo} = excluded\.${campo}`));
  assert.match(ativo, /update public\.entrevista_perguntas\s+set ativo = false\s+where chave = 'saude_medicacao'\s+and ativo is distinct from false;/);
  assert.match(readFileSync("supabase/migration_entrevista_estruturada.sql", "utf8"), /chave\s+text unique/);
});

ok("a antiga 'saude_medicacao' é DESATIVADA e nunca apagada; só um update, só nela; nada destrutivo, sem RLS/grant", () => {
  const updates = ativo.match(/update public\.entrevista_perguntas[^;]+;/gi) ?? [];
  assert.equal(updates.length, 1);
  assert.ok(!/delete |drop |truncate|alter table|create table|create policy|grant |revoke /i.test(ativo));
});

ok("'bebe' e as demais perguntas não aparecem no bloco ativo; 'cirurgia_recente' (50) continua depois de 'medicacao' (45)", () => {
  const chaves = new Set([...ativo.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]));
  for (const proibida of ["bebe", "cirurgia_recente", "fuma", "idade"]) assert.ok(!chaves.has(proibida), proibida);
  const base = readFileSync("supabase/migration_entrevista_estruturada.sql", "utf8");
  assert.match(base, /\('bebe',[^\n]*\b30,[^\n]*false\)/);
  assert.match(base, /\('cirurgia_recente',[^\n]*\b50,/);
  assert.ok(45 < 50 && 40 > 30);
});

ok("rollback e checagens do revisor presentes, só comentadas (não executam)", () => {
  assert.match(sql, /^--   update public\.entrevista_perguntas set ativo = true where chave = 'saude_medicacao';$/m);
  assert.match(sql, /having count\(\*\) > 1/);
  assert.match(sql, /pg_policies/);
  assert.match(sql, /from public\.entrevista_respostas where chave = 'saude_medicacao'/);
});

console.log(`\n${n} verificações OK`);
