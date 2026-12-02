// Conteúdo da migration do relatório da entrevista (só o texto do SQL; nada é aplicado e o banco não é tocado). Não há motor SQL neste ambiente: a
// idempotência ("rodar 2 vezes não duplica") é conferida pela ESTRUTURA do SQL (todo insert protegido, todo update guardado); o revisor roda a 2ª vez de verdade.
// Rodar: node --no-warnings scripts/verificar-migration-entrevista-relatorio.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync("supabase/migration_entrevista_relatorio.sql", "utf8");
const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
let n = 0;
const ok = (nome: string, fn: () => void) => { fn(); n++; console.log(`OK ${nome}`); };

ok("cabeçalho: APLICADA em 02/12/2026 na linha 1, LF, sem CRLF; tudo numa transação", () => {
  assert.equal(sql.split("\n")[0], "-- APLICADA em 02/12/2026 pelo revisor, com OK do Ölver.");
  assert.ok(!sql.includes("\r"));
  assert.match(ativo, /^\s*begin;/m);
  assert.match(ativo, /commit;\s*$/);
});

ok("colunas: inicio/fim (date) e inicio_so_mes/fim_so_mes (boolean not null default false), todas com 'add column if not exists'", () => {
  const alteracoes = ativo.match(/alter table [^;]+;/gi) ?? [];
  assert.equal(alteracoes.length, 4);
  assert.ok(alteracoes.every((a) => /^alter table public\.entrevista_experiencias add column if not exists /i.test(a)), "só a tabela das experiências, sempre if not exists");
  assert.match(ativo, /add column if not exists inicio date;/);
  assert.match(ativo, /add column if not exists fim date;/);
  assert.match(ativo, /add column if not exists inicio_so_mes boolean not null default false;/);
  assert.match(ativo, /add column if not exists fim_so_mes boolean not null default false;/);
});

ok("segurança: nada de RLS, policy, grant ou revoke (as tabelas já têm RLS ligada, sem policy, só service_role); nada destrutivo", () => {
  assert.ok(!/create policy|enable row level security|grant |revoke |create table|drop |truncate|delete from/i.test(ativo));
  assert.ok(!/alter table public\.(?!entrevista_experiencias)/i.test(ativo), "nenhuma outra tabela é alterada");
});

ok("perguntas: SÓ 3 chaves tocadas (ultimo_registro, reside, cursos); 'bebe' e as demais nunca aparecem no bloco ativo", () => {
  const chaves = new Set([...ativo.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).filter((c) => /^(ultimo_registro|reside|cursos|bebe|fuma|idade|cnh|mora_com|escolaridade|trabalho_sem_registro|sim_nao_texto|texto|sim_nao)$/.test(c)));
  assert.deepEqual([...chaves].sort(), ["cursos", "reside", "texto", "ultimo_registro"]);
  assert.ok(!/\bbebe\b/.test(ativo), "'bebe' continua interna e fora da migration");
  // Todo update tem WHERE e só alcança a pergunta do último registro.
  const updates = ativo.match(/update public\.entrevista_perguntas[^;]+;/gi) ?? [];
  assert.equal(updates.length, 2);
  for (const u of updates) {
    assert.match(u, /\bwhere\b/i);
    assert.ok(/texto = 'Qual foi seu último registro em carteira\?'|chave = 'ultimo_registro'/.test(u), u);
  }
});

ok("perguntas: texto exato, tipo 'texto', visíveis ao cliente e ordens 85 (reside, depois de mora_com 80), 115 (cursos, depois de escolaridade 110) e 125 (último registro)", () => {
  assert.match(ativo, /set chave = 'ultimo_registro', tipo_resposta = 'texto', visivel_cliente = true\s+where texto = 'Qual foi seu último registro em carteira\?'/);
  assert.match(ativo, /select 'ultimo_registro', 'Qual foi seu último registro em carteira\?', 'texto', 125, true/);
  assert.match(ativo, /\('reside', 'Onde mora \(bairro e cidade\)\?', 'texto', 85,\s+true\)/);
  assert.match(ativo, /\('cursos', 'Cursos e conhecimentos',\s+'texto', 115, true\)/);
  const base = readFileSync("supabase/migration_entrevista_estruturada.sql", "utf8");
  assert.match(base, /\('mora_com',[^\n]*\b80,/);
  assert.match(base, /\('escolaridade',[^\n]*\b110,/);
  assert.match(base, /\('trabalho_sem_registro',[^\n]*\b120,/);
});

ok("idempotência (estrutura): casar pelo texto só se a chave ainda for nula e não usada; todo insert com 'not exists' ou 'on conflict (chave) do nothing'", () => {
  const primeiro = (ativo.match(/update public\.entrevista_perguntas[^;]+;/gi) ?? [])[0];
  assert.match(primeiro, /and chave is null/);
  assert.match(primeiro, /and not exists \(select 1 from public\.entrevista_perguntas where chave = 'ultimo_registro'\)/);
  const inserts = ativo.match(/insert into public\.entrevista_perguntas[^;]+;/gi) ?? [];
  assert.equal(inserts.length, 2);
  assert.match(inserts[0], /where not exists \(select 1 from public\.entrevista_perguntas where chave = 'ultimo_registro'\)\s+and not exists \(select 1 from public\.entrevista_perguntas where texto = 'Qual foi seu último registro em carteira\?'\)/);
  assert.match(inserts[1], /on conflict \(chave\) do nothing/);
  const base = readFileSync("supabase/migration_entrevista_estruturada.sql", "utf8");
  assert.match(base, /chave\s+text unique/, "o 'on conflict (chave)' se apoia numa chave única da migration base");
});

ok("rollback e checagens do revisor presentes, só comentadas (não executam)", () => {
  assert.match(sql, /^--   alter table public\.entrevista_experiencias drop column if exists inicio, drop column if exists inicio_so_mes, drop column if exists fim, drop column if exists fim_so_mes;$/m);
  assert.match(sql, /^--   delete from public\.entrevista_perguntas where chave in \('reside', 'cursos'\);/m);
  assert.match(sql, /information_schema\.columns/);
  assert.match(sql, /having count\(\*\) > 1/);
  assert.match(sql, /pg_policies/);
  assert.ok(!/drop column/i.test(ativo));
});

ok("a tabela alterada existe na migration já aplicada das experiências (APLICADA em 02/12/2026)", () => {
  const exp = readFileSync("supabase/migration_entrevista_experiencias.sql", "utf8");
  assert.match(exp, /create table if not exists public\.entrevista_experiencias/);
  assert.match(exp, /^-- APLICADA em 02\/12\/2026/);
});

console.log(`\n${n} verificações OK`);
