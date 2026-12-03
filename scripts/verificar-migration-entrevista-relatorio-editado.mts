// Conteúdo da migration das colunas do relatório editado à mão (só o texto do SQL; nada é aplicado e o banco não é tocado).
// Rodar: node --no-warnings scripts/verificar-migration-entrevista-relatorio-editado.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migration_entrevista_relatorio_editado.sql", "utf8");
const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
let n = 0;
const ok = (nome: string, fn: () => void) => { fn(); n++; console.log(`OK ${nome}`); };

ok("cabeçalho: aplicada em 03/12/2026 (não rodar de novo), LF, tudo numa transação", () => {
  assert.match(sql.split("\n")[0], /^-- APLICADA em 03\/12\/2026/);
  assert.ok(!sql.includes("\r"));
  assert.match(ativo, /^\s*begin;/m);
  assert.match(ativo, /commit;\s*$/);
});

ok("as 4 colunas, com os tipos certos, todas 'add column if not exists' (idempotente), sem not null nem default", () => {
  const colunas = [...ativo.matchAll(/alter table public\.entrevistas_candidato add column if not exists (\w+) ([^;]+);/g)].map((m) => `${m[1]}: ${m[2]}`);
  assert.deepEqual(colunas, [
    "resumo_original_ia: text",
    "resumo_editado_em: timestamptz",
    "resumo_editado_por: uuid references auth.users(id) on delete set null",
    "resumo_editado_por_nome: text",
  ]);
  assert.ok(!/not null|default/i.test(ativo));
});

ok("nada destrutivo, nenhum dado tocado, sem RLS nem grants", () => {
  assert.ok(!/\bdrop\b|truncate|delete from|insert into|^\s*update\s|create table|create policy|row level security|grant |revoke /im.test(ativo));
  assert.equal((ativo.match(/alter table/g) ?? []).length, 4);
});

ok("conferências do revisor e como reverter presentes, só comentadas", () => {
  assert.match(sql, /CHECAGEM DEPOIS DE APLICAR/);
  assert.match(sql, /pg_policies/);
  assert.match(sql, /COMO REVERTER/);
  assert.match(sql, /^--     drop column if exists resumo_original_ia,$/m);
});

console.log(`\n${n} verificações OK`);
