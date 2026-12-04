"use client";

import React from "react";

// Peças da leitura "Parâmetros preenchidos" dos detalhes (R&S, MOT e TS): quem vai editar precisa ver o que foi digitado sem abrir o formulário.

export function SecaoParametros({ children }: { children: React.ReactNode }) {
  return (
    <div data-parametros style={{ borderTop: "1px solid #F3F4F6", marginTop: 14, paddingTop: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Parâmetros preenchidos</div>
      <div style={{ display: "grid", gap: 8 }}>{children}</div>
    </div>
  );
}

export function GradeParametros({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>{children}</div>;
}

export function CampoLido({ rotulo, children }: { rotulo: string; children?: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: 12, color: "#6B7280", fontWeight: 600 }}>{rotulo}</div>
      <div style={{ fontSize: 14, color: "#111827", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children || "—"}</div>
    </div>
  );
}

// <details> mantém o texto na página mesmo recolhido (busca do navegador e smokes continuam achando).
export function BlocoRecolhivel({ titulo, aberto, children, ...resto }: { titulo: React.ReactNode; aberto: boolean; children: React.ReactNode; [data: `data-${string}`]: string | number | boolean }) {
  return (
    <details {...resto} open={aberto} style={{ border: "1px solid #E5E7EB", borderRadius: 8, padding: "8px 10px", background: "#fff" }}>
      <summary style={{ cursor: "pointer", fontSize: 14, fontWeight: 700 }}>{titulo}</summary>
      <div style={{ display: "grid", gap: 10, marginTop: 8 }}>{children}</div>
    </details>
  );
}

// Texto que tem padrão do sistema: vazio ou igual ao padrão não é repetido na tela, só o que foi mudado nesta proposta.
export function TextoDaProposta({ chave, rotulo, texto, padrao }: { chave: string; rotulo: string; texto: string | null | undefined; padrao: string }) {
  const limpo = (texto ?? "").trim();
  const editado = limpo !== "" && limpo !== padrao.trim();
  return (
    <div data-param-texto={chave}>
      <CampoLido rotulo={rotulo}>
        {editado ? <><em style={{ color: "#B45309", fontStyle: "normal", fontWeight: 700, fontSize: 12 }}>editada nesta proposta</em>{`\n${limpo}`}</> : "texto padrão"}
      </CampoLido>
    </div>
  );
}
