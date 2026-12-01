import type { User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { podeAcessarFaturamentoHortolandia } from "@/lib/faturamentoHortolandiaAuth";
import { resolverUnidadeUsuario } from "@/lib/unidadeAuth";

// DECISÃO DO ÖLVER: ver E lançar na Serviços Especializados exige o acesso ao Faturamento Unidades E acesso a todas as
// unidades. Quem foi liberado só pra própria unidade não enxerga a empresa nova.
export async function podeAcessarServicosEspecializados(user: User): Promise<boolean> {
  if (!(await podeAcessarFaturamentoHortolandia(user))) return false;
  const ctx = await resolverUnidadeUsuario(user);
  return ctx?.todasUnidades === true;
}

export async function checarAcessoServicosEspecializados(user: User): Promise<NextResponse | null> {
  if (!(await podeAcessarServicosEspecializados(user))) {
    return NextResponse.json({ error: "Acesso restrito." }, { status: 403 });
  }
  return null;
}

// Vale cliente de qualquer unidade (a empresa nova não é uma unidade), mas ele tem que existir e estar ativo.
export async function checarClienteAtivo(clienteId: string): Promise<NextResponse | null> {
  const svc = createServiceClient();
  const { data } = await svc.from("clientes").select("ativo").eq("id", clienteId).maybeSingle();
  if (data?.ativo !== true) {
    return NextResponse.json({ error: "Cliente não encontrado ou inativo." }, { status: 400 });
  }
  return null;
}

// ── Serviço/orçamento do lançamento (decisão do Ölver: entradas e saídas NOVAS exigem o serviço; o lançamento antigo, sem serviço,
// só salva depois de escolher um). A coluna é NULLABLE no banco; a obrigatoriedade é daqui.
export interface RegrasServicoDoLancamento {
  // servico_id que o lançamento tem hoje no banco (null = lançamento antigo, "Sem serviço"). Criação: null.
  servicoIdAtual: string | null;
  // servico_id enviado no corpo (undefined = não veio, mantém o atual).
  servicoIdNovo?: string;
  // Só entradas: o cliente da entrada tem que ser o do serviço. Saída não tem cliente (comCliente=false).
  comCliente: boolean;
  clienteIdAtual?: string | null;
  clienteIdNovo?: string;
}

export async function checarServicoDoLancamento(r: RegrasServicoDoLancamento): Promise<NextResponse | null> {
  const servicoId = r.servicoIdNovo ?? r.servicoIdAtual;
  if (!servicoId) {
    return NextResponse.json({ error: "Escolha o serviço deste lançamento." }, { status: 400 });
  }
  const trocouServico = r.servicoIdNovo !== undefined && r.servicoIdNovo !== r.servicoIdAtual;
  const clienteFinal = r.clienteIdNovo ?? r.clienteIdAtual ?? null;
  const trocouCliente = r.comCliente && r.clienteIdNovo !== undefined && r.clienteIdNovo !== r.clienteIdAtual;
  // Sem troca nenhuma o vínculo já existente não é revalidado: baixar uma entrada de um serviço que depois foi cancelado precisa continuar possível.
  if (!trocouServico && !trocouCliente) return null;

  const svc = createServiceClient();
  const { data: servico } = await svc
    .from("servicos_esp_servicos")
    .select("id, nome, cliente_id, situacao")
    .eq("id", servicoId)
    .maybeSingle();
  if (!servico) return NextResponse.json({ error: "Serviço não encontrado." }, { status: 400 });
  if (trocouServico && servico.situacao === "cancelado") {
    return NextResponse.json({ error: "Serviço cancelado não recebe novos lançamentos." }, { status: 400 });
  }
  if (r.comCliente && clienteFinal !== servico.cliente_id) {
    return NextResponse.json(
      { error: `O cliente do lançamento precisa ser o cliente do serviço "${servico.nome}".` },
      { status: 400 }
    );
  }
  return null;
}

// Quantos lançamentos (entradas + saídas) o serviço tem — decide se pode ser excluído e se o cliente pode ser trocado.
export async function contarLancamentosDoServico(servicoId: string): Promise<{ entradas: number; saidas: number; erro: boolean }> {
  const svc = createServiceClient();
  const [e, s] = await Promise.all([
    svc.from("servicos_esp_contas_receber").select("id", { count: "exact", head: true }).eq("servico_id", servicoId),
    svc.from("servicos_esp_contas_pagar").select("id", { count: "exact", head: true }).eq("servico_id", servicoId),
  ]);
  return { entradas: e.count ?? 0, saidas: s.count ?? 0, erro: Boolean(e.error || s.error) };
}
