import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { exigirContextoPropostas } from "@/lib/propostasAcesso";
import { previaMotSchema } from "@/lib/propostaMot";
import { carregarProposta, podeAgirNaProposta, podeVerProposta, previaMot } from "@/lib/propostaServico";

// Prévia do cálculo da proposta MOT para a tela de Nova proposta: recebe os salários (em centavos) e devolve a planilha de cada função, o total mensal e a
// data da vigência usada. NÃO grava nada e NUNCA devolve os percentuais (só a diretoria os lê, em mot/parametros). Aberta a quem pode escrever em Propostas.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const r = await exigirContextoPropostas(user);
  if (r.erro) return r.erro;

  const corpo = await request.json().catch(() => null);
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return NextResponse.json({ error: "Informe os salários das funções." }, { status: 400 });
  const parsed = previaMotSchema.safeParse(corpo);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => i.message).join("; ") }, { status: 400 });

  const svc = createServiceClient();
  // Edição de proposta salva (proposta_id): o mesmo acesso do salvar, como na prévia da TS.
  const { proposta_id } = corpo as { proposta_id?: unknown };
  let salva: Awaited<ReturnType<typeof carregarProposta>> = null;
  if (proposta_id !== undefined) {
    salva = typeof proposta_id === "string" ? await carregarProposta(svc, proposta_id) : null;
    if (!salva || salva.modelo !== "MOT" || !podeVerProposta(r.ctx, salva)) return NextResponse.json({ error: "Proposta não encontrada." }, { status: 404 });
    if (!podeAgirNaProposta(r.ctx, salva)) return NextResponse.json({ error: "Acesso restrito." }, { status: 403 });
  }

  const res = await previaMot(svc, r.ctx, parsed.data.salarios_centavos, salva ?? undefined);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json({ data: res.data });
}
