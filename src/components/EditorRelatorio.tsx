"use client";

import { useEffect, useRef, useState } from "react";
import CopiarRelatorio from "@/components/CopiarRelatorio";
import { LIMITE_TEXTO_RELATORIO, normalizarTextoRelatorio, respostasMudaramDepoisDaEdicao } from "@/lib/entrevistaRelatorioEdicao";

export interface RelatorioDaEntrevista {
  id: string;
  resumo_ia: string | null;
  resumo_gerado_em: string | null;
  resumo_editado_em: string | null;
  resumo_editado_por_nome: string | null;
  editada_em: string | null;
}

interface Props<T> {
  entrevista: RelatorioDaEntrevista;
  titulo: string;
  ocupado?: boolean;
  // A entrevista como o servidor a devolveu; resumoOk = false quando "Gerar de novo" não conseguiu montar o relatório.
  onAtualizada: (entrevista: T, resumoOk: boolean) => void;
  // Há texto digitado e não salvo (quem pode fechar a janela precisa avisar antes).
  onAlteracaoPendente?: (pendente: boolean) => void;
}

export const AVISO_RESPOSTAS_ALTERADAS =
  "As respostas foram alteradas depois da sua edição do relatório. O texto abaixo é o que você editou. Para refletir as novas respostas, use Gerar de novo (as edições serão perdidas).";
export const CONFIRMA_GERAR_DE_NOVO = "Gerar de novo vai substituir o texto atual (incluindo as suas edições). Continuar?";
export const CONFIRMA_DESCARTAR = "Há alterações não salvas no relatório. Descartar?";

const botao: React.CSSProperties = { border: "1px solid #E5E7EB", background: "#fff", borderRadius: 8, padding: "4px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", color: "#111827" };
const miudo: React.CSSProperties = { fontSize: 11, color: "#9CA3AF", margin: "8px 0 0" };
const data = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

// Cartão do relatório, igual na janela do Kanban e na aba do perfil: ler, copiar, editar à mão, gerar de novo e restaurar o original.
export default function EditorRelatorio<T>({ entrevista, titulo, ocupado = false, onAtualizada, onAlteracaoPendente }: Props<T>) {
  const texto = entrevista.resumo_ia ?? "";
  const [rascunho, setRascunho] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const campo = useRef<HTMLTextAreaElement | null>(null);

  const editando = rascunho != null;
  const normalizado = editando ? normalizarTextoRelatorio(rascunho) : "";
  const mudou = editando && normalizado !== normalizarTextoRelatorio(texto);
  const grande = normalizado.length > LIMITE_TEXTO_RELATORIO;
  const editado = !!entrevista.resumo_editado_em;
  const desatualizado = respostasMudaramDepoisDaEdicao(entrevista.editada_em, entrevista.resumo_editado_em);
  const travado = ocupado || enviando;

  useEffect(() => { if (editando) campo.current?.focus(); }, [editando]);

  useEffect(() => {
    onAlteracaoPendente?.(mudou);
    if (!mudou) return;
    // Fechar ou recarregar a página com texto não salvo pede confirmação do navegador.
    const segurar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", segurar);
    return () => window.removeEventListener("beforeunload", segurar);
    // onAlteracaoPendente muda a cada render de quem usa: só interessa quando o "mudou" muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mudou]);

  // Em erro, mostra a mensagem do servidor e NÃO mexe no texto digitado.
  const enviar = async (url: string, metodo: string, corpo: unknown, falha: string) => {
    setEnviando(true); setErro("");
    try {
      const res = await fetch(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data) { setErro(json.error ?? falha); return; }
      setRascunho(null);
      onAlteracaoPendente?.(false);
      if (json.resumo_ok === false) setErro("Não foi possível gerar o relatório agora.");
      onAtualizada(json.data as T, json.resumo_ok !== false);
    } catch {
      setErro(falha);
    } finally { setEnviando(false); }
  };

  const salvar = () => enviar(`/api/entrevistas/${entrevista.id}/relatorio`, "PATCH", { texto: normalizado }, "Não foi possível salvar o relatório.");

  const cancelar = () => {
    if (mudou && !window.confirm(CONFIRMA_DESCARTAR)) return;
    setRascunho(null); setErro("");
    onAlteracaoPendente?.(false);
  };

  const gerarDeNovo = () => {
    if (!window.confirm(CONFIRMA_GERAR_DE_NOVO)) return;
    void enviar(`/api/entrevistas/${entrevista.id}/finalizar`, "POST", { substituir_edicao: true }, "Não foi possível gerar o relatório agora.");
  };

  const restaurar = () => {
    // O original é o texto gerado antes da 1ª edição: se as respostas mudaram depois que ele foi gerado, avisa antes de devolvê-lo.
    const velho = respostasMudaramDepoisDaEdicao(entrevista.editada_em, entrevista.resumo_gerado_em);
    const aviso = velho ? "\n\nAtenção: as respostas foram alteradas depois que o original foi gerado e ele não traz essas mudanças." : "";
    if (!window.confirm(`Restaurar o texto original? As suas edições serão perdidas.${aviso}`)) return;
    void enviar(`/api/entrevistas/${entrevista.id}/relatorio`, "DELETE", undefined, "Não foi possível restaurar o original.");
  };

  return (
    <div style={{ background: "#F5F3FF", borderRadius: 10, padding: "12px 14px", fontSize: 13, color: "#374151", lineHeight: 1.55 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, margin: "0 0 6px", flexWrap: "wrap" }}>
        <p style={{ fontSize: 10, fontWeight: 700, color: "#6B46C1", margin: 0 }}>{titulo}</p>
        {!editando && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <CopiarRelatorio texto={texto} />
            <button type="button" disabled={travado} onClick={() => { setErro(""); setRascunho(texto); }} style={botao}>Editar</button>
            <button type="button" disabled={travado} onClick={gerarDeNovo} style={botao}>{enviando ? "Aguarde…" : "Gerar de novo"}</button>
            {editado && <button type="button" disabled={travado} onClick={restaurar} style={botao}>Restaurar original</button>}
          </span>
        )}
      </div>

      {desatualizado && (
        <p role="alert" style={{ background: "#FFFBEB", color: "#92400E", border: "1px solid #FDE68A", borderRadius: 8, padding: "8px 12px", fontSize: 12, margin: "0 0 8px" }}>
          {AVISO_RESPOSTAS_ALTERADAS}
        </p>
      )}
      {erro && <p style={{ background: "#FEF2F2", color: "#B91C1C", borderRadius: 8, padding: "8px 12px", fontSize: 12, margin: "0 0 8px" }}>{erro}</p>}

      {editando ? (
        <>
          <textarea
            ref={campo}
            aria-label="Texto do relatório"
            value={rascunho}
            onChange={(e) => setRascunho(e.target.value)}
            rows={16}
            style={{ display: "block", width: "100%", boxSizing: "border-box", minHeight: 260, resize: "vertical", border: "1px solid #DDD6FE", borderRadius: 8, padding: "10px 12px", fontSize: 13, lineHeight: 1.55, fontFamily: "inherit", color: "#111827", background: "#fff" }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
            <span style={{ fontSize: 11, color: grande ? "#B91C1C" : "#9CA3AF" }}>{normalizado.length} / {LIMITE_TEXTO_RELATORIO} caracteres</span>
            <span style={{ display: "inline-flex", gap: 8 }}>
              <button type="button" disabled={enviando} onClick={cancelar} style={botao}>Cancelar</button>
              <button type="button" disabled={travado || !mudou || !normalizado || grande} onClick={salvar} style={{ ...botao, border: "none", background: "#FFB800", fontWeight: 700, opacity: travado || !mudou || !normalizado || grande ? 0.5 : 1 }}>
                {enviando ? "Salvando…" : "Salvar"}
              </button>
            </span>
          </div>
        </>
      ) : (
        <div style={{ whiteSpace: "pre-line" }}>{texto}</div>
      )}

      {editado && entrevista.resumo_editado_em && (
        <p style={miudo}>Editado por {entrevista.resumo_editado_por_nome ?? "—"} em {data(entrevista.resumo_editado_em)}</p>
      )}
    </div>
  );
}
