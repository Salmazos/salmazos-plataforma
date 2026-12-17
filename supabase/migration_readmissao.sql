-- Readmissão de funcionário desligado (nova admissão do mesmo candidato, sem tocar no vínculo antigo).
-- APLICAR ANTES do deploy: sem estas colunas o botão "Readmitir" falha (desfazendo o que criou); o resto do app não depende delas.

alter table public.admissoes
  add column if not exists readmissao_de_admissao_id uuid references public.admissoes(id) on delete set null,
  -- Quando a candidata marcou "conferi meus dados" no envio. Nulo numa readmissão = o link sempre reabre no passo 1.
  add column if not exists readmissao_conferido_em timestamptz;

-- Uma readmissão viva por admissão de origem (fecha a corrida do clique duplo).
create unique index if not exists admissoes_readmissao_unica
  on public.admissoes (readmissao_de_admissao_id)
  where readmissao_de_admissao_id is not null and status <> 'cancelada';

-- Selo "veio da admissão anterior". SEM foreign key de propósito: uma segunda FK de admissao_documentos para
-- admissoes deixaria ambíguo qualquer embed entre as duas tabelas no PostgREST (ver CLAUDE.md, vagas x candidatos_vagas).
alter table public.admissao_documentos
  add column if not exists copiado_de_admissao_id uuid;

-- Trocou o arquivo (candidata ou RH, por qualquer rota): o selo sai sozinho.
create or replace function public.admissao_documentos_limpar_copiado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.storage_path is distinct from old.storage_path
     and new.copiado_de_admissao_id is not distinct from old.copiado_de_admissao_id then
    new.copiado_de_admissao_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists admissao_documentos_limpar_copiado on public.admissao_documentos;
create trigger admissao_documentos_limpar_copiado
  before update on public.admissao_documentos
  for each row execute function public.admissao_documentos_limpar_copiado();
