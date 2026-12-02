import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoCandidatoVaga } from "@/lib/unidadeAuth";
import { registrarAuditoria, resolverNomeUsuario } from "@/lib/audit";
import { parseBody, entrevistaIniciarSchema } from "@/lib/schemas";
import { TEXTO_CIENTE_CANDIDATO } from "@/lib/entrevistaEstruturada";
import { COLUNAS_ENTREVISTA, anexarRespostas, carregarEntrevista, type EntrevistaLinha } from "@/lib/entrevistaDados";

interface Params {
  params: Promise<{ id: string }>;
}

// Entrevistas desta candidatura (a mais recente primeiro), com TODAS as respostas: é a visão do analista dentro da plataforma.
export async function GET(_request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const bloqueio = await checarAcessoCandidatoVaga(user, id);
    if (bloqueio) return bloqueio;

    const svc = createServiceClient();
    const { data } = await svc
      .from("entrevistas_candidato")
      .select(COLUNAS_ENTREVISTA)
      .eq("candidato_vaga_id", id)
      .order("created_at", { ascending: false });
    return NextResponse.json({ data: await anexarRespostas(svc, (data ?? []) as EntrevistaLinha[]) });
  } catch (err) {
    console.error("[GET /api/candidatos-vagas/[id]/entrevista]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}

// Inicia a entrevista: exige a ciência do candidato (o texto gravado é o do servidor) e copia o roteiro ATIVO como snapshot.
// Se já existe uma em andamento nesta candidatura, devolve ela em vez de abrir outra.
export async function POST(request: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    const bloqueio = await checarAcessoCandidatoVaga(user, id);
    if (bloqueio) return bloqueio;

    const parsed = parseBody(entrevistaIniciarSchema, await request.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const svc = createServiceClient();
    // ⚠️ FK explícita (ver CLAUDE.md, "Ambiguidade de FK").
    const { data: cv } = await svc
      .from("candidatos_vagas")
      .select("id, candidato_id, vagas!candidatos_vagas_vaga_id_fkey(unidade_id)")
      .eq("id", id)
      .maybeSingle();
    if (!cv) return NextResponse.json({ error: "Candidatura não encontrada." }, { status: 404 });
    const candidatoId = (cv as { candidato_id: string }).candidato_id;
    const unidadeId = ((cv as unknown as { vagas: { unidade_id: string } | null }).vagas?.unidade_id) ?? null;

    const { data: aberta } = await svc
      .from("entrevistas_candidato")
      .select("id")
      .eq("candidato_vaga_id", id)
      .eq("status", "em_andamento")
      .maybeSingle();
    if (aberta) return NextResponse.json({ data: await carregarEntrevista(svc, (aberta as { id: string }).id), retomada: true });

    const { data: perguntas } = await svc
      .from("entrevista_perguntas")
      .select("id, chave, texto, tipo_resposta, ordem, visivel_cliente")
      .eq("ativo", true)
      .order("ordem", { ascending: true });
    if (!perguntas || perguntas.length === 0) return NextResponse.json({ error: "O roteiro da entrevista está vazio." }, { status: 400 });

    const nome = await resolverNomeUsuario(user.id, user.email ?? null, svc);
    const agora = new Date().toISOString();
    const { data: criada, error } = await svc
      .from("entrevistas_candidato")
      .insert({
        candidato_id: candidatoId,
        candidato_vaga_id: id,
        status: "em_andamento",
        ciente_candidato: true,
        ciente_texto: TEXTO_CIENTE_CANDIDATO,
        ciente_em: agora,
        iniciada_por: user.id,
        iniciada_por_nome: nome,
      })
      .select("id")
      .single();
    if (error || !criada) {
      // Duas pessoas abriram ao mesmo tempo: o índice único deixa só uma; a outra recebe a que já existe.
      if (error?.code === "23505") {
        const { data: existente } = await svc.from("entrevistas_candidato").select("id").eq("candidato_vaga_id", id).eq("status", "em_andamento").maybeSingle();
        if (existente) return NextResponse.json({ data: await carregarEntrevista(svc, (existente as { id: string }).id), retomada: true });
      }
      return NextResponse.json({ error: error?.message ?? "Não foi possível iniciar a entrevista." }, { status: 400 });
    }
    const entrevistaId = (criada as { id: string }).id;

    const { error: erroRespostas } = await svc.from("entrevista_respostas").insert(
      perguntas.map((p: { id: string; chave: string | null; texto: string; tipo_resposta: string; ordem: number; visivel_cliente: boolean }) => ({
        entrevista_id: entrevistaId,
        pergunta_id: p.id,
        ordem: p.ordem,
        chave: p.chave,
        pergunta_texto: p.texto,
        tipo_resposta: p.tipo_resposta,
        visivel_cliente: p.visivel_cliente,
      }))
    );
    if (erroRespostas) {
      await svc.from("entrevistas_candidato").delete().eq("id", entrevistaId);
      return NextResponse.json({ error: erroRespostas.message }, { status: 400 });
    }

    registrarAuditoria({
      usuario_id: user.id,
      usuario_nome: nome,
      acao: "entrevista_iniciada",
      entidade: "entrevista_estruturada",
      entidade_id: entrevistaId,
      detalhes: { candidato_id: candidatoId, candidato_vaga_id: id, perguntas: perguntas.length },
      unidade_id: unidadeId,
    });
    return NextResponse.json({ data: await carregarEntrevista(svc, entrevistaId), retomada: false }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/candidatos-vagas/[id]/entrevista]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
