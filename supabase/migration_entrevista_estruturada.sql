-- NÃO APLICADA. Quem aplica é o revisor após o OK do Ölver.
--
-- Entrevista estruturada (Kanban → perfil do candidato → portal do cliente). Migration aditiva: 3 tabelas novas, nenhuma tabela existente
-- é alterada.
--   1. entrevista_perguntas: o roteiro, editável pela diretoria (incluir, tirar, reordenar, ativar/desativar, marcador "visível ao cliente").
--      12 perguntas iniciais. SÓ "Bebe?" (chave 'bebe') nasce com visivel_cliente = false (interna).
--   2. entrevistas_candidato: UMA entrevista por candidatura (candidatos_vagas). Guarda o texto EXATO da confirmação de ciência do candidato
--      (ciente_texto) e quando/quem confirmou, o resumo de IA e quem editou por último. No máximo UMA em andamento por candidatura.
--   3. entrevista_respostas: cópia (snapshot) de texto, tipo, ordem, chave e visivel_cliente da pergunta NO MOMENTO da entrevista + a resposta.
--      Editar, reordenar ou apagar uma pergunta do roteiro depois nunca muda uma entrevista já feita (pergunta_id vira NULL se a pergunta for apagada).
--
-- Segurança: RLS ligada e NENHUMA policy; sem privilégio para anon/authenticated. Só o service role (as rotas de API) lê e escreve, como nas
-- demais tabelas sensíveis. As respostas internas (visivel_cliente = false) NUNCA são consultadas pelo portal: o filtro é na consulta do servidor.
-- Sem Realtime. Nenhum dado existente é tocado. Idempotente.
--
-- ANTES DE APLICAR (somente leitura): confirmar que set_updated_at() existe (usada por outras tabelas do projeto):
--   select proname from pg_proc where proname = 'set_updated_at';
--
-- CHECAGEM DEPOIS DE APLICAR (o revisor), somente leitura:
--   1) 12 perguntas, só 'bebe' interna:
--        select ordem, chave, tipo_resposta, visivel_cliente, ativo from public.entrevista_perguntas order by ordem;
--   2) RLS ligada, nenhuma policy, nenhum privilégio para anon/authenticated:
--        select relname, relrowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and relname in ('entrevista_perguntas','entrevistas_candidato','entrevista_respostas');
--        select tablename, policyname from pg_policies where tablename in ('entrevista_perguntas','entrevistas_candidato','entrevista_respostas');
--        select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name in ('entrevista_perguntas','entrevistas_candidato','entrevista_respostas') and grantee in ('anon','authenticated','public');
--
-- COMO REVERTER (apaga as entrevistas já registradas):
--   begin;
--   drop table if exists public.entrevista_respostas;
--   drop table if exists public.entrevistas_candidato;
--   drop table if exists public.entrevista_perguntas;
--   commit;

begin;

create table if not exists public.entrevista_perguntas (
  id               uuid primary key default gen_random_uuid(),
  chave            text unique,
  texto            text not null check (length(btrim(texto)) > 0),
  tipo_resposta    text not null check (tipo_resposta in ('sim_nao', 'texto', 'sim_nao_texto')),
  ordem            integer not null default 0,
  ativo            boolean not null default true,
  visivel_cliente  boolean not null default true,
  atualizado_por   uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.entrevistas_candidato (
  id                   uuid primary key default gen_random_uuid(),
  candidato_id         uuid not null references public.candidatos(id) on delete cascade,
  candidato_vaga_id    uuid not null references public.candidatos_vagas(id) on delete cascade,
  status               text not null default 'em_andamento' check (status in ('em_andamento', 'finalizada')),
  ciente_candidato     boolean not null default false,
  ciente_texto         text,
  ciente_em            timestamptz,
  iniciada_por         uuid references auth.users(id) on delete set null,
  iniciada_por_nome    text,
  finalizada_em        timestamptz,
  resumo_ia            text,
  resumo_gerado_em     timestamptz,
  editada_por          uuid references auth.users(id) on delete set null,
  editada_por_nome     text,
  editada_em           timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  -- Só começa com a ciência do candidato registrada, com o texto exato que foi mostrado.
  check (ciente_candidato = true and ciente_texto is not null and ciente_em is not null)
);

create unique index if not exists entrevistas_candidato_uma_em_andamento
  on public.entrevistas_candidato (candidato_vaga_id) where status = 'em_andamento';
create index if not exists entrevistas_candidato_candidato_idx on public.entrevistas_candidato (candidato_id, finalizada_em desc);
create index if not exists entrevistas_candidato_cv_idx on public.entrevistas_candidato (candidato_vaga_id);

create table if not exists public.entrevista_respostas (
  id               uuid primary key default gen_random_uuid(),
  entrevista_id    uuid not null references public.entrevistas_candidato(id) on delete cascade,
  pergunta_id      uuid references public.entrevista_perguntas(id) on delete set null,
  ordem            integer not null,
  chave            text,
  pergunta_texto   text not null,
  tipo_resposta    text not null check (tipo_resposta in ('sim_nao', 'texto', 'sim_nao_texto')),
  visivel_cliente  boolean not null,
  resposta_sim_nao boolean,
  resposta_texto   text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists entrevista_respostas_entrevista_idx on public.entrevista_respostas (entrevista_id, ordem);

drop trigger if exists entrevista_perguntas_updated_at on public.entrevista_perguntas;
create trigger entrevista_perguntas_updated_at before update on public.entrevista_perguntas
  for each row execute function set_updated_at();
drop trigger if exists entrevistas_candidato_updated_at on public.entrevistas_candidato;
create trigger entrevistas_candidato_updated_at before update on public.entrevistas_candidato
  for each row execute function set_updated_at();
drop trigger if exists entrevista_respostas_updated_at on public.entrevista_respostas;
create trigger entrevista_respostas_updated_at before update on public.entrevista_respostas
  for each row execute function set_updated_at();

alter table public.entrevista_perguntas enable row level security;
alter table public.entrevistas_candidato enable row level security;
alter table public.entrevista_respostas enable row level security;
revoke all on table public.entrevista_perguntas, public.entrevistas_candidato, public.entrevista_respostas from public, anon, authenticated;
grant select, insert, update, delete on table public.entrevista_perguntas, public.entrevistas_candidato, public.entrevista_respostas to service_role;

-- Roteiro inicial (editável depois pela diretoria). A chave só serve para a regra "Fuma? Sim → fumante" e para este seed ser idempotente.
insert into public.entrevista_perguntas (chave, texto, tipo_resposta, ordem, visivel_cliente) values
  ('idade',                 'Idade',                                                                   'texto',          10,  true),
  ('fuma',                  'Fuma?',                                                                   'sim_nao',        20,  true),
  ('bebe',                  'Bebe?',                                                                   'sim_nao_texto',  30,  false),
  ('saude_medicacao',       'Possui algum problema de saúde? Faz uso de medicação controlada?',        'sim_nao_texto',  40,  true),
  ('cirurgia_recente',      'Fez alguma cirurgia recente?',                                            'sim_nao_texto',  50,  true),
  ('estado_civil',          'Estado civil',                                                            'texto',          60,  true),
  ('filhos',                'Possui filhos?',                                                          'sim_nao_texto',  70,  true),
  ('mora_com',              'Com quem você mora?',                                                     'texto',          80,  true),
  ('cnh',                   'Possui CNH?',                                                             'sim_nao_texto',  90,  true),
  ('veiculo_proprio',       'Veículo próprio?',                                                        'sim_nao',        100, true),
  ('escolaridade',          'Até que ano estudou (caso seja incompleto)?',                             'texto',          110, true),
  ('trabalho_sem_registro', 'Possui algum trabalho sem registro (diária, freelancer)?',                'sim_nao_texto',  120, true)
on conflict (chave) do nothing;

commit;
