-- PENDENTE: ainda não aplicada. Quem aplica é o revisor, a pedido do Ölver.
--
-- Entrevista: pergunta "Possui vícios?", SEPARADA de "Fuma?". Migration aditiva e idempotente (pode rodar duas vezes sem erro).
--   chave 'vicios', tipo 'sim_nao_texto' (detalhe opcional), ordem 25 (depois de 'fuma' = 20 e antes de 'bebe' = 30), ativa, visível ao cliente.
--   'bebe' continua interna (visivel_cliente = false) e não é tocada. 'fuma' também não muda no banco.
--   Entrevistas iniciadas ANTES da migration (em andamento ou finalizadas) não ganham a pergunta: guardam a cópia do roteiro da época.
--
-- Atenção ao "on conflict (chave) do update": se a diretoria editar essa pergunta pela tela e a migration rodar de novo, o texto, o tipo, a ordem, a
-- visibilidade e o "ativa" voltam ao que está aqui.
--
-- Segurança: nada muda na RLS (ligada, sem policy) nem nos privilégios (só o service_role), que já valem para a tabela existente.
--
-- ANTES DE APLICAR (somente leitura):
--   1) nenhuma pergunta usa a chave nem a ordem 25 (0 linhas):
--        select chave, texto, ordem from public.entrevista_perguntas where chave = 'vicios' or ordem = 25;
--   2) 'fuma' e 'bebe' continuam em 20 e 30 (se a diretoria reordenou o roteiro pela tela, os números mudaram: ajustar a ordem antes de aplicar):
--        select chave, ordem, visivel_cliente, ativo from public.entrevista_perguntas where chave in ('fuma','bebe') order by ordem;
--
-- CHECAGEM DEPOIS DE APLICAR (o revisor), somente leitura:
--   1) a ordem das vizinhas: fuma (20), vicios (25), bebe (30), com 'bebe' ainda interna:
--        select chave, texto, tipo_resposta, ordem, ativo, visivel_cliente from public.entrevista_perguntas where chave in ('fuma','vicios','bebe') order by ordem;
--   2) só a pergunta nova usa a ordem 25 (1 linha, 'vicios'):
--        select chave from public.entrevista_perguntas where ordem = 25;
--   3) RLS e privilégios como antes (nenhuma policy):
--        select tablename, policyname from pg_policies where tablename = 'entrevista_perguntas';
--
-- COMO REVERTER (desativa a pergunta; NÃO apaga, e as respostas já gravadas continuam nas entrevistas):
--   update public.entrevista_perguntas set ativo = false where chave = 'vicios';

begin;

insert into public.entrevista_perguntas (chave, texto, tipo_resposta, ordem, ativo, visivel_cliente) values
  ('vicios', 'Possui vícios?', 'sim_nao_texto', 25, true, true)
on conflict (chave) do update
  set texto = excluded.texto,
      tipo_resposta = excluded.tipo_resposta,
      ordem = excluded.ordem,
      ativo = excluded.ativo,
      visivel_cliente = excluded.visivel_cliente;

commit;
