import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { obterDataHojeBrasil, formatarDataISO } from "@/lib/dataHojeBrasil";
import { obterDestinatariosServicosEspAtraso } from "@/lib/servicosEspecializadosAvisos";
import { gravarSinoConfiguravel } from "@/lib/avisoConfiguravel";
import { TABELA_SE_RECEBER, TABELA_SE_SERVICOS } from "@/lib/servicosEspecializados";
import {
  EVENTO_SERVICOS_ESP_ATRASADA,
  TIPO_SERVICOS_ESP_ATRASADA,
  deveCarimbarAviso,
  diasDeAtrasoISO,
  textoServicosEspAtrasada,
} from "@/lib/avisosRestantesRegras";

export const dynamic = "force-dynamic";

// Mesmo desenho do cron de Hortolândia (lembrete-hortolandia-atraso), para a Serviços Especializados: UM aviso por entrada
// vencida e pendente, nunca repetido. Só sino (e o popup no login); sem e-mail e sem IA.
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.replace("Bearer ", "");
  if (!token || token !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = createServiceClient();
    const hojeISO = formatarDataISO(obterDataHojeBrasil());

    // Sem janela de cooldown de propósito: o filtro é só "ainda não avisado" (IS NULL).
    const { data: rows, error } = await supabase
      .from(TABELA_SE_RECEBER)
      .select("id, numero_nf, data_vencimento, servico_id, clientes(nome)")
      .eq("status", "pendente")
      .lt("data_vencimento", hojeISO)
      .is("ultimo_lembrete_atraso_em", null);

    if (error) {
      console.error("[cron/lembrete-servicos-especializados-atraso] Query error:", error.message);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if ((rows ?? []).length === 0) return NextResponse.json({ processadas: 0, lembretes_enviados: 0 });

    // SÓ quem acessa a empresa recebe — os "de sempre" e também a lista configurada em Configurações > Avisos (apenasUserIds).
    const destinatarios = await obterDestinatariosServicosEspAtraso(supabase);
    const permitidos = new Set(destinatarios);

    // Nome do serviço/orçamento (a coluna servico_id é nula nos lançamentos antigos). Falha de leitura = "Sem serviço" no texto.
    const { data: servicos } = await supabase.from(TABELA_SE_SERVICOS).select("id, nome");
    const nomeDoServico = new Map((servicos ?? []).map((s) => [s.id as string, s.nome as string]));

    let lembretesEnviados = 0;
    for (const row of rows ?? []) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = row as any;
      const clienteNome = (Array.isArray(r.clientes) ? r.clientes[0]?.nome : r.clientes?.nome) ?? "Cliente";

      const resSino = await gravarSinoConfiguravel(supabase, {
        evento: EVENTO_SERVICOS_ESP_ATRASADA,
        deSempre: destinatarios,
        apenasUserIds: permitidos,
        linha: {
          tipo: TIPO_SERVICOS_ESP_ATRASADA,
          ...textoServicosEspAtrasada({
            servico: r.servico_id ? nomeDoServico.get(r.servico_id) : null,
            diasAtraso: diasDeAtrasoISO(r.data_vencimento, hojeISO),
            cliente: clienteNome,
            numeroNf: r.numero_nf,
            vencimentoISO: r.data_vencimento,
          }),
          extra: { servicos_esp_conta_receber_id: r.id },
        },
        geral: "nunca",
      });

      // Carimba só quando foi ENTREGUE (ou o sino está desligado). Falha ou ninguém a quem avisar: sem carimbo, tenta de novo.
      if (!deveCarimbarAviso([resSino])) {
        console.error(`[cron/lembrete-servicos-especializados-atraso] Aviso NÃO entregue (entrada_id=${r.id}, sino=${resSino}) — sem carimbo.`);
        continue;
      }

      const { error: updateErr } = await supabase
        .from(TABELA_SE_RECEBER)
        .update({ ultimo_lembrete_atraso_em: new Date().toISOString() })
        .eq("id", r.id);

      if (updateErr) {
        console.error(`[cron/lembrete-servicos-especializados-atraso] Erro ao carimbar (entrada_id=${r.id}):`, updateErr.message);
      } else {
        lembretesEnviados++;
      }
    }

    return NextResponse.json({ processadas: (rows ?? []).length, lembretes_enviados: lembretesEnviados });
  } catch (err) {
    console.error("[GET /api/cron/lembrete-servicos-especializados-atraso]", err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}
