-- APLICADA em 02/12/2026 pelo revisor, com OK do Ölver.
--
-- Período das experiências da entrevista: passa a aceitar SÓ O ANO ("1998"), além de dd/mm/aaaa e mm/aaaa. Migration aditiva e idempotente (pode rodar duas vezes).
--   entrevista_experiencias ganha inicio_so_ano e fim_so_ano (boolean not null default false). O ano é guardado como 1º de janeiro daquele ano
--   (ex.: 1998-01-01) com a marca *_so_ano = true; a tela e o relatório mostram só "1998". As linhas que já existem ficam como estão (marcas false).
--   Regra de consistência: *_so_mes e *_so_ano nunca são true ao mesmo tempo, para início e para fim. Vale no banco (CHECK abaixo) e também no
--   servidor, que sempre grava as duas marcas juntas. O limite do ano (1950 até o ano atual) e a regra "fim não vem antes do início" ficam no servidor.
--
-- Segurança: nada muda na RLS (ligada, sem policy) nem nos privilégios (só o service_role), que já valem para a tabela.
--
-- ANTES DE APLICAR (somente leitura):
--   1) colunas atuais e constraints da tabela:
--        select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'entrevista_experiencias' order by ordinal_position;
--        select conname from pg_constraint where conrelid = 'public.entrevista_experiencias'::regclass and contype = 'c';
--
-- CHECAGEM DEPOIS DE APLICAR (o revisor), somente leitura — rode também a migration uma 2ª vez e confira que o resultado é o mesmo:
--   1) colunas novas:
--        select column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name = 'entrevista_experiencias' and column_name in ('inicio_so_ano','fim_so_ano');
--   2) as 2 constraints, 1 vez cada:
--        select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.entrevista_experiencias'::regclass and conname in ('entrevista_experiencias_inicio_precisao_chk','entrevista_experiencias_fim_precisao_chk');
--   3) nenhuma linha viola a regra (0 linhas):
--        select id from public.entrevista_experiencias where (inicio_so_mes and inicio_so_ano) or (fim_so_mes and fim_so_ano);
--   4) RLS e privilégios continuam como antes (nenhuma policy, nada para anon/authenticated):
--        select tablename, policyname from pg_policies where tablename = 'entrevista_experiencias';
--
-- COMO REVERTER (se já houver datas só com ano, o dia/mês delas fica como 1º de janeiro; avise antes de reverter):
--   begin;
--   alter table public.entrevista_experiencias drop constraint if exists entrevista_experiencias_inicio_precisao_chk;
--   alter table public.entrevista_experiencias drop constraint if exists entrevista_experiencias_fim_precisao_chk;
--   alter table public.entrevista_experiencias drop column if exists inicio_so_ano, drop column if exists fim_so_ano;
--   commit;

begin;

alter table public.entrevista_experiencias add column if not exists inicio_so_ano boolean not null default false;
alter table public.entrevista_experiencias add column if not exists fim_so_ano boolean not null default false;

-- CHECK idempotente: só é criado se ainda não existir pelo nome.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'entrevista_experiencias_inicio_precisao_chk'
       and conrelid = 'public.entrevista_experiencias'::regclass
  ) then
    alter table public.entrevista_experiencias
      add constraint entrevista_experiencias_inicio_precisao_chk check (not (inicio_so_mes and inicio_so_ano));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'entrevista_experiencias_fim_precisao_chk'
       and conrelid = 'public.entrevista_experiencias'::regclass
  ) then
    alter table public.entrevista_experiencias
      add constraint entrevista_experiencias_fim_precisao_chk check (not (fim_so_mes and fim_so_ano));
  end if;
end
$$;

commit;
