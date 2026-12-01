import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados, checarServicoDoLancamento } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_PAGAR } from "@/lib/servicosEspecializados";
import { parseBody, servicosEspContaPagarCreateSchema } from "@/lib/schemas";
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
  const { data, error } = await svc.from(TABELA_SE_PAGAR).select("*").order("data_pagamento", { ascending: false });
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
  const parsed = parseBody(servicosEspContaPagarCreateSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const servicoInvalido = await checarServicoDoLancamento({ servicoIdAtual: null, servicoIdNovo: parsed.data.servico_id, comCliente: false });
  if (servicoInvalido) return servicoInvalido;

  const svc = createServiceClient();
  const { data, error } = await svc.from(TABELA_SE_PAGAR).insert({ ...parsed.data, criado_por: user.id }).select("*").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "conta_pagar_servicos_esp_criada",
    entidade: TABELA_SE_PAGAR,
    entidade_id: data.id,
    detalhes: { servico_id: data.servico_id, valor: data.valor, data_pagamento: data.data_pagamento, responsavel: data.responsavel },
  });

  return NextResponse.json({ data });
}
