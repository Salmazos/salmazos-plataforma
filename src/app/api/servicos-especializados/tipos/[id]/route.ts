import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_SERVICOS, TABELA_SE_TIPOS, mesmoNomeDeTipo } from "@/lib/servicosEspecializados";
import { parseBody, servicosEspTipoUpdateSchema } from "@/lib/schemas";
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
  const parsed = parseBody(servicosEspTipoUpdateSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const svc = createServiceClient();
  const { data: atual } = await svc.from(TABELA_SE_TIPOS).select("id, nome, ativo").eq("id", id).maybeSingle();
  if (!atual) return NextResponse.json({ error: "Tipo não encontrado." }, { status: 404 });

  if (parsed.data.nome !== undefined) {
    const { data: outros } = await svc.from(TABELA_SE_TIPOS).select("id, nome").neq("id", id);
    if ((outros ?? []).some((t) => mesmoNomeDeTipo(t.nome, parsed.data.nome as string))) {
      return NextResponse.json({ error: "Já existe um tipo com esse nome." }, { status: 409 });
    }
  }

  const { data, error } = await svc.from(TABELA_SE_TIPOS).update(parsed.data).eq("id", id).select("*").single();
  if (error) {
    return NextResponse.json({ error: error.code === "23505" ? "Já existe um tipo com esse nome." : error.message }, { status: error.code === "23505" ? 409 : 400 });
  }

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "servicos_esp_tipo_editado",
    entidade: TABELA_SE_TIPOS,
    entidade_id: id,
    detalhes: { antes: { nome: atual.nome, ativo: atual.ativo }, campos: Object.keys(parsed.data) },
  });

  return NextResponse.json({ data });
}

// DECISÃO DO ÖLVER: tipo em uso nunca é apagado (só inativado, o que o tira da lista de novos serviços sem mexer nos existentes).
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
  const { data: atual } = await svc.from(TABELA_SE_TIPOS).select("id, nome").eq("id", id).maybeSingle();
  if (!atual) return NextResponse.json({ error: "Tipo não encontrado." }, { status: 404 });

  const { count, error: erroUso } = await svc.from(TABELA_SE_SERVICOS).select("id", { count: "exact", head: true }).eq("tipo_id", id);
  if (erroUso) return NextResponse.json({ error: erroUso.message }, { status: 500 });
  if ((count ?? 0) > 0) {
    return NextResponse.json({ error: "Este tipo está em uso por serviços. Inative em vez de apagar." }, { status: 409 });
  }

  const { error } = await svc.from(TABELA_SE_TIPOS).delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "servicos_esp_tipo_excluido",
    entidade: TABELA_SE_TIPOS,
    entidade_id: id,
    detalhes: { nome: atual.nome },
  });

  return NextResponse.json({ success: true });
}
