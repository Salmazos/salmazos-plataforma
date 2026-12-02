import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarPapelFullAccess } from "@/lib/fullAccessAuth";
import { registrarAuditoria, resolverNomeUsuario } from "@/lib/audit";
import { parseBody, entrevistaReordenarSchema } from "@/lib/schemas";

// Recebe os ids na nova ordem e regrava `ordem` de 10 em 10. Só ids que existem entram; id repetido ou desconhecido é recusado.
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const negado = checarPapelFullAccess(user);
    if (negado) return negado;

    const parsed = parseBody(entrevistaReordenarSchema, await request.json());
    if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { ids } = parsed.data;
    if (new Set(ids).size !== ids.length) return NextResponse.json({ error: "Ids repetidos." }, { status: 400 });

    const svc = createServiceClient();
    const { data: existentes } = await svc.from("entrevista_perguntas").select("id");
    const validos = new Set((existentes ?? []).map((p: { id: string }) => p.id));
    if (!ids.every((i) => validos.has(i))) return NextResponse.json({ error: "Pergunta desconhecida na lista." }, { status: 400 });

    for (let i = 0; i < ids.length; i++) {
      const { error } = await svc.from("entrevista_perguntas").update({ ordem: (i + 1) * 10, atualizado_por: user.id }).eq("id", ids[i]);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    }

    registrarAuditoria({
      usuario_id: user.id,
      usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
      acao: "entrevista_roteiro_reordenado",
      entidade: "entrevista_roteiro",
      detalhes: { quantidade: ids.length },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[POST /api/entrevista-perguntas/reordenar]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
