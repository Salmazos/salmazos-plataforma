import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarPapelFuncionarios } from "@/lib/funcionariosAuth";
import { checarAcessoRescisaoRH } from "@/lib/rhUnidadeAuth";
import { checarAcessoFaturamentoHortolandia } from "@/lib/faturamentoHortolandiaAuth";
import { checarEscritaFaturamento } from "@/lib/faturamentoUnidades";
import { usaUnidadeFaturamento } from "@/lib/unidadeFaturamento";

interface Params {
  params: Promise<{ id: string }>;
}

// Dados do botão "Lançar em Faturamento Unidades" da rescisão, consultados no clique para o aviso "já lançada" não
// ficar velho. Mesmo gate do botão da Cobrança R&S (aba de faturamento + escrita, que é de quem vê todas as unidades),
// somado ao acesso da própria tela de Rescisões. A unidade do lançamento é a da rescisão, não a do usuário.
export async function GET(_request: NextRequest, { params }: Params) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado =
    (await checarPapelFuncionarios(user)) ?? (await checarAcessoFaturamentoHortolandia(user)) ?? (await checarEscritaFaturamento(user));
  if (acessoNegado) return acessoNegado;

  const { id } = await params;
  const bloqueioUnidade = await checarAcessoRescisaoRH(user, id);
  if (bloqueioUnidade) return bloqueioUnidade;

  const svc = createServiceClient();
  const { data: rescisao } = await svc.from("rescisoes").select("unidade_id").eq("id", id).maybeSingle();
  if (!rescisao?.unidade_id) return NextResponse.json({ error: "Rescisão não encontrada." }, { status: 404 });
  const { data: unidade } = await svc.from("unidades").select("slug").eq("id", rescisao.unidade_id).maybeSingle();

  const { count, error } = await svc
    .from("contas_pagar_hortolandia")
    .select("id", { count: "exact", head: true })
    .eq("rescisao_id", id);
  // Falha na conferência não pode virar "ainda não lançada" (convite a pagar duas vezes).
  if (error) return NextResponse.json({ error: "Não foi possível conferir se a rescisão já foi lançada. Tente novamente." }, { status: 500 });

  return NextResponse.json({
    data: {
      unidade_id: rescisao.unidade_id,
      usa_unidade_faturamento: usaUnidadeFaturamento(unidade?.slug),
      ja_lancada: (count ?? 0) > 0,
    },
  });
}
