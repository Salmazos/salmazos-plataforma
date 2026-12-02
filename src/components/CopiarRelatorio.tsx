"use client";

import { useRef, useState } from "react";

// Copia o relatório como texto puro (para colar em e-mail, WhatsApp ou Word) e mostra "Copiado" por um instante.
export default function CopiarRelatorio({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const copiar = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(texto);
      ok = true;
    } catch {
      // Navegador sem permissão para a área de transferência: tenta o método antigo.
      try {
        const area = document.createElement("textarea");
        area.value = texto;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand("copy");
        document.body.removeChild(area);
      } catch {
        ok = false;
      }
    }
    setCopiado(ok);
    setFalhou(!ok);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { setCopiado(false); setFalhou(false); }, 2000);
  };

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <button type="button" onClick={copiar} style={{ border: "1px solid #E5E7EB", background: "#fff", borderRadius: 8, padding: "4px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
        Copiar relatório
      </button>
      {copiado && <span style={{ fontSize: 12, color: "#047857", fontWeight: 600 }}>Copiado</span>}
      {falhou && <span style={{ fontSize: 12, color: "#B91C1C" }}>Não foi possível copiar</span>}
    </span>
  );
}
