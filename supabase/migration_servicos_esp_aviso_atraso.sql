-- Aviso de entrada vencida (sino + popup) da Serviços Especializados — Etapa 2 de 2.
-- NÃO APLICADA. Quem aplica é o revisor (o Ölver pelo Claude de revisão). Enquanto não for aplicada, nada quebra:
--   * o cron tenta gravar o sino, a gravação falha (coluna inexistente), o aviso NÃO é carimbado e tenta de novo na próxima execução;
--   * o popup devolve lista vazia (a tabela de vistos não existe).
--
-- O que faz (aditiva e idempotente; nenhuma tabela existente é alterada além de UMA coluna nova, nula, em notificacoes_analista):
--   1. notificacoes_analista.servicos_esp_conta_receber_id: vínculo do sino com a entrada (o clique abre a entrada certa).
--   2. servicos_esp_popup_vistos: "visto" PERMANENTE do popup, por pessoa e por entrada (mesmo desenho de
--      conta_receber_hortolandia_popup_vistos). RLS ligada e NENHUMA policy: só o service role (a API) lê e escreve, como as
--      demais tabelas da empresa (a API exige acesso ao faturamento + a todas as unidades).
--   3. Evento servicos_esp_entrada_atrasada (grupo vagas, canais sino e popup) e liga/desliga inicial dos dois canais.
--
-- Hortolândia e SBC não são tocadas (nenhuma linha de contas_receber_hortolandia, nenhum evento existente).
--
-- COMO REVERTER:
--   begin;
--   delete from public.aviso_destinatarios where evento = 'servicos_esp_entrada_atrasada';
--   delete from public.aviso_eventos_canais where evento = 'servicos_esp_entrada_atrasada';
--   delete from public.aviso_eventos where evento = 'servicos_esp_entrada_atrasada';
--   drop table if exists public.servicos_esp_popup_vistos;
--   alter table public.notificacoes_analista drop column if exists servicos_esp_conta_receber_id;
--   commit;

begin;

alter table public.notificacoes_analista
  add column if not exists servicos_esp_conta_receber_id uuid references public.servicos_esp_contas_receber(id) on delete cascade;

create table if not exists public.servicos_esp_popup_vistos (
  usuario_id  uuid not null references auth.users(id),
  conta_id    uuid not null references public.servicos_esp_contas_receber(id) on delete cascade,
  visto_em    timestamptz not null default now(),
  primary key (usuario_id, conta_id)
);

alter table public.servicos_esp_popup_vistos enable row level security;
revoke all on public.servicos_esp_popup_vistos from public, anon, authenticated;
grant select, insert, update, delete on public.servicos_esp_popup_vistos to service_role;

insert into public.aviso_eventos (evento, grupo, descricao, canais_suportados) values
  ('servicos_esp_entrada_atrasada', 'vagas',
   'Serviços Especializados: entrada vencida e pendente. Avisa só quem acessa a empresa (e a lista, se tiver acesso); popup no login.',
   array['sino', 'popup'])
on conflict (evento) do nothing;

insert into public.aviso_eventos_canais (evento, canal, ativo) values
  ('servicos_esp_entrada_atrasada', 'sino', true),
  ('servicos_esp_entrada_atrasada', 'popup', true)
on conflict (evento, canal) do nothing;

commit;

-- Conferência depois de aplicar (somente leitura):
-- Esperado: 1 linha, grupo vagas, canais {sino,popup}
--   select evento, grupo, canais_suportados from public.aviso_eventos where evento = 'servicos_esp_entrada_atrasada';
-- Esperado: 2 linhas, ativo = true
--   select evento, canal, ativo from public.aviso_eventos_canais where evento = 'servicos_esp_entrada_atrasada' order by canal;
-- Esperado: relrowsecurity = true e nenhuma policy
--   select relname, relrowsecurity from pg_class where relname = 'servicos_esp_popup_vistos';
--   select policyname from pg_policies where tablename = 'servicos_esp_popup_vistos';
-- Esperado: nenhum privilégio para anon/authenticated
--   select grantee, privilege_type from information_schema.role_table_grants where table_name = 'servicos_esp_popup_vistos' and grantee in ('anon', 'authenticated');
-- Esperado: 1 coluna
--   select column_name from information_schema.columns where table_name = 'notificacoes_analista' and column_name = 'servicos_esp_conta_receber_id';
