// Conteúdo da migration da pergunta "Comentários do recrutador" (só o texto do SQL; nada é aplicado e o banco não é tocado). A idempotência é conferida
// pela ESTRUTURA do SQL (upsert por chave única); o revisor roda a 2ª vez de verdade.
// Rodar: node --no-warnings scripts/verificar-migration-entrevista-comentario-recrutador.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migration_entrevista_comentario_recrutador.sql", "utf8");
const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
let n = 0;
const ok = (nome: string, fn: () => void) => { fn(); n++; console.log(`OK ${nome}`); };

ok("cabeçalho: aplicada em 03/12/2026 (não rodar de novo), LF, tudo numa transação", () => {
  assert.match(sql.split("\n")[0], /^-- APLICADA em 03\/12\/2026/);
  assert.ok(!sql.includes("\r"));
  assert.match(ativo, /^\s*begin;/m);
  assert.match(ativo, /commit;\s*$/);
});

ok("uma pergunta só: chave, texto, tipo texto, ordem 999, ativa e visível ao cliente", () => {
  assert.match(ativo, /insert into public\.entrevista_perguntas \(chave, texto, tipo_resposta, ordem, ativo, visivel_cliente\) values/);
  assert.match(ativo, /\('comentario_recrutador', 'Comentários do recrutador \(opcional\)', 'texto', 999, true, true\)\s*\non conflict/);
  assert.equal((ativo.match(/insert into/g) ?? []).length, 1);
});

ok("idempotência: 'on conflict (chave) do update' (chave é única na migration base)", () => {
  assert.match(ativo, /on conflict \(chave\) do update/);
  for (const campo of ["texto", "tipo_resposta", "ordem", "ativo", "visivel_cliente"]) assert.match(ativo, new RegExp(`${campo} = excluded\\.${campo}`));
  assert.match(readFileSync("supabase/migration_entrevista_estruturada.sql", "utf8"), /chave\s+text unique/);
});

ok("nada destrutivo, sem tocar em outras perguntas, sem RLS nem grants", () => {
  assert.ok(!/\bdrop\b|truncate|delete from|alter table|create table|create policy|grant |revoke /i.test(ativo));
  assert.ok(!/^\s*update public/im.test(ativo));
});

ok("ordem 999 é maior que a de todas as perguntas das migrations anteriores", () => {
  for (const arquivo of ["migration_entrevista_estruturada.sql", "migration_entrevista_relatorio.sql", "migration_entrevista_saude_separada.sql"]) {
    const outras = [...readFileSync(`supabase/${arquivo}`, "utf8").matchAll(/^\s*\('[a-z_]+',[^\n]*?\b(\d+),\s*(?:true|false)/gm)].map((m) => Number(m[1]));
    assert.ok(outras.length > 0, arquivo);
    assert.ok(outras.every((o) => o < 999), arquivo);
  }
});

ok("conferências do revisor e como reverter (desativar, não apagar), só comentados", () => {
  assert.match(sql, /CHECAGEM DEPOIS DE APLICAR/);
  assert.match(sql, /^--   update public\.entrevista_perguntas set ativo = false where chave = 'comentario_recrutador';$/m);
});

console.log(`\n${n} verificações OK`);
