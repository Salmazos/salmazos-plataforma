import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados, checarClienteAtivo, contarLancamentosDoServico } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_SERVICOS, TABELA_SE_TIPOS } from "@/lib/servicosEspecializados";
import { parseBody, servicosEspServicoUpdateSchema } from "@/lib/schemas";
import { registrarAuditoria, resolverNomeUsuario } from "@/lib/audit";

interface Params {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarAcessoServicosEspecializados(user);
  if (acessoNegado) return acessoNegado;

  const { id } = await params;
  const body = await request.json();
  const parsed = parseBody(servicosEspServicoUpdateSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const svc = createServiceClient();
  const { data: atual } = await svc.from(TABELA_SE_SERVICOS).select("id, cliente_id, tipo_id").eq("id", id).maybeSingle();
  if (!atual) return NextResponse.json({ error: "Serviço não encontrado." }, { status: 404 });

  // Só valida o que mudou: um serviço cujo cliente ou tipo ficou inativo depois ainda precisa poder ser concluído ou cancelado.
  if (parsed.data.cliente_id && parsed.data.cliente_id !== atual.cliente_id) {
    // REGRA ESCOLHIDA (a mais simples): o cliente do serviço não troca se já houver entrada lançada nele, porque toda entrada
    // precisa ser do cliente do serviço. Saída não tem cliente e não bloqueia.
    const uso = await contarLancamentosDoServico(id);
    if (uso.erro) return NextResponse.json({ error: "Não foi possível conferir os lançamentos do serviço." }, { status: 500 });
    if (uso.entradas > 0) {
      return NextResponse.json(
        { error: "O cliente não pode ser trocado: este serviço já tem entradas lançadas." },
        { status: 409 }
      );
    }
    const clienteInvalido = await checarClienteAtivo(parsed.data.cliente_id);
    if (clienteInvalido) return clienteInvalido;
  }
  if (parsed.data.tipo_id && parsed.data.tipo_id !== atual.tipo_id) {
    const { data: tipo } = await svc.from(TABELA_SE_TIPOS).select("ativo").eq("id", parsed.data.tipo_id).maybeSingle();
    if (!tipo || tipo.ativo !== true) {
      return NextResponse.json({ error: "Tipo de serviço não encontrado ou inativo." }, { status: 400 });
    }
  }

  const { data, error } = await svc
    .from(TABELA_SE_SERVICOS)
    .update({ ...parsed.data, atualizado_em: new Date().toISOString() })
    .eq("id", id)
    .select("*, clientes(id, nome)")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "servicos_esp_servico_editado",
    entidade: TABELA_SE_SERVICOS,
    entidade_id: id,
    detalhes: { campos: Object.keys(parsed.data) },
  });

  return NextResponse.json({ data });
}

// DECISÃO DO ÖLVER: só exclui serviço sem lançamentos; com lançamento, só cancelar.
export async function DELETE(_request: NextRequest, { params }: Params) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarAcessoServicosEspecializados(user);
  if (acessoNegado) return acessoNegado;

  const { id } = await params;
  const svc = createServiceClient();
  const { data: atual } = await svc.from(TABELA_SE_SERVICOS).select("id, nome, valor_orcado").eq("id", id).maybeSingle();
  if (!atual) return NextResponse.json({ error: "Serviço não encontrado." }, { status: 404 });

  const uso = await contarLancamentosDoServico(id);
  if (uso.erro) return NextResponse.json({ error: "Não foi possível conferir os lançamentos do serviço." }, { status: 500 });
  if (uso.entradas + uso.saidas > 0) {
    return NextResponse.json(
      { error: "Este serviço tem lançamentos e não pode ser excluído. Marque-o como cancelado." },
      { status: 409 }
    );
  }

  const { error } = await svc.from(TABELA_SE_SERVICOS).delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "servicos_esp_servico_excluido",
    entidade: TABELA_SE_SERVICOS,
    entidade_id: id,
    detalhes: { nome: atual.nome, valor_orcado: atual.valor_orcado },
  });

  return NextResponse.json({ success: true });
}
