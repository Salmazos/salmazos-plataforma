// Conteúdo da migration que remove a trava de ciência (só o texto do SQL; nada é aplicado e o banco não é tocado).
// Rodar: node --no-warnings scripts/verificar-migration-entrevista-sem-ciencia.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migration_entrevista_sem_ciencia.sql", "utf8");
const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim();
const base = readFileSync("supabase/migration_entrevista_estruturada.sql", "utf8");
let n = 0;
const ok = (nome: string, fn: () => void) => { fn(); n++; console.log(`OK ${nome}`); };

ok("cabeçalho: aplicada em produção (não rodar de novo) e LF", () => {
  assert.match(sql.split("\n")[0], /^-- APLICADA em produção em 03\/12\/2026/);
  assert.ok(!sql.includes("\r"));
});

ok("só um comando: drop constraint if exists na trava de ciência (idempotente), nada mais", () => {
  assert.equal(ativo, "alter table public.entrevistas_candidato drop constraint if exists entrevistas_candidato_check;");
});

ok("nada de drop column, delete, update, insert, truncate, RLS ou grant", () => {
  assert.ok(!/drop column|delete |update |insert |truncate|create |grant |revoke |policy/i.test(ativo));
});

ok("o nome da trava é o que o Postgres dá a uma CHECK de tabela sem nome, e ela é a de ciência da migration base", () => {
  assert.match(base, /check \(ciente_candidato = true and ciente_texto is not null and ciente_em is not null\)/);
  assert.ok(!/constraint\s+\w*\s*check \(ciente/i.test(base), "a base não deu nome próprio à trava");
});

ok("as colunas ciente_* já aceitam o padrão das entrevistas novas (false / nulo) e NÃO são apagadas", () => {
  assert.match(base, /ciente_candidato\s+boolean not null default false,/);
  assert.match(base, /ciente_texto\s+text,/);
  assert.match(base, /ciente_em\s+timestamptz,/);
});

ok("checagens e reversão presentes, só comentadas (não executam)", () => {
  assert.match(sql, /pg_get_constraintdef/);
  assert.match(sql, /^--     add constraint entrevistas_candidato_check$/m);
  assert.match(sql, /not valid;/);
});

console.log(`\n${n} verificações OK`);
