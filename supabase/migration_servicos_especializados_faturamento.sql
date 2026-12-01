-- Faturamento da empresa "Salmazos Serviços Especializados" (outro CNPJ), na mesma tela de Faturamento Unidades.
-- NÃO APLICADA. Quem aplica é o revisor, depois do "pode aplicar".
--
-- NÃO é uma unidade (decisão do Ölver): não há linha nova em "unidades" e nada dela vai para as tabelas "_hortolandia".
-- As 3 tabelas espelham a definição real em produção de contas_receber_hortolandia, contas_pagar_hortolandia e
-- faturamento_hortolandia_impostos_mensais (conferida por SELECT em 01/12/2026), SEM unidade_id e unidade_faturamento.
-- ultimo_lembrete_atraso_em já nasce aqui para os avisos de contas vencidas (Etapa 2).
--
-- Segurança: RLS ligada e NENHUMA policy; anon e authenticated sem privilégio algum. Só o service role (que bypassa a RLS)
-- lê e escreve, pela API, que exige acesso ao faturamento + acesso a todas as unidades. As policies analistas_all /
-- analistas_select das tabelas atuais NÃO são copiadas de propósito.
--
-- Só aditiva e idempotente: nenhuma tabela existente é alterada, nenhum dado é inserido. Tudo numa única transação.
--
-- COMO REVERTER (apaga os lançamentos desta empresa):
--   begin;
--   drop table if exists public.servicos_esp_contas_receber, public.servicos_esp_contas_pagar, public.servicos_esp_impostos_mensais;
--   commit;

begin;

create table if not exists public.servicos_esp_contas_receber (
  id                         uuid primary key default gen_random_uuid(),
  cliente_id                 uuid not null references public.clientes(id),
  numero_nf                  text,
  valor                      numeric not null,
  data_vencimento            date not null,
  data_pagamento             date,
  data_emissao_nf            date,
  -- "Atrasado" não é armazenado: é calculado de status='pendente' + vencimento no passado.
  status                     text not null default 'pendente' check (status in ('pendente', 'pago', 'cancelado')),
  observacoes                text,
  criado_por                 uuid references auth.users(id),
  criado_em                  timestamptz not null default now(),
  atualizado_em              timestamptz not null default now(),
  ultimo_lembrete_atraso_em  timestamptz,
  -- Exceção por lançamento ao imposto do mês; NULL segue o mês.
  imposto_percentual_manual  numeric(5, 2)
);

create index if not exists idx_servicos_esp_contas_receber_cliente on public.servicos_esp_contas_receber (cliente_id);
create index if not exists idx_servicos_esp_contas_receber_status on public.servicos_esp_contas_receber (status);
create index if not exists idx_servicos_esp_contas_receber_vencimento on public.servicos_esp_contas_receber (data_vencimento);

create table if not exists public.servicos_esp_contas_pagar (
  id              uuid primary key default gen_random_uuid(),
  data_pagamento  date not null,
  descricao       text not null,
  valor           numeric not null,
  responsavel     text not null,
  criado_por      uuid references auth.users(id),
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);

create index if not exists idx_servicos_esp_contas_pagar_pagamento on public.servicos_esp_contas_pagar (data_pagamento);

create table if not exists public.servicos_esp_impostos_mensais (
  id             uuid primary key default gen_random_uuid(),
  ano            integer not null,
  mes            integer not null check (mes >= 1 and mes <= 12),
  percentual     numeric not null,
  informado_por  uuid references auth.users(id),
  atualizado_em  timestamptz not null default now(),
  constraint servicos_esp_impostos_mensais_ano_mes_key unique (ano, mes)
);

alter table public.servicos_esp_contas_receber enable row level security;
alter table public.servicos_esp_contas_pagar enable row level security;
alter table public.servicos_esp_impostos_mensais enable row level security;

revoke all on public.servicos_esp_contas_receber, public.servicos_esp_contas_pagar, public.servicos_esp_impostos_mensais
  from public, anon, authenticated;
grant select, insert, update, delete
  on public.servicos_esp_contas_receber, public.servicos_esp_contas_pagar, public.servicos_esp_impostos_mensais
  to service_role;

commit;

-- Conferência depois de aplicar (esperado: relrowsecurity = true nas 3; nenhuma policy; nenhum privilégio para anon/authenticated):
--   select relname, relrowsecurity from pg_class where relname like 'servicos_esp_%' and relkind = 'r';
--   select tablename, policyname from pg_policies where tablename like 'servicos_esp_%';
--   select table_name, grantee, privilege_type from information_schema.role_table_grants
--    where table_name like 'servicos_esp_%' and grantee in ('anon', 'authenticated');
