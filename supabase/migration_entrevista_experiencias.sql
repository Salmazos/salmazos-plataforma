-- APLICADA em 02/12/2026 pelo revisor.
--
-- Entrevista estruturada: experiências profissionais. Migration aditiva: 1 tabela nova, nenhuma tabela existente é alterada.
--   entrevista_experiencias: UMA linha por experiência profissional contada pelo candidato NAQUELA entrevista (empresa, cargo, remuneração mensal,
--   atividades da função e motivo de saída). Pertence à entrevista (entrevista_id): apagar a entrevista apaga as experiências. O máximo de 15 por
--   entrevista e a regra "linha totalmente em branco é descartada ao finalizar" ficam no servidor, não aqui.
--   Cada campo guarda só o que o candidato disse, em texto livre, com limite de tamanho (os campos são opcionais no banco; quem exige empresa e
--   cargo para finalizar é o servidor).
--
-- Segurança: RLS ligada e NENHUMA policy; sem privilégio para anon/authenticated. Só o service role (as rotas de API) lê e escreve, como nas demais
-- tabelas da entrevista. Quais campos o cliente pode ver é decidido no servidor (um único mapa no código), nunca por consulta direta do portal.
-- Sem Realtime. Nenhum dado existente é tocado. Idempotente.
--
-- ANTES DE APLICAR (somente leitura):
--   1) set_updated_at() existe e a tabela das entrevistas também:
--        select proname from pg_proc where proname = 'set_updated_at';
--        select to_regclass('public.entrevistas_candidato');
--
-- CHECAGEM DEPOIS DE APLICAR (o revisor), somente leitura:
--   1) RLS ligada, nenhuma policy, nenhum privilégio para anon/authenticated/public:
--        select relname, relrowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and relname = 'entrevista_experiencias';
--        select tablename, policyname from pg_policies where tablename = 'entrevista_experiencias';
--        select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'entrevista_experiencias' and grantee in ('anon','authenticated','public');
--   2) Só o service_role tem privilégio:
--        select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'entrevista_experiencias' order by 1, 2;
--   3) Cascata, índice e trigger:
--        select conname, confdeltype from pg_constraint where conrelid = 'public.entrevista_experiencias'::regclass and contype = 'f';  -- 'c' = cascade
--        select indexname from pg_indexes where tablename = 'entrevista_experiencias';
--        select tgname from pg_trigger where tgrelid = 'public.entrevista_experiencias'::regclass and not tgisinternal;
--
-- COMO REVERTER (apaga as experiências já registradas; as demais tabelas da entrevista não são afetadas):
--   begin;
--   drop table if exists public.entrevista_experiencias;
--   commit;

begin;

create table if not exists public.entrevista_experiencias (
  id             uuid primary key default gen_random_uuid(),
  entrevista_id  uuid not null references public.entrevistas_candidato(id) on delete cascade,
  ordem          integer not null default 0,
  empresa        text check (empresa is null or length(empresa) <= 200),
  cargo          text check (cargo is null or length(cargo) <= 200),
  remuneracao    text check (remuneracao is null or length(remuneracao) <= 100),
  atividades     text check (atividades is null or length(atividades) <= 1000),
  motivo_saida   text check (motivo_saida is null or length(motivo_saida) <= 500),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists entrevista_experiencias_entrevista_idx on public.entrevista_experiencias (entrevista_id, ordem);

drop trigger if exists entrevista_experiencias_updated_at on public.entrevista_experiencias;
create trigger entrevista_experiencias_updated_at before update on public.entrevista_experiencias
  for each row execute function set_updated_at();

alter table public.entrevista_experiencias enable row level security;
revoke all on table public.entrevista_experiencias from public, anon, authenticated;
grant select, insert, update, delete on table public.entrevista_experiencias to service_role;

commit;
