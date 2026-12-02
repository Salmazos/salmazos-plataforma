-- APLICADA em 02/12/2026 pelo revisor, com OK do Ölver.
--
-- Relatório da entrevista no padrão Salmazos (substitui o resumo livre da IA). Migration aditiva e idempotente (pode rodar duas vezes):
--   1. entrevista_experiencias ganha o PERÍODO de cada experiência: inicio e fim (date). Quando o analista só sabe mês/ano ("03/2022"), grava-se o
--      dia 1 e marca-se inicio_so_mes / fim_so_mes = true (a tela e o relatório mostram só mm/aaaa). fim vazio = "até o momento". Período é opcional.
--   2. entrevista_perguntas: mexe SOMENTE em 3 perguntas; nenhuma outra é tocada.
--        a) "Qual foi seu último registro em carteira?" (criada à mão, com tipo errado): casa pelo TEXTO EXATO e passa a ter chave 'ultimo_registro',
--           tipo 'texto' (livre) e visível ao cliente. Se não existir, é criada (ordem 125, logo depois de 'trabalho_sem_registro').
--        b) 'reside': "Onde mora (bairro e cidade)?", texto, visível ao cliente, ordem 85 (logo depois de 'mora_com', ordem 80).
--        c) 'cursos': "Cursos e conhecimentos", texto, visível ao cliente, ordem 115 (logo depois de 'escolaridade', ordem 110). Não existe
--           "obrigatória" no roteiro: toda pergunta pode ficar sem resposta.
--      'bebe' continua interna (visivel_cliente = false). Entrevistas já feitas NÃO mudam: guardam cópia da pergunta (entrevista_respostas).
--      Perguntas novas só aparecem em entrevistas iniciadas depois da migration.
--
-- Segurança: nada muda na RLS (ligada, sem policy) nem nos privilégios (só o service_role), que já valem para as tabelas existentes.
--
-- ANTES DE APLICAR (somente leitura):
--   1) colunas atuais e a pergunta criada à mão (confira o texto exato e a ordem que ela tem hoje):
--        select column_name, data_type from information_schema.columns where table_schema = 'public' and table_name = 'entrevista_experiencias' order by ordinal_position;
--        select id, chave, texto, tipo_resposta, ordem, visivel_cliente, ativo from public.entrevista_perguntas order by ordem;
--
-- CHECAGEM DEPOIS DE APLICAR (o revisor), somente leitura — rode também a migration uma 2ª vez e confira que o resultado é o mesmo:
--   1) colunas novas:
--        select column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'public' and table_name = 'entrevista_experiencias' and column_name in ('inicio','inicio_so_mes','fim','fim_so_mes');
--   2) as 3 perguntas, sem duplicar (cada chave aparece 1 vez) e 'bebe' ainda interna:
--        select chave, texto, tipo_resposta, ordem, visivel_cliente from public.entrevista_perguntas where chave in ('ultimo_registro','reside','cursos','bebe') order by ordem;
--        select chave, count(*) from public.entrevista_perguntas where chave in ('ultimo_registro','reside','cursos') group by chave having count(*) > 1;  -- 0 linhas
--   3) RLS e privilégios continuam como antes (nenhuma policy, nada para anon/authenticated):
--        select tablename, policyname from pg_policies where tablename in ('entrevista_experiencias','entrevista_perguntas');
--
-- COMO REVERTER (as colunas guardam datas já digitadas; as 2 perguntas novas só valem para entrevistas feitas depois):
--   begin;
--   alter table public.entrevista_experiencias drop column if exists inicio, drop column if exists inicio_so_mes, drop column if exists fim, drop column if exists fim_so_mes;
--   delete from public.entrevista_perguntas where chave in ('reside', 'cursos');   -- entrevista_respostas.pergunta_id vira NULL; as respostas ficam
--   -- 'ultimo_registro' foi só ajustada (ou criada): para voltar ao estado antigo, ajuste à mão o tipo_resposta para 'sim_nao_texto'.
--   commit;

begin;

alter table public.entrevista_experiencias add column if not exists inicio date;
alter table public.entrevista_experiencias add column if not exists inicio_so_mes boolean not null default false;
alter table public.entrevista_experiencias add column if not exists fim date;
alter table public.entrevista_experiencias add column if not exists fim_so_mes boolean not null default false;

-- a) A pergunta criada à mão: casa pelo texto exato (só se ainda não tem chave e a chave 'ultimo_registro' ainda não foi usada).
update public.entrevista_perguntas
   set chave = 'ultimo_registro', tipo_resposta = 'texto', visivel_cliente = true
 where texto = 'Qual foi seu último registro em carteira?'
   and chave is null
   and not exists (select 1 from public.entrevista_perguntas where chave = 'ultimo_registro');

-- Se a pergunta já estava com a chave certa (2ª execução), só garante tipo e visibilidade. Só mexe nessa linha.
update public.entrevista_perguntas
   set tipo_resposta = 'texto', visivel_cliente = true
 where chave = 'ultimo_registro'
   and (tipo_resposta <> 'texto' or visivel_cliente is distinct from true);

-- Não existe por chave nem pelo texto: cria (logo depois de 'trabalho_sem_registro', ordem 120).
insert into public.entrevista_perguntas (chave, texto, tipo_resposta, ordem, visivel_cliente)
select 'ultimo_registro', 'Qual foi seu último registro em carteira?', 'texto', 125, true
 where not exists (select 1 from public.entrevista_perguntas where chave = 'ultimo_registro')
   and not exists (select 1 from public.entrevista_perguntas where texto = 'Qual foi seu último registro em carteira?');

-- b) e c) Perguntas novas (chave única: rodar de novo não duplica).
insert into public.entrevista_perguntas (chave, texto, tipo_resposta, ordem, visivel_cliente) values
  ('reside', 'Onde mora (bairro e cidade)?', 'texto', 85,  true),
  ('cursos', 'Cursos e conhecimentos',        'texto', 115, true)
on conflict (chave) do nothing;

commit;
