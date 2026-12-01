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
