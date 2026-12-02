// Conteúdo da migration das experiências profissionais da entrevista (só o texto do SQL; nada é aplicado e o banco não é tocado).
// Rodar: node --no-warnings scripts/verificar-migration-entrevista-experiencias.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const caminho = "supabase/migration_entrevista_experiencias.sql";
const sql = readFileSync(caminho, "utf8");
const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
let n = 0;
const ok = (nome: string, fn: () => void) => { fn(); n++; console.log(`OK ${nome}`); };

ok("cabeçalho: APLICADA em 02/12/2026 na linha 1, LF, sem CRLF", () => {
  assert.equal(sql.split("\n")[0], "-- APLICADA em 02/12/2026 pelo revisor.");
  assert.ok(!sql.includes("\r"));
});

ok("tabela: colunas, FK com cascade para entrevistas_candidato, limites de tamanho, só 1 tabela criada", () => {
  assert.equal((ativo.match(/create table/gi) ?? []).length, 1);
  assert.match(ativo, /create table if not exists public\.entrevista_experiencias/);
  assert.match(ativo, /id\s+uuid primary key default gen_random_uuid\(\)/);
  assert.match(ativo, /entrevista_id\s+uuid not null references public\.entrevistas_candidato\(id\) on delete cascade/);
  assert.match(ativo, /ordem\s+integer not null default 0/);
  for (const [campo, limite] of [["empresa", 200], ["cargo", 200], ["remuneracao", 100], ["atividades", 1000], ["motivo_saida", 500]] as const) {
    assert.match(ativo, new RegExp(`${campo}\\s+text check \\(${campo} is null or length\\(${campo}\\) <= ${limite}\\)`), `limite de ${campo}`);
  }
  assert.match(ativo, /created_at\s+timestamptz not null default now\(\)/);
  assert.match(ativo, /updated_at\s+timestamptz not null default now\(\)/);
});

ok("índice (entrevista_id, ordem) e trigger set_updated_at, ambos idempotentes", () => {
  assert.match(ativo, /create index if not exists \w+ on public\.entrevista_experiencias \(entrevista_id, ordem\)/);
  assert.match(ativo, /drop trigger if exists entrevista_experiencias_updated_at on public\.entrevista_experiencias/);
  assert.match(ativo, /create trigger entrevista_experiencias_updated_at before update on public\.entrevista_experiencias\s+for each row execute function set_updated_at\(\)/);
});

ok("segurança: RLS ligada, NENHUMA policy, revoke de public/anon/authenticated, grant só ao service_role", () => {
  assert.match(ativo, /alter table public\.entrevista_experiencias enable row level security/);
  assert.ok(!/create policy/i.test(ativo), "sem policy");
  assert.match(ativo, /revoke all on table public\.entrevista_experiencias from public, anon, authenticated/);
  assert.match(ativo, /grant select, insert, update, delete on table public\.entrevista_experiencias to service_role/);
  const grants = ativo.match(/grant [^;]+;/gi) ?? [];
  assert.equal(grants.length, 1);
  assert.ok(grants.every((g) => /to service_role;$/i.test(g)), "nenhum grant a anon/authenticated/public");
});

ok("nada destrutivo no bloco ativo; tudo numa transação; só a tabela nova é tocada", () => {
  assert.ok(!/\b(delete from|truncate|update public\.|insert into)\b/i.test(ativo));
  assert.ok(!/drop table|alter table public\.(?!entrevista_experiencias)/i.test(ativo));
  assert.match(ativo, /^\s*begin;/m);
  assert.match(ativo, /commit;\s*$/);
});

ok("rollback e checagens do revisor presentes, só comentadas (não executam)", () => {
  assert.match(sql, /^--   drop table if exists public\.entrevista_experiencias;$/m);
  assert.ok(!/drop table/i.test(ativo));
  assert.match(sql, /^--   1\) RLS ligada, nenhuma policy/m);
  assert.match(sql, /relrowsecurity/);
  assert.match(sql, /pg_policies/);
  assert.match(sql, /role_table_grants/);
  assert.match(sql, /confdeltype/);
  assert.match(sql, /select proname from pg_proc where proname = 'set_updated_at'/);
});

ok("a tabela referenciada existe na migration já aplicada da entrevista (entrevistas_candidato)", () => {
  const base = readFileSync("supabase/migration_entrevista_estruturada.sql", "utf8");
  assert.match(base, /create table if not exists public\.entrevistas_candidato/);
  assert.match(base, /^-- APLICADA em 02\/12\/2026/);
});

console.log(`\n${n} verificações OK`);
