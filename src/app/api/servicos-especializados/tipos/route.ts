import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_TIPOS, mesmoNomeDeTipo } from "@/lib/servicosEspecializados";
import { parseBody, servicosEspTipoCreateSchema } from "@/lib/schemas";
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
  const { data, error } = await svc.from(TABELA_SE_TIPOS).select("*").order("nome", { ascending: true });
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
  const parsed = parseBody(servicosEspTipoCreateSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const svc = createServiceClient();
  const { data: existentes, error: erroLista } = await svc.from(TABELA_SE_TIPOS).select("nome");
  if (erroLista) return NextResponse.json({ error: erroLista.message }, { status: 500 });
  if ((existentes ?? []).some((t) => mesmoNomeDeTipo(t.nome, parsed.data.nome))) {
    return NextResponse.json({ error: "Já existe um tipo com esse nome." }, { status: 409 });
  }

  const { data, error } = await svc.from(TABELA_SE_TIPOS).insert({ nome: parsed.data.nome, ativo: true }).select("*").single();
  if (error) {
    // 23505 = o índice único do banco (nome sem diferenciar maiúscula/minúscula) pegou uma criação simultânea.
    return NextResponse.json({ error: error.code === "23505" ? "Já existe um tipo com esse nome." : error.message }, { status: error.code === "23505" ? 409 : 400 });
  }

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "servicos_esp_tipo_criado",
    entidade: TABELA_SE_TIPOS,
    entidade_id: data.id,
    detalhes: { nome: data.nome },
  });

  return NextResponse.json({ data });
}
