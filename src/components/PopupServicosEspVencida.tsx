"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

interface EntradaVencida {
  id: string;
  servicoNome: string;
  clienteNome: string;
  numeroNf: string | null;
  dataVencimento: string;
  diasAtraso: number;
}

function labelAtraso(dias: number): string {
  if (dias <= 0) return "vence hoje";
  if (dias === 1) return "venceu ontem";
  return `venceu há ${dias} dias`;
}

function dataBR(iso: string): string {
  return iso.split("-").reverse().join("/");
}

// Popup de entradas vencidas da Serviços Especializados, no mesmo desenho do de Faturamento Unidades
// (PopupContaReceberHortolandiaVencida): o "visto" é permanente por pessoa e por entrada. A rota já devolve lista vazia para
// quem não acessa a empresa. Sem valor na tela: só serviço, cliente, NF e datas.
export default function PopupServicosEspVencida() {
  const router = useRouter();
  const [vencidas, setVencidas] = useState<EntradaVencida[]>([]);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const res = await fetch("/api/servicos-especializados/vencidas-popup");
        if (!res.ok) return;
        const body = await res.json();
        if (cancelado) return;
        const lista: EntradaVencida[] = body.data ?? [];
        if (lista.length > 0) {
          setVencidas(lista);
          setAberto(true);
        }
      } catch {
        // silencioso — o popup não pode travar o carregamento do painel
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  async function marcarVisto() {
    const ids = vencidas.map((c) => c.id);
    setAberto(false);
    try {
      await fetch("/api/servicos-especializados/vencidas-popup/marcar-visto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
    } catch {
      // se falhar, o popup volta na próxima navegação — sem problema
    }
  }

  function abrirEntrada(id: string) {
    marcarVisto();
    router.push(`/painel/faturamento-hortolandia?empresa=servicos_especializados&abrir=${id}`);
  }

  if (!aberto) return null;

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden border border-red-400/40">
        <div className="bg-black px-6 py-5 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold text-red-400">
              ⚠️ Entrada{vencidas.length > 1 ? "s" : ""} vencida{vencidas.length > 1 ? "s" : ""}
            </h2>
            <p className="text-xs text-gray-300 mt-0.5">Serviços Especializados — entradas vencidas, ainda não pagas</p>
          </div>
          <button onClick={marcarVisto} className="text-red-400/70 hover:text-red-400 transition-colors" aria-label="Fechar">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-6 space-y-3 max-h-[50vh] overflow-y-auto">
          {vencidas.map((c) => (
            <button
              key={c.id}
              onClick={() => abrirEntrada(c.id)}
              className="w-full text-left flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3"
            >
              <span className="text-2xl leading-none">⚠️</span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-gray-900">
                  {c.servicoNome} — {c.clienteNome}
                </p>
                <p className="text-xs text-gray-600">
                  {labelAtraso(c.diasAtraso)} · vencimento {dataBR(c.dataVencimento)}
                  {c.numeroNf ? ` · NF ${c.numeroNf}` : ""}
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
