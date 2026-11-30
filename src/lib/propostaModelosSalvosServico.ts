// Modelos salvos de MOT e TS no servidor: leitura da tabela, cópia limpa a partir de uma proposta e auditoria. Toda escrita é só da diretoria.
import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { exigirContextoPropostas, type ContextoPropostas } from "@/lib/propostasAcesso";
import { carregarProposta, podeVerProposta, type Resultado } from "@/lib/propostaServico";
import { ehModalidadeSalva, limparConteudoModelo, validadeDoModelo, type ModalidadeSalva, type ModeloSalvoResumo } from "@/lib/propostaModelosSalvos";

type Svc = ReturnType<typeof createServiceClient>;

export const TABELA_MODELOS_SALVOS = "proposta_modelos_salvos";
export const COLUNAS_RESUMO_MODELO = "id, modelo, nome, convencao, data_base, ativo, updated_at";
export const MSG_SO_DIRETORIA_MODELOS = "Só a diretoria cria e altera os modelos de proposta.";
export const MSG_MODELO_NAO_ENCONTRADO = "Modelo não encontrado.";

export interface LinhaModeloSalvo {
  id: string;
  modelo: ModalidadeSalva;
  nome: string;
  convencao: string | null;
  data_base: string | null;
  ativo: boolean;
  updated_at: string;
  conteudo?: unknown;
}

export const resumoDoModelo = (l: LinhaModeloSalvo): ModeloSalvoResumo => ({
  id: l.id, modelo: l.modelo, nome: l.nome, convencao: l.convencao ?? null, data_base: l.data_base ?? null, atualizado_em: l.updated_at,
});

export async function contextoModelos(): Promise<{ ctx: ContextoPropostas; erro: null } | { ctx: null; erro: NextResponse }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return exigirContextoPropostas(user);
}

// Conteúdo limpo copiado de uma proposta que quem pede pode ver. A proposta de origem não é alterada.
export async function conteudoDaPropostaParaModelo(
  svc: Svc, ctx: ContextoPropostas, propostaId: string
): Promise<Resultado<{ modelo: ModalidadeSalva; numero: string; conteudo: Record<string, unknown> }>> {
  const p = await carregarProposta(svc, propostaId);
  if (!p || !podeVerProposta(ctx, p)) return { ok: false, status: 404, error: "Proposta não encontrada." };
  if (!ehModalidadeSalva(p.modelo)) return { ok: false, status: 400, error: "Só propostas de Mão de Obra Temporária e de Terceirização viram modelo." };
  const limpo = limparConteudoModelo(p.modelo, p.conteudo);
  if (!limpo.ok) return { ok: false, status: 422, error: limpo.error };
  return { ok: true, data: { modelo: p.modelo, numero: p.numero, conteudo: { ...limpo.conteudo, validade_dias: validadeDoModelo(p.modelo, p.validade_dias) } } };
}

// Nome repetido entre os ATIVOS da modalidade, sem distinguir maiúsculas (o índice único do banco fecha a corrida).
export async function nomeDeModeloEmUso(svc: Svc, modelo: ModalidadeSalva, nome: string, ignorarId?: string): Promise<Resultado<boolean>> {
  const { data, error } = await svc.from(TABELA_MODELOS_SALVOS).select("id, nome").eq("modelo", modelo).eq("ativo", true);
  if (error) {
    console.error("[propostas] Nomes de modelos não conferidos:", error.message);
    return { ok: false, status: 500, error: "Não foi possível conferir os modelos existentes. Nada foi alterado." };
  }
  const alvo = nome.trim().toLowerCase();
  return { ok: true, data: (data ?? []).some((m) => m.id !== ignorarId && String(m.nome).trim().toLowerCase() === alvo) };
}
