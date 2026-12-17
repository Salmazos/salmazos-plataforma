import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarPapelAdmissoes } from "@/lib/admissaoAuth";
import { checarAcessoFuncionarioRH, contextoRH } from "@/lib/rhUnidadeAuth";
import { podeVerUnidade } from "@/lib/unidadeAuth";
import { parseBody, readmissaoSchema } from "@/lib/schemas";
import { resolverNomeUsuario } from "@/lib/audit";
import { readmitirFuncionario } from "@/lib/readmissao";

interface Params {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params;
  const authClient = await createClient();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarPapelAdmissoes(user);
  if (acessoNegado) return acessoNegado;
  const bloqueioUnidade = await checarAcessoFuncionarioRH(user, id);
  if (bloqueioUnidade) return bloqueioUnidade;

  const body = await request.json().catch(() => ({}));
  const parsed = parseBody(readmissaoSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const svc = createServiceClient();
  const { data: cliente } = await svc.from("clientes").select("id, nome, unidade_id, ativo").eq("id", parsed.data.cliente_id).maybeSingle();
  const ctxRH = await contextoRH(user);
  if (!cliente || !ctxRH || !podeVerUnidade(ctxRH, cliente.unidade_id)) return NextResponse.json({ error: "Cliente não encontrado." }, { status: 400 });
  if (cliente.ativo === false) return NextResponse.json({ error: "Este cliente está inativo." }, { status: 400 });
  if (!cliente.unidade_id) return NextResponse.json({ error: "Este cliente não tem unidade definida. Ajuste o cadastro do cliente antes." }, { status: 400 });

  const resultado = await readmitirFuncionario(svc, {
    funcionarioId: id,
    dados: parsed.data,
    cliente,
    usuario: { id: user.id, nome: await resolverNomeUsuario(user.id, user.email ?? null, svc) },
  });
  if (!resultado.ok) return NextResponse.json({ error: resultado.error }, { status: resultado.status });

  const { ok: _ok, ...data } = resultado;
  return NextResponse.json({ data }, { status: 201 });
}
