"use client";

import { useCallback, useEffect, useState } from "react";
import { ehComentarioRecrutador, type PerguntaRoteiro, type TipoResposta } from "@/lib/entrevistaEstruturada";

const ROTULO_TIPO: Record<TipoResposta, string> = {
  sim_nao: "Sim/Não",
  texto: "Texto livre",
  sim_nao_texto: "Sim/Não + texto",
};

const btn: React.CSSProperties = { border: "1px solid #E5E7EB", background: "#fff", borderRadius: 6, padding: "4px 9px", fontSize: 12, cursor: "pointer", color: "#374151" };

export default function EntrevistaRoteiroConfigClient() {
  const [perguntas, setPerguntas] = useState<PerguntaRoteiro[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [novoTexto, setNovoTexto] = useState("");
  const [novoTipo, setNovoTipo] = useState<TipoResposta>("sim_nao_texto");
  const [novoVisivel, setNovoVisivel] = useState(true);
  const [rascunhos, setRascunhos] = useState<Record<string, string>>({});

  const carregar = useCallback(async () => {
    try {
      const res = await fetch("/api/entrevista-perguntas?todas=1");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Erro ao carregar.");
      setPerguntas(json.data ?? []);
      setRascunhos({});
      setErro("");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao carregar.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const chamar = async (url: string, metodo: string, corpo?: unknown) => {
    setErro("");
    const res = await fetch(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setErro(json.error ?? "Não foi possível salvar.");
      return false;
    }
    await carregar();
    return true;
  };

  const editar = (id: string, campos: Record<string, unknown>) => chamar(`/api/entrevista-perguntas/${id}`, "PATCH", campos);

  const mover = (indice: number, delta: number) => {
    const ids = perguntas.map((p) => p.id);
    const alvo = indice + delta;
    if (alvo < 0 || alvo >= ids.length) return;
    [ids[indice], ids[alvo]] = [ids[alvo], ids[indice]];
    return chamar("/api/entrevista-perguntas/reordenar", "POST", { ids });
  };

  const adicionar = async () => {
    if (!novoTexto.trim()) return;
    const ok = await chamar("/api/entrevista-perguntas", "POST", { texto: novoTexto.trim(), tipo_resposta: novoTipo, visivel_cliente: novoVisivel });
    if (ok) { setNovoTexto(""); setNovoVisivel(true); }
  };

  const excluir = (p: PerguntaRoteiro) => {
    if (!window.confirm(`Excluir a pergunta "${p.texto}"? As entrevistas já feitas continuam como estão. Para só parar de perguntar, use "Ativa".`)) return;
    return chamar(`/api/entrevista-perguntas/${p.id}`, "DELETE");
  };

  if (carregando) return <p style={{ fontSize: 13, color: "#6B7280" }}>Carregando…</p>;

  return (
    <div style={{ maxWidth: 860 }}>
      {erro && <p style={{ background: "#FEF2F2", color: "#B91C1C", borderRadius: 8, padding: "8px 12px", fontSize: 13 }}>{erro}</p>}

      <div style={{ background: "#fff", borderRadius: 12, boxShadow: "0 1px 3px rgba(0,0,0,0.08)" }}>
        {perguntas.map((p, i) => {
          const texto = rascunhos[p.id] ?? p.texto;
          return (
            <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: i ? "1px solid #F3F4F6" : "none", opacity: p.ativo ? 1 : 0.55, flexWrap: "wrap" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <button type="button" style={btn} disabled={i === 0 || ehComentarioRecrutador(p)} onClick={() => mover(i, -1)} aria-label="Subir">↑</button>
                <button type="button" style={btn} disabled={i === perguntas.length - 1 || ehComentarioRecrutador(p) || ehComentarioRecrutador(perguntas[i + 1])} onClick={() => mover(i, 1)} aria-label="Descer">↓</button>
              </div>
              <input
                value={texto}
                maxLength={300}
                onChange={(e) => setRascunhos((r) => ({ ...r, [p.id]: e.target.value }))}
                onBlur={() => { if (texto.trim() && texto !== p.texto) editar(p.id, { texto: texto.trim() }); }}
                style={{ flex: 1, minWidth: 220, border: "1px solid #E5E7EB", borderRadius: 8, padding: "6px 10px", fontSize: 13 }}
              />
              <select value={p.tipo_resposta} onChange={(e) => editar(p.id, { tipo_resposta: e.target.value })} style={{ ...btn, padding: "6px 8px" }}>
                {(Object.keys(ROTULO_TIPO) as TipoResposta[]).map((t) => <option key={t} value={t}>{ROTULO_TIPO[t]}</option>)}
              </select>
              <label style={{ fontSize: 12, color: "#374151", display: "flex", gap: 4, alignItems: "center" }}>
                <input type="checkbox" checked={p.visivel_cliente} onChange={(e) => editar(p.id, { visivel_cliente: e.target.checked })} />
                Visível ao cliente
              </label>
              <label style={{ fontSize: 12, color: "#374151", display: "flex", gap: 4, alignItems: "center" }}>
                <input type="checkbox" checked={p.ativo} onChange={(e) => editar(p.id, { ativo: e.target.checked })} />
                Ativa
              </label>
              <button type="button" style={{ ...btn, color: "#B91C1C" }} onClick={() => excluir(p)}>Excluir</button>
            </div>
          );
        })}
        {perguntas.length === 0 && <p style={{ padding: 16, fontSize: 13, color: "#6B7280" }}>Nenhuma pergunta cadastrada.</p>}
      </div>

      <div style={{ background: "#fff", borderRadius: 12, boxShadow: "0 1px 3px rgba(0,0,0,0.08)", padding: 14, marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input
          value={novoTexto}
          maxLength={300}
          placeholder="Nova pergunta…"
          onChange={(e) => setNovoTexto(e.target.value)}
          style={{ flex: 1, minWidth: 220, border: "1px solid #E5E7EB", borderRadius: 8, padding: "6px 10px", fontSize: 13 }}
        />
        <select value={novoTipo} onChange={(e) => setNovoTipo(e.target.value as TipoResposta)} style={{ ...btn, padding: "6px 8px" }}>
          {(Object.keys(ROTULO_TIPO) as TipoResposta[]).map((t) => <option key={t} value={t}>{ROTULO_TIPO[t]}</option>)}
        </select>
        <label style={{ fontSize: 12, color: "#374151", display: "flex", gap: 4, alignItems: "center" }}>
          <input type="checkbox" checked={novoVisivel} onChange={(e) => setNovoVisivel(e.target.checked)} />
          Visível ao cliente
        </label>
        <button type="button" onClick={adicionar} style={{ ...btn, background: "#FFB800", border: "none", fontWeight: 700, color: "#000", padding: "7px 16px" }}>Adicionar</button>
      </div>

      <p style={{ fontSize: 12, color: "#6B7280", marginTop: 12, lineHeight: 1.5 }}>
        Perguntas sem &quot;Visível ao cliente&quot; ficam só na plataforma: o cliente não vê a resposta e a IA não recebe essa informação ao gerar o resumo.
        Mudanças valem para as entrevistas novas; as já feitas não mudam.
      </p>
    </div>
  );
}
