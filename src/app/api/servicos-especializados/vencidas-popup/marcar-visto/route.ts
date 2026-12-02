import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_RECEBER } from "@/lib/servicosEspecializados";

export const dynamic = "force-dynamic";

// Marca como vistas PRA SEMPRE (por pessoa) as entradas que o popup mostrava. Só grava para entradas que existem de verdade
// na Serviços Especializados e só para quem tem acesso à empresa.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarAcessoServicosEspecializados(user);
  if (acessoNegado) return acessoNegado;

  const body = await request.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body?.ids) ? body.ids.filter((id: unknown) => typeof id === "string") : [];
  if (ids.length === 0) return NextResponse.json({ success: true });

  const svc = createServiceClient();
  const { data: existentes, error: erroLeitura } = await svc.from(TABELA_SE_RECEBER).select("id").in("id", ids);
  if (erroLeitura) return NextResponse.json({ error: erroLeitura.message }, { status: 500 });
  const validos = (existentes ?? []).map((e) => e.id as string);
  if (validos.length === 0) return NextResponse.json({ success: true });

  const { error } = await svc
    .from("servicos_esp_popup_vistos")
    .upsert(
      validos.map((conta_id) => ({ usuario_id: user.id, conta_id })),
      { onConflict: "usuario_id,conta_id", ignoreDuplicates: true }
    );

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
