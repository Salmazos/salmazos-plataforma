import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { resolverUnidadeUsuario } from "@/lib/unidadeAuth";
import { COLUNAS_ENTREVISTA, anexarRespostas, type EntrevistaLinha } from "@/lib/entrevistaDados";

interface Params {
  params: Promise<{ id: string }>;
}

// Aba "Entrevista" do perfil: as entrevistas de TODAS as candidaturas do candidato que a pessoa pode ver. O candidato é compartilhado entre
// unidades, mas a entrevista herda a unidade da vaga: quem não vê todas as unidades só enxerga as da sua.
export async function GET(_request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const ctx = await resolverUnidadeUsuario(user);
    if (!ctx) return NextResponse.json({ error: "Acesso restrito." }, { status: 403 });

    const svc = createServiceClient();
    // ⚠️ FK explícita (ver CLAUDE.md, "Ambiguidade de FK").
    let cvQuery = svc
      .from("candidatos_vagas")
      .select("id, vagas!candidatos_vagas_vaga_id_fkey!inner(titulo, unidade_id)")
      .eq("candidato_id", id);
    if (!ctx.todasUnidades) cvQuery = cvQuery.eq("vagas.unidade_id", ctx.unidadeId);
    const { data: cvs } = await cvQuery;
    const titulos = new Map<string, string>();
    for (const cv of (cvs ?? []) as unknown as { id: string; vagas: { titulo: string } | null }[]) titulos.set(cv.id, cv.vagas?.titulo ?? "—");
    if (titulos.size === 0) return NextResponse.json({ data: [] });

    const { data } = await svc
      .from("entrevistas_candidato")
      .select(COLUNAS_ENTREVISTA)
      .in("candidato_vaga_id", [...titulos.keys()])
      .order("created_at", { ascending: false });
    const completas = await anexarRespostas(svc, (data ?? []) as EntrevistaLinha[]);
    return NextResponse.json({ data: completas.map((e) => ({ ...e, vaga_titulo: titulos.get(e.candidato_vaga_id) ?? "—" })) });
  } catch (err) {
    console.error("[GET /api/candidatos/[id]/entrevistas]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
