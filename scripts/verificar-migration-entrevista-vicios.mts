// Conteúdo da migration da pergunta "Possui vícios?" (só o texto do SQL; nada é aplicado e o banco não é tocado). A idempotência é conferida pela
// ESTRUTURA do SQL (upsert por chave única); o revisor roda a 2ª vez de verdade.
// Rodar: node --no-warnings scripts/verificar-migration-entrevista-vicios.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migration_entrevista_vicios.sql", "utf8").replace(/\r\n/g, "\n");
const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const base = readFileSync("supabase/migration_entrevista_estruturada.sql", "utf8");
let n = 0;
const ok = (nome: string, fn: () => void) => { fn(); n++; console.log(`OK ${nome}`); };

ok("cabeçalho: PENDENTE (ou já APLICADA), tudo numa transação", () => {
  assert.match(sql.split("\n")[0], /^-- (PENDENTE|APLICADA)/);
  assert.match(ativo, /^\s*begin;/m);
  assert.match(ativo, /commit;\s*$/);
});

ok("a pergunta: chave 'vicios', 'Possui vícios?', sim_nao_texto, ordem 25, ativa e visível ao cliente", () => {
  assert.match(ativo, /insert into public\.entrevista_perguntas \(chave, texto, tipo_resposta, ordem, ativo, visivel_cliente\)/);
  assert.match(ativo, /\('vicios', 'Possui vícios\?', 'sim_nao_texto', 25, true, true\)/);
});

ok("idempotência: 'on conflict (chave) do update' em todos os campos; a chave é única na migration base", () => {
  assert.match(ativo, /on conflict \(chave\) do update/);
  for (const campo of ["texto", "tipo_resposta", "ordem", "ativo", "visivel_cliente"]) assert.match(ativo, new RegExp(`${campo} = excluded\\.${campo}`));
  assert.match(base, /chave\s+text unique/);
});

ok("fica entre 'fuma' (20) e 'bebe' (30, interna); só ela é tocada; nada destrutivo, sem RLS/grant", () => {
  assert.match(base, /\('fuma',[^\n]*\b20,/);
  assert.match(base, /\('bebe',[^\n]*\b30,[^\n]*false\)/);
  const chaves = new Set([...ativo.matchAll(/\('([a-z_]+)',/g)].map((m) => m[1]));
  assert.deepEqual([...chaves], ["vicios"]);
  assert.ok(!/'bebe'|'fuma'/.test(ativo));
  assert.ok(!/\bupdate public\.|delete |drop |truncate|alter table|create table|create policy|grant |revoke /i.test(ativo));
});

ok("nenhuma outra migration da entrevista usa a ordem 25", () => {
  for (const arquivo of ["migration_entrevista_estruturada.sql", "migration_entrevista_relatorio.sql", "migration_entrevista_saude_separada.sql", "migration_entrevista_comentario_recrutador.sql"]) {
    const outro = readFileSync(`supabase/${arquivo}`, "utf8").split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    assert.ok(!/,\s*25,|ordem\s*=\s*25\b/.test(outro), arquivo);
  }
});

ok("conferências do revisor e como reverter (desativar, não apagar), só comentados", () => {
  assert.match(sql, /^--.*where chave = 'vicios' or ordem = 25;$/m);
  assert.match(sql, /^--.*where chave in \('fuma','vicios','bebe'\) order by ordem;$/m);
  assert.match(sql, /^--.*where ordem = 25;$/m);
  assert.match(sql, /pg_policies/);
  assert.match(sql, /^--   update public\.entrevista_perguntas set ativo = false where chave = 'vicios';$/m);
});

console.log(`\n${n} verificações OK`);
