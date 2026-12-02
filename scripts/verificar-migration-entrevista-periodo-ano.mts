// Conteúdo da migration do período só com o ano (só o texto do SQL; nada é aplicado e o banco não é tocado). Não há motor SQL neste ambiente: a
// idempotência é conferida pela ESTRUTURA do SQL; o revisor roda a 2ª vez de verdade.
// Rodar: node --no-warnings scripts/verificar-migration-entrevista-periodo-ano.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migration_entrevista_periodo_ano.sql", "utf8");
const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
let n = 0;
const ok = (nome: string, fn: () => void) => { fn(); n++; console.log(`OK ${nome}`); };

ok("cabeçalho: APLICADA em 02/12/2026 na linha 1, LF, sem CRLF; tudo numa transação", () => {
  assert.equal(sql.split("\n")[0], "-- APLICADA em 02/12/2026 pelo revisor, com OK do Ölver.");
  assert.ok(!sql.includes("\r"));
  assert.match(ativo, /^\s*begin;/m);
  assert.match(ativo, /commit;\s*$/);
});

ok("colunas: inicio_so_ano e fim_so_ano (boolean not null default false), com 'add column if not exists', só na tabela das experiências", () => {
  const alteracoes = ativo.match(/alter table public\.entrevista_experiencias add column[^;]+;/gi) ?? [];
  assert.equal(alteracoes.length, 2);
  assert.match(ativo, /add column if not exists inicio_so_ano boolean not null default false;/);
  assert.match(ativo, /add column if not exists fim_so_ano boolean not null default false;/);
  assert.ok(!/alter table public\.(?!entrevista_experiencias)/i.test(ativo), "nenhuma outra tabela");
});

ok("regra de consistência: CHECK de início e de fim (mês e ano nunca juntos), criados num bloco DO só se não existirem pelo nome", () => {
  assert.match(ativo, /do \$\$[\s\S]*end\s*\$\$;/);
  for (const [nome, a, b] of [["entrevista_experiencias_inicio_precisao_chk", "inicio_so_mes", "inicio_so_ano"], ["entrevista_experiencias_fim_precisao_chk", "fim_so_mes", "fim_so_ano"]]) {
    assert.match(ativo, new RegExp(`where conname = '${nome}'\\s+and conrelid = 'public\\.entrevista_experiencias'::regclass`), `existência de ${nome}`);
    assert.match(ativo, new RegExp(`add constraint ${nome} check \\(not \\(${a} and ${b}\\)\\)`), `check ${nome}`);
  }
  assert.equal((ativo.match(/if not exists \(/g) ?? []).length, 2, "cada constraint só é criada se ainda não existir");
  assert.equal((ativo.match(/add constraint/g) ?? []).length, 2);
});

ok("o CHECK nunca falha em linhas antigas: as colunas novas nascem false (default) e nada é atualizado", () => {
  assert.ok(!/\bupdate\b|\binsert\b|delete from/i.test(ativo), "nenhum dado é alterado");
});

ok("segurança: nada de RLS, policy, grant ou revoke (a tabela já tem RLS ligada, sem policy, só service_role); nada destrutivo", () => {
  assert.ok(!/create policy|enable row level security|grant |revoke |create table|drop |truncate/i.test(ativo));
});

ok("cabeçalho traz consultas de conferência e como reverter (só comentários, não executam)", () => {
  assert.match(sql, /CHECAGEM DEPOIS DE APLICAR/);
  assert.match(sql, /information_schema\.columns/);
  assert.match(sql, /pg_get_constraintdef/);
  assert.match(sql, /where \(inicio_so_mes and inicio_so_ano\) or \(fim_so_mes and fim_so_ano\)/);
  assert.match(sql, /pg_policies/);
  assert.match(sql, /COMO REVERTER/);
  assert.match(sql, /^--   alter table public\.entrevista_experiencias drop column if exists inicio_so_ano, drop column if exists fim_so_ano;$/m);
  assert.match(sql, /^--   alter table public\.entrevista_experiencias drop constraint if exists entrevista_experiencias_inicio_precisao_chk;$/m);
  assert.ok(!/drop /i.test(ativo));
});

ok("depende das colunas da migration anterior do relatório (APLICADA em 02/12/2026): inicio_so_mes e fim_so_mes", () => {
  const anterior = readFileSync("supabase/migration_entrevista_relatorio.sql", "utf8");
  assert.match(anterior, /^-- APLICADA em 02\/12\/2026/);
  assert.match(anterior, /add column if not exists inicio_so_mes boolean not null default false;/);
  assert.match(anterior, /add column if not exists fim_so_mes boolean not null default false;/);
});

console.log(`\n${n} verificações OK`);
