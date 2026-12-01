import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados, checarServicoDoLancamento } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_PAGAR } from "@/lib/servicosEspecializados";
import { parseBody, servicosEspContaPagarUpdateSchema } from "@/lib/schemas";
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
  const parsed = parseBody(servicosEspContaPagarUpdateSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const svc = createServiceClient();
  const { data: atual } = await svc.from(TABELA_SE_PAGAR).select("id, servico_id").eq("id", id).maybeSingle();
  if (!atual) return NextResponse.json({ error: "Lançamento não encontrado." }, { status: 404 });
  // Saída antiga sem serviço (servico_id nulo) só salva depois de escolher um.
  const servicoInvalido = await checarServicoDoLancamento({
    servicoIdAtual: atual.servico_id ?? null,
    servicoIdNovo: parsed.data.servico_id,
    comCliente: false,
  });
  if (servicoInvalido) return servicoInvalido;

  const { data, error } = await svc
    .from(TABELA_SE_PAGAR)
    .update({ ...parsed.data, atualizado_em: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "conta_pagar_servicos_esp_editada",
    entidade: TABELA_SE_PAGAR,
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
  const { data: atual } = await svc.from(TABELA_SE_PAGAR).select("descricao, valor").eq("id", id).maybeSingle();
  if (!atual) return NextResponse.json({ error: "Lançamento não encontrado." }, { status: 404 });

  const { error } = await svc.from(TABELA_SE_PAGAR).delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "conta_pagar_servicos_esp_excluida",
    entidade: TABELA_SE_PAGAR,
    entidade_id: id,
    detalhes: atual,
  });

  return NextResponse.json({ success: true });
}
