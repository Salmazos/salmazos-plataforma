import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados, checarClienteAtivo } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_SERVICOS, TABELA_SE_TIPOS } from "@/lib/servicosEspecializados";
import { parseBody, servicosEspServicoCreateSchema } from "@/lib/schemas";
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
    .from(TABELA_SE_SERVICOS)
    .select("*, clientes(id, nome)")
    .order("criado_em", { ascending: false });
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
  const parsed = parseBody(servicosEspServicoCreateSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });
  // Mesmo critério das entradas: cliente ativo de qualquer unidade.
  const clienteInvalido = await checarClienteAtivo(parsed.data.cliente_id);
  if (clienteInvalido) return clienteInvalido;

  const svc = createServiceClient();
  // Serviço novo só aceita tipo ativo (um tipo inativado continua nos serviços que já o usam).
  const { data: tipo } = await svc.from(TABELA_SE_TIPOS).select("ativo").eq("id", parsed.data.tipo_id).maybeSingle();
  if (!tipo || tipo.ativo !== true) {
    return NextResponse.json({ error: "Tipo de serviço não encontrado ou inativo." }, { status: 400 });
  }

  const { data, error } = await svc
    .from(TABELA_SE_SERVICOS)
    .insert({ ...parsed.data, situacao: parsed.data.situacao ?? "em_andamento", criado_por: user.id })
    .select("*, clientes(id, nome)")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "servicos_esp_servico_criado",
    entidade: TABELA_SE_SERVICOS,
    entidade_id: data.id,
    detalhes: { nome: data.nome, tipo_id: data.tipo_id, cliente_id: data.cliente_id, valor_orcado: data.valor_orcado },
  });

  return NextResponse.json({ data });
}
