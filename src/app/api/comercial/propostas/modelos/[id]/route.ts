import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { parseBody, propostaModeloSalvoUpdateSchema } from "@/lib/schemas";
import { registrarAuditoria } from "@/lib/audit";
import { hojeSaoPaulo } from "@/lib/comercial";
import { MSG_NOME_MODELO_REPETIDO, avisoDataBase, limparConteudoModelo, podeUsarModeloSalvo, validadeDoModelo } from "@/lib/propostaModelosSalvos";
import {
  COLUNAS_RESUMO_MODELO, MSG_MODELO_NAO_ENCONTRADO, MSG_SO_DIRETORIA_MODELOS, TABELA_MODELOS_SALVOS,
  conteudoDaPropostaParaModelo, contextoModelos, nomeDeModeloEmUso, resumoDoModelo, type LinhaModeloSalvo,
} from "@/lib/propostaModelosSalvosServico";

const idValido = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const naoEncontrado = () => NextResponse.json({ error: MSG_MODELO_NAO_ENCONTRADO }, { status: 404 });

async function carregar(svc: ReturnType<typeof createServiceClient>, id: string): Promise<LinhaModeloSalvo | null> {
  if (!idValido(id)) return null;
  const { data, error } = await svc.from(TABELA_MODELOS_SALVOS).select(`${COLUNAS_RESUMO_MODELO}, conteudo`).eq("id", id).maybeSingle();
  if (error) console.error("[propostas] Modelo salvo não lido:", error.message);
  return (data as LinhaModeloSalvo | null) ?? null;
}

// Um modelo ativo, com o conteúdo (para começar uma proposta). Arquivado ou sem permissão = inexistente.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, erro } = await contextoModelos();
  if (erro) return erro;

  const linha = await carregar(createServiceClient(), id);
  if (!linha || !linha.ativo || !podeUsarModeloSalvo(ctx, linha.modelo)) return naoEncontrado();

  // O que sai do banco passa de novo pela lista permitida: um registro alterado por fora não devolve campo proibido.
  const limpo = limparConteudoModelo(linha.modelo, linha.conteudo);
  if (!limpo.ok) return NextResponse.json({ error: `Este modelo não é mais válido (${limpo.error}). Peça à diretoria para atualizá-lo.` }, { status: 422 });

  return NextResponse.json({
    data: {
      ...resumoDoModelo(linha),
      validade_dias: validadeDoModelo(linha.modelo, (linha.conteudo as { validade_dias?: unknown } | null)?.validade_dias),
      conteudo: limpo.conteudo,
      aviso: avisoDataBase(linha.data_base, hojeSaoPaulo()),
    },
  });
}

// Renomear, mudar convenção/data-base, atualizar o conteúdo a partir de outra proposta ou arquivar (só diretoria). Não existe exclusão.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, erro } = await contextoModelos();
  if (erro) return erro;
  if (!ctx.gestor) return NextResponse.json({ error: MSG_SO_DIRETORIA_MODELOS }, { status: 403 });

  const parsed = parseBody(propostaModeloSalvoUpdateSchema, await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const d = parsed.data;

  const svc = createServiceClient();
  const atual = await carregar(svc, id);
  if (!atual) return naoEncontrado();
  if (!atual.ativo) return NextResponse.json({ error: "Este modelo está arquivado." }, { status: 409 });

  const campos: Record<string, unknown> = {};
  if (d.nome !== undefined) campos.nome = d.nome;
  if (d.convencao !== undefined) campos.convencao = d.convencao || null;
  if (d.data_base !== undefined) campos.data_base = d.data_base;
  if (d.arquivar) campos.ativo = false;

  let numeroOrigem: string | null = null;
  if (d.proposta_id) {
    const origem = await conteudoDaPropostaParaModelo(svc, ctx, d.proposta_id);
    if (!origem.ok) return NextResponse.json({ error: origem.error }, { status: origem.status });
    if (origem.data.modelo !== atual.modelo) return NextResponse.json({ error: "A proposta é de outra modalidade: escolha um modelo da mesma modalidade." }, { status: 400 });
    campos.conteudo = origem.data.conteudo;
    numeroOrigem = origem.data.numero;
  }

  if (d.nome !== undefined && !d.arquivar) {
    const emUso = await nomeDeModeloEmUso(svc, atual.modelo, d.nome, atual.id);
    if (!emUso.ok) return NextResponse.json({ error: emUso.error }, { status: emUso.status });
    if (emUso.data) return NextResponse.json({ error: MSG_NOME_MODELO_REPETIDO }, { status: 409 });
  }

  const { data, error } = await svc
    .from(TABELA_MODELOS_SALVOS)
    .update({ ...campos, updated_at: new Date().toISOString() })
    .eq("id", atual.id)
    .eq("ativo", true)
    .select(COLUNAS_RESUMO_MODELO)
    .maybeSingle();
  if (error?.code === "23505") return NextResponse.json({ error: MSG_NOME_MODELO_REPETIDO }, { status: 409 });
  if (error) {
    console.error("[propostas] Modelo salvo não alterado:", error.message);
    return NextResponse.json({ error: "Não foi possível alterar o modelo. Nada foi alterado." }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "Este modelo está arquivado." }, { status: 409 });

  const linha = data as LinhaModeloSalvo;
  const resumo = (l: LinhaModeloSalvo) => ({ nome: l.nome, convencao: l.convencao ?? null, data_base: l.data_base ?? null, ativo: l.ativo });
  registrarAuditoria({
    usuario_id: ctx.userId, acao: d.arquivar ? "proposta_modelo_arquivado" : "proposta_modelo_alterado", entidade: TABELA_MODELOS_SALVOS, entidade_id: linha.id, unidade_id: ctx.unidadeId,
    detalhes: { modelo: linha.modelo, antes: resumo(atual), depois: resumo(linha), conteudo_atualizado: numeroOrigem !== null, proposta_origem: numeroOrigem },
  });
  return NextResponse.json({ data: resumoDoModelo(linha) });
}
