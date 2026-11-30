import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { parseBody, propostaModeloSalvoCreateSchema } from "@/lib/schemas";
import { registrarAuditoria } from "@/lib/audit";
import { MSG_NOME_MODELO_REPETIDO, ehModalidadeSalva, podeUsarModeloSalvo } from "@/lib/propostaModelosSalvos";
import {
  COLUNAS_RESUMO_MODELO, MSG_SO_DIRETORIA_MODELOS, TABELA_MODELOS_SALVOS,
  conteudoDaPropostaParaModelo, contextoModelos, nomeDeModeloEmUso, resumoDoModelo, type LinhaModeloSalvo,
} from "@/lib/propostaModelosSalvosServico";

// Lista de modelos ATIVOS, sem o conteúdo. Com ?modelo=MOT|TS: quem pode criar aquela modalidade. Sem o parâmetro (tela de gestão): só a diretoria.
export async function GET(request: NextRequest) {
  const { ctx, erro } = await contextoModelos();
  if (erro) return erro;

  const modelo = request.nextUrl.searchParams.get("modelo");
  if (modelo !== null && !ehModalidadeSalva(modelo)) return NextResponse.json({ error: "Modalidade sem modelos salvos." }, { status: 400 });
  if (modelo === null ? !ctx.gestor : !podeUsarModeloSalvo(ctx, modelo)) return NextResponse.json({ error: "Acesso restrito." }, { status: 403 });

  const svc = createServiceClient();
  let q = svc.from(TABELA_MODELOS_SALVOS).select(COLUNAS_RESUMO_MODELO).eq("ativo", true).order("modelo").order("nome");
  if (modelo) q = q.eq("modelo", modelo);
  const { data, error } = await q;
  if (error) {
    console.error("[propostas] Modelos salvos não lidos:", error.message);
    return NextResponse.json({ error: "Não foi possível carregar os modelos." }, { status: 500 });
  }
  return NextResponse.json({ data: ((data ?? []) as LinhaModeloSalvo[]).map(resumoDoModelo) });
}

// "Salvar como modelo" a partir de uma proposta existente (só diretoria).
export async function POST(request: NextRequest) {
  const { ctx, erro } = await contextoModelos();
  if (erro) return erro;
  if (!ctx.gestor) return NextResponse.json({ error: MSG_SO_DIRETORIA_MODELOS }, { status: 403 });

  const parsed = parseBody(propostaModeloSalvoCreateSchema, await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const d = parsed.data;

  const svc = createServiceClient();
  const origem = await conteudoDaPropostaParaModelo(svc, ctx, d.proposta_id);
  if (!origem.ok) return NextResponse.json({ error: origem.error }, { status: origem.status });

  const emUso = await nomeDeModeloEmUso(svc, origem.data.modelo, d.nome);
  if (!emUso.ok) return NextResponse.json({ error: emUso.error }, { status: emUso.status });
  if (emUso.data) return NextResponse.json({ error: MSG_NOME_MODELO_REPETIDO }, { status: 409 });

  const agora = new Date().toISOString();
  const { data, error } = await svc
    .from(TABELA_MODELOS_SALVOS)
    .insert({
      modelo: origem.data.modelo, nome: d.nome, convencao: d.convencao || null, data_base: d.data_base ?? null, conteudo: origem.data.conteudo,
      ativo: true, criado_por: ctx.analistaId, created_at: agora, updated_at: agora,
    })
    .select(COLUNAS_RESUMO_MODELO)
    .single();
  if (error?.code === "23505") return NextResponse.json({ error: MSG_NOME_MODELO_REPETIDO }, { status: 409 });
  if (error || !data) {
    console.error("[propostas] Modelo salvo não gravado:", error?.message);
    return NextResponse.json({ error: "Não foi possível salvar o modelo. Nada foi alterado." }, { status: 500 });
  }

  const linha = data as LinhaModeloSalvo;
  registrarAuditoria({
    usuario_id: ctx.userId, acao: "proposta_modelo_criado", entidade: TABELA_MODELOS_SALVOS, entidade_id: linha.id, unidade_id: ctx.unidadeId,
    detalhes: { modelo: linha.modelo, nome: linha.nome, convencao: linha.convencao, data_base: linha.data_base, proposta_origem: origem.data.numero },
  });
  return NextResponse.json({ data: resumoDoModelo(linha) }, { status: 201 });
}
