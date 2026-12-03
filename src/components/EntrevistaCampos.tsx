"use client";

import { formatarData } from "@/lib/entrevistaPeriodo";
import { CAMPOS_EXPERIENCIA, LIMITE_RESPOSTA_TEXTO, ehComentarioRecrutador, type CampoExperiencia, type ExperienciaEntrevista, type RespostaEntrevista } from "@/lib/entrevistaEstruturada";

export type ValorResposta = { sim: boolean | null; texto: string };
export type ValoresEntrevista = Record<string, ValorResposta>;

export function valoresIniciais(respostas: RespostaEntrevista[]): ValoresEntrevista {
  return Object.fromEntries(respostas.map((r) => [r.id, { sim: r.resposta_sim_nao, texto: r.resposta_texto ?? "" }]));
}

// Início e fim ficam como o analista digita ("dd/mm/aaaa", "mm/aaaa" ou "aaaa"); o servidor interpreta.
export type ValoresExperiencia = Record<CampoExperiencia, string> & { inicio: string; fim: string };
export type ValoresExperiencias = Record<string, ValoresExperiencia>;

export function valoresExperienciasIniciais(experiencias: ExperienciaEntrevista[]): ValoresExperiencias {
  return Object.fromEntries(experiencias.map((x) => [x.id, { ...(Object.fromEntries(CAMPOS_EXPERIENCIA.map((c) => [c, x[c] ?? ""])) as Record<CampoExperiencia, string>), inicio: formatarData(x.inicio, x.inicio_so_mes, x.inicio_so_ano), fim: formatarData(x.fim, x.fim_so_mes, x.fim_so_ano) }]));
}

// Corpo do PATCH: respostas e, quando informadas, as experiências (editadas por id; remover é a rota DELETE).
export function corpoPatch(valores: ValoresEntrevista, valoresExp?: ValoresExperiencias) {
  return {
    respostas: Object.entries(valores).map(([id, v]) => ({ id, resposta_sim_nao: v.sim, resposta_texto: v.texto.trim() ? v.texto : null })),
    ...(valoresExp
      ? { experiencias: Object.entries(valoresExp).map(([id, v]) => ({ id, ...Object.fromEntries(CAMPOS_EXPERIENCIA.map((c) => [c, v[c].trim() ? v[c] : null])), inicio: v.inicio.trim() || null, fim: v.fim.trim() || null })) }
      : {}),
  };
}

export function SeloVisibilidade({ visivel }: { visivel: boolean }) {
  return (
    <span
      title={visivel ? "O cliente vê esta resposta no portal" : "Interna: o cliente não vê esta resposta"}
      style={{ fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 999, background: visivel ? "#ECFDF5" : "#F3F4F6", color: visivel ? "#047857" : "#6B7280" }}
    >
      {visivel ? "👁 cliente vê" : "🔒 interna"}
    </span>
  );
}

// A IA só transforma em texto corrido o que o analista digitou: nestes campos, quanto mais detalhe, melhor o relatório.
const DICA_POR_CHAVE: Record<string, string> = {
  trabalho_sem_registro: "Detalhe: descreva com detalhes o que a pessoa contou que faz. Tópicos servem.",
  cursos: "Descreva com detalhes os cursos que a pessoa contou que fez. Tópicos servem.",
  vicios: "Quais?",
};

// Pergunta cujo detalhe vai ao relatório como o analista digitou (só avisa enquanto ela for visível ao cliente).
export const AVISO_DETALHE_NO_RELATORIO = "O detalhe aparece no relatório enviado ao cliente.";

const campo: React.CSSProperties = { width: "100%", border: "1px solid #E5E7EB", borderRadius: 8, padding: "7px 10px", fontSize: 13, boxSizing: "border-box" };

export const DICA_COMENTARIO_RECRUTADOR = "Se quiser, registre aqui sua avaliação ou uma observação sobre o candidato.";

// "Comentários do recrutador": caixa grande no FIM da tela (depois das experiências). Opcional e salva como as outras respostas.
// Entrevista iniciada antes de a pergunta existir não a tem: nada aparece.
export function ComentarioRecrutador({
  respostas,
  valores,
  onChange,
}: {
  respostas: RespostaEntrevista[];
  valores: ValoresEntrevista;
  onChange: (id: string, v: ValorResposta) => void;
}) {
  const r = respostas.find(ehComentarioRecrutador);
  if (!r) return null;
  const v = valores[r.id] ?? { sim: null, texto: "" };
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5, flexWrap: "wrap" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "#111827" }}>{r.pergunta_texto}</span>
        <SeloVisibilidade visivel={r.visivel_cliente} />
      </div>
      <textarea
        aria-label={r.pergunta_texto}
        value={v.texto}
        maxLength={LIMITE_RESPOSTA_TEXTO}
        rows={6}
        placeholder={DICA_COMENTARIO_RECRUTADOR}
        onChange={(e) => onChange(r.id, { ...v, texto: e.target.value })}
        style={{ ...campo, display: "block", resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }}
      />
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginTop: 4, fontSize: 11, color: "#9CA3AF" }}>
        {/* Só quando é verdade: se a diretoria marcar a pergunta como interna, o comentário não vai ao relatório. */}
        <span>{r.visivel_cliente ? "Este comentário aparece no relatório enviado ao cliente." : ""}</span>
        <span style={{ marginLeft: "auto" }}>{v.texto.length} / {LIMITE_RESPOSTA_TEXTO}</span>
      </div>
    </div>
  );
}

// Editor controlado das respostas: Sim/Não e/ou texto conforme o tipo da pergunta (copiado na entrevista).
export default function EntrevistaCampos({
  respostas,
  valores,
  onChange,
}: {
  respostas: RespostaEntrevista[];
  valores: ValoresEntrevista;
  onChange: (id: string, v: ValorResposta) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {respostas.filter((r) => !ehComentarioRecrutador(r)).map((r) => {
        const v = valores[r.id] ?? { sim: null, texto: "" };
        const temSimNao = r.tipo_resposta !== "texto";
        const temTexto = r.tipo_resposta !== "sim_nao";
        return (
          <div key={r.id}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5, flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: "#111827" }}>{r.pergunta_texto}</span>
              <SeloVisibilidade visivel={r.visivel_cliente} />
            </div>
            {temSimNao && (
              <div style={{ display: "flex", gap: 8, marginBottom: temTexto ? 6 : 0 }}>
                {[true, false].map((opcao) => (
                  <button
                    key={String(opcao)}
                    type="button"
                    onClick={() => onChange(r.id, { ...v, sim: v.sim === opcao ? null : opcao })}
                    style={{
                      padding: "5px 18px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
                      border: v.sim === opcao ? "2px solid #FFB800" : "1px solid #E5E7EB",
                      background: v.sim === opcao ? "#FFF8E1" : "#fff", color: "#111827",
                    }}
                  >
                    {opcao ? "Sim" : "Não"}
                  </button>
                ))}
              </div>
            )}
            {temTexto && (
              <input
                value={v.texto}
                maxLength={1000}
                placeholder={DICA_POR_CHAVE[r.chave ?? ""] ?? (temSimNao ? "Detalhe (opcional)" : "Resposta")}
                onChange={(e) => onChange(r.id, { ...v, texto: e.target.value })}
                style={campo}
              />
            )}
            {r.chave === "vicios" && r.visivel_cliente && <div style={{ marginTop: 4, fontSize: 11, color: "#9CA3AF" }}>{AVISO_DETALHE_NO_RELATORIO}</div>}
          </div>
        );
      })}
    </div>
  );
}
