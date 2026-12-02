"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fundoDeFormulario } from "@/lib/fundoDaJanela";
import { TEXTO_CIENTE_CANDIDATO, contarSemResposta, type ExperienciaEntrevista, type RespostaEntrevista } from "@/lib/entrevistaEstruturada";
import EntrevistaCampos, { corpoPatch, valoresIniciais, valoresExperienciasIniciais, type ValoresEntrevista, type ValoresExperiencias } from "@/components/EntrevistaCampos";
import CopiarRelatorio from "@/components/CopiarRelatorio";
import EntrevistaExperiencias, { adicionarExperiencia, removerExperiencia, valorVazioExperiencia } from "@/components/EntrevistaExperiencias";

interface EntrevistaApi {
  id: string;
  status: "em_andamento" | "finalizada";
  resumo_ia: string | null;
  respostas: RespostaEntrevista[];
  experiencias: ExperienciaEntrevista[];
}

interface Props {
  isOpen: boolean;
  cvId: string;
  candidatoNome: string;
  vagaTitulo: string;
  onClose: () => void;
}

const rotulo: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "#6B7280", textTransform: "uppercase", letterSpacing: "0.05em" };

export default function ModalEntrevistaEstruturada({ isOpen, cvId, candidatoNome, vagaTitulo, onClose }: Props) {
  const [carregando, setCarregando] = useState(true);
  const [entrevista, setEntrevista] = useState<EntrevistaApi | null>(null);
  const [ciente, setCiente] = useState(false);
  const [valores, setValores] = useState<ValoresEntrevista>({});
  const [valoresExp, setValoresExp] = useState<ValoresExperiencias>({});
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [resumoFalhou, setResumoFalhou] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ultimos = useRef<ValoresEntrevista>({});
  const ultimosExp = useRef<ValoresExperiencias>({});

  const aplicarEntrevista = (e: EntrevistaApi) => {
    const exps = e.experiencias ?? [];
    setEntrevista({ ...e, experiencias: exps });
    setValores(valoresIniciais(e.respostas)); ultimos.current = valoresIniciais(e.respostas);
    setValoresExp(valoresExperienciasIniciais(exps)); ultimosExp.current = valoresExperienciasIniciais(exps);
  };

  useEffect(() => {
    if (!isOpen) return;
    setCarregando(true); setEntrevista(null); setCiente(false); setErro(""); setResumoFalhou(false);
    fetch(`/api/candidatos-vagas/${cvId}/entrevista`)
      .then((r) => r.json())
      .then((j) => {
        const aberta = (j.data ?? []).find((e: EntrevistaApi) => e.status === "em_andamento") as EntrevistaApi | undefined;
        if (aberta) aplicarEntrevista(aberta);
      })
      .catch(() => setErro("Não foi possível carregar a entrevista."))
      .finally(() => setCarregando(false));
  }, [isOpen, cvId]);

  const salvar = useCallback(async (id: string, v: ValoresEntrevista, ve: ValoresExperiencias) => {
    const res = await fetch(`/api/entrevistas/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpoPatch(v, ve)) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); setErro(j.error ?? "Não foi possível salvar."); return false; }
    setErro("");
    return true;
  }, []);

  const agendarSalvar = () => {
    if (!entrevista) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void salvar(entrevista.id, ultimos.current, ultimosExp.current); }, 700);
  };

  const alterar = (rid: string, v: { sim: boolean | null; texto: string }) => {
    const novos = { ...ultimos.current, [rid]: v };
    ultimos.current = novos;
    setValores(novos);
    agendarSalvar();
  };

  const alterarExp = (xid: string, v: ValoresExperiencias[string]) => {
    const novos = { ...ultimosExp.current, [xid]: v };
    ultimosExp.current = novos;
    setValoresExp(novos);
    agendarSalvar();
  };

  const adicionarExp = async () => {
    if (!entrevista) return;
    setOcupado(true); setErro("");
    try {
      const r = await adicionarExperiencia(entrevista.id);
      if ("erro" in r) { setErro(r.erro); return; }
      const novos = { ...ultimosExp.current, [r.experiencia.id]: valorVazioExperiencia() };
      ultimosExp.current = novos; setValoresExp(novos);
      setEntrevista((e) => (e ? { ...e, experiencias: [...e.experiencias, r.experiencia] } : e));
    } finally { setOcupado(false); }
  };

  const removerExp = async (xid: string) => {
    if (!entrevista) return;
    setOcupado(true); setErro("");
    try {
      const r = await removerExperiencia(entrevista.id, xid);
      if ("erro" in r) { setErro(r.erro); return; }
      const { [xid]: _fora, ...resto } = ultimosExp.current;
      ultimosExp.current = resto; setValoresExp(resto);
      setEntrevista((e) => (e ? { ...e, experiencias: e.experiencias.filter((x) => x.id !== xid) } : e));
    } finally { setOcupado(false); }
  };

  const iniciar = async () => {
    setOcupado(true); setErro("");
    try {
      const res = await fetch(`/api/candidatos-vagas/${cvId}/entrevista`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ciente_candidato: true }) });
      const j = await res.json();
      if (!res.ok) { setErro(j.error ?? "Não foi possível iniciar."); return; }
      aplicarEntrevista(j.data);
    } finally { setOcupado(false); }
  };

  const finalizar = async () => {
    if (!entrevista) return;
    const semResposta = contarSemResposta(
      entrevista.respostas.map((r) => ({ ...r, resposta_sim_nao: valores[r.id]?.sim ?? null, resposta_texto: valores[r.id]?.texto ?? null })),
    );
    if (semResposta > 0 && !window.confirm(`${semResposta} pergunta(s) sem resposta. Finalizar mesmo assim?`)) return;
    setOcupado(true);
    try {
      if (timer.current) clearTimeout(timer.current);
      if (!(await salvar(entrevista.id, ultimos.current, ultimosExp.current))) return;
      const res = await fetch(`/api/entrevistas/${entrevista.id}/finalizar`, { method: "POST" });
      const j = await res.json();
      if (!res.ok) { setErro(j.error ?? "Não foi possível finalizar."); return; }
      setEntrevista(j.data); setResumoFalhou(j.resumo_ok === false);
    } finally { setOcupado(false); }
  };

  // Fechar no meio da entrevista não perde o que foi digitado nos últimos instantes (o autosave é com atraso).
  const fechar = async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      if (entrevista && entrevista.status === "em_andamento") await salvar(entrevista.id, ultimos.current, ultimosExp.current);
    }
    onClose();
  };

  const gerarResumo = async () => {
    if (!entrevista) return;
    setOcupado(true);
    try {
      const res = await fetch(`/api/entrevistas/${entrevista.id}/finalizar`, { method: "POST" });
      const j = await res.json();
      if (res.ok) { setEntrevista(j.data); setResumoFalhou(j.resumo_ok === false); }
    } finally { setOcupado(false); }
  };

  if (!isOpen) return null;
  const finalizada = entrevista?.status === "finalizada";

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 }} {...fundoDeFormulario()}>
      <div style={{ background: "#fff", borderRadius: 12, padding: "24px 28px", width: 560, maxWidth: "94vw", maxHeight: "90vh", overflowY: "auto", boxShadow: "0 8px 40px rgba(0,0,0,0.18)" }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, color: "#111827", margin: "0 0 4px" }}>{"📝"} Entrevista estruturada</h2>
        <p style={{ fontSize: 13, color: "#6B7280", margin: "0 0 2px" }}>{candidatoNome}</p>
        <p style={{ fontSize: 11, color: "#9CA3AF", margin: "0 0 18px" }}>Vaga: {vagaTitulo}</p>

        {erro && <p style={{ background: "#FEF2F2", color: "#B91C1C", borderRadius: 8, padding: "8px 12px", fontSize: 13 }}>{erro}</p>}

        {carregando ? (
          <p style={{ fontSize: 13, color: "#6B7280" }}>Carregando…</p>
        ) : !entrevista ? (
          <>
            <p style={{ ...rotulo, marginBottom: 8 }}>Antes de começar</p>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 10, padding: "12px 14px", cursor: "pointer" }}>
              <input type="checkbox" checked={ciente} onChange={(e) => setCiente(e.target.checked)} style={{ marginTop: 3 }} />
              <span style={{ fontSize: 13, color: "#78350F", lineHeight: 1.5, fontWeight: 600 }}>{TEXTO_CIENTE_CANDIDATO}</span>
            </label>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 18 }}>
              <button onClick={onClose} style={{ padding: "8px 18px", borderRadius: 8, border: "1px solid #E5E7EB", background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancelar</button>
              <button onClick={iniciar} disabled={!ciente || ocupado} style={{ padding: "8px 20px", borderRadius: 8, border: "none", background: "#FFB800", fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: !ciente || ocupado ? 0.5 : 1 }}>
                Iniciar entrevista
              </button>
            </div>
          </>
        ) : finalizada ? (
          <>
            <p style={{ ...rotulo, marginBottom: 6 }}>Entrevista finalizada</p>
            {entrevista.resumo_ia ? (
              <div style={{ background: "#F5F3FF", borderRadius: 10, padding: "12px 14px", fontSize: 13, color: "#374151", lineHeight: 1.55 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, margin: "0 0 6px", flexWrap: "wrap" }}>
                  <p style={{ fontSize: 10, fontWeight: 700, color: "#6B46C1", margin: 0 }}>RELATÓRIO DA ENTREVISTA</p>
                  <CopiarRelatorio texto={entrevista.resumo_ia} />
                </div>
                <div style={{ whiteSpace: "pre-line" }}>{entrevista.resumo_ia}</div>
              </div>
            ) : (
              <p style={{ fontSize: 13, color: "#6B7280" }}>
                {resumoFalhou ? "Não foi possível gerar o relatório agora." : "Sem respostas visíveis ao cliente para o relatório."}
              </p>
            )}
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 18 }}>
              {resumoFalhou && <button onClick={gerarResumo} disabled={ocupado} style={{ padding: "8px 18px", borderRadius: 8, border: "1px solid #E5E7EB", background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Gerar relatório de novo</button>}
              <button onClick={onClose} style={{ padding: "8px 20px", borderRadius: 8, border: "none", background: "#FFB800", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>Fechar</button>
            </div>
          </>
        ) : (
          <>
            <EntrevistaCampos respostas={entrevista.respostas} valores={valores} onChange={alterar} />
            <EntrevistaExperiencias experiencias={entrevista.experiencias} valores={valoresExp} onChange={alterarExp} onAdicionar={adicionarExp} onRemover={removerExp} ocupado={ocupado} />
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 20 }}>
              <button onClick={fechar} style={{ padding: "8px 18px", borderRadius: 8, border: "1px solid #E5E7EB", background: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Continuar depois</button>
              <button onClick={finalizar} disabled={ocupado} style={{ padding: "8px 20px", borderRadius: 8, border: "none", background: "#FFB800", fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: ocupado ? 0.5 : 1 }}>
                {ocupado ? "Finalizando…" : "Finalizar e gerar relatório"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
