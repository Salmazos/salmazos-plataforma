import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { popupEventoLigado } from "@/lib/avisoConfiguravel";
import { podeAcessarServicosEspecializados } from "@/lib/servicosEspecializadosAuth";
import { obterDataHojeBrasil, formatarDataISO } from "@/lib/dataHojeBrasil";
import { TABELA_SE_RECEBER, TABELA_SE_SERVICOS } from "@/lib/servicosEspecializados";
import { EVENTO_SERVICOS_ESP_ATRASADA, diasDeAtrasoISO } from "@/lib/avisosRestantesRegras";

export const dynamic = "force-dynamic";

// Popup de entrada vencida da Serviços Especializados no login. Mesmo comportamento do de Hortolândia: o "visto" é PERMANENTE por
// pessoa e por entrada (servicos_esp_popup_vistos, sem data na chave) — dispensada, a entrada não reabre o popup amanhã. Quem não
// pode acessar a empresa recebe lista vazia (nunca 403 com dado). Qualquer falha de leitura também devolve vazio: popup nunca
// trava o painel nem repete sem parar.
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  if (!(await podeAcessarServicosEspecializados(user))) return NextResponse.json({ data: [] });

  const svc = createServiceClient();
  if (!(await popupEventoLigado(svc, EVENTO_SERVICOS_ESP_ATRASADA))) return NextResponse.json({ data: [] });
  const hojeISO = formatarDataISO(obterDataHojeBrasil());

  const { data: vencidas, error } = await svc
    .from(TABELA_SE_RECEBER)
    .select("id, numero_nf, data_vencimento, servico_id, clientes(nome)")
    .eq("status", "pendente")
    .lt("data_vencimento", hojeISO)
    .order("data_vencimento", { ascending: true });
  if (error) {
    console.error("[servicos-especializados/vencidas-popup] Erro ao ler as entradas:", error.message);
    return NextResponse.json({ data: [] });
  }
  if ((vencidas ?? []).length === 0) return NextResponse.json({ data: [] });

  const { data: vistas, error: erroVistas } = await svc
    .from("servicos_esp_popup_vistos")
    .select("conta_id")
    .eq("usuario_id", user.id)
    .in("conta_id", (vencidas ?? []).map((c) => c.id));
  if (erroVistas) {
    console.error("[servicos-especializados/vencidas-popup] Erro ao ler os vistos:", erroVistas.message);
    return NextResponse.json({ data: [] });
  }
  const idsVistos = new Set((vistas ?? []).map((v) => v.conta_id));
  const naoVistas = (vencidas ?? []).filter((c) => !idsVistos.has(c.id));
  if (naoVistas.length === 0) return NextResponse.json({ data: [] });

  const { data: servicos } = await svc.from(TABELA_SE_SERVICOS).select("id, nome");
  const nomeDoServico = new Map((servicos ?? []).map((s) => [s.id as string, s.nome as string]));

  const data = naoVistas.map((c) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const clientes = (c as any).clientes;
    return {
      id: c.id,
      servicoNome: c.servico_id ? (nomeDoServico.get(c.servico_id) ?? "Sem serviço") : "Sem serviço",
      clienteNome: (Array.isArray(clientes) ? clientes[0]?.nome : clientes?.nome) ?? "Cliente",
      numeroNf: c.numero_nf,
      dataVencimento: c.data_vencimento,
      diasAtraso: diasDeAtrasoISO(c.data_vencimento, hojeISO),
    };
  });

  return NextResponse.json({ data });
}
