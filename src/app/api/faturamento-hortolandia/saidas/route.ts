import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoFaturamentoHortolandia } from "@/lib/faturamentoHortolandiaAuth";
import { parseBody, contaPagarHortolandiaCreateSchema } from "@/lib/schemas";
import { registrarAuditoria, resolverNomeUsuario } from "@/lib/audit";
import { resolverUnidadeFaturamento, resolverUnidadeFaturamentoDoLancamento, checarEscritaFaturamento } from "@/lib/faturamentoUnidades";

// Mesmo gate de acesso de /api/faturamento-hortolandia (contas a receber) — saída é dado
// financeiro da mesma unidade, sem motivo pra ter um nível de acesso diferente.
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarAcessoFaturamentoHortolandia(user);
  if (acessoNegado) return acessoNegado;
  const { unidadeId, erro } = await resolverUnidadeFaturamento(user, new URL(request.url).searchParams.get("unidade"));
  if (erro) return erro;

  const svc = createServiceClient();
  const { data, error } = await svc
    .from("contas_pagar_hortolandia")
    .select("*")
    .eq("unidade_id", unidadeId)
    .order("data_pagamento", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarAcessoFaturamentoHortolandia(user);
  if (acessoNegado) return acessoNegado;
  const somenteLeitura = await checarEscritaFaturamento(user);
  if (somenteLeitura) return somenteLeitura;

  const body = await request.json();
  const parsed = parseBody(contaPagarHortolandiaCreateSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { unidadeId, erro } = await resolverUnidadeFaturamento(user, parsed.data.unidade_id);
  if (erro) return erro;
  const faturamento = await resolverUnidadeFaturamentoDoLancamento(unidadeId, parsed.data.unidade_faturamento, true);
  if (faturamento.erro) return faturamento.erro;
  const { unidade_faturamento: _ignorada, ...campos } = parsed.data;
  void _ignorada;

  const svc = createServiceClient();
  if (campos.rescisao_id) {
    const { data: rescisao } = await svc.from("rescisoes").select("unidade_id").eq("id", campos.rescisao_id).maybeSingle();
    if (!rescisao || rescisao.unidade_id !== unidadeId) {
      return NextResponse.json({ error: "A rescisão não é desta unidade." }, { status: 400 });
    }
  }
  const { data, error } = await svc
    .from("contas_pagar_hortolandia")
    .insert({ ...campos, ...faturamento.campo, unidade_id: unidadeId, criado_por: user.id })
    .select("*")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "conta_pagar_hortolandia_criada",
    entidade: "contas_pagar_hortolandia",
    entidade_id: data.id,
    detalhes: { valor: data.valor, data_pagamento: data.data_pagamento, responsavel: data.responsavel, ...(campos.rescisao_id ? { rescisao_id: campos.rescisao_id } : {}) },
  });

  return NextResponse.json({ data });
}
