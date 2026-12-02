import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarPapelFullAccess } from "@/lib/fullAccessAuth";
import { registrarAuditoria, resolverNomeUsuario, diffCampos } from "@/lib/audit";
import { parseBody, entrevistaPerguntaEditarSchema } from "@/lib/schemas";

interface Params {
  params: Promise<{ id: string }>;
}

const COLUNAS = "id, chave, texto, tipo_resposta, ordem, ativo, visivel_cliente";

export async function PATCH(request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const negado = checarPapelFullAccess(user);
    if (negado) return negado;

    const parsed = parseBody(entrevistaPerguntaEditarSchema, await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const svc = createServiceClient();
    const { data: antes } = await svc.from("entrevista_perguntas").select(COLUNAS).eq("id", id).maybeSingle();
    if (!antes) return NextResponse.json({ error: "Pergunta não encontrada." }, { status: 404 });

    const { data, error } = await svc
      .from("entrevista_perguntas")
      .update({ ...parsed.data, atualizado_por: user.id })
      .eq("id", id)
      .select(COLUNAS)
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    registrarAuditoria({
      usuario_id: user.id,
      usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
      acao: "entrevista_pergunta_editada",
      entidade: "entrevista_roteiro",
      entidade_id: id,
      detalhes: { pergunta: (antes as { texto: string }).texto, alteracoes: diffCampos(antes as Record<string, unknown>, parsed.data) },
    });
    return NextResponse.json({ data });
  } catch (err) {
    console.error("[PATCH /api/entrevista-perguntas/[id]]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}

// Excluir não apaga entrevistas já feitas: cada resposta guarda a sua própria cópia da pergunta (pergunta_id só vira nulo).
export async function DELETE(_request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const negado = checarPapelFullAccess(user);
    if (negado) return negado;

    const svc = createServiceClient();
    const { data: antes } = await svc.from("entrevista_perguntas").select("id, texto").eq("id", id).maybeSingle();
    if (!antes) return NextResponse.json({ error: "Pergunta não encontrada." }, { status: 404 });

    const { error } = await svc.from("entrevista_perguntas").delete().eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    registrarAuditoria({
      usuario_id: user.id,
      usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
      acao: "entrevista_pergunta_excluida",
      entidade: "entrevista_roteiro",
      entidade_id: id,
      detalhes: { pergunta: (antes as { texto: string }).texto },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[DELETE /api/entrevista-perguntas/[id]]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
