import { createServiceClient } from "@/lib/supabase/server";

type ServiceClient = ReturnType<typeof createServiceClient>;

// O cliente vê SOMENTE o relatório (texto do resumo) e duas etiquetas. Do texto editado à mão sai só o boolean "revisado": nunca quem editou nem o original. Nenhuma pergunta, resposta ou experiência sai daqui: decisão do negócio.
export interface EntrevistaParaCliente {
  finalizada_em: string | null;
  resumo: string;
  fumante: boolean;
  revisado: boolean;
}

// ÚNICO caminho do portal até a entrevista. Alcance: SÓ a candidatura (candidatos_vagas) do cliente logado, e dela a entrevista FINALIZADA
// mais recente; entrevista de outra vaga do mesmo candidato nunca aparece.
// "Não bateu ou ambíguo = não mostra": sem candidatura, vaga de outro cliente, vaga SEM cliente cadastrado ou entrevista sem relatório, devolve null
// (a seção não aparece; respostas soltas nunca entram no lugar do relatório).
// A etiqueta "Fumante" precisa de UMA resposta ("fuma"), lida aqui só se for visível ao cliente e devolvida como boolean; a pergunta interna
// ("Bebe?") nunca é lida.
export async function carregarEntrevistaParaCliente(
  svc: ServiceClient,
  alvo: { candidatoVagaId: string | null | undefined; clienteId: string }
): Promise<EntrevistaParaCliente | null> {
  if (!alvo.candidatoVagaId || !alvo.clienteId) return null;

  // ⚠️ FK explícita (ver CLAUDE.md, "Ambiguidade de FK").
  const { data: cv } = await svc
    .from("candidatos_vagas")
    .select("id, vagas!candidatos_vagas_vaga_id_fkey(cliente_id)")
    .eq("id", alvo.candidatoVagaId)
    .maybeSingle();
  // PostgREST devolve o embed many-to-one como objeto, mas o tipo inferido é array.
  const clienteDaVaga = (cv as unknown as { vagas: { cliente_id: string | null } | null } | null)?.vagas?.cliente_id ?? null;
  if (!cv || clienteDaVaga !== alvo.clienteId) return null;

  const { data: entrevista } = await svc
    .from("entrevistas_candidato")
    .select("id, finalizada_em, resumo_ia, resumo_editado_em")
    .eq("candidato_vaga_id", alvo.candidatoVagaId)
    .eq("status", "finalizada")
    .order("finalizada_em", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!entrevista) return null;
  const resumo = ((entrevista as { resumo_ia: string | null }).resumo_ia ?? "").trim();
  if (!resumo) return null;

  const { data: fuma } = await svc
    .from("entrevista_respostas")
    .select("chave, visivel_cliente, resposta_sim_nao")
    .eq("entrevista_id", (entrevista as { id: string }).id)
    .eq("chave", "fuma")
    .eq("visivel_cliente", true);
  const fumante = ((fuma ?? []) as { visivel_cliente: boolean; resposta_sim_nao: boolean | null }[]).some((r) => r.visivel_cliente === true && r.resposta_sim_nao === true);

  return { finalizada_em: (entrevista as { finalizada_em: string | null }).finalizada_em, resumo, fumante, revisado: (entrevista as { resumo_editado_em?: string | null }).resumo_editado_em != null };
}
