"use client";

import { useEffect, useState } from "react";
import CampoMoeda from "@/components/ui/CampoMoeda";
import CampoUnidadeFaturamento from "@/components/ui/CampoUnidadeFaturamento";
import { ehUnidadeFaturamento, MSG_UNIDADE_FATURAMENTO_OBRIGATORIA } from "@/lib/unidadeFaturamento";
import type { ServicoRow } from "@/lib/servicosEspecializados";
import type { ContaReceberRow } from "./FaturamentoHortolandiaPageClient";

interface ClienteOpcao {
  id: string;
  nome: string;
  ativo?: boolean;
  unidade_id?: string;
  unidade_faturamento?: string | null;
}

// Pré-preenchimento do modo criação (ex.: lançamento vindo de uma Cobrança R&S). Ignorado na edição.
export type LancamentoInicial = Partial<Pick<FormState, "cliente_id" | "valor" | "data_vencimento" | "observacoes" | "unidade_faturamento">>;

interface Props {
  // null = empresa que não é unidade (Serviços Especializados): clientes das duas unidades e nada de unidade_id no corpo.
  unidadeId: string | null;
  apiBase?: string;
  // Só a unidade Monte Mor/Hortolândia usa o campo; SBC não mostra nem envia.
  usaUnidadeFaturamento: boolean;
  // Aba aberta na tela — sugestão na criação quando o cliente ainda não tem unidade de faturamento (editável).
  unidadeFaturamentoPadrao: string;
  // Só a Serviços Especializados passa a lista: o serviço/orçamento é obrigatório e define o cliente da entrada.
  servicos?: ServicoRow[];
  conta: ContaReceberRow | null;
  inicial?: LancamentoInicial;
  onClose: () => void;
  onSalva: (row: ContaReceberRow) => void;
  onExcluida: (id: string) => void;
}

interface FormState {
  cliente_id: string;
  servico_id: string;
  numero_nf: string;
  valor: number;
  data_vencimento: string;
  data_pagamento: string;
  data_emissao_nf: string;
  status: "pendente" | "pago" | "cancelado";
  observacoes: string;
  unidade_faturamento: string;
}

function estadoInicial(conta: ContaReceberRow | null, inicial?: LancamentoInicial): FormState {
  if (!conta && inicial) {
    return { ...estadoInicial(null), ...inicial };
  }
  return {
    cliente_id: conta?.clienteId ?? "",
    servico_id: conta?.servicoId ?? "",
    numero_nf: conta?.numeroNf ?? "",
    valor: conta?.valor ?? 0,
    data_vencimento: conta?.dataVencimento ?? "",
    data_pagamento: conta?.dataPagamento ?? "",
    data_emissao_nf: conta?.dataEmissaoNf ?? "",
    status: (conta?.status as FormState["status"]) ?? "pendente",
    observacoes: conta?.observacoes ?? "",
    unidade_faturamento: conta?.unidadeFaturamento ?? "",
  };
}

export default function ModalContaReceberHortolandia({ unidadeId, apiBase = "/api/faturamento-hortolandia", usaUnidadeFaturamento, unidadeFaturamentoPadrao, servicos, conta, inicial, onClose, onSalva, onExcluida }: Props) {
  const [clientes, setClientes] = useState<ClienteOpcao[]>([]);
  const [form, setForm] = useState<FormState>(estadoInicial(conta, inicial));
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Só serviços não cancelados (mais o do próprio lançamento, se ele foi cancelado depois, para a edição continuar mostrando).
  const servicosDisponiveis = (servicos ?? []).filter((s) => s.situacao !== "cancelado" || s.id === conta?.servicoId);
  const servicoEscolhido = servicos?.find((s) => s.id === form.servico_id) ?? null;

  useEffect(() => {
    // Com serviço, o cliente é o do serviço: não precisa da lista de clientes.
    if (servicos) return;
    // Sem unidade: todos os ativos, mantendo na lista o cliente do lançamento aberto mesmo que tenha ficado inativo.
    fetch(unidadeId ? "/api/clientes" : `/api/clientes?ativos=1${conta ? `&incluir=${conta.clienteId}` : ""}`)
      .then((r) => r.json())
      // Só clientes da unidade do faturamento aberto — a API recusa cliente de outra unidade.
      .then((j) =>
        setClientes(
          (j.data ?? []).filter((c: ClienteOpcao) => (unidadeId ? c.ativo !== false && c.unidade_id === unidadeId : true))
        )
      )
      .catch(() => setClientes([]));
  }, [unidadeId, conta, servicos]);

  // Criação: o lançamento guarda a unidade de faturamento do cliente no momento (snapshot, editável aqui). Cliente sem unidade definida
  // cai na aba aberta; se a aba for "A definir" fica em branco e o campo obrigatório pede para escolher.
  useEffect(() => {
    if (conta || !usaUnidadeFaturamento) return;
    setForm((f) => {
      if (f.unidade_faturamento) return f;
      const doCliente = clientes.find((c) => c.id === f.cliente_id)?.unidade_faturamento;
      const valor = ehUnidadeFaturamento(doCliente) ? doCliente : unidadeFaturamentoPadrao;
      return valor ? { ...f, unidade_faturamento: valor } : f;
    });
  }, [clientes, conta, usaUnidadeFaturamento, unidadeFaturamentoPadrao]);

  function set<K extends keyof FormState>(campo: K, valor: FormState[K]) {
    setForm((f) => ({ ...f, [campo]: valor }));
  }

  async function salvar() {
    if (servicos && !form.servico_id) return setErro("Escolha o serviço deste lançamento.");
    if (!form.cliente_id) return setErro("Selecione um cliente.");
    if (!form.data_vencimento) return setErro("Informe o vencimento.");
    if (usaUnidadeFaturamento && !conta && !form.unidade_faturamento) return setErro(MSG_UNIDADE_FATURAMENTO_OBRIGATORIA);
    setSalvando(true);
    setErro(null);
    try {
      const payload = {
        cliente_id: form.cliente_id,
        ...(servicos ? { servico_id: form.servico_id } : {}),
        numero_nf: form.numero_nf || null,
        valor: form.valor,
        data_vencimento: form.data_vencimento,
        data_pagamento: form.data_pagamento || null,
        data_emissao_nf: form.data_emissao_nf || null,
        status: form.status,
        observacoes: form.observacoes || null,
        // Na edição, vazio volta para "a definir"; SBC não envia o campo.
        ...(usaUnidadeFaturamento ? { unidade_faturamento: form.unidade_faturamento || null } : {}),
      };
      const res = await fetch(conta ? `${apiBase}/${conta.id}` : apiBase, {
        method: conta ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        // Unidade só na criação — a edição nunca troca a unidade do lançamento.
        body: JSON.stringify(conta || !unidadeId ? payload : { ...payload, unidade_id: unidadeId }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErro(json.error ?? "Erro ao salvar.");
        return;
      }
      const c = json.data;
      onSalva({
        id: c.id,
        clienteId: c.cliente_id,
        servicoId: c.servico_id ?? null,
        clienteNome: (Array.isArray(c.clientes) ? c.clientes[0]?.nome : c.clientes?.nome) ?? "—",
        numeroNf: c.numero_nf,
        valor: c.valor,
        dataVencimento: c.data_vencimento,
        dataPagamento: c.data_pagamento,
        dataEmissaoNf: c.data_emissao_nf,
        status: c.status,
        observacoes: c.observacoes,
        impostoPercentualManual: c.imposto_percentual_manual,
        unidadeFaturamento: c.unidade_faturamento ?? null,
      });
    } finally {
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!conta) return;
    if (!confirm("Excluir este lançamento de contas a receber? Essa ação não pode ser desfeita.")) return;
    setExcluindo(true);
    setErro(null);
    try {
      const res = await fetch(`${apiBase}/${conta.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) {
        setErro(json.error ?? "Erro ao excluir.");
        return;
      }
      onExcluida(conta.id);
    } finally {
      setExcluindo(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">
              {conta ? "Editar lançamento" : "Novo lançamento"} — Contas a Receber
            </h2>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">
              ×
            </button>
          </div>

          {erro && <div className="bg-red-50 text-red-700 text-sm rounded-lg px-3 py-2">{erro}</div>}

          {servicos && (
            <div>
              <label className="label">Serviço / orçamento *</label>
              <select
                className="input-field"
                value={form.servico_id}
                onChange={(e) => {
                  const escolhido = servicos.find((s) => s.id === e.target.value);
                  // O cliente da entrada é sempre o do serviço.
                  setForm((f) => ({ ...f, servico_id: e.target.value, cliente_id: escolhido?.clienteId ?? f.cliente_id }));
                }}
              >
                <option value="">Selecione...</option>
                {servicosDisponiveis.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nome} — {s.clienteNome}
                  </option>
                ))}
              </select>
              {!conta?.servicoId && conta && (
                <p className="text-xs text-amber-700 mt-1">Lançamento antigo sem serviço: escolha o serviço para poder salvar.</p>
              )}
            </div>
          )}

          <div>
            <label className="label">Cliente *</label>
            {servicos ? (
              <input
                type="text"
                className="input-field"
                readOnly
                value={servicoEscolhido?.clienteNome ?? ""}
                placeholder="Definido pelo serviço"
              />
            ) : (
            <select
              className="input-field"
              value={form.cliente_id}
              onChange={(e) => {
                const id = e.target.value;
                set("cliente_id", id);
                // Troca de cliente na criação: acompanha a unidade de faturamento do novo cliente, se ela estiver definida.
                const doCliente = clientes.find((c) => c.id === id)?.unidade_faturamento;
                if (!conta && usaUnidadeFaturamento && ehUnidadeFaturamento(doCliente)) set("unidade_faturamento", doCliente);
              }}
            >
              <option value="">Selecione...</option>
              {clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Nº NF</label>
              <input
                type="text"
                className="input-field"
                value={form.numero_nf}
                onChange={(e) => set("numero_nf", e.target.value)}
              />
            </div>
            <div>
              <label className="label">Status</label>
              <select
                className="input-field"
                value={form.status}
                onChange={(e) => set("status", e.target.value as FormState["status"])}
              >
                <option value="pendente">Pendente</option>
                <option value="pago">Pago</option>
                <option value="cancelado">Cancelado</option>
              </select>
            </div>
          </div>

          <div>
            <label className="label">Valor (R$) *</label>
            <CampoMoeda
              value={form.valor}
              onChange={(v) => set("valor", v)}
              className="input-field"
              placeholder="0,00"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Vencimento *</label>
              <input
                type="date"
                className="input-field"
                value={form.data_vencimento}
                onChange={(e) => set("data_vencimento", e.target.value)}
              />
            </div>
            <div>
              <label className="label">Emissão NF/Acordo</label>
              <input
                type="date"
                className="input-field"
                value={form.data_emissao_nf}
                onChange={(e) => set("data_emissao_nf", e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="label">Pagamento</label>
            <input
              type="date"
              className="input-field"
              value={form.data_pagamento}
              onChange={(e) => set("data_pagamento", e.target.value)}
            />
          </div>

          {usaUnidadeFaturamento && (
            <CampoUnidadeFaturamento
              value={form.unidade_faturamento}
              onChange={(v) => set("unidade_faturamento", v)}
              obrigatorio={!conta}
            />
          )}

          <div>
            <label className="label">Observações</label>
            <textarea
              className="input-field"
              rows={2}
              value={form.observacoes}
              onChange={(e) => set("observacoes", e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            {conta ? (
              <button
                onClick={excluir}
                disabled={excluindo || salvando}
                className="text-red-600 hover:text-red-800 text-sm font-medium disabled:opacity-50"
              >
                {excluindo ? "Excluindo..." : "Excluir"}
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button onClick={onClose} className="btn-outline">
                Cancelar
              </button>
              <button onClick={salvar} disabled={salvando} className="btn-primary">
                {salvando ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
