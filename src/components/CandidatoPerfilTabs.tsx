"use client";

import { useRef, useState } from "react";
import type { Candidato } from "@/types";
import PerfilEdicao from "@/components/PerfilEdicao";
import EncaminhamentosSection from "@/components/EncaminhamentosSection";
import RetencaoSection from "@/components/RetencaoSection";
import HistoricoCandidato from "@/components/HistoricoCandidato";
import AvaliacoesPsicologicas from "@/components/AvaliacoesPsicologicas";
import EntrevistaPerfil from "@/components/EntrevistaPerfil";
import { CONFIRMA_DESCARTAR } from "@/components/EditorRelatorio";
import { formatarData } from "@/lib/utils";

type Tab = "perfil" | "entrevista" | "avaliacoes";

const TABS: { id: Tab; label: string }[] = [
  { id: "perfil", label: "Perfil" },
  { id: "entrevista", label: "Entrevista" },
  { id: "avaliacoes", label: "Avaliações Psicológicas" },
];

export interface GarantiaInfo {
  cv_id: string;
  vaga_id: string;
  etapa: string;
  garantia_data_fim: string;
  garantia_acionada: boolean;
  garantia_acionada_em: string | null;
  vaga_titulo: string | null;
  admissao_fee_percentual: number | null;
  admissao_fee_valor: number | null;
  admissao_fee_prazo: string | null;
  fee_status: string | null;
  // false = a contratação foi registrada como "não gerar cobrança" (candidatos_vagas.gerar_cobranca_rs); null = sem decisão registrada.
  gerar_cobranca_rs?: boolean | null;
}

export interface MelhorRetencao {
  score: number;
  label: string;
  resumo: string | null;
}

// Dados de admissão preenchidos pelo cliente na aprovação pelo portal (api/portal/avaliar)
// — antes só existiam no e-mail de notificação, agora também aparecem aqui no perfil.
export interface AdmissaoInfo {
  cv_id: string;
  vaga_titulo: string | null;
  tipo_servico: string | null;
  data_inicio: string | null;
  salario: number | null;
  salario_hora: number | null;
  cargo: string | null;
  setor: string | null;
  centro_custo: string | null;
  horario: string | null;
  gestor: string | null;
  periodo_experiencia: string | null;
  funcao: string | null;
  turno: string | null;
  escala: string | null;
  tempo_contrato: string | null;
  vt: boolean | null;
  exame_responsavel: string | null;
  local_integracao: string | null;
  dia_teste: string | null;
  // admissao_qtd_dias_teste: null = não informado, 0 = não houve, 1 ou 2.
  qtd_dias_teste: number | null;
  telefone_candidato: string | null;
  observacoes: string | null;
}

interface Props {
  candidato: Candidato;
  garantiaInfo?: GarantiaInfo | null;
  admissaoInfo?: AdmissaoInfo | null;
  melhorRetencao?: MelhorRetencao | null;
  role: string;
  etapaKanbanReal: string;
}

export default function CandidatoPerfilTabs({ candidato, garantiaInfo, admissaoInfo, melhorRetencao, role, etapaKanbanReal }: Props) {
  const [tab, setTab] = useState<Tab>("perfil");
  const relatorioPendente = useRef(false);
  // Trocar de aba fecha a edição do relatório: avisa antes se há texto não salvo.
  const trocarAba = (nova: Tab) => {
    if (nova === tab) return;
    if (relatorioPendente.current && !window.confirm(CONFIRMA_DESCARTAR)) return;
    relatorioPendente.current = false;
    setTab(nova);
  };

  return (
    <div>
      {candidato.reprovado_internamente && (
        <div
          style={{
            background: "#dc2626",
            color: "#fff",
            borderRadius: 10,
            padding: "12px 18px",
            marginBottom: 20,
            fontSize: 14,
            fontWeight: 600,
            lineHeight: 1.5,
          }}
        >
          ⛔ Candidato reprovado internamente por {candidato.reprovado_por_nome ?? "—"}
          {candidato.reprovado_em ? ` em ${formatarData(candidato.reprovado_em)}` : ""}
          {candidato.reprovacao_motivo ? ` · Motivo: ${candidato.reprovacao_motivo}` : ""}
        </div>
      )}

      {/* Tab bar */}
      <div
        style={{
          display: "flex",
          borderBottom: "2px solid #f3f4f6",
          marginBottom: "24px",
          gap: "4px",
        }}
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => trocarAba(t.id)}
              style={{
                padding: "10px 20px",
                fontWeight: active ? 700 : 500,
                fontSize: "14px",
                color: active ? "#111827" : "#6b7280",
                borderTop: "none",
                borderLeft: "none",
                borderRight: "none",
                borderBottom: active ? "2px solid #FFB800" : "2px solid transparent",
                marginBottom: "-2px",
                background: "none",
                cursor: "pointer",
                transition: "color 0.15s",
                whiteSpace: "nowrap",
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === "perfil" && (
        <>
          <PerfilEdicao
            candidato={candidato}
            garantiaInfo={garantiaInfo}
            admissaoInfo={admissaoInfo}
            melhorRetencao={melhorRetencao}
            role={role}
            etapaKanbanReal={etapaKanbanReal}
          />
          <div className="mt-6">
            <EncaminhamentosSection candidatoId={candidato.id} />
          </div>
          <div className="mt-6">
            <RetencaoSection candidatoId={candidato.id} />
          </div>
          <div className="mt-6">
            <HistoricoCandidato candidatoId={candidato.id} />
          </div>
        </>
      )}

      {tab === "entrevista" && <EntrevistaPerfil candidatoId={candidato.id} onAlteracaoPendente={(p) => { relatorioPendente.current = p; }} />}

      {tab === "avaliacoes" && (
        <AvaliacoesPsicologicas candidatoId={candidato.id} />
      )}
    </div>
  );
}
