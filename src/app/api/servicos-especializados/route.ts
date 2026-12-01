import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados, checarClienteAtivo, checarServicoDoLancamento } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_RECEBER } from "@/lib/servicosEspecializados";
import { parseBody, servicosEspContaReceberCreateSchema } from "@/lib/schemas";
import { registrarAuditoria, resolverNomeUsuario } from "@/lib/audit";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarAcessoServicosEspecializados(user);
  if (acessoNegado) return acessoNegado;

  const svc = createServiceClient();
  const { data, error } = await svc
    .from(TABELA_SE_RECEBER)
    .select("*, clientes(id, nome)")
    .order("data_vencimento", { ascending: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarAcessoServicosEspecializados(user);
  if (acessoNegado) return acessoNegado;

  const body = await request.json();
  const parsed = parseBody(servicosEspContaReceberCreateSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const clienteInvalido = await checarClienteAtivo(parsed.data.cliente_id);
  if (clienteInvalido) return clienteInvalido;
  const servicoInvalido = await checarServicoDoLancamento({
    servicoIdAtual: null,
    servicoIdNovo: parsed.data.servico_id,
    comCliente: true,
    clienteIdNovo: parsed.data.cliente_id,
  });
  if (servicoInvalido) return servicoInvalido;

  const svc = createServiceClient();
  const { data, error } = await svc
    .from(TABELA_SE_RECEBER)
    .insert({ ...parsed.data, criado_por: user.id })
    .select("*, clientes(id, nome)")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "conta_receber_servicos_esp_criada",
    entidade: TABELA_SE_RECEBER,
    entidade_id: data.id,
    detalhes: { cliente_id: data.cliente_id, servico_id: data.servico_id, valor: data.valor, data_vencimento: data.data_vencimento },
  });

  return NextResponse.json({ data });
}
