import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarPapelFullAccess } from "@/lib/fullAccessAuth";
import { resolverUnidadeUsuario } from "@/lib/unidadeAuth";
import { registrarAuditoria, resolverNomeUsuario } from "@/lib/audit";
import { parseBody, entrevistaPerguntaCriarSchema } from "@/lib/schemas";
import { ehComentarioRecrutador } from "@/lib/entrevistaEstruturada";

const COLUNAS = "id, chave, texto, tipo_resposta, ordem, ativo, visivel_cliente";

// Roteiro: o analista lê só as perguntas ATIVAS (é o que a entrevista copia); a diretoria lê todas (?todas=1) para editar.
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

    const todas = request.nextUrl.searchParams.get("todas") === "1";
    if (todas) {
      const negado = checarPapelFullAccess(user);
      if (negado) return negado;
    } else if (!(await resolverUnidadeUsuario(user))) {
      return NextResponse.json({ error: "Acesso restrito." }, { status: 403 });
    }

    const svc = createServiceClient();
    let q = svc.from("entrevista_perguntas").select(COLUNAS).order("ordem", { ascending: true });
    if (!todas) q = q.eq("ativo", true);
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ data: data ?? [] });
  } catch (err) {
    console.error("[GET /api/entrevista-perguntas]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const negado = checarPapelFullAccess(user);
    if (negado) return negado;

    const parsed = parseBody(entrevistaPerguntaCriarSchema, await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const svc = createServiceClient();
    // Pergunta nova entra no fim, mas ANTES do "Comentários do recrutador" (que fica na ordem 999).
    const { data: existentes } = await svc.from("entrevista_perguntas").select("chave, ordem");
    const ordens = ((existentes ?? []) as { chave: string | null; ordem: number }[]).filter((p) => !ehComentarioRecrutador(p)).map((p) => p.ordem);
    const proxima = Math.max(0, ...ordens) + 10;

    const { data, error } = await svc
      .from("entrevista_perguntas")
      .insert({
        texto: parsed.data.texto,
        tipo_resposta: parsed.data.tipo_resposta,
        // Padrão do negócio: o cliente vê, a menos que a diretoria marque como interna.
        visivel_cliente: parsed.data.visivel_cliente ?? true,
        ativo: parsed.data.ativo ?? true,
        ordem: proxima,
        atualizado_por: user.id,
      })
      .select(COLUNAS)
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });

    registrarAuditoria({
      usuario_id: user.id,
      usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
      acao: "entrevista_pergunta_criada",
      entidade: "entrevista_roteiro",
      entidade_id: (data as { id: string }).id,
      detalhes: { texto: parsed.data.texto, tipo_resposta: parsed.data.tipo_resposta, visivel_cliente: parsed.data.visivel_cliente ?? true },
    });
    return NextResponse.json({ data }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/entrevista-perguntas]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
