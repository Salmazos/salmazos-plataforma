import { NextRequest, NextResponse } from "next/server";
import { MAX_EXPERIENCIAS } from "@/lib/entrevistaEstruturada";
import { COLUNAS_EXPERIENCIA, carregarExperiencias } from "@/lib/entrevistaDados";
import { abrirEntrevista } from "@/lib/entrevistaAcesso";

interface Params {
  params: Promise<{ id: string }>;
}

// "+ Adicionar experiência": cria uma linha vazia no fim (o conteúdo entra pelo PATCH da entrevista). Linha em branco não vai a ninguém:
// ao finalizar ela é descartada e a IA e o portal a ignoram. Também vale em entrevista já finalizada (a edição depois de finalizar é permitida).
export async function POST(_request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const aberta = await abrirEntrevista(id);
    if (aberta.erro) return aberta.erro;
    const { svc } = aberta;

    const atuais = await carregarExperiencias(svc, id);
    if (atuais.length >= MAX_EXPERIENCIAS) {
      return NextResponse.json({ error: `No máximo ${MAX_EXPERIENCIAS} experiências por entrevista.` }, { status: 400 });
    }
    const ordem = atuais.length > 0 ? Math.max(...atuais.map((e) => e.ordem)) + 1 : 1;
    const { data, error } = await svc.from("entrevista_experiencias").insert({ entrevista_id: id, ordem }).select(COLUNAS_EXPERIENCIA).single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ data }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/entrevistas/[id]/experiencias]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
