-- APLICADA em produção (conferido em 04/12/2026: coluna, FK e índice existem). Usada pelo botão
-- "Lançar em Faturamento Unidades" na tela Rescisões.
--
-- contas_pagar_hortolandia não tem campo de observações (o botão equivalente da Cobrança R&S usa um marcador nas
-- observações do recebimento), então a saída lançada a partir de uma rescisão guarda o id dela. Serve SÓ para o
-- aviso "já lançada": não há sincronização, editar a rescisão depois não altera a saída. Apagar a rescisão
-- (cancelar rescisão programada) mantém a saída e apenas limpa o vínculo.
--
-- Aditiva e idempotente: coluna NULLABLE, sem backfill (saídas digitadas à mão continuam sem vínculo). Não há índice
-- único de propósito: a tela avisa e deixa "Abrir mesmo assim".
ALTER TABLE public.contas_pagar_hortolandia
  ADD COLUMN IF NOT EXISTS rescisao_id uuid REFERENCES public.rescisoes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_contas_pagar_hortolandia_rescisao
  ON public.contas_pagar_hortolandia (rescisao_id);

-- REVERTER (só depois de tirar o código que usa a coluna do ar; perde o vínculo das saídas já lançadas):
-- DROP INDEX IF EXISTS public.idx_contas_pagar_hortolandia_rescisao;
-- ALTER TABLE public.contas_pagar_hortolandia DROP COLUMN IF EXISTS rescisao_id;
