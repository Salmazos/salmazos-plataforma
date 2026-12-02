import { createServiceClient } from "@/lib/supabase/server";
import { carregarExperiencias } from "@/lib/entrevistaDados";
import { experienciasVisiveisComId, filtrarVisiveisAoCliente, type RespostaEntrevista } from "@/lib/entrevistaEstruturada";
import { itensParaMelhoria, montarRelatorio, temConteudoParaRelatorio } from "@/lib/entrevistaRelatorio";
import { melhorarTextos } from "@/lib/entrevistaRelatorioIa";

type ServiceClient = ReturnType<typeof createServiceClient>;

export interface ResultadoResumo {
  ok: boolean;
  resumo: string | null;
}

// Monta o RELATÓRIO da entrevista (padrão Salmazos) e grava em resumo_ia (a coluna e o fluxo "gerar resumo" são os mesmos de antes; o botão
// agora se chama "Gerar relatório"). O sistema monta o texto com os dados como digitados; a IA só reescreve atividades, e a falha dela não
// impede nada (sai com os textos originais). Nunca deixa um relatório velho para trás: limpa antes de montar o novo.
// Só dados já filtrados pela visibilidade chegam ao relatório e à IA; o log nunca leva conteúdo de resposta.
export async function regenerarResumoEntrevista(entrevistaId: string, svc: ServiceClient = createServiceClient()): Promise<ResultadoResumo> {
  const { data: respostas } = await svc
    .from("entrevista_respostas")
    .select("id, entrevista_id, pergunta_id, ordem, chave, pergunta_texto, tipo_resposta, visivel_cliente, resposta_sim_nao, resposta_texto")
    .eq("entrevista_id", entrevistaId);
  const visiveis = filtrarVisiveisAoCliente((respostas ?? []) as RespostaEntrevista[]);

  await svc.from("entrevistas_candidato").update({ resumo_ia: null, resumo_gerado_em: null }).eq("id", entrevistaId);

  try {
    const experiencias = experienciasVisiveisComId(await carregarExperiencias(svc, entrevistaId));
    if (!temConteudoParaRelatorio(visiveis, experiencias)) return { ok: true, resumo: null };

    // Nome do candidato e cargo da vaga entram só no texto montado pelo sistema; a IA nunca os recebe.
    const { data: ent } = await svc.from("entrevistas_candidato").select("candidato_id, candidato_vaga_id").eq("id", entrevistaId).maybeSingle();
    const { candidato_id, candidato_vaga_id } = (ent ?? {}) as { candidato_id?: string; candidato_vaga_id?: string };
    const { data: cand } = candidato_id ? await svc.from("candidatos").select("nome_completo").eq("id", candidato_id).maybeSingle() : { data: null };
    // ⚠️ FK explícita (ver CLAUDE.md, "Ambiguidade de FK").
    const { data: cv } = candidato_vaga_id
      ? await svc.from("candidatos_vagas").select("vagas!candidatos_vagas_vaga_id_fkey(titulo)").eq("id", candidato_vaga_id).maybeSingle()
      : { data: null };
    const cargoVaga = (cv as unknown as { vagas: { titulo: string | null } | null } | null)?.vagas?.titulo ?? null;

    const melhorados = await melhorarTextos(itensParaMelhoria(visiveis, experiencias));
    const texto = montarRelatorio({
      nome: (cand as { nome_completo: string | null } | null)?.nome_completo ?? null,
      cargoVaga,
      respostas: visiveis,
      experiencias,
      melhorados,
    });
    await svc.from("entrevistas_candidato").update({ resumo_ia: texto, resumo_gerado_em: new Date().toISOString() }).eq("id", entrevistaId);
    return { ok: true, resumo: texto };
  } catch {
    console.error("[entrevistaResumo] falha ao montar o relatório");
    return { ok: false, resumo: null };
  }
}
