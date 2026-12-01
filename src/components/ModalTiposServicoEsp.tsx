"use client";

import { useState } from "react";
import { API_SERVICOS_ESPECIALIZADOS, type TipoServicoRow } from "@/lib/servicosEspecializados";

interface Props {
  tipos: TipoServicoRow[];
  // Quantos serviços usam cada tipo (tipo em uso nunca é apagado, só inativado).
  usoPorTipo: Record<string, number>;
  onClose: () => void;
  onMudou: (tipos: TipoServicoRow[]) => void;
}

// Gestão dos tipos de serviço pelo próprio Ölver: criar, renomear, inativar/reativar e apagar (só tipo sem uso).
export default function ModalTiposServicoEsp({ tipos: tiposIniciais, usoPorTipo, onClose, onMudou }: Props) {
  const [tipos, setTipos] = useState(tiposIniciais);
  const [novo, setNovo] = useState("");
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [nomeEdicao, setNomeEdicao] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function aplicar(proximos: TipoServicoRow[]) {
    const ordenados = [...proximos].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    setTipos(ordenados);
    onMudou(ordenados);
  }

  async function chamar(url: string, metodo: string, corpo?: unknown) {
    setOcupado(true);
    setErro(null);
    try {
      const res = await fetch(url, {
        method: metodo,
        headers: { "Content-Type": "application/json" },
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
      const json = await res.json();
      if (!res.ok) {
        setErro(json.error ?? "Erro ao salvar.");
        return null;
      }
      return json;
    } catch {
      setErro("Erro de conexão. Tente novamente.");
      return null;
    } finally {
      setOcupado(false);
    }
  }

  async function criar() {
    if (!novo.trim()) return setErro("Informe o nome do tipo.");
    const json = await chamar(`${API_SERVICOS_ESPECIALIZADOS}/tipos`, "POST", { nome: novo.trim() });
    if (json) {
      aplicar([...tipos, { id: json.data.id, nome: json.data.nome, ativo: json.data.ativo }]);
      setNovo("");
    }
  }

  async function renomear(t: TipoServicoRow) {
    const json = await chamar(`${API_SERVICOS_ESPECIALIZADOS}/tipos/${t.id}`, "PATCH", { nome: nomeEdicao.trim() });
    if (json) {
      aplicar(tipos.map((x) => (x.id === t.id ? { ...x, nome: json.data.nome } : x)));
      setEditandoId(null);
    }
  }

  async function alternarAtivo(t: TipoServicoRow) {
    const json = await chamar(`${API_SERVICOS_ESPECIALIZADOS}/tipos/${t.id}`, "PATCH", { ativo: !t.ativo });
    if (json) aplicar(tipos.map((x) => (x.id === t.id ? { ...x, ativo: json.data.ativo } : x)));
  }

  async function apagar(t: TipoServicoRow) {
    if (!confirm(`Apagar o tipo "${t.nome}"? Essa ação não pode ser desfeita.`)) return;
    const json = await chamar(`${API_SERVICOS_ESPECIALIZADOS}/tipos/${t.id}`, "DELETE");
    if (json) aplicar(tipos.filter((x) => x.id !== t.id));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">Tipos de serviço</h2>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">
              ×
            </button>
          </div>

          {erro && <div className="bg-red-50 text-red-700 text-sm rounded-lg px-3 py-2">{erro}</div>}

          <div className="flex gap-2">
            <input
              type="text"
              className="input-field"
              value={novo}
              onChange={(e) => setNovo(e.target.value)}
              placeholder="Novo tipo (ex: Hidráulica)"
              onKeyDown={(e) => e.key === "Enter" && !ocupado && criar()}
            />
            <button onClick={criar} disabled={ocupado} className="btn-primary" style={{ whiteSpace: "nowrap" }}>
              Adicionar
            </button>
          </div>

          <ul className="divide-y divide-gray-100 border border-gray-200 rounded-lg">
            {tipos.map((t) => {
              const uso = usoPorTipo[t.id] ?? 0;
              return (
                <li key={t.id} className="flex items-center gap-2 px-3 py-2">
                  {editandoId === t.id ? (
                    <>
                      <input
                        type="text"
                        className="input-field"
                        value={nomeEdicao}
                        onChange={(e) => setNomeEdicao(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && !ocupado && renomear(t)}
                        autoFocus
                      />
                      <button onClick={() => renomear(t)} disabled={ocupado} className="btn-primary" style={{ padding: "4px 10px", fontSize: 12 }}>
                        Salvar
                      </button>
                      <button onClick={() => setEditandoId(null)} className="btn-outline" style={{ padding: "4px 10px", fontSize: 12 }}>
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <>
                      <span className={`flex-1 text-sm ${t.ativo ? "text-gray-900 font-medium" : "text-gray-400 line-through"}`}>{t.nome}</span>
                      <span className="text-xs text-gray-400">{uso} serviço(s)</span>
                      <button
                        onClick={() => {
                          setEditandoId(t.id);
                          setNomeEdicao(t.nome);
                          setErro(null);
                        }}
                        className="text-xs text-gray-600 hover:text-gray-900 underline"
                      >
                        Renomear
                      </button>
                      <button onClick={() => alternarAtivo(t)} disabled={ocupado} className="text-xs text-gray-600 hover:text-gray-900 underline">
                        {t.ativo ? "Inativar" : "Reativar"}
                      </button>
                      {uso === 0 && (
                        <button onClick={() => apagar(t)} disabled={ocupado} className="text-xs text-red-600 hover:text-red-800 underline">
                          Apagar
                        </button>
                      )}
                    </>
                  )}
                </li>
              );
            })}
            {tipos.length === 0 && <li className="px-3 py-4 text-center text-sm text-gray-400">Nenhum tipo cadastrado.</li>}
          </ul>
          <p className="text-xs text-gray-500">
            Tipo inativo some da lista de novos serviços, mas continua nos serviços que já o usam. Tipo em uso não pode ser apagado.
          </p>

          <div className="flex justify-end">
            <button onClick={onClose} className="btn-outline">
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
