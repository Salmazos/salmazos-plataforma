"use client";

import { useEffect, useState } from "react";
import CampoMoeda from "@/components/ui/CampoMoeda";
import { API_SERVICOS_ESPECIALIZADOS, paraServicoRow, type ServicoRow, type TipoServicoRow } from "@/lib/servicosEspecializados";
import { ROTULO_SITUACAO_SERVICO, type SituacaoServico } from "@/lib/servicosEspecializadosLucro";

interface ClienteOpcao {
  id: string;
  nome: string;
}

interface Props {
  servico: ServicoRow | null;
  tipos: TipoServicoRow[];
  // O cliente não troca se o serviço já tem entradas (toda entrada é do cliente do serviço) — a API também recusa.
  temEntradas: boolean;
  onClose: () => void;
  onSalvo: (row: ServicoRow) => void;
  onExcluido: (id: string) => void;
}

interface FormState {
  nome: string;
  tipo_id: string;
  cliente_id: string;
  valor_orcado: number;
  observacoes: string;
  situacao: SituacaoServico;
}

export default function ModalServicoEsp({ servico, tipos, temEntradas, onClose, onSalvo, onExcluido }: Props) {
  const [clientes, setClientes] = useState<ClienteOpcao[]>([]);
  const [form, setForm] = useState<FormState>({
    nome: servico?.nome ?? "",
    tipo_id: servico?.tipoId ?? "",
    cliente_id: servico?.clienteId ?? "",
    valor_orcado: servico?.valorOrcado ?? 0,
    observacoes: servico?.observacoes ?? "",
    situacao: servico?.situacao ?? "em_andamento",
  });
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    // Clientes ativos das duas unidades; o do serviço aberto fica na lista mesmo que tenha sido inativado depois.
    fetch(`/api/clientes?ativos=1${servico ? `&incluir=${servico.clienteId}` : ""}`)
      .then((r) => r.json())
      .then((j) => setClientes(j.data ?? []))
      .catch(() => setClientes([]));
  }, [servico]);

  // Tipo novo só entre os ativos; o tipo atual do serviço aparece mesmo se foi inativado depois.
  const tiposDisponiveis = tipos.filter((t) => t.ativo || t.id === servico?.tipoId);

  function set<K extends keyof FormState>(campo: K, valor: FormState[K]) {
    setForm((f) => ({ ...f, [campo]: valor }));
  }

  async function salvar() {
    if (!form.nome.trim()) return setErro("Informe o nome do serviço.");
    if (!form.tipo_id) return setErro("Escolha o tipo de serviço.");
    if (!form.cliente_id) return setErro("Selecione o cliente.");
    if (!(form.valor_orcado > 0)) return setErro("O valor orçado deve ser maior que zero.");
    setSalvando(true);
    setErro(null);
    try {
      const res = await fetch(servico ? `${API_SERVICOS_ESPECIALIZADOS}/servicos/${servico.id}` : `${API_SERVICOS_ESPECIALIZADOS}/servicos`, {
        method: servico ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome: form.nome.trim(),
          tipo_id: form.tipo_id,
          cliente_id: form.cliente_id,
          valor_orcado: form.valor_orcado,
          observacoes: form.observacoes.trim() || null,
          situacao: form.situacao,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErro(json.error ?? "Erro ao salvar.");
        return;
      }
      onSalvo(paraServicoRow(json.data));
    } finally {
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!servico) return;
    if (!confirm("Excluir este serviço? Só é possível se ele não tiver lançamentos. Essa ação não pode ser desfeita.")) return;
    setExcluindo(true);
    setErro(null);
    try {
      const res = await fetch(`${API_SERVICOS_ESPECIALIZADOS}/servicos/${servico.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) {
        setErro(json.error ?? "Erro ao excluir.");
        return;
      }
      onExcluido(servico.id);
    } finally {
      setExcluindo(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">{servico ? "Editar serviço" : "Novo serviço"} / orçamento</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">
              ×
            </button>
          </div>

          {erro && <div className="bg-red-50 text-red-700 text-sm rounded-lg px-3 py-2">{erro}</div>}

          <div>
            <label className="label">Nome *</label>
            <input
              type="text"
              className="input-field"
              value={form.nome}
              onChange={(e) => set("nome", e.target.value)}
              placeholder="Ex: Instalação elétrica do galpão"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Tipo *</label>
              <select className="input-field" value={form.tipo_id} onChange={(e) => set("tipo_id", e.target.value)}>
                <option value="">Selecione...</option>
                {tiposDisponiveis.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                    {t.ativo ? "" : " (inativo)"}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Situação</label>
              <select className="input-field" value={form.situacao} onChange={(e) => set("situacao", e.target.value as SituacaoServico)}>
                {(Object.keys(ROTULO_SITUACAO_SERVICO) as SituacaoServico[]).map((s) => (
                  <option key={s} value={s}>
                    {ROTULO_SITUACAO_SERVICO[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="label">Cliente *</label>
            <select
              className="input-field disabled:opacity-60"
              value={form.cliente_id}
              onChange={(e) => set("cliente_id", e.target.value)}
              disabled={temEntradas}
            >
              <option value="">Selecione...</option>
              {clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
            {temEntradas && <p className="text-xs text-gray-500 mt-1">O cliente não pode ser trocado: o serviço já tem entradas lançadas.</p>}
          </div>

          <div>
            <label className="label">Valor orçado (R$) *</label>
            <CampoMoeda value={form.valor_orcado} onChange={(v) => set("valor_orcado", v)} className="input-field" placeholder="0,00" />
          </div>

          <div>
            <label className="label">Observações</label>
            <textarea className="input-field" rows={2} value={form.observacoes} onChange={(e) => set("observacoes", e.target.value)} />
          </div>

          <div className="flex items-center justify-between pt-2">
            {servico ? (
              <button
                onClick={excluir}
                disabled={excluindo || salvando}
                className="text-red-600 hover:text-red-800 text-sm font-medium disabled:opacity-50"
                title="Só exclui serviço sem lançamentos; com lançamentos, marque como Cancelado"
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
