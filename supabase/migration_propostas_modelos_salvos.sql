-- Propostas: MODELOS SALVOS de MOT e TS (a diretoria salva uma proposta como ponto de partida das próximas).
-- APLICADA em 30/11/2026 (Supabase, como "propostas_modelos_salvos", conferida por SELECT), pelo Ölver pelo Claude de revisão.
-- Nenhum DROP, TRUNCATE, DELETE ou alteração de tabela/dado existente; idempotente; tudo numa única transação (se qualquer comando falhar, nada fica
-- criado). Pressupõe supabase/migration_propostas.sql já aplicada (usa analistas_perfil).
--
-- (a) proposta_modelos_salvos: o conteúdo guardado é só o que pode ser reaproveitado (a limpeza por LISTA PERMITIDA é do servidor,
--     src/lib/propostaModelosSalvos.ts): sem cliente, sem CNPJ/endereço, sem preço manual, sem ganho e sem justificativas. Nenhum valor calculado.
-- (b) Usar um modelo COPIA o conteúdo para a proposta nova: não há vínculo (nenhuma coluna em propostas aponta para cá).
-- (c) Sem exclusão: modelo que não serve mais é arquivado (ativo = false). O nome é único por modalidade entre os ATIVOS, sem distinguir maiúsculas.
-- (d) Authenticated e anon: nenhum privilégio. RLS ligada e sem policy: só o service role (que a bypassa) lê e escreve, pela API.
--
-- COMO REVERTER (apaga os modelos salvos; as propostas criadas a partir deles não mudam):
--   begin; drop table if exists public.proposta_modelos_salvos; commit;

begin;

create table if not exists public.proposta_modelos_salvos (
  id          uuid primary key default gen_random_uuid(),
  modelo      text not null check (modelo in ('MOT', 'TS')),
  nome        text not null check (char_length(btrim(nome)) between 1 and 80),
  -- Convenção coletiva a que o modelo se refere (texto livre).
  convencao   text check (convencao is null or char_length(convencao) <= 80),
  -- Data-base da convenção: a tela avisa quando tem mais de 12 meses (ou quando falta).
  data_base   date,
  conteudo    jsonb not null check (jsonb_typeof(conteudo) = 'object'),
  ativo       boolean not null default true,
  criado_por  uuid references public.analistas_perfil(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists proposta_modelos_salvos_modelo_ativo_idx on public.proposta_modelos_salvos (modelo, ativo);
create unique index if not exists proposta_modelos_salvos_nome_ativo_uq on public.proposta_modelos_salvos (modelo, lower(btrim(nome))) where ativo;

revoke all on public.proposta_modelos_salvos from public, anon, authenticated;
alter table public.proposta_modelos_salvos enable row level security;

commit;

-- Conferência depois de aplicar (esperado: tabela vazia; relrowsecurity = true; nenhuma policy; nenhum privilégio para anon/authenticated; 2 índices além da PK):
--   select count(*) from public.proposta_modelos_salvos;
--   select relrowsecurity from pg_class where oid = 'public.proposta_modelos_salvos'::regclass;
--   select polname from pg_policy where polrelid = 'public.proposta_modelos_salvos'::regclass;
--   select grantee, privilege_type from information_schema.role_table_grants where table_name = 'proposta_modelos_salvos';
--   select indexname from pg_indexes where tablename = 'proposta_modelos_salvos';
