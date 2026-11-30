"use client";

import React, { useEffect, useRef, useState } from "react";
import type { ModalidadeSalva, ModeloSalvoCompleto, ModeloSalvoResumo } from "@/lib/propostaModelosSalvos";
import { Aviso, inputStyle, labelStyle, lerResposta } from "@/components/propostas/propostasUi";

// "Começar de um modelo" na tela de nova proposta. Sem modelos cadastrados não ocupa espaço; escolher COPIA o conteúdo para o formulário.
export default function SeletorModeloSalvo({ modelo, onAplicar }: { modelo: ModalidadeSalva; onAplicar: (m: ModeloSalvoCompleto) => void }) {
  const [modelos, setModelos] = useState<ModeloSalvoResumo[]>([]);
  const [escolhido, setEscolhido] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  // Só vale a resposta da última escolha (e nenhuma depois de a tela trocar de empresa ou modalidade).
  const sequencia = useRef(0);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const r = await lerResposta<{ data: ModeloSalvoResumo[] }>(await fetch(`/api/comercial/propostas/modelos?modelo=${modelo}`));
        if (!ativo) return;
        if (r.ok) setModelos(Array.isArray(r.json.data) ? r.json.data : []);
        else setErro("Não foi possível carregar os modelos salvos. Preencha a proposta normalmente.");
      } catch {
        if (ativo) setErro("Não foi possível carregar os modelos salvos. Preencha a proposta normalmente.");
      }
    })();
    return () => { ativo = false; sequencia.current += 1; };
  }, [modelo]);

  async function escolher(id: string) {
    setEscolhido(id);
    setAviso(null);
    setErro("");
    const minha = ++sequencia.current;
    if (!id) return;
    try {
      const r = await lerResposta<{ data: ModeloSalvoCompleto }>(await fetch(`/api/comercial/propostas/modelos/${id}`));
      if (minha !== sequencia.current) return;
      if (!r.ok) { setErro(r.json.error ?? "Não foi possível carregar este modelo."); setEscolhido(""); return; }
      setAviso(r.json.data.aviso);
      onAplicar(r.json.data);
    } catch {
      if (minha !== sequencia.current) return;
      setErro("Não foi possível carregar este modelo.");
      setEscolhido("");
    }
  }

  if (modelos.length === 0) return erro ? <Aviso tipo="info">{erro}</Aviso> : null;

  return (
    <div data-seletor-modelo style={{ marginBottom: 14 }}>
      <label style={labelStyle}>Começar de um modelo (opcional)</label>
      <select style={{ ...inputStyle, maxWidth: 520 }} value={escolhido} data-campo="modelo_salvo" onChange={(e) => escolher(e.target.value)}>
        <option value="">Sem modelo</option>
        {modelos.map((m) => <option key={m.id} value={m.id}>{m.nome}{m.convencao ? ` — ${m.convencao}` : ""}</option>)}
      </select>
      <div style={{ fontSize: 12, color: "#6B7280", marginTop: 4 }}>Escolher um modelo substitui os serviços, valores e textos preenchidos. Os dados do cliente ficam como estão e tudo continua editável.</div>
      {aviso && <div data-aviso-modelo style={{ marginTop: 8 }}><Aviso tipo="alerta">{aviso}</Aviso></div>}
      {erro && <div style={{ marginTop: 8 }}><Aviso tipo="erro">{erro}</Aviso></div>}
    </div>
  );
}
