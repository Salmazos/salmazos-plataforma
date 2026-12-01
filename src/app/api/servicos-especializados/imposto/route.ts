import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoServicosEspecializados } from "@/lib/servicosEspecializadosAuth";
import { TABELA_SE_IMPOSTOS } from "@/lib/servicosEspecializados";
import { parseBody, servicosEspImpostoSchema } from "@/lib/schemas";
import { registrarAuditoria, resolverNomeUsuario } from "@/lib/audit";

export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarAcessoServicosEspecializados(user);
  if (acessoNegado) return acessoNegado;

  const body = await request.json();
  const parsed = parseBody(servicosEspImpostoSchema, body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { ano, mes, percentual } = parsed.data;

  const svc = createServiceClient();
  const { data: anterior } = await svc.from(TABELA_SE_IMPOSTOS).select("percentual").eq("ano", ano).eq("mes", mes).maybeSingle();

  const { data, error } = await svc
    .from(TABELA_SE_IMPOSTOS)
    .upsert({ ano, mes, percentual, informado_por: user.id, atualizado_em: new Date().toISOString() }, { onConflict: "ano,mes" })
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "servicos_esp_imposto_definido",
    entidade: TABELA_SE_IMPOSTOS,
    entidade_id: data.id,
    detalhes: { ano, mes, percentual_novo: percentual, percentual_anterior: anterior?.percentual ?? null },
  });

  return NextResponse.json({ data });
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarAcessoServicosEspecializados(user);
  if (acessoNegado) return acessoNegado;

  const { searchParams } = new URL(request.url);
  const ano = Number(searchParams.get("ano"));
  const mes = Number(searchParams.get("mes"));
  if (!Number.isInteger(ano) || !Number.isInteger(mes) || mes < 1 || mes > 12) {
    return NextResponse.json({ error: "Parâmetros ano/mes inválidos." }, { status: 400 });
  }

  const svc = createServiceClient();
  const { data, error } = await svc
    .from(TABELA_SE_IMPOSTOS)
    .select("ano, mes, percentual, atualizado_em")
    .eq("ano", ano)
    .eq("mes", mes)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ data: data ?? null });
}
