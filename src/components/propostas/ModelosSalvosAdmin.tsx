"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { MAX_CONVENCAO_MODELO, MAX_NOME_MODELO, type ModeloSalvoResumo } from "@/lib/propostaModelosSalvos";
import { ROTULO_MODELO } from "@/lib/propostas";
import { Aviso, btnPerigo, btnPrimario, btnSecundario, cardStyle, fmtData, fmtDataHora, inputStyle, labelStyle, lerResposta } from "@/components/propostas/propostasUi";

// Gestão dos modelos salvos (aba de Propostas, só diretoria): listar, renomear, mudar convenção/data-base e arquivar. O conteúdo se atualiza pela proposta.
export default function ModelosSalvosAdmin() {
  const [modelos, setModelos] = useState<ModeloSalvoResumo[] | null>(null);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [editando, setEditando] = useState<{ id: string; nome: string; convencao: string; data_base: string } | null>(null);
  const [arquivando, setArquivando] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const emAndamento = useRef(false);

  const carregar = useCallback(async () => {
    try {
      const r = await lerResposta<{ data: ModeloSalvoResumo[] }>(await fetch("/api/comercial/propostas/modelos"));
      if (!r.ok) { setErro(r.json.error ?? "Não foi possível carregar os modelos."); return; }
      setModelos(r.json.data ?? []);
    } catch {
      setErro("Não foi possível carregar os modelos.");
    }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  async function alterar(id: string, corpo: Record<string, unknown>, mensagem: string) {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setSalvando(true);
    setErro("");
    setOk("");
    try {
      const r = await lerResposta(await fetch(`/api/comercial/propostas/modelos/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }));
      if (!r.ok) { setErro(r.json.error ?? "Não foi possível alterar o modelo."); return; }
      setOk(mensagem);
      setEditando(null);
      setArquivando(null);
      await carregar();
    } catch {
      setErro("Não foi possível alterar o modelo.");
    } finally {
      setSalvando(false);
      emAndamento.current = false;
    }
  }

  if (!modelos) return erro ? <Aviso tipo="erro">{erro}</Aviso> : <div style={{ padding: 16, color: "#6B7280" }}>Carregando…</div>;

  return (
    <div data-modelos-salvos style={{ display: "grid", gap: 12 }}>
      <div style={{ fontSize: 13, color: "#6B7280" }}>
        Para criar um modelo ou atualizar o conteúdo dele, abra uma proposta de Mão de Obra Temporária ou de Terceirização e use <strong>Salvar como modelo</strong>.
        Mudar ou arquivar um modelo não altera as propostas já criadas.
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {ok && <Aviso tipo="info">{ok}</Aviso>}
      {modelos.length === 0 && <div style={{ ...cardStyle, color: "#6B7280" }}>Nenhum modelo salvo.</div>}
      {modelos.map((m) => (
        <div key={m.id} data-modelo-salvo={m.id} style={cardStyle}>
          {editando?.id === m.id ? (
            <div style={{ display: "grid", gap: 8 }}>
              <div><label style={labelStyle}>Nome *</label><input style={inputStyle} value={editando.nome} maxLength={MAX_NOME_MODELO} data-campo="nome_modelo" onChange={(e) => setEditando({ ...editando, nome: e.target.value })} /></div>
              <div><label style={labelStyle}>Convenção coletiva</label><input style={inputStyle} value={editando.convencao} maxLength={MAX_CONVENCAO_MODELO} data-campo="convencao" onChange={(e) => setEditando({ ...editando, convencao: e.target.value })} /></div>
              <div><label style={labelStyle}>Data-base</label><input type="date" style={{ ...inputStyle, maxWidth: 220 }} value={editando.data_base} data-campo="data_base" onChange={(e) => setEditando({ ...editando, data_base: e.target.value })} /></div>
              <div style={{ display: "flex", gap: 8 }}>
                <button style={{ ...btnPrimario, opacity: salvando ? 0.6 : 1 }} disabled={salvando || editando.nome.trim() === ""}
                  onClick={() => alterar(m.id, { nome: editando.nome.trim(), convencao: editando.convencao.trim() || null, data_base: editando.data_base || null }, "Modelo alterado.")}>Salvar</button>
                <button style={btnSecundario} disabled={salvando} onClick={() => { setEditando(null); setErro(""); }}>Cancelar</button>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 800, color: "#111827" }}>{m.nome}</div>
                <div style={{ fontSize: 13, color: "#6B7280" }}>
                  {ROTULO_MODELO[m.modelo]} · {m.convencao || "sem convenção informada"} · data-base: {m.data_base ? fmtData(m.data_base) : "não informada"} · atualizado em {fmtDataHora(m.atualizado_em)}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {arquivando === m.id ? (
                  <>
                    <span style={{ fontSize: 13, color: "#B91C1C" }}>Arquivar este modelo?</span>
                    <button data-confirmar-arquivar style={btnPerigo} disabled={salvando} onClick={() => alterar(m.id, { arquivar: true }, `Modelo "${m.nome}" arquivado.`)}>Sim, arquivar</button>
                    <button style={btnSecundario} disabled={salvando} onClick={() => setArquivando(null)}>Manter</button>
                  </>
                ) : (
                  <>
                    <button style={btnSecundario} onClick={() => { setEditando({ id: m.id, nome: m.nome, convencao: m.convencao ?? "", data_base: m.data_base ?? "" }); setArquivando(null); setOk(""); setErro(""); }}>Editar</button>
                    <button style={btnPerigo} onClick={() => { setArquivando(m.id); setOk(""); setErro(""); }}>Arquivar</button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
