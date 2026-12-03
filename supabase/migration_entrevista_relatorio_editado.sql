-- APLICADA em 03/12/2026 pelo revisor e conferida no banco. Não rodar de novo.
--
-- Entrevista: o analista passa a poder editar à mão o texto do relatório antes de ele ir ao cliente. O texto editado fica na MESMA coluna resumo_ia;
-- estas colunas só guardam o original e quem editou. Migration aditiva e idempotente (pode rodar duas vezes sem erro). Nenhum dado existente muda.
--   resumo_original_ia       cópia do texto gerado, gravada na 1ª edição manual (é o que "Restaurar original" devolve).
--   resumo_editado_em        quando foi a última edição manual; nulo = relatório sem edição.
--   resumo_editado_por       quem editou (auth.users; some o usuário, fica nulo).
--   resumo_editado_por_nome  nome de quem editou, como aparece na tela.
--
-- Segurança: nada muda na RLS (ligada, sem policy) nem nos privilégios (só o service_role), que já valem para a tabela existente.
--
-- ANTES DE APLICAR (somente leitura): as colunas ainda não existem (0 linhas):
--   select column_name from information_schema.columns where table_schema = 'public' and table_name = 'entrevistas_candidato' and column_name in ('resumo_original_ia','resumo_editado_em','resumo_editado_por','resumo_editado_por_nome');
--
-- CHECAGEM DEPOIS DE APLICAR (o revisor), somente leitura:
--   1) as 4 colunas, todas aceitando nulo e sem default:
--        select column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name = 'entrevistas_candidato' and column_name in ('resumo_original_ia','resumo_editado_em','resumo_editado_por','resumo_editado_por_nome') order by column_name;
--   2) a chave estrangeira para auth.users com "ON DELETE SET NULL":
--        select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.entrevistas_candidato'::regclass and contype = 'f' and pg_get_constraintdef(oid) like '%resumo_editado_por%';
--   3) nenhuma linha foi preenchida (0):
--        select count(*) from public.entrevistas_candidato where resumo_editado_em is not null or resumo_original_ia is not null;
--   4) RLS e privilégios como antes (nenhuma policy):
--        select tablename, policyname from pg_policies where tablename = 'entrevistas_candidato';
--
-- COMO REVERTER (primeiro volte o código anterior; apaga o original guardado e quem editou; o texto editado continua em resumo_ia):
--   alter table public.entrevistas_candidato
--     drop column if exists resumo_original_ia,
--     drop column if exists resumo_editado_em,
--     drop column if exists resumo_editado_por,
--     drop column if exists resumo_editado_por_nome;

begin;

alter table public.entrevistas_candidato add column if not exists resumo_original_ia text;
alter table public.entrevistas_candidato add column if not exists resumo_editado_em timestamptz;
alter table public.entrevistas_candidato add column if not exists resumo_editado_por uuid references auth.users(id) on delete set null;
alter table public.entrevistas_candidato add column if not exists resumo_editado_por_nome text;

commit;
