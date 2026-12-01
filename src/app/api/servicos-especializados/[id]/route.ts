import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados, checarClienteAtivo, checarServicoDoLancamento } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_RECEBER } from "@/lib/servicosEspecializados";
import { parseBody, servicosEspContaReceberUpdateSchema } from "@/lib/schemas";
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
  const parsed = parseBody(servicosEspContaReceberUpdateSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const svc = createServiceClient();
  const { data: atual } = await svc.from(TABELA_SE_RECEBER).select("cliente_id, servico_id").eq("id", id).maybeSingle();
  if (!atual) return NextResponse.json({ error: "Lançamento não encontrado." }, { status: 404 });
  // Só valida quando o cliente muda: lançamento de um cliente que ficou inativo depois ainda precisa poder ser baixado.
  if (parsed.data.cliente_id && parsed.data.cliente_id !== atual.cliente_id) {
    const clienteInvalido = await checarClienteAtivo(parsed.data.cliente_id);
    if (clienteInvalido) return clienteInvalido;
  }
  // Lançamento antigo sem serviço (servico_id nulo) só salva depois de escolher um — vale para qualquer edição, inclusive baixar (marcar pago).
  const servicoInvalido = await checarServicoDoLancamento({
    servicoIdAtual: atual.servico_id ?? null,
    servicoIdNovo: parsed.data.servico_id,
    comCliente: true,
    clienteIdAtual: atual.cliente_id,
    clienteIdNovo: parsed.data.cliente_id,
  });
  if (servicoInvalido) return servicoInvalido;

  const { data, error } = await svc
    .from(TABELA_SE_RECEBER)
    .update({ ...parsed.data, atualizado_em: new Date().toISOString() })
    .eq("id", id)
    .select("*, clientes(id, nome)")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "conta_receber_servicos_esp_editada",
    entidade: TABELA_SE_RECEBER,
    entidade_id: id,
    detalhes: { campos: Object.keys(parsed.data) },
  });

  return NextResponse.json({ data });
}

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
  const { data: atual } = await svc.from(TABELA_SE_RECEBER).select("cliente_id, valor").eq("id", id).maybeSingle();
  if (!atual) return NextResponse.json({ error: "Lançamento não encontrado." }, { status: 404 });

  const { error } = await svc.from(TABELA_SE_RECEBER).delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "conta_receber_servicos_esp_excluida",
    entidade: TABELA_SE_RECEBER,
    entidade_id: id,
    detalhes: atual,
  });

  return NextResponse.json({ success: true });
}
