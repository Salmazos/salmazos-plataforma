"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ehComentarioRecrutador, formatarResposta, type ExperienciaEntrevista, type RespostaEntrevista } from "@/lib/entrevistaEstruturada";
import EntrevistaCampos, { ComentarioRecrutador, SeloVisibilidade, corpoPatch, valoresIniciais, valoresExperienciasIniciais, type ValoresEntrevista, type ValoresExperiencias } from "@/components/EntrevistaCampos";
import EditorRelatorio from "@/components/EditorRelatorio";
import EntrevistaExperiencias, { ExperienciasLeitura, adicionarExperiencia, removerExperiencia } from "@/components/EntrevistaExperiencias";

interface EntrevistaPerfilItem {
  id: string;
  status: "em_andamento" | "finalizada";
  vaga_titulo: string;
  iniciada_por_nome: string | null;
  ciente_em: string | null;
  finalizada_em: string | null;
  resumo_ia: string | null;
  resumo_gerado_em: string | null;
  resumo_editado_em: string | null;
  resumo_editado_por_nome: string | null;
  editada_por_nome: string | null;
  editada_em: string | null;
  respostas: RespostaEntrevista[];
  experiencias: ExperienciaEntrevista[];
}

const data = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "—");

// Aba "Entrevista" do perfil: o analista vê TODAS as respostas (as internas marcadas com 🔒) e pode corrigir depois de finalizada;
// salvar refaz o relatório (menos o editado à mão) e registra quem mudou e quando.
export default function EntrevistaPerfil({ candidatoId, onAlteracaoPendente }: { candidatoId: string; onAlteracaoPendente?: (pendente: boolean) => void }) {
  const pendentes = useRef(new Set<string>());
  const marcarPendente = (id: string, pendente: boolean) => {
    if (pendente) pendentes.current.add(id); else pendentes.current.delete(id);
    onAlteracaoPendente?.(pendentes.current.size > 0);
  };
  const [itens, setItens] = useState<EntrevistaPerfilItem[] | null>(null);
  const [erro, setErro] = useState("");
  const [editando, setEditando] = useState<string | null>(null);
  const [valores, setValores] = useState<ValoresEntrevista>({});
  const [valoresExp, setValoresExp] = useState<ValoresExperiencias>({});
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState("");

  const carregar = useCallback(async () => {
    try {
      const res = await fetch(`/api/candidatos/${candidatoId}/entrevistas`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Erro ao carregar.");
      setItens(json.data ?? []);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao carregar.");
    }
  }, [candidatoId]);

  useEffect(() => { carregar(); }, [carregar]);

  const salvar = async (item: EntrevistaPerfilItem) => {
    setOcupado(true); setErro(""); setAviso("");
    try {
      const res = await fetch(`/api/entrevistas/${item.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpoPatch(valores, valoresExp)) });
      const json = await res.json();
      if (!res.ok) { setErro(json.error ?? "Não foi possível salvar."); return; }
      if (json.resumo_ok === false) setAviso("Respostas salvas, mas o relatório não pôde ser gerado agora. Use \"Gerar relatório\".");
      setEditando(null);
      await carregar();
    } finally { setOcupado(false); }
  };

  // Adicionar/remover vale na hora (rota própria); o que já foi digitado no modo Editar continua nos campos.
  const adicionarExp = async (item: EntrevistaPerfilItem) => {
    setOcupado(true); setErro("");
    try {
      const r = await adicionarExperiencia(item.id);
      if ("erro" in r) { setErro(r.erro); return; }
      setValoresExp((x) => ({ ...x, ...valoresExperienciasIniciais([r.experiencia]) }));
      await carregar();
    } finally { setOcupado(false); }
  };

  const removerExp = async (item: EntrevistaPerfilItem, xid: string) => {
    setOcupado(true); setErro(""); setAviso("");
    try {
      const r = await removerExperiencia(item.id, xid);
      if ("erro" in r) { setErro(r.erro); return; }
      if (r.resumoOk === false) setAviso("Experiência removida, mas o relatório não pôde ser refeito agora. Use \"Gerar relatório\".");
      setValoresExp(({ [xid]: _fora, ...resto }) => resto);
      await carregar();
    } finally { setOcupado(false); }
  };

  const gerarResumo = async (item: EntrevistaPerfilItem) => {
    setOcupado(true); setAviso("");
    try {
      const res = await fetch(`/api/entrevistas/${item.id}/finalizar`, { method: "POST" });
      const json = await res.json();
      if (res.ok && json.resumo_ok === false) setAviso("Não foi possível gerar o relatório agora.");
      await carregar();
    } finally { setOcupado(false); }
  };

  if (itens === null) return <p style={{ fontSize: 13, color: "#6B7280" }}>{erro || "Carregando…"}</p>;
  if (itens.length === 0) return <p style={{ fontSize: 13, color: "#6B7280" }}>Nenhuma entrevista estruturada registrada. Inicie pelo Kanban ou pela tela da vaga.</p>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 760 }}>
      {erro && <p style={{ background: "#FEF2F2", color: "#B91C1C", borderRadius: 8, padding: "8px 12px", fontSize: 13 }}>{erro}</p>}
      {aviso && <p style={{ background: "#FFFBEB", color: "#92400E", borderRadius: 8, padding: "8px 12px", fontSize: 13 }}>{aviso}</p>}
      {itens.map((e) => (
        <div key={e.id} style={{ background: "#fff", borderRadius: 12, padding: 18, boxShadow: "0 1px 3px rgba(0,0,0,0.08)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            <div>
              <p style={{ fontSize: 14, fontWeight: 700, color: "#111827", margin: 0 }}>Vaga: {e.vaga_titulo}</p>
              <p style={{ fontSize: 11, color: "#9CA3AF", margin: "2px 0 0" }}>
                {e.status === "finalizada" ? `Finalizada em ${data(e.finalizada_em)}` : "Em andamento"} · por {e.iniciada_por_nome ?? "—"}{e.ciente_em ? ` ·ciência do candidato em ${data(e.ciente_em)}` : ""}
              </p>
              {e.editada_em && <p style={{ fontSize: 11, color: "#9CA3AF", margin: "2px 0 0" }}>Editada por {e.editada_por_nome ?? "—"} em {data(e.editada_em)}</p>}
            </div>
            {e.status === "finalizada" && editando !== e.id && (
              <button type="button" onClick={() => { setEditando(e.id); setValores(valoresIniciais(e.respostas)); setValoresExp(valoresExperienciasIniciais(e.experiencias ?? [])); setAviso(""); }} style={{ border: "1px solid #E5E7EB", background: "#fff", borderRadius: 8, padding: "5px 12px", fontSize: 12, cursor: "pointer", alignSelf: "flex-start" }}>
                Editar respostas
              </button>
            )}
          </div>

          {e.status === "finalizada" && (
            e.resumo_ia ? (
              <div style={{ marginBottom: 12 }}>
                <EditorRelatorio<EntrevistaPerfilItem>
                  entrevista={e}
                  titulo="RELATÓRIO DA ENTREVISTA (só com os dados visíveis ao cliente)"
                  ocupado={ocupado}
                  onAtualizada={(nova, ok) => {
                    setAviso(ok ? "" : "Não foi possível gerar o relatório agora.");
                    setItens((lista) => lista?.map((i) => (i.id === nova.id ? { ...i, ...nova } : i)) ?? null);
                  }}
                  onAlteracaoPendente={(pendente) => marcarPendente(e.id, pendente)}
                />
              </div>
            ) : (
              <p style={{ fontSize: 12, color: "#6B7280", marginBottom: 12 }}>
                Sem relatório.{" "}
                <button type="button" disabled={ocupado} onClick={() => gerarResumo(e)} style={{ border: "none", background: "none", color: "#1D6FA4", cursor: "pointer", textDecoration: "underline", fontSize: 12 }}>Gerar relatório</button>
              </p>
            )
          )}

          {editando === e.id ? (
            <>
              <EntrevistaCampos respostas={e.respostas} valores={valores} onChange={(id, v) => setValores((x) => ({ ...x, [id]: v }))} />
              <EntrevistaExperiencias
                experiencias={e.experiencias ?? []}
                valores={valoresExp}
                onChange={(id, v) => setValoresExp((x) => ({ ...x, [id]: v }))}
                onAdicionar={() => adicionarExp(e)}
                onRemover={(id) => removerExp(e, id)}
                ocupado={ocupado}
              />
              <ComentarioRecrutador respostas={e.respostas} valores={valores} onChange={(id, v) => setValores((x) => ({ ...x, [id]: v }))} />
              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 14 }}>
                <button type="button" onClick={() => setEditando(null)} style={{ border: "1px solid #E5E7EB", background: "#fff", borderRadius: 8, padding: "7px 16px", fontSize: 13, cursor: "pointer" }}>Cancelar</button>
                <button type="button" disabled={ocupado} onClick={() => salvar(e)} style={{ border: "none", background: "#FFB800", borderRadius: 8, padding: "7px 18px", fontSize: 13, fontWeight: 700, cursor: "pointer", opacity: ocupado ? 0.5 : 1 }}>
                  {ocupado ? "Salvando…" : e.resumo_editado_em ? "Salvar respostas" : "Salvar e refazer relatório"}
                </button>
              </div>
            </>
          ) : (
            <dl style={{ margin: 0, display: "grid", gap: 8 }}>
              {e.respostas.filter((r) => !ehComentarioRecrutador(r)).map((r) => (
                <div key={r.id} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
                  <dt style={{ fontSize: 12, color: "#6B7280", minWidth: 260, flex: "0 1 320px" }}>{r.pergunta_texto} <SeloVisibilidade visivel={r.visivel_cliente} /></dt>
                  <dd style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#111827" }}>{formatarResposta(r) || <span style={{ color: "#9CA3AF", fontWeight: 400 }}>sem resposta</span>}</dd>
                </div>
              ))}
            </dl>
          )}
          {editando !== e.id && <ExperienciasLeitura experiencias={e.experiencias ?? []} />}
          {editando !== e.id && e.respostas.filter(ehComentarioRecrutador).map((r) => (
            <div key={r.id} style={{ marginTop: 14 }}>
              <p style={{ fontSize: 12, color: "#6B7280", margin: "0 0 4px" }}>{r.pergunta_texto} <SeloVisibilidade visivel={r.visivel_cliente} /></p>
              <p style={{ margin: 0, fontSize: 13, color: "#111827", whiteSpace: "pre-line" }}>{formatarResposta(r) || <span style={{ color: "#9CA3AF" }}>sem resposta</span>}</p>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
