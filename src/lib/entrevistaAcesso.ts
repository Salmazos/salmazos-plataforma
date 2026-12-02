import type { User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarAcessoCandidatoVaga, resolverUnidadeUsuario } from "@/lib/unidadeAuth";
import { resolverNomeUsuario } from "@/lib/audit";
import { COLUNAS_ENTREVISTA, type EntrevistaLinha } from "@/lib/entrevistaDados";

type ServiceClient = ReturnType<typeof createServiceClient>;

export type AberturaEntrevista =
  | { erro: NextResponse }
  | { erro: null; user: User; svc: ServiceClient; entrevista: EntrevistaLinha; unidadeId: string | null; nome: string | null };

// Gate único das rotas /api/entrevistas/[id]: sessão de analista + acesso à VAGA da candidatura (qualquer papel com perfil e acesso à
// unidade, incluindo supervisor, diretoria e DP). Quem está fora da unidade recebe 404, como nas demais rotas por candidatura.
export async function abrirEntrevista(entrevistaId: string): Promise<AberturaEntrevista> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { erro: NextResponse.json({ error: "Não autorizado" }, { status: 401 }) };

  const svc = createServiceClient();
  const { data } = await svc.from("entrevistas_candidato").select(COLUNAS_ENTREVISTA).eq("id", entrevistaId).maybeSingle();
  if (!data) {
    // Sem perfil de analista: 403 (não revela nada); com perfil: a entrevista simplesmente não existe.
    const ctx = await resolverUnidadeUsuario(user);
    return { erro: NextResponse.json(ctx ? { error: "Não encontrada." } : { error: "Acesso restrito." }, { status: ctx ? 404 : 403 }) };
  }
  const entrevista = data as EntrevistaLinha;

  const bloqueio = await checarAcessoCandidatoVaga(user, entrevista.candidato_vaga_id);
  if (bloqueio) return { erro: bloqueio };

  // ⚠️ FK explícita (ver CLAUDE.md, "Ambiguidade de FK").
  const { data: cv } = await svc
    .from("candidatos_vagas")
    .select("vagas!candidatos_vagas_vaga_id_fkey(unidade_id)")
    .eq("id", entrevista.candidato_vaga_id)
    .maybeSingle();
  const unidadeId = ((cv as unknown as { vagas: { unidade_id: string } | null } | null)?.vagas?.unidade_id) ?? null;

  return { erro: null, user, svc, entrevista, unidadeId, nome: await resolverNomeUsuario(user.id, user.email ?? null, svc) };
}
