-- APLICADA em 03/12/2026 pelo revisor e conferida no banco. Não rodar de novo.
--
-- Entrevista: campo opcional "Comentários do recrutador" no FINAL do roteiro. É uma pergunta como as outras (cópia gravada em entrevista_respostas);
-- o código a mostra como caixa de texto grande no fim e a anexa ao final do relatório, sem passar pela IA. Migration aditiva e idempotente.
--   chave 'comentario_recrutador', texto "Comentários do recrutador (opcional)", tipo 'texto', ordem 999 (sempre a última), ativa, visível ao cliente.
--   Nada é obrigatório no roteiro: a entrevista finaliza com o campo vazio.
--   Entrevistas iniciadas ANTES da migration (em andamento ou finalizadas) não ganham o campo: guardam a cópia do roteiro da época.
--
-- Atenção ao "on conflict (chave) do update": se a diretoria editar essa pergunta pela tela e a migration rodar de novo, o texto, o tipo, a ordem, a
-- visibilidade e o "ativa" voltam ao que está aqui.
--
-- Segurança: nada muda na RLS (ligada, sem policy) nem nos privilégios (só o service_role), que já valem para a tabela existente.
--
-- ANTES DE APLICAR (somente leitura): nenhuma outra pergunta usa a chave nem a ordem 999 ou maior (0 linhas):
--   select chave, texto, ordem from public.entrevista_perguntas where chave = 'comentario_recrutador' or ordem >= 999;
--
-- CHECAGEM DEPOIS DE APLICAR (o revisor), somente leitura:
--   1) uma linha só, texto/ativa/visível, ordem 999:
--        select chave, texto, tipo_resposta, ordem, ativo, visivel_cliente from public.entrevista_perguntas where chave = 'comentario_recrutador';
--   2) ela é a última do roteiro ativo:
--        select chave, ordem from public.entrevista_perguntas where ativo order by ordem desc limit 3;
--   3) RLS e privilégios como antes (nenhuma policy):
--        select tablename, policyname from pg_policies where tablename = 'entrevista_perguntas';
--
-- COMO REVERTER (desativa a pergunta; NÃO apaga, e os comentários já gravados continuam nas entrevistas):
--   update public.entrevista_perguntas set ativo = false where chave = 'comentario_recrutador';

begin;

insert into public.entrevista_perguntas (chave, texto, tipo_resposta, ordem, ativo, visivel_cliente) values
  ('comentario_recrutador', 'Comentários do recrutador (opcional)', 'texto', 999, true, true)
on conflict (chave) do update
  set texto = excluded.texto,
      tipo_resposta = excluded.tipo_resposta,
      ordem = excluded.ordem,
      ativo = excluded.ativo,
      visivel_cliente = excluded.visivel_cliente;

commit;
