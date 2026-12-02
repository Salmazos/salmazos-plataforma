-- APLICADA em 02/12/2026 pelo revisor.
--
-- Fecha o acesso DIRETO (anon e authenticated, pela chave pública/sessão do navegador) a 5 tabelas financeiras. Fica só o service_role,
-- que ignora RLS e é o único que o app usa nelas (conferido no código em 02/12/2026: todas as leituras e escritas estão em rotas de
-- API, server components e libs com createServiceClient(); nenhum componente "use client" nem Realtime toca estas tabelas; nenhuma
-- função, view ou trigger do diretório supabase/ as lê). NENHUM dado muda.
--
-- Tabelas: contas_receber_hortolandia, contas_pagar_hortolandia, faturamento_hortolandia_impostos_mensais,
--          faturamento_rs_ajustes_manuais, faturamento_rs_impostos_mensais.
--
-- O que faz, por tabela, numa transação só:
--   1. DROP POLICY IF EXISTS "analistas_all" (e "analistas_select", que só existe em contas_receber/pagar_hortolandia).
--      A policy "Service role total <tabela>" NÃO é removida.
--   2. ENABLE ROW LEVEL SECURITY (já estava ligada; mantida) e REVOKE ALL FROM public, anon, authenticated.
--   3. GRANT SELECT, INSERT, UPDATE, DELETE TO service_role (idempotente).
-- Idempotente: pode rodar de novo sem efeito.
--
-- ANTES DE APLICAR, o revisor deve ver o estado atual (somente leitura) e conferir que não há objeto fora do repositório que dependa
-- do acesso direto (view, função SECURITY INVOKER, trigger, BI/psql com usuário logado):
--   select tablename, policyname, roles, cmd from pg_policies where tablename in ('contas_receber_hortolandia','contas_pagar_hortolandia','faturamento_hortolandia_impostos_mensais','faturamento_rs_ajustes_manuais','faturamento_rs_impostos_mensais') order by 1, 2;
--   select p.proname, p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosrc ~ '(contas_receber_hortolandia|contas_pagar_hortolandia|faturamento_hortolandia_impostos_mensais|faturamento_rs_ajustes_manuais|faturamento_rs_impostos_mensais)';
--   select schemaname, viewname from pg_views where definition ~ '(contas_receber_hortolandia|contas_pagar_hortolandia|faturamento_hortolandia_impostos_mensais|faturamento_rs_ajustes_manuais|faturamento_rs_impostos_mensais)' and schemaname not in ('pg_catalog', 'information_schema');
--
-- CHECAGEM DEPOIS DE APLICAR (o revisor), somente leitura:
--   1) pg_policies: nenhuma policy "analistas_all" nem "analistas_select" nas 5 tabelas; a "Service role total ..." continua em cada uma.
--        select tablename, policyname, roles, cmd from pg_policies where tablename in ('contas_receber_hortolandia','contas_pagar_hortolandia','faturamento_hortolandia_impostos_mensais','faturamento_rs_ajustes_manuais','faturamento_rs_impostos_mensais') order by 1, 2;
--   2) role_table_grants: nenhum privilégio para anon/authenticated (0 linhas); service_role com SELECT, INSERT, UPDATE, DELETE (4 por tabela).
--        select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name in ('contas_receber_hortolandia','contas_pagar_hortolandia','faturamento_hortolandia_impostos_mensais','faturamento_rs_ajustes_manuais','faturamento_rs_impostos_mensais') and grantee in ('anon', 'authenticated', 'public') order by 1, 2, 3;
--        select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name in ('contas_receber_hortolandia','contas_pagar_hortolandia','faturamento_hortolandia_impostos_mensais','faturamento_rs_ajustes_manuais','faturamento_rs_impostos_mensais') and grantee = 'service_role' order by 1, 3;
--   3) relrowsecurity = true nas 5.
--        select relname, relrowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and relname in ('contas_receber_hortolandia','contas_pagar_hortolandia','faturamento_hortolandia_impostos_mensais','faturamento_rs_ajustes_manuais','faturamento_rs_impostos_mensais') order by 1;
--   4) No app (produção): abrir Faturamento Unidades (uma unidade e a Serviços Especializados), Faturamento R&S e Cobranças R&S; lançamentos, imposto do mês e histórico devem carregar como antes.
--
-- COMO DESFAZER (rollback), se algo no app parar de carregar. Só recria o que existia antes; nenhum dado é tocado:
--   begin;
--   -- contas_receber_hortolandia e contas_pagar_hortolandia (têm as duas policies):
--   create policy "analistas_all" on public.contas_receber_hortolandia for all to authenticated using ((select is_analista())) with check ((select is_analista()));
--   create policy "analistas_select" on public.contas_receber_hortolandia for select to authenticated using ((select is_analista()));
--   create policy "analistas_all" on public.contas_pagar_hortolandia for all to authenticated using ((select is_analista())) with check ((select is_analista()));
--   create policy "analistas_select" on public.contas_pagar_hortolandia for select to authenticated using ((select is_analista()));
--   -- as outras 3 (só analistas_all):
--   create policy "analistas_all" on public.faturamento_hortolandia_impostos_mensais for all to authenticated using ((select is_analista())) with check ((select is_analista()));
--   create policy "analistas_all" on public.faturamento_rs_ajustes_manuais for all to authenticated using ((select is_analista())) with check ((select is_analista()));
--   create policy "analistas_all" on public.faturamento_rs_impostos_mensais for all to authenticated using ((select is_analista())) with check ((select is_analista()));
--   -- devolve os privilégios de antes:
--   grant all on table public.contas_receber_hortolandia, public.contas_pagar_hortolandia, public.faturamento_hortolandia_impostos_mensais,
--     public.faturamento_rs_ajustes_manuais, public.faturamento_rs_impostos_mensais to anon, authenticated;
--   commit;

begin;

-- ── contas_receber_hortolandia ──
drop policy if exists "analistas_all" on public.contas_receber_hortolandia;
drop policy if exists "analistas_select" on public.contas_receber_hortolandia;
alter table public.contas_receber_hortolandia enable row level security;
revoke all on table public.contas_receber_hortolandia from public, anon, authenticated;
grant select, insert, update, delete on table public.contas_receber_hortolandia to service_role;

-- ── contas_pagar_hortolandia ──
drop policy if exists "analistas_all" on public.contas_pagar_hortolandia;
drop policy if exists "analistas_select" on public.contas_pagar_hortolandia;
alter table public.contas_pagar_hortolandia enable row level security;
revoke all on table public.contas_pagar_hortolandia from public, anon, authenticated;
grant select, insert, update, delete on table public.contas_pagar_hortolandia to service_role;

-- ── faturamento_hortolandia_impostos_mensais ──
drop policy if exists "analistas_all" on public.faturamento_hortolandia_impostos_mensais;
alter table public.faturamento_hortolandia_impostos_mensais enable row level security;
revoke all on table public.faturamento_hortolandia_impostos_mensais from public, anon, authenticated;
grant select, insert, update, delete on table public.faturamento_hortolandia_impostos_mensais to service_role;

-- ── faturamento_rs_ajustes_manuais ──
drop policy if exists "analistas_all" on public.faturamento_rs_ajustes_manuais;
alter table public.faturamento_rs_ajustes_manuais enable row level security;
revoke all on table public.faturamento_rs_ajustes_manuais from public, anon, authenticated;
grant select, insert, update, delete on table public.faturamento_rs_ajustes_manuais to service_role;

-- ── faturamento_rs_impostos_mensais ──
drop policy if exists "analistas_all" on public.faturamento_rs_impostos_mensais;
alter table public.faturamento_rs_impostos_mensais enable row level security;
revoke all on table public.faturamento_rs_impostos_mensais from public, anon, authenticated;
grant select, insert, update, delete on table public.faturamento_rs_impostos_mensais to service_role;

commit;
