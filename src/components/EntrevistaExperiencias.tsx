"use client";

import { formatarData } from "@/lib/entrevistaPeriodo";
import {
  CAMPOS_EXPERIENCIA,
  MAX_EXPERIENCIAS,
  LIMITE_CAMPO_EXPERIENCIA,
  ROTULO_CAMPO_EXPERIENCIA,
  VISIBILIDADE_CAMPO_EXPERIENCIA,
  type ExperienciaEntrevista,
} from "@/lib/entrevistaEstruturada";
import { SeloVisibilidade, type ValoresExperiencia, type ValoresExperiencias } from "@/components/EntrevistaCampos";

const campo: React.CSSProperties = { width: "100%", border: "1px solid #E5E7EB", borderRadius: 8, padding: "7px 10px", fontSize: 13, boxSizing: "border-box" };
const cartao: React.CSSProperties = { border: "1px solid #E5E7EB", borderRadius: 10, padding: "12px 14px", background: "#FAFAFA" };

// Chamadas das rotas (compartilhadas pelo modal e pela aba do perfil). Devolvem a mensagem de erro, ou o resultado.
export async function adicionarExperiencia(entrevistaId: string): Promise<{ erro: string } | { experiencia: ExperienciaEntrevista }> {
  const res = await fetch(`/api/entrevistas/${entrevistaId}/experiencias`, { method: "POST" });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) return { erro: j.error ?? "Não foi possível adicionar a experiência." };
  return { experiencia: j.data as ExperienciaEntrevista };
}

export async function removerExperiencia(entrevistaId: string, expId: string): Promise<{ erro: string } | { resumoOk: boolean | null }> {
  const res = await fetch(`/api/entrevistas/${entrevistaId}/experiencias/${expId}`, { method: "DELETE" });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) return { erro: j.error ?? "Não foi possível remover a experiência." };
  return { resumoOk: j.resumo_ok ?? null };
}

export function valorVazioExperiencia(): ValoresExperiencia {
  return { empresa: "", cargo: "", remuneracao: "", atividades: "", motivo_saida: "", inicio: "", fim: "" };
}

// Editor: um cartão por experiência. Remover pede confirmação; "+ Adicionar experiência" some no limite.
export default function EntrevistaExperiencias({
  experiencias,
  valores,
  onChange,
  onAdicionar,
  onRemover,
  ocupado = false,
}: {
  experiencias: ExperienciaEntrevista[];
  valores: ValoresExperiencias;
  onChange: (id: string, v: ValoresExperiencia) => void;
  onAdicionar: () => void;
  onRemover: (id: string) => void;
  ocupado?: boolean;
}) {
  return (
    <div style={{ marginTop: 18 }}>
      <p style={{ fontSize: 11, fontWeight: 700, color: "#6B7280", textTransform: "uppercase", letterSpacing: "0.05em", margin: "0 0 8px" }}>Experiências profissionais</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {experiencias.map((x, i) => {
          const v = valores[x.id] ?? valorVazioExperiencia();
          return (
            <div key={x.id} style={cartao}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: "#374151" }}>Experiência {i + 1}</span>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => { if (window.confirm(`Remover a experiência ${i + 1}?`)) onRemover(x.id); }}
                  style={{ border: "none", background: "none", color: "#B91C1C", fontSize: 12, cursor: "pointer", textDecoration: "underline" }}
                >
                  Remover
                </button>
              </div>
              <div style={{ display: "grid", gap: 8 }}>
                {CAMPOS_EXPERIENCIA.map((c) => (
                  <label key={c} style={{ display: "block" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600, color: "#111827", marginBottom: 3 }}>
                      {ROTULO_CAMPO_EXPERIENCIA[c]} <SeloVisibilidade visivel={VISIBILIDADE_CAMPO_EXPERIENCIA[c]} />
                    </span>
                    {c === "atividades" ? (
                      <textarea
                        value={v[c]}
                        rows={3}
                        placeholder="Descreva com detalhes o que a pessoa contou que fazia. Tópicos servem."
                        maxLength={LIMITE_CAMPO_EXPERIENCIA[c]}
                        onChange={(e) => onChange(x.id, { ...v, [c]: e.target.value })}
                        style={{ ...campo, resize: "vertical", fontFamily: "inherit" }}
                      />
                    ) : (
                      <input value={v[c]} maxLength={LIMITE_CAMPO_EXPERIENCIA[c]} onChange={(e) => onChange(x.id, { ...v, [c]: e.target.value })} style={campo} />
                    )}
                  </label>
                ))}
                <div>
                  <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 600, color: "#111827", marginBottom: 3 }}>
                    {ROTULO_CAMPO_EXPERIENCIA.periodo} <SeloVisibilidade visivel={VISIBILIDADE_CAMPO_EXPERIENCIA.periodo} />
                  </span>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <input aria-label="Início" value={v.inicio} maxLength={10} placeholder="Início: dd/mm/aaaa, mm/aaaa ou aaaa" onChange={(e) => onChange(x.id, { ...v, inicio: e.target.value })} style={{ ...campo, flex: "1 1 230px", width: "auto" }} />
                    <input aria-label="Fim" value={v.fim} maxLength={10} placeholder="Fim: dd/mm/aaaa, mm/aaaa ou aaaa (vazio = até o momento)" onChange={(e) => onChange(x.id, { ...v, fim: e.target.value })} style={{ ...campo, flex: "1 1 230px", width: "auto" }} />
                  </div>
                  {!v.inicio.trim() && !v.fim.trim() && (
                    <p style={{ fontSize: 11, color: "#9CA3AF", margin: "3px 0 0" }}>Opcional. Com o período, o relatório mostra o tempo na empresa.</p>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {experiencias.length < MAX_EXPERIENCIAS && (
        <button
          type="button"
          disabled={ocupado}
          onClick={onAdicionar}
          style={{ marginTop: 10, border: "1px dashed #D1D5DB", background: "#fff", borderRadius: 8, padding: "7px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer", opacity: ocupado ? 0.5 : 1 }}
        >
          + Adicionar experiência
        </button>
      )}
    </div>
  );
}

// Somente leitura (aba do perfil fora do modo Editar): campos em branco não aparecem; sem nenhuma experiência, nada é desenhado.
export function ExperienciasLeitura({ experiencias }: { experiencias: ExperienciaEntrevista[] }) {
  const preenchidas = experiencias.map((x, i) => ({ x, posicao: i + 1 })).filter(({ x }) => CAMPOS_EXPERIENCIA.some((c) => (x[c] ?? "").trim() !== "") || !!x.inicio || !!x.fim);
  if (preenchidas.length === 0) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <p style={{ fontSize: 11, fontWeight: 700, color: "#6B7280", textTransform: "uppercase", letterSpacing: "0.05em", margin: "0 0 8px" }}>Experiências profissionais</p>
      <div style={{ display: "grid", gap: 8 }}>
        {preenchidas.map(({ x, posicao }) => (
          <div key={x.id} style={cartao}>
            <p style={{ fontSize: 12, fontWeight: 700, color: "#374151", margin: "0 0 6px" }}>Experiência {posicao}</p>
            <dl style={{ margin: 0, display: "grid", gap: 4 }}>
              {CAMPOS_EXPERIENCIA.filter((c) => (x[c] ?? "").trim() !== "").map((c) => (
                <div key={c} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
                  <dt style={{ fontSize: 12, color: "#6B7280", minWidth: 140 }}>{ROTULO_CAMPO_EXPERIENCIA[c]} <SeloVisibilidade visivel={VISIBILIDADE_CAMPO_EXPERIENCIA[c]} /></dt>
                  <dd style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#111827", whiteSpace: "pre-wrap" }}>{x[c]}</dd>
                </div>
              ))}
              {(x.inicio || x.fim) && (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
                  <dt style={{ fontSize: 12, color: "#6B7280", minWidth: 140 }}>{ROTULO_CAMPO_EXPERIENCIA.periodo} <SeloVisibilidade visivel={VISIBILIDADE_CAMPO_EXPERIENCIA.periodo} /></dt>
                  <dd style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#111827" }}>
                    {x.inicio ? `${formatarData(x.inicio, x.inicio_so_mes, x.inicio_so_ano)} a ${x.fim ? formatarData(x.fim, x.fim_so_mes, x.fim_so_ano) : "até o momento"}` : `até ${formatarData(x.fim, x.fim_so_mes, x.fim_so_ano)}`}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
}
