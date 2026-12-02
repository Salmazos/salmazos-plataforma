// Confere o CONTEÚDO de supabase/migration_fechar_acesso_direto_financeiro.sql (sem banco real): as 5 tabelas, os DROP POLICY, os REVOKE/GRANT,
// a transação e que a policy "Service role total" nunca é removida. A aplicação de verdade (e o efeito no banco) é do revisor.
// Rodar: node --no-warnings scripts/verificar-fechar-acesso-direto-financeiro.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migration_fechar_acesso_direto_financeiro.sql", "utf8");
const linhas = sql.split("\n");
const ativo = linhas.filter((l) => !l.trim().startsWith("--")).join("\n"); // só o SQL que executa
const normal = ativo.replace(/\s+/g, " ");

const TABELAS = [
  "contas_receber_hortolandia",
  "contas_pagar_hortolandia",
  "faturamento_hortolandia_impostos_mensais",
  "faturamento_rs_ajustes_manuais",
  "faturamento_rs_impostos_mensais",
];
const COM_SELECT = ["contas_receber_hortolandia", "contas_pagar_hortolandia"]; // as únicas com analistas_select

let n = 0;
const ok = (nome: string, fn: () => void) => { fn(); n++; console.log(`OK ${nome}`); };

ok("cabeçalho: APLICADA em 02/12/2026 pelo revisor", () => {
  assert.equal(linhas[0], "-- APLICADA em 02/12/2026 pelo revisor.");
});

ok("uma única transação: begin no início e commit no fim", () => {
  assert.equal((ativo.match(/^begin;$/gm) ?? []).length, 1);
  assert.equal((ativo.match(/^commit;$/gm) ?? []).length, 1);
  assert.ok(ativo.indexOf("begin;") < ativo.indexOf("commit;"));
});

for (const t of TABELAS) {
  ok(`${t}: DROP POLICY analistas_all${COM_SELECT.includes(t) ? " e analistas_select" : ""}, RLS ligada, REVOKE e GRANT ao service_role`, () => {
    assert.ok(normal.includes(`drop policy if exists "analistas_all" on public.${t};`));
    assert.equal(normal.includes(`drop policy if exists "analistas_select" on public.${t};`), COM_SELECT.includes(t));
    assert.ok(normal.includes(`alter table public.${t} enable row level security;`));
    assert.ok(normal.includes(`revoke all on table public.${t} from public, anon, authenticated;`));
    assert.ok(normal.includes(`grant select, insert, update, delete on table public.${t} to service_role;`));
  });
}

ok("nada além do esperado: 7 DROP POLICY, 5 REVOKE, 5 GRANT, 5 ENABLE RLS", () => {
  assert.equal((ativo.match(/drop policy/gi) ?? []).length, 7);
  assert.equal((ativo.match(/\brevoke\b/gi) ?? []).length, 5);
  assert.equal((ativo.match(/\bgrant\b/gi) ?? []).length, 5);
  assert.equal((ativo.match(/enable row level security/gi) ?? []).length, 5);
});

ok('NÃO remove a policy "Service role total" (nem dropa qualquer outra além das analistas_*)', () => {
  assert.ok(!/service role total/i.test(ativo), "nenhuma menção no SQL executável");
  const drops = [...ativo.matchAll(/drop policy if exists "([^"]+)"/gi)].map((m) => m[1]);
  assert.ok(drops.every((p) => p === "analistas_all" || p === "analistas_select"), drops.join(","));
});

ok("não revoga nada do service_role, nem mexe em dado (sem DELETE/UPDATE/INSERT/TRUNCATE/DROP TABLE/ALTER COLUMN)", () => {
  assert.ok(!/revoke[^;]*service_role/i.test(ativo));
  assert.ok(!/\btruncate\b|drop table|drop column|alter column|delete from|insert into|^\s*update\s/im.test(ativo));
});

ok("só as 5 tabelas: nenhuma outra tabela é citada no SQL executável", () => {
  const citadas = new Set([...ativo.matchAll(/public\.([a-z_]+)/g)].map((m) => m[1]));
  assert.deepEqual([...citadas].sort(), [...TABELAS].sort());
});

ok("cabeçalho traz o rollback (analistas_all/select com is_analista + GRANT ALL a anon/authenticated) e a checagem do revisor", () => {
  const cab = linhas.filter((l) => l.trim().startsWith("--")).join("\n");
  assert.match(cab, /COMO DESFAZER/);
  assert.match(cab, /create policy "analistas_all" on public\.contas_receber_hortolandia for all to authenticated using \(\(select is_analista\(\)\)\) with check \(\(select is_analista\(\)\)\);/);
  assert.match(cab, /create policy "analistas_select" on public\.contas_receber_hortolandia for select to authenticated using \(\(select is_analista\(\)\)\);/);
  assert.match(cab, /create policy "analistas_select" on public\.contas_pagar_hortolandia for select to authenticated/);
  assert.match(cab, /grant all on table[\s\S]*to anon, authenticated;/);
  assert.ok(!/create policy "analistas_select" on public\.(faturamento_)/.test(cab), "analistas_select só nas 2 tabelas que tinham");
  for (const t of TABELAS) assert.ok(cab.includes(`create policy "analistas_all" on public.${t}`) || cab.includes(`grant all on table public.${t}`) || cab.includes(`public.${t}`), t);
  for (const chave of ["pg_policies", "role_table_grants", "relrowsecurity"]) assert.ok(cab.includes(chave), chave);
});

ok("arquivo em LF", () => {
  assert.ok(!sql.includes("\r"));
});

console.log(`\n${n} verificações OK`);
