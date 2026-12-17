"use client";

import { dataBR } from "@/lib/dataBR";
import { useState } from "react";
import type { AdmissaoDependente } from "@/types";
import type { FormState, DocumentoToken, ValeTransporteState, SituacaoTrabalhistaState } from "./AdmissaoFormClient";
import { documentosObrigatoriosFaltando } from "./AdmissaoFormClient";
import { cardStyle, botaoPrimarioStyle } from "./styles";
import { DOCUMENTOS_ADMISSAO } from "@/lib/admissaoDocumentos";
import { ESTADO_CIVIL_OPTIONS, GRAU_INSTRUCAO_OPTIONS, PARENTESCO_OPTIONS, OPCAO_VALE_TRANSPORTE_LABEL } from "@/lib/admissaoConstants";

interface Props {
  form: FormState;
  dependentes: AdmissaoDependente[];
  documentos: DocumentoToken[];
  valeTransporte: ValeTransporteState;
  situacaoTrabalhista: SituacaoTrabalhistaState;
  sexo: string;
  isMotorista: boolean;
  possuiDependentes: boolean;
  lgpdAceite: boolean;
  setLgpdAceite: (v: boolean) => void;
  exigeConferencia?: boolean;
  conferiDados?: boolean;
  setConferiDados?: (v: boolean) => void;
  onEnviar: () => void;
  enviando: boolean;
}

// Condicionais SEMPRE checados antes de doc.obrigatorio (campo do banco, resincronizado
// dinamicamente só pra "masculino" — "motorista" nasce obrigatorio:true no seed e nunca
// muda, então usá-lo como atalho aqui escondia o condicional e mostrava CNH como
// obrigatória mesmo pra quem não é motorista — bug real, caso Carlos Henrique da Silva,
// ago/2026). Mesmo padrão de tipoVisivel() em PassoUploadDocumentos.tsx.
function docVisivel(doc: DocumentoToken, sexo: string, isMotorista: boolean, possuiDependentes: boolean): boolean {
  if (doc.condicional === "masculino") return sexo === "M";
  if (doc.condicional === "motorista") return isMotorista;
  if (doc.condicional === "dependente") return possuiDependentes;
  return doc.obrigatorio;
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  const [aberto, setAberto] = useState(true);
  return (
    <div style={{ ...cardStyle, marginBottom: 12 }}>
      <button
        onClick={() => setAberto((v) => !v)}
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", background: "none", border: "none", cursor: "pointer", padding: 0 }}
      >
        <span style={{ fontSize: 15, fontWeight: 700, color: "#111827" }}>{titulo}</span>
        <span style={{ color: "#9CA3AF" }}>{aberto ? "▲" : "▼"}</span>
      </button>
      {aberto && <div style={{ marginTop: 10 }}>{children}</div>}
    </div>
  );
}

function Linha({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "5px 0", borderBottom: "1px solid #F3F4F6", fontSize: 13 }}>
      <span style={{ color: "#6B7280" }}>{label}</span>
      <span style={{ color: "#111827", fontWeight: 600, textAlign: "right" }}>{value}</span>
    </div>
  );
}

const SIM_NAO_LABEL: Record<string, string> = { sim: "Sim", nao: "Não" };

export default function PassoRevisao({ form, dependentes, documentos, valeTransporte, situacaoTrabalhista, sexo, isMotorista, possuiDependentes, lgpdAceite, setLgpdAceite, exigeConferencia = false, conferiDados = false, setConferiDados, onEnviar, enviando }: Props) {
  const visiveis = documentos.filter((d) => docVisivel(d, sexo, isMotorista, possuiDependentes));
  // Mesma função usada na validação do Passo 8 e em calcularPassoInicial (AdmissaoFormClient.tsx)
  // — única fonte de verdade sobre obrigatoriedade, nunca lê d.obrigatorio diretamente aqui.
  const pendentesObrigatorios = documentosObrigatoriosFaltando(documentos, sexo, isMotorista, possuiDependentes);
  const faltaConferir = exigeConferencia && !conferiDados;
  const bloqueado = !lgpdAceite || faltaConferir || enviando || pendentesObrigatorios.length > 0;

  const estadoCivilLabel = ESTADO_CIVIL_OPTIONS.find((o) => o.value === form.estado_civil)?.label ?? form.estado_civil;
  const grauInstrucaoLabel = GRAU_INSTRUCAO_OPTIONS.find((o) => o.value === form.grau_instrucao)?.label ?? form.grau_instrucao;
  const parentescoLabel = (v: string | null) => PARENTESCO_OPTIONS.find((p) => p.value === v)?.label ?? v ?? "—";

  return (
    <div>
      <div style={{ ...cardStyle, marginBottom: 12 }}>
        <h2 style={{ fontSize: 18, fontWeight: 700, color: "#111827", margin: "0 0 4px" }}>Revisão e Confirmação</h2>
        <p style={{ fontSize: 13, color: "#9CA3AF", margin: 0 }}>Confira seus dados antes de enviar.</p>
      </div>

      <Secao titulo="Dados Pessoais">
        <Linha label="Nome completo" value={form.nome_completo} />
        <Linha label="Data de nascimento" value={form.data_nascimento ? dataBR(form.data_nascimento) : ""} />
        <Linha label="Sexo" value={form.sexo === "M" ? "Masculino" : form.sexo === "F" ? "Feminino" : ""} />
        <Linha label="Estado civil" value={estadoCivilLabel} />
        <Linha label="CPF" value={form.cpf} />
        <Linha label="RG" value={[form.rg_numero, form.rg_orgao_emissor, form.rg_uf].filter(Boolean).join(" / ")} />
        <Linha label="Nome da mãe" value={form.nome_mae} />
        <Linha label="Grau de instrução" value={grauInstrucaoLabel} />
      </Secao>

      <Secao titulo="Documentos Profissionais">
        <Linha label="PIS/PASEP" value={form.pis_pasep} />
        <Linha label="CTPS Digital" value={form.possui_ctps_digital ? "Sim" : ""} />
        <Linha label="CTPS Física" value={[form.carteira_trabalho_numero, form.carteira_trabalho_serie, form.carteira_trabalho_uf].filter(Boolean).join(" / ")} />
        <Linha label="Título de eleitor" value={form.titulo_eleitor} />
        {sexo === "M" && <Linha label="Reservista" value={form.reservista} />}
        {isMotorista && <Linha label="CNH" value={form.cnh_numero ? `${form.cnh_numero} - Cat. ${form.cnh_categoria}` : ""} />}
      </Secao>

      <Secao titulo="Endereço">
        <Linha label="Endereço" value={[form.endereco_logradouro, form.endereco_numero].filter(Boolean).join(", ")} />
        <Linha label="Bairro / Cidade / UF" value={[form.endereco_bairro, form.endereco_cidade, form.endereco_uf].filter(Boolean).join(" / ")} />
        <Linha label="CEP" value={form.endereco_cep} />
        <Linha label="Telefone" value={form.telefone} />
        <Linha label="E-mail" value={form.email} />
      </Secao>

      <Secao titulo="Dados Bancários">
        <Linha label="Banco" value={form.banco} />
        <Linha label="Agência" value={form.agencia} />
        <Linha label="Conta" value={form.conta} />
        <Linha label="Tipo de conta" value={form.tipo_conta === "corrente" ? "Conta Corrente" : form.tipo_conta === "poupanca" ? "Conta Poupança" : ""} />
      </Secao>

      <Secao titulo="Situação Trabalhista e Benefícios">
        <Linha label="Recebendo seguro-desemprego?" value={SIM_NAO_LABEL[situacaoTrabalhista.recebendo_seguro_desemprego] ?? ""} />
        <Linha label="Primeiro emprego?" value={SIM_NAO_LABEL[situacaoTrabalhista.primeiro_emprego] ?? ""} />
        <Linha label="Já trabalhou nesta empresa antes?" value={SIM_NAO_LABEL[situacaoTrabalhista.trabalhou_empresa_antes] ?? ""} />
        <Linha label="Aposentado?" value={SIM_NAO_LABEL[situacaoTrabalhista.aposentado] ?? ""} />
        <Linha label="Dependente para Imposto de Renda?" value={SIM_NAO_LABEL[situacaoTrabalhista.dependente_ir] ?? ""} />
        <Linha label="Dependente para Salário Família?" value={SIM_NAO_LABEL[situacaoTrabalhista.dependente_salario_familia] ?? ""} />
        <Linha label="Terá adiantamento salarial?" value={SIM_NAO_LABEL[situacaoTrabalhista.tera_adiantamento] ?? ""} />
      </Secao>

      {possuiDependentes && dependentes.length > 0 && (
        <Secao titulo="Dependentes">
          {dependentes.map((d) => (
            <Linha key={d.id} label={d.nome} value={parentescoLabel(d.parentesco)} />
          ))}
        </Secao>
      )}

      <Secao titulo="Vale Transporte">
        <Linha label="Opção" value={OPCAO_VALE_TRANSPORTE_LABEL[valeTransporte.opcao] ?? ""} />
        <Linha label="Dias na semana" value={valeTransporte.dias_semana} />
        <Linha label="Local de trabalho" value={valeTransporte.bairro_cidade_trabalho} />
        {valeTransporte.opcao === "vale_transporte" && valeTransporte.linhas.map((l, i) => (
          <Linha key={i} label={`Linha ${i + 1}`} value={[l.onibus_viacao, l.percurso].filter(Boolean).join(" — ")} />
        ))}
      </Secao>

      <Secao titulo="Documentos">
        {pendentesObrigatorios.length > 0 && (
          <p style={{ fontSize: 13, color: "#B45309", background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 8, padding: "8px 10px", marginBottom: 10 }}>
            ⚠️ {pendentesObrigatorios.length} documento(s) obrigatório(s) pendente(s)
          </p>
        )}
        {visiveis.map((doc) => {
          const def = DOCUMENTOS_ADMISSAO.find((d) => d.tipo_documento === doc.tipo_documento);
          const enviado = doc.status === "enviado" || doc.status === "aprovado";
          return (
            <div key={doc.id} style={{ display: "flex", justifyContent: "space-between", padding: "5px 0", borderBottom: "1px solid #F3F4F6", fontSize: 13 }}>
              <span style={{ color: "#374151" }}>{def?.labelCandidato ?? def?.label ?? doc.tipo_documento}</span>
              {/* Verso opcional não enviado não é pendência: nunca bloqueia o envio. */}
              <span>{doc.copiado_de_admissao_id && <span style={{ color: "#92400E", fontSize: 11, fontWeight: 700, marginRight: 6 }}>↻ admissão anterior</span>}{enviado ? "✅ Enviado" : def?.versoOpcional ? "Opcional — não enviado" : "⚠️ Pendente"}</span>
            </div>
          );
        })}
      </Secao>

      {exigeConferencia && (
        <div style={{ ...cardStyle, marginBottom: 12, border: "2px solid #FCD34D" }}>
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
            <input
              type="checkbox" checked={conferiDados} data-conferi-dados
              onChange={(e) => setConferiDados?.(e.target.checked)}
              style={{ width: 22, height: 22, marginTop: 2, flexShrink: 0 }}
            />
            <span style={{ fontSize: 13, color: "#374151", lineHeight: 1.5 }}>
              <strong>Conferi meus dados</strong> e os documentos que vieram da admissão anterior: estão corretos e atualizados.
            </span>
          </label>
        </div>
      )}

      <div style={{ ...cardStyle, marginBottom: 16 }}>
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
          <input
            type="checkbox" checked={lgpdAceite}
            onChange={(e) => setLgpdAceite(e.target.checked)}
            style={{ width: 22, height: 22, marginTop: 2, flexShrink: 0 }}
          />
          <span style={{ fontSize: 12, color: "#374151", lineHeight: 1.5 }}>
            Li e aceito a{" "}
            <a
              href="/politica-de-privacidade"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#B45309", textDecoration: "underline", fontWeight: 600 }}
            >
              Política de Privacidade
            </a>{" "}
            da Salmazos RH. Autorizo o uso dos meus dados pessoais e documentos para fins de admissão
            trabalhista, conforme a Lei Geral de Proteção de Dados (LGPD - Lei 13.709/2018).
          </span>
        </label>
      </div>

      <button
        onClick={onEnviar}
        disabled={bloqueado}
        style={{ ...botaoPrimarioStyle, opacity: bloqueado ? 0.5 : 1, cursor: bloqueado ? "not-allowed" : "pointer" }}
      >
        {enviando ? "Enviando..." : "Enviar para análise"}
      </button>
      {pendentesObrigatorios.length > 0 && (
        <p style={{ fontSize: 12, color: "#DC2626", marginTop: 6 }}>
          ⚠️ Envie todos os documentos obrigatórios antes de enviar para análise.
        </p>
      )}
      {faltaConferir && (
        <p style={{ fontSize: 12, color: "#DC2626", marginTop: 6 }}>
          ⚠️ Marque "Conferi meus dados" para enviar.
        </p>
      )}
      {!lgpdAceite && (
        <p style={{ fontSize: 12, color: "#DC2626", marginTop: 6 }}>
          ⚠️ Você precisa ler e aceitar a Política de Privacidade (LGPD) para enviar seus dados.
        </p>
      )}
    </div>
  );
}
