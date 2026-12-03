-- APLICADA em produção em 03/12/2026 pelo revisor, a pedido do Ölver. Não rodar de novo.
--
-- Entrevista: a pergunta de saúde deixa de ser combinada. Migration aditiva e idempotente (pode rodar duas vezes sem erro).
--   1. Cria 'saude':     "Possui algum problema de saúde?"      (sim_nao_texto, ordem 40, ativa, visível ao cliente).
--   2. Cria 'medicacao': "Faz uso de medicação controlada?"      (sim_nao_texto, ordem 45, ativa, visível ao cliente).
--   3. Desativa a antiga 'saude_medicacao' (ativo = false). NÃO apaga: as entrevistas já feitas guardam a cópia da pergunta e da resposta
--      (entrevista_respostas) e o relatório delas continua tratando a pergunta combinada como sempre.
--   Ordem das demais perguntas: nada muda ('bebe' 30, 'cirurgia_recente' 50 continua depois de 'medicacao' 45). A ordem 40 da antiga fica sem uso
--   enquanto ela estiver inativa. Perguntas novas só aparecem em entrevistas iniciadas depois da migration.
--   'bebe' continua interna (visivel_cliente = false) e não é tocada.
--
-- Atenção ao "on conflict (chave) do update": se a diretoria editar 'saude' ou 'medicacao' pela tela e a migration rodar de novo, o texto, o tipo, a ordem
-- e a visibilidade voltam ao que está aqui. Por isso, rodar só uma vez em produção e, na checagem, a 2ª vez só em ambiente de teste.
--
-- Segurança: nada muda na RLS (ligada, sem policy) nem nos privilégios (só o service_role), que já valem para a tabela existente.
--
-- ANTES DE APLICAR (somente leitura):
--   select id, chave, texto, tipo_resposta, ordem, visivel_cliente, ativo from public.entrevista_perguntas order by ordem;
--
-- CHECAGEM DEPOIS DE APLICAR (o revisor), somente leitura:
--   1) as duas novas, a antiga inativa e a ordem das vizinhas:
--        select chave, texto, tipo_resposta, ordem, visivel_cliente, ativo from public.entrevista_perguntas where chave in ('bebe','saude_medicacao','saude','medicacao','cirurgia_recente') order by ordem, chave;
--   2) cada chave aparece 1 vez (0 linhas):
--        select chave, count(*) from public.entrevista_perguntas where chave in ('saude','medicacao','saude_medicacao') group by chave having count(*) > 1;
--   3) entrevistas já feitas continuam com a pergunta antiga e a resposta (nada foi apagado):
--        select count(*) from public.entrevista_respostas where chave = 'saude_medicacao';
--   4) RLS e privilégios como antes (nenhuma policy):
--        select tablename, policyname from pg_policies where tablename = 'entrevista_perguntas';
--
-- COMO REVERTER (as respostas novas já gravadas em 'saude'/'medicacao' ficam nas entrevistas, com a cópia da pergunta):
--   begin;
--   update public.entrevista_perguntas set ativo = true where chave = 'saude_medicacao';
--   update public.entrevista_perguntas set ativo = false where chave in ('saude', 'medicacao');   -- desativar, não apagar
--   commit;

begin;

insert into public.entrevista_perguntas (chave, texto, tipo_resposta, ordem, ativo, visivel_cliente) values
  ('saude',     'Possui algum problema de saúde?',  'sim_nao_texto', 40, true, true),
  ('medicacao', 'Faz uso de medicação controlada?', 'sim_nao_texto', 45, true, true)
on conflict (chave) do update
  set texto = excluded.texto,
      tipo_resposta = excluded.tipo_resposta,
      ordem = excluded.ordem,
      ativo = excluded.ativo,
      visivel_cliente = excluded.visivel_cliente;

-- A antiga só é desativada, nunca apagada. Só mexe nessa linha.
update public.entrevista_perguntas
   set ativo = false
 where chave = 'saude_medicacao'
   and ativo is distinct from false;

commit;
