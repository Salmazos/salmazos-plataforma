import { redirect } from "next/navigation";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { podeAcessarFaturamentoHortolandia } from "@/lib/faturamentoHortolandiaAuth";
import { obterDataHojeBrasil } from "@/lib/dataHojeBrasil";
import { resolverUnidadeUsuario, podeVerUnidade } from "@/lib/unidadeAuth";
import { nomeUnidadeFaturamento, usaUnidadeFaturamento } from "@/lib/faturamentoUnidades";
import { podeAcessarServicosEspecializados } from "@/lib/servicosEspecializadosAuth";
import {
  API_SERVICOS_ESPECIALIZADOS,
  EMPRESA_SERVICOS_ESPECIALIZADOS,
  NOME_SERVICOS_ESPECIALIZADOS,
  TABELA_SE_IMPOSTOS,
  TABELA_SE_PAGAR,
  TABELA_SE_RECEBER,
  TABELA_SE_SERVICOS,
  TABELA_SE_TIPOS,
  paraServicoRow,
} from "@/lib/servicosEspecializados";
import SemAcessoPainel from "@/components/SemAcessoPainel";
import SeletorUnidade from "@/components/SeletorUnidade";
import FaturamentoHortolandiaPageClient, {
  type ContaReceberRow,
  type ContaPagarRow,
} from "@/components/FaturamentoHortolandiaPageClient";

export const dynamic = "force-dynamic";

const CAMINHO = "/painel/faturamento-hortolandia";

const OPCAO_SERVICOS_ESP = {
  href: `${CAMINHO}?empresa=${EMPRESA_SERVICOS_ESPECIALIZADOS}`,
  nome: NOME_SERVICOS_ESPECIALIZADOS,
};

// Linhas do banco -> props da tela. Servem para as unidades e para a Serviços Especializados (que não tem unidade_faturamento).
/* eslint-disable @typescript-eslint/no-explicit-any */
function paraContaReceber(r: any): ContaReceberRow {
  return {
    id: r.id,
    clienteId: r.cliente_id,
    clienteNome: (Array.isArray(r.clientes) ? r.clientes[0]?.nome : r.clientes?.nome) ?? "—",
    numeroNf: r.numero_nf,
    valor: r.valor,
    dataVencimento: r.data_vencimento,
    dataPagamento: r.data_pagamento,
    dataEmissaoNf: r.data_emissao_nf,
    status: r.status,
    observacoes: r.observacoes,
    impostoPercentualManual: r.imposto_percentual_manual,
    unidadeFaturamento: r.unidade_faturamento ?? null,
    servicoId: r.servico_id ?? null,
  };
}

function paraContaPagar(s: any): ContaPagarRow {
  return {
    id: s.id,
    dataPagamento: s.data_pagamento,
    descricao: s.descricao,
    valor: s.valor,
    responsavel: s.responsavel,
    unidadeFaturamento: s.unidade_faturamento ?? null,
    servicoId: s.servico_id ?? null,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function porMes(impostos: { ano: number; mes: number; percentual: number }[]): Record<string, number> {
  const mapa: Record<string, number> = {};
  for (const i of impostos) mapa[`${i.ano}-${String(i.mes).padStart(2, "0")}`] = i.percentual;
  return mapa;
}

export default async function FaturamentoHortolandiaPage({
  searchParams,
}: {
  searchParams: Promise<{ unidade?: string; abrir?: string; empresa?: string }>;
}) {
  const supabaseAuth = await createClient();
  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  if (!user) redirect("/login");
  if (!(await podeAcessarFaturamentoHortolandia(user))) redirect("/painel");
  const ctx = await resolverUnidadeUsuario(user);
  if (!ctx) return <SemAcessoPainel />;

  const svc = createServiceClient();
  const hoje = obterDataHojeBrasil();
  const ano = hoje.getFullYear();
  const mes = hoje.getMonth() + 1;

  // Faturamento Unidades (decisão do Olver, 24/09): sempre UMA unidade por vez. Ordem pra
  // escolher: ?unidade= da URL; senão a unidade do lançamento do deep-link ?abrir= (popup de
  // vencidas e sino não sabem a unidade); senão a unidade padrão (Hortolândia) pra quem vê
  // todas, ou a própria unidade.
  const { unidade: unidadeParam, abrir, empresa } = await searchParams;
  const { data: unidadesTodas } = await svc.from("unidades").select("id, slug, nome").order("nome");
  const unidades = (unidadesTodas ?? []).filter((u) => podeVerUnidade(ctx, u.id));
  const unidadesOpcoes = unidades.map((u) => ({ id: u.id, nome: nomeUnidadeFaturamento(u) }));
  const veServicosEsp = await podeAcessarServicosEspecializados(user);
  const opcoesExtras = veServicosEsp ? [OPCAO_SERVICOS_ESP] : [];

  // Serviços Especializados: outra empresa, tabelas próprias. A checagem vem ANTES de qualquer consulta, para quem não
  // tem acesso não carregar dado nenhum nem digitando a URL.
  if (empresa === EMPRESA_SERVICOS_ESPECIALIZADOS) {
    if (!veServicosEsp) redirect(CAMINHO);
    const [receber, pagar, impostos] = await Promise.all([
      svc.from(TABELA_SE_RECEBER).select("*, clientes(id, nome)").order("data_vencimento", { ascending: true }),
      svc.from(TABELA_SE_PAGAR).select("*").order("data_pagamento", { ascending: false }),
      svc.from(TABELA_SE_IMPOSTOS).select("ano, mes, percentual"),
    ]);
    // Falha de leitura (inclusive tabela ainda não criada) não pode parecer "sem lançamentos".
    // Serviços e tipos vêm à parte: se a tabela ainda não existir (migration pendente), a tela segue como antes, só com um aviso.
    const [servicos, tipos] = await Promise.all([
      svc.from(TABELA_SE_SERVICOS).select("*, clientes(id, nome)").order("criado_em", { ascending: false }),
      svc.from(TABELA_SE_TIPOS).select("id, nome, ativo").order("nome", { ascending: true }),
    ]);
    const servicosIndisponivel = Boolean(servicos.error ?? tipos.error);
    if (servicosIndisponivel) console.error("[servicos-especializados] Serviços indisponíveis:", (servicos.error ?? tipos.error)?.message);
    const falha = receber.error ?? pagar.error ?? impostos.error;
    if (falha) {
      console.error("[servicos-especializados] Erro ao carregar o faturamento:", falha.message);
      return (
        <div className="p-6 md:p-8 max-w-7xl mx-auto">
          <h1 className="text-2xl font-bold text-gray-900 mb-3">Faturamento Unidades — {NOME_SERVICOS_ESPECIALIZADOS}</h1>
          <SeletorUnidade unidades={unidadesOpcoes} unidadeSel={null} basePath={CAMINHO} semTodas extras={[{ ...OPCAO_SERVICOS_ESP, ativo: true }]} />
          <p className="text-red-600 text-sm bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            Não foi possível carregar os lançamentos desta empresa. Tente novamente em instantes.
          </p>
        </div>
      );
    }
    const impostosSE = porMes(impostos.data ?? []);
    return (
      <FaturamentoHortolandiaPageClient
        key={EMPRESA_SERVICOS_ESPECIALIZADOS}
        apiBase={API_SERVICOS_ESPECIALIZADOS}
        unidadeId={null}
        nomeUnidade={NOME_SERVICOS_ESPECIALIZADOS}
        unidadesOpcoes={unidadesOpcoes}
        opcoesExtras={[{ ...OPCAO_SERVICOS_ESP, ativo: true }]}
        usaUnidadeFaturamento={false}
        somenteLeitura={false}
        rowsIniciais={(receber.data ?? []).map(paraContaReceber)}
        saidasIniciais={(pagar.data ?? []).map(paraContaPagar)}
        anoInicial={ano}
        mesInicial={mes}
        impostoInicial={impostosSE[`${ano}-${String(mes).padStart(2, "0")}`] ?? null}
        impostosPorMesInicial={impostosSE}
        servicosIniciais={servicosIndisponivel ? undefined : (servicos.data ?? []).map(paraServicoRow)}
        tiposIniciais={servicosIndisponivel ? undefined : (tipos.data ?? [])}
        servicosIndisponivel={servicosIndisponivel}
      />
    );
  }

  let unidadeId = unidades.find((u) => u.id === unidadeParam)?.id ?? null;
  if (!unidadeId && abrir) {
    const { data: contaAberta } = await svc.from("contas_receber_hortolandia").select("unidade_id").eq("id", abrir).maybeSingle();
    unidadeId = unidades.find((u) => u.id === contaAberta?.unidade_id)?.id ?? null;
  }
  if (!unidadeId) {
    unidadeId = ctx.todasUnidades
      ? (unidades.find((u) => u.slug === "monte-mor-hortolandia") ?? unidades[0])?.id ?? ctx.unidadeId
      : ctx.unidadeId;
  }
  const unidadeAtual = unidades.find((u) => u.id === unidadeId);

  const [{ data }, { data: saidas }, { data: imposto }, { data: todosImpostos }] = await Promise.all([
    svc
      .from("contas_receber_hortolandia")
      .select("*, clientes(id, nome)")
      .eq("unidade_id", unidadeId)
      .order("data_vencimento", { ascending: true }),
    svc.from("contas_pagar_hortolandia").select("*").eq("unidade_id", unidadeId).order("data_pagamento", { ascending: false }),
    svc
      .from("faturamento_hortolandia_impostos_mensais")
      .select("ano, mes, percentual, atualizado_em")
      .eq("unidade_id", unidadeId)
      .eq("ano", ano)
      .eq("mes", mes)
      .maybeSingle(),
    // Todos os meses já lançados — pra calcular o Valor Líquido por lançamento na tabela,
    // que mostra lançamentos de vários meses ao mesmo tempo (não só o mês selecionado acima).
    svc.from("faturamento_hortolandia_impostos_mensais").select("ano, mes, percentual").eq("unidade_id", unidadeId),
  ]);

  return (
    <FaturamentoHortolandiaPageClient
      key={unidadeId}
      apiBase="/api/faturamento-hortolandia"
      unidadeId={unidadeId}
      nomeUnidade={nomeUnidadeFaturamento(unidadeAtual)}
      unidadesOpcoes={unidadesOpcoes}
      opcoesExtras={opcoesExtras}
      usaUnidadeFaturamento={usaUnidadeFaturamento(unidadeAtual?.slug)}
      somenteLeitura={!ctx.todasUnidades}
      rowsIniciais={(data ?? []).map(paraContaReceber)}
      saidasIniciais={(saidas ?? []).map(paraContaPagar)}
      anoInicial={ano}
      mesInicial={mes}
      impostoInicial={imposto?.percentual ?? null}
      impostosPorMesInicial={porMes(todosImpostos ?? [])}
    />
  );
}
