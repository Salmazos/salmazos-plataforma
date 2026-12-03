import { NextRequest, NextResponse } from "next/server";
import { registrarAuditoria } from "@/lib/audit";
import { parseBody, entrevistaRespostasSchema } from "@/lib/schemas";
import {
  CAMPOS_EXPERIENCIA,
  experienciaIncompleta,
  mensagemExperienciasIncompletas,
  ordenarExperiencias,
  textoRespostaNormalizado,
  type RespostaEntrevista,
} from "@/lib/entrevistaEstruturada";
import { COLUNAS_RESPOSTA, carregarEntrevista, carregarExperiencias } from "@/lib/entrevistaDados";
import { fimAntesDoInicio, interpretarPeriodo, MENSAGEM_PERIODO_INVALIDO, type PeriodoData } from "@/lib/entrevistaPeriodo";
import { abrirEntrevista } from "@/lib/entrevistaAcesso";
import { regenerarResumoEntrevista } from "@/lib/entrevistaResumo";

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    return NextResponse.json({ data: await carregarEntrevista(aberta.svc, id) });
  } catch (err) {
    console.error("[GET /api/entrevistas/[id]]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}

// Salva respostas e experiências. Em andamento: autosave silencioso. Finalizada: a edição é permitida, fica na auditoria (quem, quando e QUAIS
// perguntas e a POSIÇÃO e os NOMES DOS CAMPOS das experiências, sem copiar o conteúdo — pode ser dado de saúde ou nome de empresa) e o resumo é
// refeito. Um resumo GERADO antigo nunca sobrevive a uma resposta alterada; o editado à mão é mantido (a tela avisa que as respostas mudaram). Experiência só é removida pela rota DELETE, nunca por omissão aqui.
export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    const { svc, user, entrevista, unidadeId, nome } = aberta;

    const parsed = parseBody(entrevistaRespostasSchema, await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const { data: atuais } = await svc.from("entrevista_respostas").select(COLUNAS_RESPOSTA).eq("entrevista_id", id);
    const porId = new Map(((atuais ?? []) as RespostaEntrevista[]).map((r) => [r.id, r]));
    if (!parsed.data.respostas.every((r) => porId.has(r.id))) {
      return NextResponse.json({ error: "Resposta não pertence a esta entrevista." }, { status: 400 });
    }

    // Experiências: valida TUDO antes de gravar qualquer coisa. Campo ausente = não mexe; texto vazio = limpa o campo.
    const experienciasAtuais = ordenarExperiencias(await carregarExperiencias(svc, id));
    const expPorId = new Map(experienciasAtuais.map((x, i) => [x.id, { atual: x, posicao: i + 1 }]));
    if (!parsed.data.experiencias.every((x) => expPorId.has(x.id))) {
      return NextResponse.json({ error: "Experiência não pertence a esta entrevista." }, { status: 400 });
    }
    const mudancasExp: { id: string; posicao: number; campos: string[]; valores: Record<string, string | boolean | null> }[] = [];
    for (const nova of parsed.data.experiencias) {
      const { atual, posicao } = expPorId.get(nova.id)!;
      const valores: Record<string, string | boolean | null> = {};
      for (const campo of CAMPOS_EXPERIENCIA) {
        if (nova[campo] === undefined) continue;
        const novo = textoRespostaNormalizado(nova[campo]);
        if (novo !== textoRespostaNormalizado(atual[campo])) valores[campo] = novo;
      }
      // Período (opcional): "dd/mm/aaaa", "mm/aaaa" ou só "aaaa"; só mês grava o dia 1 e marca *_so_mes; só ano grava 1º de janeiro e marca *_so_ano
      // (nunca as duas marcas juntas: sempre gravadas em par). Vazio limpa (fim vazio = "até o momento").
      let inicio: PeriodoData | null = atual.inicio ? { iso: atual.inicio.slice(0, 10), soMes: atual.inicio_so_mes === true && atual.inicio_so_ano !== true, soAno: atual.inicio_so_ano === true } : null;
      let fim: PeriodoData | null = atual.fim ? { iso: atual.fim.slice(0, 10), soMes: atual.fim_so_mes === true && atual.fim_so_ano !== true, soAno: atual.fim_so_ano === true } : null;
      for (const campo of ["inicio", "fim"] as const) {
        if (nova[campo] === undefined) continue;
        const lido = interpretarPeriodo(nova[campo]);
        if (!lido.ok) {
          return NextResponse.json({ error: `Experiência ${posicao}: ${campo === "inicio" ? "início" : "fim"} inválido. ${MENSAGEM_PERIODO_INVALIDO}` }, { status: 400 });
        }
        const vigente = campo === "inicio" ? inicio : fim;
        if (
          (lido.valor?.iso ?? null) === (vigente?.iso ?? null) &&
          (lido.valor?.soMes ?? false) === (vigente?.soMes ?? false) &&
          (lido.valor?.soAno ?? false) === (vigente?.soAno ?? false)
        ) continue;
        valores[campo] = lido.valor?.iso ?? null;
        valores[`${campo}_so_mes`] = lido.valor?.soMes ?? false;
        valores[`${campo}_so_ano`] = lido.valor?.soAno ?? false;
        if (campo === "inicio") inicio = lido.valor;
        else fim = lido.valor;
      }
      const campos = [...CAMPOS_EXPERIENCIA.filter((c) => c in valores), ...(["inicio", "fim"] as const).filter((c) => c in valores)];
      if (campos.length === 0) continue;
      if (inicio && fim && fimAntesDoInicio(inicio, fim)) {
        return NextResponse.json({ error: `Experiência ${posicao}: a data de fim é anterior à de início.` }, { status: 400 });
      }
      // Depois de finalizada, a experiência editada não pode ficar com resposta e sem empresa ou cargo (o cliente já a enxerga).
      if (entrevista.status === "finalizada" && experienciaIncompleta({ ...atual, ...(valores as Record<string, string | null>) })) {
        return NextResponse.json({ error: mensagemExperienciasIncompletas([posicao]) }, { status: 400 });
      }
      mudancasExp.push({ id: nova.id, posicao, campos, valores });
    }

    const alteradas: string[] = [];
    for (const nova of parsed.data.respostas) {
      const atual = porId.get(nova.id)!;
      // O tipo da pergunta (copiado na entrevista) decide quais campos valem: nunca sobra texto numa pergunta só de Sim/Não, nem o inverso.
      const simNao = atual.tipo_resposta === "texto" ? null : (nova.resposta_sim_nao ?? null);
      const texto = atual.tipo_resposta === "sim_nao" ? null : textoRespostaNormalizado(nova.resposta_texto);
      if (simNao === atual.resposta_sim_nao && texto === textoRespostaNormalizado(atual.resposta_texto)) continue;
      const { error } = await svc.from("entrevista_respostas").update({ resposta_sim_nao: simNao, resposta_texto: texto }).eq("id", nova.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      alteradas.push(atual.pergunta_texto);
    }

    for (const m of mudancasExp) {
      const { error } = await svc.from("entrevista_experiencias").update(m.valores).eq("id", m.id).eq("entrevista_id", id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }

    let resumoOk: boolean | null = null;
    if (entrevista.status === "finalizada" && (alteradas.length > 0 || mudancasExp.length > 0)) {
      await svc
        .from("entrevistas_candidato")
        .update({ editada_por: user.id, editada_por_nome: nome, editada_em: new Date().toISOString() })
        .eq("id", id);
      const editadoAMao = entrevista.resumo_editado_em != null;
      if (!editadoAMao) resumoOk = (await regenerarResumoEntrevista(id, svc)).ok;
      registrarAuditoria({
        usuario_id: user.id,
        usuario_nome: nome,
        acao: "entrevista_editada_apos_finalizar",
        entidade: "entrevista_estruturada",
        entidade_id: id,
        detalhes: { candidato_id: entrevista.candidato_id, perguntas_alteradas: alteradas, experiencias_alteradas: mudancasExp.map((m) => ({ posicao: m.posicao, campos: m.campos })), resumo_regerado: resumoOk, ...(editadoAMao ? { relatorio_editado_mantido: true } : {}) },
        unidade_id: unidadeId,
      });
    }

    return NextResponse.json({ data: await carregarEntrevista(svc, id), resumo_ok: resumoOk });
  } catch (err) {
    console.error("[PATCH /api/entrevistas/[id]]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
