-- Serviços Especializados: controle por SERVIÇO/ORÇAMENTO (lucro por serviço).
-- NÃO APLICADA. Quem aplica é o revisor, depois do "pode aplicar" do Ölver.
--
-- Estado real conferido por SELECT em 01/12/2026 (antes de escrever): servicos_esp_contas_receber com 0 linhas,
-- servicos_esp_contas_pagar com 6 linhas, servicos_esp_impostos_mensais com 2; nenhuma das duas tabelas de lançamento tem servico_id.
--
-- O que muda:
--   * servicos_esp_tipos     — lista de tipos de serviço, editada pelo Ölver na tela (nome único sem diferenciar maiúscula/minúscula).
--   * servicos_esp_servicos  — um registro por serviço/orçamento (nome, tipo, cliente, valor orçado, situação).
--   * servico_id (NULLABLE) em servicos_esp_contas_receber e servicos_esp_contas_pagar. Fica NULL de propósito: as 6 saídas de hoje
--     NÃO são preenchidas aqui (aparecem como "Sem serviço" até o Ölver ligar cada uma pela edição). A obrigatoriedade para
--     lançamento novo e para salvar a edição é da API/tela, não do banco.
--   * 2 tipos iniciais: "Elétrica" e "Roçagem".
--
-- Segurança igual à migration anterior: RLS ligada e NENHUMA policy; anon e authenticated sem privilégio algum; só o service_role
-- (que bypassa a RLS) lê e escreve, pela API.
--
-- Só aditiva e idempotente: nenhuma coluna ou linha existente é alterada (o ADD COLUMN só acrescenta a coluna nova, sem valor).
-- Tudo numa única transação.
--
-- COMO REVERTER (apaga tipos, serviços e o vínculo dos lançamentos; os lançamentos em si ficam):
--   begin;
--   alter table public.servicos_esp_contas_receber drop column if exists servico_id;
--   alter table public.servicos_esp_contas_pagar drop column if exists servico_id;
--   drop table if exists public.servicos_esp_servicos, public.servicos_esp_tipos;
--   commit;

begin;

create table if not exists public.servicos_esp_tipos (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null check (length(btrim(nome)) > 0),
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);

-- Nome único sem diferenciar maiúscula/minúscula (e sem espaço nas pontas).
create unique index if not exists servicos_esp_tipos_nome_unico on public.servicos_esp_tipos (lower(btrim(nome)));

create table if not exists public.servicos_esp_servicos (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null check (length(btrim(nome)) > 0),
  tipo_id        uuid not null references public.servicos_esp_tipos(id),
  cliente_id     uuid not null references public.clientes(id),
  valor_orcado   numeric not null check (valor_orcado > 0),
  observacoes    text,
  situacao       text not null default 'em_andamento' check (situacao in ('em_andamento', 'concluido', 'cancelado')),
  criado_por     uuid references auth.users(id),
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);

create index if not exists idx_servicos_esp_servicos_tipo on public.servicos_esp_servicos (tipo_id);
create index if not exists idx_servicos_esp_servicos_cliente on public.servicos_esp_servicos (cliente_id);
create index if not exists idx_servicos_esp_servicos_situacao on public.servicos_esp_servicos (situacao);

alter table public.servicos_esp_contas_receber
  add column if not exists servico_id uuid null references public.servicos_esp_servicos(id);
alter table public.servicos_esp_contas_pagar
  add column if not exists servico_id uuid null references public.servicos_esp_servicos(id);

create index if not exists idx_servicos_esp_contas_receber_servico on public.servicos_esp_contas_receber (servico_id);
create index if not exists idx_servicos_esp_contas_pagar_servico on public.servicos_esp_contas_pagar (servico_id);

insert into public.servicos_esp_tipos (nome)
values ('Elétrica'), ('Roçagem')
on conflict do nothing;

alter table public.servicos_esp_tipos enable row level security;
alter table public.servicos_esp_servicos enable row level security;

revoke all on public.servicos_esp_tipos, public.servicos_esp_servicos from public, anon, authenticated;
grant select, insert, update, delete on public.servicos_esp_tipos, public.servicos_esp_servicos to service_role;

commit;

-- Conferência depois de aplicar (esperado: relrowsecurity = true nas 2 tabelas novas; nenhuma policy; nenhum privilégio para
-- anon/authenticated; 2 tipos; servico_id nas 2 tabelas de lançamento; as 6 saídas existentes com servico_id nulo):
--   select relname, relrowsecurity from pg_class where relname in ('servicos_esp_tipos', 'servicos_esp_servicos') and relkind = 'r';
--   select tablename, policyname from pg_policies where tablename like 'servicos_esp_%';
--   select table_name, grantee, privilege_type from information_schema.role_table_grants
--    where table_name in ('servicos_esp_tipos', 'servicos_esp_servicos') and grantee in ('anon', 'authenticated');
--   select nome from public.servicos_esp_tipos order by nome;
--   select table_name from information_schema.columns where column_name = 'servico_id' and table_name like 'servicos_esp_%';
--   select count(*) filter (where servico_id is null) as sem_servico, count(*) as total from public.servicos_esp_contas_pagar;
