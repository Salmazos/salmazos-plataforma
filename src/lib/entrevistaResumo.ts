import { createServiceClient } from "@/lib/supabase/server";
import { carregarExperiencias } from "@/lib/entrevistaDados";
import { experienciasVisiveisComId, filtrarVisiveisAoCliente, type RespostaEntrevista } from "@/lib/entrevistaEstruturada";
import { montarBlocos, montarRelatorio, temConteudoParaRelatorio } from "@/lib/entrevistaRelatorio";
import { narrarBlocos } from "@/lib/entrevistaRelatorioIa";

type ServiceClient = ReturnType<typeof createServiceClient>;

export interface ResultadoResumo {
  ok: boolean;
  resumo: string | null;
}

// Monta o RELATÓRIO da entrevista (padrão Salmazos) e grava em resumo_ia (a coluna e o fluxo "gerar resumo" são os mesmos de antes; o botão
// agora se chama "Gerar relatório"). O sistema calcula os fatos de cada parágrafo; a IA narra cada um deles, e o que ela errar (ou a IA fora do ar)
// volta ao texto fixo do parágrafo, sem impedir nada. Nunca deixa um relatório velho para trás: limpa antes de montar o novo.
// Só dados já filtrados pela visibilidade chegam ao relatório e à IA (nome do candidato incluído: o texto de ciência avisa); o log nunca leva conteúdo.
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

    // Nome do candidato e cargo da vaga: o cargo é só o título (a IA não o recebe); o nome vai nos fatos da abertura.
    const { data: ent } = await svc.from("entrevistas_candidato").select("candidato_id, candidato_vaga_id").eq("id", entrevistaId).maybeSingle();
    const { candidato_id, candidato_vaga_id } = (ent ?? {}) as { candidato_id?: string; candidato_vaga_id?: string };
    const { data: cand } = candidato_id ? await svc.from("candidatos").select("nome_completo").eq("id", candidato_id).maybeSingle() : { data: null };
    // ⚠️ FK explícita (ver CLAUDE.md, "Ambiguidade de FK").
    const { data: cv } = candidato_vaga_id
      ? await svc.from("candidatos_vagas").select("vagas!candidatos_vagas_vaga_id_fkey(titulo)").eq("id", candidato_vaga_id).maybeSingle()
      : { data: null };
    const cargoVaga = (cv as unknown as { vagas: { titulo: string | null } | null } | null)?.vagas?.titulo ?? null;

    const base = {
      nome: (cand as { nome_completo: string | null } | null)?.nome_completo ?? null,
      cargoVaga,
      respostas: visiveis,
      experiencias,
    };
    const narrados = await narrarBlocos(montarBlocos(base).blocos);
    const texto = montarRelatorio({ ...base, narrados });
    await svc.from("entrevistas_candidato").update({ resumo_ia: texto, resumo_gerado_em: new Date().toISOString() }).eq("id", entrevistaId);
    return { ok: true, resumo: texto };
  } catch {
    console.error("[entrevistaResumo] falha ao montar o relatório");
    return { ok: false, resumo: null };
  }
}
