"use client";

import { Fragment, useMemo, useState } from "react";
import type { ContaPagarRow, ContaReceberRow } from "./FaturamentoHortolandiaPageClient";
import { filtrarEntradas, filtrarSaidas, rotuloMes, type BaseData, type Periodo } from "@/lib/faturamentoUnidadesFiltros";
import type { ServicoRow, TipoServicoRow } from "@/lib/servicosEspecializados";
import {
  calcularLucroPorServico,
  destaqueDoServico,
  ROTULO_SITUACAO_SERVICO,
  type LinhaLucro,
  type SituacaoServico,
} from "@/lib/servicosEspecializadosLucro";

interface Props {
  servicos: ServicoRow[];
  tipos: TipoServicoRow[];
  // Lançamentos de TODOS os meses (sem os filtros das outras abas).
  entradas: ContaReceberRow[];
  saidas: ContaPagarRow[];
  impostosPorMes: Record<string, number>;
  // Período escolhido nos filtros da tela (mês ou De/Até). null = acumulado de cada serviço, em qualquer mês.
  periodo: Periodo | null;
  baseData: BaseData;
  somenteLeitura: boolean;
  onEditarServico: (s: ServicoRow) => void;
  onEditarEntrada: (e: ContaReceberRow) => void;
  onEditarSaida: (s: ContaPagarRow) => void;
}

function moeda(v: number | null): string {
  return v != null ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—";
}

function data(iso: string | null): string {
  if (!iso) return "—";
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(a, m - 1, d).toLocaleDateString("pt-BR");
}

const COR_SITUACAO: Record<SituacaoServico, { bg: string; color: string }> = {
  em_andamento: { bg: "#DBEAFE", color: "#1E40AF" },
  concluido: { bg: "#DCFCE7", color: "#166534" },
  cancelado: { bg: "#F3F4F6", color: "#6B7280" },
};

const ROTULO_STATUS: Record<string, string> = { pendente: "Pendente", pago: "Pago", cancelado: "Cancelado" };

function rotuloPeriodo(p: Periodo): string {
  return p.tipo === "mes" ? `mês ${rotuloMes(p.chave)}` : `período ${p.de ? data(p.de) : "início"} a ${p.ate ? data(p.ate) : "sem fim"}`;
}

export default function ServicosEspAba({
  servicos,
  tipos,
  entradas,
  saidas,
  impostosPorMes,
  periodo,
  baseData,
  somenteLeitura,
  onEditarServico,
  onEditarEntrada,
  onEditarSaida,
}: Props) {
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [filtroSituacao, setFiltroSituacao] = useState<"todas" | SituacaoServico>("todas");
  const [aberto, setAberto] = useState<string | null>(null);

  const nomeTipo = useMemo(() => new Map(tipos.map((t) => [t.id, t.nome])), [tipos]);
  const idsConhecidos = useMemo(() => new Set(servicos.map((s) => s.id)), [servicos]);

  // Acumulado (qualquer mês): base do destaque e do que a tela mostra sem período. Com período ligado, o que se mostra é só o recorte.
  const acumulado = useMemo(() => calcularLucroPorServico(servicos, entradas, saidas, impostosPorMes), [servicos, entradas, saidas, impostosPorMes]);

  // Mesma data de caixa dos cards: entrada pelo vencimento (ou emissão, se a tela estiver nessa base) e saída pela data de pagamento.
  const entradasNoPeriodo = useMemo(
    () =>
      periodo
        ? filtrarEntradas(entradas, { busca: "", clienteId: "todos", periodo, base: baseData }).filter((e) => e.status !== "cancelado")
        : entradas,
    [entradas, periodo, baseData]
  );
  const saidasNoPeriodo = useMemo(
    () => (periodo ? filtrarSaidas(saidas, { busca: "", responsavel: "todos", periodo }) : saidas),
    [saidas, periodo]
  );
  const exibido = useMemo(
    () => (periodo ? calcularLucroPorServico(servicos, entradasNoPeriodo, saidasNoPeriodo, impostosPorMes) : acumulado),
    [periodo, servicos, entradasNoPeriodo, saidasNoPeriodo, impostosPorMes, acumulado]
  );

  const filtrosDeServico = filtroTipo !== "todos" || filtroSituacao !== "todas";
  const linhasVisiveis = servicos
    .map((s, i) => ({ s, l: exibido.linhas[i], ac: acumulado.linhas[i] }))
    .filter(({ s }) => (filtroTipo === "todos" || s.tipoId === filtroTipo) && (filtroSituacao === "todas" || s.situacao === filtroSituacao))
    // Com período ligado, serviço sem nenhum movimento no recorte só poluiria a tabela.
    .filter(({ l }) => !periodo || l.qtdEntradas + l.qtdSaidas > 0);
  const mostrarSemServico = !filtrosDeServico && exibido.semServico.qtdEntradas + exibido.semServico.qtdSaidas > 0;

  // TOTAL: fecha com os cards quando o período está ligado e não há filtro de tipo/situação. Com filtro, soma só o que está na tela.
  const total = useMemo(() => {
    if (!filtrosDeServico) return exibido.total;
    const ids = new Set(linhasVisiveis.map(({ s }) => s.id));
    const pertence = (id: string | null | undefined) => (id ? ids.has(id) : false);
    return calcularLucroPorServico(
      linhasVisiveis.map(({ s }) => s),
      entradasNoPeriodo.filter((e) => pertence(e.servicoId)),
      saidasNoPeriodo.filter((s) => pertence(s.servicoId)),
      impostosPorMes
    ).total;
  }, [filtrosDeServico, exibido.total, linhasVisiveis, entradasNoPeriodo, saidasNoPeriodo, impostosPorMes]);

  function celulasValores(l: LinhaLucro) {
    const lucroBase = l.lucro ?? null;
    const cor = lucroBase == null ? "#6B7280" : lucroBase < 0 ? "#991B1B" : "#166534";
    return (
      <>
        <td className="py-2 px-3 text-right">{moeda(l.recebido)}</td>
        <td className="py-2 px-3 text-right">{moeda(l.aReceber)}</td>
        <td className="py-2 px-3 text-right text-[#991B1B]">{moeda(l.custos)}</td>
        <td className="py-2 px-3 text-right text-gray-600">
          {l.entradasSemImposto > 0 ? `${moeda(l.imposto)}*` : moeda(l.imposto)}
        </td>
        <td className="py-2 px-3 text-right text-gray-600">{moeda(l.lucroBruto)}</td>
        <td
          className="py-2 px-3 text-right font-semibold"
          style={{ color: cor }}
          title={l.lucro == null ? `Falta imposto em ${l.entradasSemImposto} entrada(s): lucro líquido não calculado.` : undefined}
        >
          {l.lucro != null ? moeda(l.lucro) : "—"}
        </td>
      </>
    );
  }

  function detalhe(titulo: string, entradasDoServico: ContaReceberRow[], saidasDoServico: ContaPagarRow[], dica?: string) {
    return (
      <tr className="bg-gray-50 border-b border-gray-100">
        <td colSpan={11} className="px-4 py-3">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{titulo}</p>
          {dica && <p className="text-xs text-amber-700 mb-2">{dica}</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="text-xs font-semibold text-gray-600 mb-1">Entradas ({entradasDoServico.length})</p>
              {entradasDoServico.length === 0 ? (
                <p className="text-xs text-gray-400">Nenhuma entrada.</p>
              ) : (
                <ul className="text-xs divide-y divide-gray-200">
                  {entradasDoServico.map((e) => (
                    <li
                      key={e.id}
                      onClick={somenteLeitura ? undefined : () => onEditarEntrada(e)}
                      className={`flex justify-between gap-2 py-1 ${somenteLeitura ? "" : "cursor-pointer hover:bg-gray-100"}`}
                    >
                      <span className={e.status === "cancelado" ? "line-through text-gray-400" : "text-gray-700"}>
                        {data(e.dataVencimento)} · {e.numeroNf ? `NF ${e.numeroNf} · ` : ""}
                        {ROTULO_STATUS[e.status]}
                      </span>
                      <span className="font-medium">{moeda(e.valor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-600 mb-1">Saídas / custos ({saidasDoServico.length})</p>
              {saidasDoServico.length === 0 ? (
                <p className="text-xs text-gray-400">Nenhuma saída.</p>
              ) : (
                <ul className="text-xs divide-y divide-gray-200">
                  {saidasDoServico.map((s) => (
                    <li
                      key={s.id}
                      onClick={somenteLeitura ? undefined : () => onEditarSaida(s)}
                      className={`flex justify-between gap-2 py-1 ${somenteLeitura ? "" : "cursor-pointer hover:bg-gray-100"}`}
                    >
                      <span className="text-gray-700">
                        {data(s.dataPagamento)} · {s.descricao} ({s.responsavel})
                      </span>
                      <span className="font-medium text-[#991B1B]">{moeda(s.valor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </td>
      </tr>
    );
  }

  const entradasDe = (id: string | null) => {
    const base = periodo ? entradasNoPeriodo : entradas;
    return base.filter((e) => (id ? e.servicoId === id : !e.servicoId || !idsConhecidos.has(e.servicoId)));
  };
  const saidasDe = (id: string | null) => {
    const base = periodo ? saidasNoPeriodo : saidas;
    return base.filter((s) => (id ? s.servicoId === id : !s.servicoId || !idsConhecidos.has(s.servicoId)));
  };

  return (
    <>
      <div className="card p-4 mb-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Tipo</label>
            <select className="input-field" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
              <option value="todos">Todos</option>
              {tipos.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome}
                  {t.ativo ? "" : " (inativo)"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Situação</label>
            <select className="input-field" value={filtroSituacao} onChange={(e) => setFiltroSituacao(e.target.value as typeof filtroSituacao)}>
              <option value="todas">Todas</option>
              {(Object.keys(ROTULO_SITUACAO_SERVICO) as SituacaoServico[]).map((s) => (
                <option key={s} value={s}>
                  {ROTULO_SITUACAO_SERVICO[s]}
                </option>
              ))}
            </select>
          </div>
          <p className="col-span-2 text-xs text-gray-500">
            Período: use o <strong>Mês</strong> ou <strong>De/Até</strong> dos filtros acima. Sem período, cada serviço soma todas as suas
            entradas e saídas, de qualquer mês.
          </p>
        </div>
        {periodo ? (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-3">
            ⚠ Lucro parcial no período: só entram as entradas (por {baseData === "emissao" ? "emissão" : "vencimento"}) e as saídas (por data de
            pagamento) do {rotuloPeriodo(periodo)}. Para o lucro completo de cada serviço, limpe o período.
          </p>
        ) : (
          <p className="text-xs text-gray-500 mt-3">Acumulado de cada serviço (todos os meses). A linha TOTAL fecha com os cards quando o período está ligado.</p>
        )}
        {filtrosDeServico && <p className="text-xs text-gray-500 mt-2">Filtro de tipo/situação ligado: o TOTAL soma só as linhas visíveis.</p>}
        <p className="text-xs text-gray-400 mt-2">
          Lucro = entradas (recebido + a receber, sem canceladas) menos o imposto de cada entrada, menos as saídas do serviço. * = falta o imposto de
          alguma entrada (lucro líquido não calculado; o lucro bruto não usa imposto).
        </p>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-500 border-b border-gray-200">
              <th className="py-2 px-3">Serviço</th>
              <th className="py-2 px-3">Tipo</th>
              <th className="py-2 px-3">Cliente</th>
              <th className="py-2 px-3">Situação</th>
              <th className="py-2 px-3 text-right">Orçado</th>
              <th className="py-2 px-3 text-right">Recebido</th>
              <th className="py-2 px-3 text-right">A receber</th>
              <th className="py-2 px-3 text-right">Custos</th>
              <th className="py-2 px-3 text-right">Imposto</th>
              <th className="py-2 px-3 text-right">Lucro bruto</th>
              <th className="py-2 px-3 text-right">Lucro</th>
            </tr>
          </thead>
          <tbody>
            {linhasVisiveis.map(({ s, l, ac }) => {
              const destaque = destaqueDoServico(s.situacao, ac);
              const cor = COR_SITUACAO[s.situacao];
              return (
                <Fragment key={s.id}>
                  <tr
                    onClick={() => setAberto(aberto === s.id ? null : s.id)}
                    className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer"
                    style={destaque ? { background: destaque === "sem_entrada" ? "#FEF2F2" : "#FFFBEB" } : undefined}
                  >
                    <td className="py-2 px-3 font-medium text-gray-900">
                      {s.nome}
                      {destaque === "a_receber" && (
                        <span className="block text-xs font-semibold text-amber-700">Concluído com {moeda(ac.aReceber)} a receber</span>
                      )}
                      {destaque === "sem_entrada" && (
                        <span className="block text-xs font-semibold text-red-700">Concluído sem nenhuma entrada lançada</span>
                      )}
                      {!somenteLeitura && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditarServico(s);
                          }}
                          className="block text-xs text-gray-500 underline hover:text-gray-800"
                        >
                          Editar serviço
                        </button>
                      )}
                    </td>
                    <td className="py-2 px-3 text-gray-600">{nomeTipo.get(s.tipoId) ?? "—"}</td>
                    <td className="py-2 px-3 text-gray-600">{s.clienteNome}</td>
                    <td className="py-2 px-3">
                      <span className="px-2 py-1 rounded-full text-xs font-medium" style={{ backgroundColor: cor.bg, color: cor.color }}>
                        {ROTULO_SITUACAO_SERVICO[s.situacao]}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right">{moeda(s.valorOrcado)}</td>
                    {celulasValores(l)}
                  </tr>
                  {aberto === s.id && detalhe(s.nome, entradasDe(s.id), saidasDe(s.id))}
                </Fragment>
              );
            })}

            {mostrarSemServico && (
              <>
                <tr
                  onClick={() => setAberto(aberto === "__sem__" ? null : "__sem__")}
                  className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer italic"
                >
                  <td className="py-2 px-3 font-medium text-gray-700">Sem serviço</td>
                  <td className="py-2 px-3 text-gray-400">—</td>
                  <td className="py-2 px-3 text-gray-400">—</td>
                  <td className="py-2 px-3 text-gray-400">—</td>
                  <td className="py-2 px-3 text-right text-gray-400">—</td>
                  {celulasValores(exibido.semServico)}
                </tr>
                {aberto === "__sem__" &&
                  detalhe(
                    "Sem serviço (lançamentos antigos)",
                    entradasDe(null),
                    saidasDe(null),
                    somenteLeitura ? undefined : "Abra o lançamento e escolha o serviço para ligá-lo."
                  )}
              </>
            )}

            {linhasVisiveis.length === 0 && !mostrarSemServico && (
              <tr>
                <td colSpan={11} className="py-8 text-center text-gray-400">
                  {servicos.length === 0 ? "Nenhum serviço cadastrado ainda. Use “Novo serviço”." : "Nenhum serviço para os filtros aplicados."}
                </td>
              </tr>
            )}
          </tbody>
          {(linhasVisiveis.length > 0 || mostrarSemServico) && (
            <tfoot>
              <tr className="border-t border-gray-200 font-semibold text-gray-900">
                <td className="py-2 px-3" colSpan={4}>
                  TOTAL
                </td>
                <td className="py-2 px-3 text-right">{moeda(linhasVisiveis.reduce((soma, { s }) => soma + s.valorOrcado, 0))}</td>
                {celulasValores(total)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}
