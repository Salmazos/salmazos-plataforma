"use client";

import BotaoUsarModeloJornada from "@/components/BotaoUsarModeloJornada";
import { salvarHorarioAdmissao } from "@/lib/salvarHorarioJornada";
import BlocoDiasTesteRH from "@/components/BlocoDiasTesteRH";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatarData, formatarDataSemFuso } from "@/lib/utils";
import { dataBR } from "@/lib/dataBR";
import { ADMISSAO_STATUS_BADGE, ADMISSAO_STATUS_OPTIONS, MODALIDADE_LABEL, STATUS_JA_ENVIADO } from "@/lib/admissaoStatus";
import { MOTIVOS_REJEICAO_DOCUMENTO } from "@/lib/admissaoConstants";
import { OUTRO_MOTIVO_REPROVACAO } from "@/lib/motivos-reprovacao";
import { DOCUMENTOS_ADMISSAO, TIPO_CERTIDAO_VERSO, contaNoProgressoDocumentos } from "@/lib/admissaoDocumentos";
import {
  ESTADO_CIVIL_OPTIONS, GRAU_INSTRUCAO_OPTIONS, OPCAO_VALE_TRANSPORTE_LABEL,
  COR_RACA_OPTIONS, PARENTESCO_OPTIONS, CNH_CATEGORIAS,
} from "@/lib/admissaoConstants";
import { ENTIDADES_CONTRATANTES, TURNOS_FUNCIONARIO } from "@/lib/constants";
import ModalContaSalario from "@/components/ModalContaSalario";
import ModalAssinaturaEletronica from "@/components/ModalAssinaturaEletronica";
import ModalUploadDocumentosContabilidade from "@/components/ModalUploadDocumentosContabilidade";
import CampoMoeda from "@/components/ui/CampoMoeda";
import CampoTelefone from "@/components/ui/CampoTelefone";
import ModalEnviarPacoteEmail from "@/components/ModalEnviarPacoteEmail";
import ModalRenovarLink from "@/components/ModalRenovarLink";
import { podeRenovarLink } from "@/lib/admissaoValidade";
import { linkAdmissaoWhatsapp } from "@/lib/waLinks";
import { funcaoParaExibirNaAdmissao } from "@/lib/admissaoFuncao";
import { ACOES_PACOTE_GERADO, CABECALHO_NAO_INCORPORADOS, descreverDocumentoFora, lerNaoIncorporados, mensagemPacoteSemDocumentos, naoIncorporadosDaAuditoria, type DocumentoForaDoPacote } from "@/lib/pacoteNaoIncorporados";
import { formatarDataHoraBR } from "@/lib/emailPacoteContabilidade";
import type { AdmissaoAdicional, AdmissaoDadosPessoais, AdmissaoDependente, AdmissaoDocumento, AdmissaoEnvelopeAssinatura, AdmissaoDocumentoContabilidade } from "@/types";

type Tab = "dados" | "documentos" | "notas";

interface AdmissaoVtLinha {
  id: string;
  onibus_viacao: string | null;
  percurso: string | null;
  valor_unitario: number | null;
  valor_total_diario: number | null;
  ordem: number;
}

interface AdmissaoValeTransporte {
  opcao: string | null;
  dias_semana: string | null;
  bairro_cidade_trabalho: string | null;
  admissao_vt_linhas: AdmissaoVtLinha[];
}

interface AdmissaoAutorizacaoSindical {
  nome_sindicato: string | null;
  autoriza_assistencial_confederativa: boolean | null;
  autoriza_sindical: boolean | null;
}

interface AdmissaoFull {
  id: string;
  modalidade: string;
  status: string;
  token: string;
  token_expira_em: string;
  readmissao_de_admissao_id?: string | null;
  readmissao_conferido_em?: string | null;
  criado_em: string;
  vaga_id: string | null;
  funcao: string | null;
  salario: number | null;
  tipo_salario: "mensal" | "hora";
  horario_trabalho: string | null;
  turno: string | null;
  data_admissao: string | null;
  // Snapshot de data_admissao no momento em que o pacote da contabilidade foi montado/
  // enviado (ver montar-enviar/route.ts) — null se o pacote nunca foi enviado. Divergindo
  // de data_admissao, indica que a data mudou depois do envio (ver aviso na seção "Dados
  // da Admissão").
  data_admissao_documentos_gerados: string | null;
  entidade_contratante: string | null;
  observacoes_internas: string | null;
  pdf_pacote_path: string | null;
  pdf_pacote_gerado_em: string | null;
  pdf_pacote_gerado_por: string | null;
  // Último envio do pacote por e-mail para a contabilidade (null = nunca enviado por e-mail).
  pacote_enviado_email_em?: string | null;
  pacote_enviado_email_por?: string | null;
  pacote_enviado_email_para?: string | null;
  pacote_gerado_forcado: boolean;
  pacote_gerado_justificativa: string | null;
  carta_banco_path: string | null;
  carta_banco_enviada_em: string | null;
  carta_banco_enviada_por: string | null;
  carta_banco_id: string | null;
  carta_banco_nome: string | null;
  lgpd_aceite_em: string | null;
  lgpd_aceite_ip: string | null;
  cancelada_em: string | null;
  cancelada_por: string | null;
  cancelada_motivo: string | null;
  candidatos: { id: string; nome_completo: string; cargo_pretendido: string; telefone: string | null; email: string | null } | null;
  vagas: { id: string; titulo: string; cliente_id: string | null; clientes: { id: string; nome: string } | null } | null;
}

interface AuditLogEntry {
  id: string;
  created_at: string;
  usuario_nome: string | null;
  acao: string;
  detalhes: Record<string, unknown> | null;
}

interface Props {
  admissao: AdmissaoFull;
  dadosPessoais: AdmissaoDadosPessoais | null;
  dependentes: AdmissaoDependente[];
  documentos: AdmissaoDocumento[];
  adicionais: AdmissaoAdicional[];
  auditLogs: AuditLogEntry[];
  valeTransporte: AdmissaoValeTransporte | null;
  autorizacaoSindical: AdmissaoAutorizacaoSindical | null;
  envelopeInterno: AdmissaoEnvelopeAssinatura | null;
  envelopeContabilidade: AdmissaoEnvelopeAssinatura | null;
  documentosContabilidade: AdmissaoDocumentoContabilidade[];
  // Dias de teste da candidatura de origem (candidatos_vagas, mesmo par candidato+vaga); null = candidatura não encontrada.
  diasTeste?: { qtd: number | null; legado: string | null } | null;
}

const ACAO_LABEL: Record<string, string> = {
  admissao_criada: "Admissão criada",
  admissao_qtd_dias_teste_ajustada_pelo_rh: "Quantidade de dias de teste ajustada pelo RH",
  admissao_atualizada: "Admissão atualizada",
  admissao_pacote_gerado: "Pacote para contabilidade gerado",
  admissao_pacote_enviado_email: "Pacote enviado por e-mail para a contabilidade",
  admissao_pacote_gerado_forcado: "Pacote gerado com pendências (forçado)",
  admissao_documento_upload_pela_equipe: "Documento enviado pela equipe",
  admissao_dados_pessoais_editados_pelo_analista: "Dados pessoais editados pelo analista",
  admissao_dados_pessoais_editados_pelo_candidato: "Dados pessoais editados pelo candidato (link público)",
  admissao_dependente_criado_pelo_analista: "Dependente adicionado pelo analista",
  admissao_dependente_editado_pelo_analista: "Dependente editado pelo analista",
  admissao_dependente_removido_pelo_analista: "Dependente removido pelo analista",
  admissao_vale_transporte_editado_pelo_analista: "Vale Transporte editado pelo analista",
  admissao_dados_admissao_editados_pelo_analista: "Vaga/dados da admissão editados pelo analista",
  admissao_adicionais_atualizados: "Adicionais atualizados",
  admissao_autorizacao_sindical_atualizada: "Autorização Sindical atualizada",
  admissao_cancelada: "Admissão cancelada",
  admissao_link_enviado: "Link enviado por e-mail",
};

function Linha({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="flex justify-between py-1.5 border-b border-gray-50 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-gray-900 font-medium text-right">{value}</span>
    </div>
  );
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="card mb-4">
      <p className="section-title">{titulo}</p>
      {children}
    </div>
  );
}

function formatarAdicionalValor(formatoValor: "percentual" | "fixo", valor: number): string {
  return formatoValor === "percentual"
    ? `${valor.toLocaleString("pt-BR")}%`
    : valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// Só usada pro campo "%" (texto livre digitado em formato brasileiro, ex: "12,5").
function parseValorAdicional(value: string): number {
  const digits = value.replace(/\s/g, "").replace(/^R\$/, "").replace(/\./g, "").replace(",", ".").trim();
  const num = parseFloat(digits);
  return isNaN(num) ? 0 : num;
}

interface AdicionalLinha {
  tipo: string;
  valor: string;
  formato_valor: "percentual" | "fixo";
}

// O campo "R$" usa CampoMoeda, que já emite um número em reais (ex: 1837.4) — o valor
// chega aqui como String(numero), sem separador de milhar. Passar isso por
// parseValorAdicional (que assume formato brasileiro e remove todo ponto) corrompia o
// valor: "1837.4" virava "18374" após remover o ponto. Só o "%" precisa daquele parser,
// já que ali o usuário digita direto em formato brasileiro (ex: "12,5").
function valorAdicionalParaNumero(a: Pick<AdicionalLinha, "valor" | "formato_valor">): number {
  if (a.formato_valor === "fixo") {
    const num = Number(a.valor);
    return isNaN(num) ? 0 : num;
  }
  return parseValorAdicional(a.valor);
}

// ── Edição total pelo analista: infraestrutura genérica para os campos de
// admissao_dados_pessoais, organizados nas mesmas seções que já existiam como somente
// leitura. Cada seção compartilha o mesmo formDP/handleSalvarDP (uma linha só na tabela),
// só muda qual subconjunto de campos é mostrado no formulário de edição.
type TipoCampo = "text" | "date" | "select" | "simnao" | "telefone";

interface CampoDef {
  key: string;
  label: string;
  tipo: TipoCampo;
  options?: { value: string; label: string }[];
}

const SIMNAO_OPTIONS = [{ value: "sim", label: "Sim" }, { value: "nao", label: "Não" }];

const CAMPOS_DADOS_PESSOAIS: CampoDef[] = [
  { key: "nome_completo", label: "Nome completo", tipo: "text" },
  { key: "data_nascimento", label: "Data de nascimento", tipo: "date" },
  { key: "sexo", label: "Sexo", tipo: "select", options: [{ value: "M", label: "Masculino" }, { value: "F", label: "Feminino" }] },
  { key: "estado_civil", label: "Estado civil", tipo: "select", options: ESTADO_CIVIL_OPTIONS },
  { key: "nacionalidade", label: "Nacionalidade", tipo: "text" },
  { key: "naturalidade", label: "Naturalidade", tipo: "text" },
  { key: "pais_nascimento", label: "País de nascimento", tipo: "text" },
  { key: "cor_raca", label: "Cor/Raça", tipo: "select", options: COR_RACA_OPTIONS },
  { key: "cpf", label: "CPF", tipo: "text" },
  { key: "rg_numero", label: "RG número", tipo: "text" },
  { key: "rg_orgao_emissor", label: "RG órgão emissor", tipo: "text" },
  { key: "rg_uf", label: "RG UF", tipo: "text" },
  { key: "rg_data_emissao", label: "RG data de emissão", tipo: "date" },
  { key: "nome_mae", label: "Nome da mãe", tipo: "text" },
  { key: "nacionalidade_mae", label: "Nacionalidade da mãe", tipo: "text" },
  { key: "nome_pai", label: "Nome do pai", tipo: "text" },
  { key: "nacionalidade_pai", label: "Nacionalidade do pai", tipo: "text" },
  { key: "grau_instrucao", label: "Grau de instrução", tipo: "select", options: GRAU_INSTRUCAO_OPTIONS },
];

const CAMPOS_DOCUMENTOS_PROFISSIONAIS: CampoDef[] = [
  { key: "pis_pasep", label: "PIS/PASEP", tipo: "text" },
  { key: "pis_data_cadastramento", label: "Data de cadastramento do PIS", tipo: "date" },
  { key: "possui_ctps_digital", label: "Possui CTPS Digital?", tipo: "simnao" },
  { key: "carteira_trabalho_numero", label: "CTPS Física — número", tipo: "text" },
  { key: "carteira_trabalho_serie", label: "CTPS Física — série", tipo: "text" },
  { key: "carteira_trabalho_uf", label: "CTPS Física — UF", tipo: "text" },
  { key: "ctps_data_emissao", label: "CTPS Física — data de emissão", tipo: "date" },
  { key: "titulo_eleitor", label: "Título de eleitor", tipo: "text" },
  { key: "zona_eleitoral", label: "Zona eleitoral", tipo: "text" },
  { key: "secao_eleitoral", label: "Seção eleitoral", tipo: "text" },
  { key: "reservista", label: "Reservista", tipo: "text" },
  { key: "cnh_numero", label: "CNH número", tipo: "text" },
  { key: "cnh_categoria", label: "CNH categoria", tipo: "select", options: CNH_CATEGORIAS.map((c) => ({ value: c, label: c })) },
  { key: "cnh_validade", label: "CNH validade", tipo: "date" },
  { key: "cnh_data_emissao", label: "CNH data de emissão", tipo: "date" },
  { key: "cnh_uf", label: "CNH UF", tipo: "text" },
];

const CAMPOS_ENDERECO: CampoDef[] = [
  { key: "endereco_cep", label: "CEP", tipo: "text" },
  { key: "endereco_logradouro", label: "Logradouro", tipo: "text" },
  { key: "endereco_numero", label: "Número", tipo: "text" },
  { key: "endereco_complemento", label: "Complemento", tipo: "text" },
  { key: "endereco_bairro", label: "Bairro", tipo: "text" },
  { key: "endereco_cidade", label: "Cidade", tipo: "text" },
  { key: "endereco_uf", label: "UF", tipo: "text" },
  { key: "telefone", label: "Telefone", tipo: "telefone" },
  { key: "email", label: "E-mail", tipo: "text" },
];

const CAMPOS_BANCARIOS: CampoDef[] = [
  { key: "banco", label: "Banco", tipo: "text" },
  { key: "agencia", label: "Agência", tipo: "text" },
  { key: "conta", label: "Conta", tipo: "text" },
  { key: "tipo_conta", label: "Tipo de conta", tipo: "select", options: [{ value: "corrente", label: "Conta Corrente" }, { value: "poupanca", label: "Conta Poupança" }] },
  { key: "pix", label: "Chave PIX", tipo: "text" },
];

// Portabilidade de salário — conceito separado do cadastro bancário geral acima (o
// candidato pode ter conta em outro banco e querer portar o salário só pra ela).
// Renderizados à parte (não no campos.map() genérico de CAMPOS_BANCARIOS) porque os 4
// campos de destino só devem aparecer no formulário de edição quando o toggle estiver
// em "Sim" — igual ao modo leitura logo abaixo. Antes os 5 campos ficavam misturados
// numa lista plana de 10 campos sem nenhuma separação visual em modo edição (diferente
// do modo leitura, que já isolava o bloco), o que tornava fácil mexer sem querer no
// toggle ou nos campos de destino sem perceber — foi exatamente o que reverteu
// deseja_portabilidade_salario de volta pra false minutos depois de ter sido salvo como
// true na admissão da Adriele (ver audit_logs).
const CAMPO_DESEJA_PORTABILIDADE: CampoDef = { key: "deseja_portabilidade_salario", label: "Deseja portabilidade de salário?", tipo: "simnao" };
const CAMPOS_PORTABILIDADE: CampoDef[] = [
  { key: "banco_portabilidade", label: "Banco (portabilidade)", tipo: "text" },
  { key: "agencia_portabilidade", label: "Agência (portabilidade)", tipo: "text" },
  { key: "conta_portabilidade", label: "Conta (portabilidade)", tipo: "text" },
  { key: "tipo_conta_portabilidade", label: "Tipo de conta (portabilidade)", tipo: "select", options: [{ value: "corrente", label: "Conta Corrente" }, { value: "poupanca", label: "Conta Poupança" }] },
];

const CAMPOS_SITUACAO_TRABALHISTA: CampoDef[] = [
  { key: "recebendo_seguro_desemprego", label: "Recebendo seguro-desemprego?", tipo: "simnao" },
  { key: "primeiro_emprego", label: "Primeiro emprego?", tipo: "simnao" },
  { key: "trabalhou_empresa_antes", label: "Já trabalhou nesta empresa antes?", tipo: "simnao" },
  { key: "aposentado", label: "Aposentado?", tipo: "simnao" },
  { key: "dependente_ir", label: "Dependente para Imposto de Renda?", tipo: "simnao" },
  { key: "dependente_salario_familia", label: "Dependente para Salário Família?", tipo: "simnao" },
  { key: "tera_adiantamento", label: "Terá adiantamento salarial?", tipo: "simnao" },
];

const CAMPOS_BOOLEANOS_DP = new Set(
  [...CAMPOS_DOCUMENTOS_PROFISSIONAIS, ...CAMPOS_SITUACAO_TRABALHISTA, ...CAMPOS_BANCARIOS, CAMPO_DESEJA_PORTABILIDADE, ...CAMPOS_PORTABILIDADE]
    .filter((c) => c.tipo === "simnao")
    .map((c) => c.key)
);

function dpParaFormulario(dp: AdmissaoDadosPessoais | null): Record<string, string> {
  if (!dp) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(dp)) {
    if (v == null) { out[k] = ""; continue; }
    if (typeof v === "boolean") { out[k] = v ? "sim" : "nao"; continue; }
    out[k] = String(v);
  }
  return out;
}

function formularioParaPayload(form: Record<string, string>): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(form)) {
    if (CAMPOS_BOOLEANOS_DP.has(k)) { payload[k] = v === "sim" ? true : v === "nao" ? false : null; continue; }
    payload[k] = v.trim() === "" ? null : v;
  }
  return payload;
}

function CampoValor({ def, valor, onChange }: { def: CampoDef; valor: string; onChange: (v: string) => void }) {
  if (def.tipo === "select" || def.tipo === "simnao") {
    const options = def.tipo === "simnao" ? SIMNAO_OPTIONS : def.options ?? [];
    return (
      <select value={valor} onChange={(e) => onChange(e.target.value)} className="input-field text-sm">
        <option value="">Selecione</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }
  if (def.tipo === "telefone") {
    return <CampoTelefone value={valor} onChange={onChange} className="input-field text-sm" />;
  }
  return (
    <input
      type={def.tipo === "date" ? "date" : "text"}
      value={valor}
      onChange={(e) => onChange(e.target.value)}
      className="input-field text-sm"
    />
  );
}

function SecaoEditavelDP({
  titulo, campos, editando, formDP, salvando, onIniciarEdicao, onCampo, onSalvar, onCancelar, children, edicaoExtra,
}: {
  titulo: string;
  campos: CampoDef[];
  editando: boolean;
  formDP: Record<string, string>;
  salvando: boolean;
  onIniciarEdicao: () => void;
  onCampo: (key: string, valor: string) => void;
  onSalvar: () => void;
  onCancelar: () => void;
  children: React.ReactNode;
  // Conteúdo extra mostrado só em modo edição, depois dos `campos` genéricos — usado
  // pelo bloco de portabilidade em "Dados Bancários", que precisa de exibição
  // condicional (só mostra os 4 campos de destino quando o toggle está em "Sim"), algo
  // que o campos.map() genérico não suporta.
  edicaoExtra?: React.ReactNode;
}) {
  return (
    <Secao titulo={titulo}>
      <div className="flex justify-end mb-1">
        {!editando && (
          <button onClick={onIniciarEdicao} className="text-xs font-semibold" style={{ color: "#B45309" }}>
            Editar
          </button>
        )}
      </div>
      {editando ? (
        <div>
          {campos.map((c) => (
            <div key={c.key} className="mb-2">
              <label className="block text-xs text-gray-500 mb-1">{c.label}</label>
              <CampoValor def={c} valor={formDP[c.key] ?? ""} onChange={(v) => onCampo(c.key, v)} />
            </div>
          ))}
          {edicaoExtra}
          <div className="flex gap-2 justify-end mt-2">
            <button onClick={onCancelar} className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvando}>
              Cancelar
            </button>
            <button onClick={onSalvar} className="btn-primary" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvando}>
              {salvando ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </div>
      ) : children}
    </Secao>
  );
}

interface DependenteForm {
  id?: string;
  nome: string;
  parentesco: string;
  data_nascimento: string;
  cpf: string;
  nome_mae: string;
  cpf_mae: string;
  cartorio: string;
  local_nascimento: string;
  declaracao_nascido_vivo: string;
  num_registro: string;
  num_livro: string;
  num_folha: string;
}

function dependenteParaFormulario(d: AdmissaoDependente): DependenteForm {
  return {
    id: d.id,
    nome: d.nome ?? "",
    parentesco: d.parentesco ?? "",
    data_nascimento: d.data_nascimento ?? "",
    cpf: d.cpf ?? "",
    nome_mae: d.nome_mae ?? "",
    cpf_mae: d.cpf_mae ?? "",
    cartorio: d.cartorio ?? "",
    local_nascimento: d.local_nascimento ?? "",
    declaracao_nascido_vivo: d.declaracao_nascido_vivo ?? "",
    num_registro: d.num_registro ?? "",
    num_livro: d.num_livro ?? "",
    num_folha: d.num_folha ?? "",
  };
}

const DEPENDENTE_VAZIO: DependenteForm = {
  nome: "", parentesco: "", data_nascimento: "", cpf: "", nome_mae: "", cpf_mae: "",
  cartorio: "", local_nascimento: "", declaracao_nascido_vivo: "", num_registro: "", num_livro: "", num_folha: "",
};

interface ValeTransporteLinhaForm {
  onibus_viacao: string;
  percurso: string;
  valor_unitario: string;
  valor_total_diario: string;
}

interface ValeTransporteForm {
  opcao: string;
  dias_semana: string;
  bairro_cidade_trabalho: string;
  termos_aceitos: string;
  linhas: ValeTransporteLinhaForm[];
}

interface VagaOpcao {
  id: string;
  titulo: string;
  status: string;
  clientes: { id: string; nome: string } | null;
}

export default function AdmissaoDetalheClient({ admissao, dadosPessoais, dependentes, documentos: documentosIniciais, adicionais: adicionaisIniciais, auditLogs, valeTransporte, autorizacaoSindical, envelopeInterno, envelopeContabilidade, documentosContabilidade, diasTeste }: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("dados");
  const [status, setStatus] = useState(admissao.status);
  // Link público do candidato: muda quando o RH renova (o token novo só existe depois da renovação, então fica em estado).
  const [linkAdm, setLinkAdm] = useState({ token: admissao.token, expiraEm: admissao.token_expira_em });
  const [renovandoLink, setRenovandoLink] = useState(false);
  const [linkRenovadoAgora, setLinkRenovadoAgora] = useState(false);
  const [documentos, setDocumentos] = useState(documentosIniciais);
  const [adicionais, setAdicionais] = useState(adicionaisIniciais);
  const [editandoAdicionais, setEditandoAdicionais] = useState(false);
  const [linhasAdicionais, setLinhasAdicionais] = useState<AdicionalLinha[]>([]);
  const [salvandoAdicionais, setSalvandoAdicionais] = useState(false);
  const [autorizacaoSindicalAtual, setAutorizacaoSindicalAtual] = useState(autorizacaoSindical);
  const [editandoAS, setEditandoAS] = useState(false);
  const [nomeSindicatoEdit, setNomeSindicatoEdit] = useState("");
  const [autorizaAssistencialEdit, setAutorizaAssistencialEdit] = useState<"" | "sim" | "nao">("");
  const [autorizaSindicalEdit, setAutorizaSindicalEdit] = useState<"" | "sim" | "nao">("");
  const [salvandoAS, setSalvandoAS] = useState(false);
  const [observacoes, setObservacoes] = useState(admissao.observacoes_internas ?? "");
  const [salvandoObs, setSalvandoObs] = useState(false);
  const [dataExameAdmissional, setDataExameAdmissional] = useState(dadosPessoais?.data_exame_admissional ?? "");
  const [salvandoExame, setSalvandoExame] = useState(false);
  const [salvandoStatus, setSalvandoStatus] = useState(false);
  const [rejeitandoId, setRejeitandoId] = useState<string | null>(null);
  const [motivoSelecionado, setMotivoSelecionado] = useState("");
  const [motivoOutro, setMotivoOutro] = useState("");
  const [processandoDocId, setProcessandoDocId] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [uploadAlvo, setUploadAlvo] = useState<{ tipo: string; docId?: string; label: string } | null>(null);
  const [enviandoUpload, setEnviandoUpload] = useState(false);
  const [erroUpload, setErroUpload] = useState("");
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [abrindoPacote, setAbrindoPacote] = useState(false);
  const [baixandoPacote, setBaixandoPacote] = useState(false);
  const [modalEmailAberto, setModalEmailAberto] = useState(false);
  const [toast, setToast] = useState("");
  const [erroPacote, setErroPacote] = useState("");
  // Documentos que ficaram FORA do último pacote gerado (null = ainda não gerou nesta sessão: vale o que a auditoria do último pacote registrou).
  const [naoIncorporadosRecentes, setNaoIncorporadosRecentes] = useState<DocumentoForaDoPacote[] | null>(null);
  const [confirmarEnvioFaltando, setConfirmarEnvioFaltando] = useState(false);
  const [solicitandoCorrecao, setSolicitandoCorrecao] = useState(false);
  const [notaCorrecao, setNotaCorrecao] = useState("");
  const [enviandoCorrecao, setEnviandoCorrecao] = useState(false);
  const [forcandoPacote, setForcandoPacote] = useState(false);
  const [justificativaForcar, setJustificativaForcar] = useState("");
  const [gerandoPdfForcado, setGerandoPdfForcado] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [motivoCancelamento, setMotivoCancelamento] = useState("");
  const [enviandoCancelamento, setEnviandoCancelamento] = useState(false);
  const [erroCancelamento, setErroCancelamento] = useState("");
  const [cancelandoEnvelopeContabilidade, setCancelandoEnvelopeContabilidade] = useState(false);
  const [motivoCancelamentoEnvelope, setMotivoCancelamentoEnvelope] = useState("");
  const [confirmarCancelamentoManualEnvelope, setConfirmarCancelamentoManualEnvelope] = useState(false);
  const [enviandoCancelamentoEnvelope, setEnviandoCancelamentoEnvelope] = useState(false);
  const [erroCancelamentoEnvelope, setErroCancelamentoEnvelope] = useState("");
  const [avisoCancelamento, setAvisoCancelamento] = useState("");
  const [canceladaInfo, setCanceladaInfo] = useState(
    admissao.cancelada_em ? { em: admissao.cancelada_em, motivo: admissao.cancelada_motivo ?? "" } : null
  );
  const [modalContaSalarioAberto, setModalContaSalarioAberto] = useState(false);
  const [modalAssinaturaAberto, setModalAssinaturaAberto] = useState(false);
  const [abrindoAssinatura, setAbrindoAssinatura] = useState(false);
  const [modalContabilidadeAberto, setModalContabilidadeAberto] = useState(false);
  const [abrindoCarta, setAbrindoCarta] = useState(false);
  const [abrindoContrato, setAbrindoContrato] = useState(false);

  // ── Edição total pelo analista ──────────────────────────────────────────
  const [dp, setDp] = useState(dadosPessoais);
  const [secaoDPEditando, setSecaoDPEditando] = useState<string | null>(null);
  const [formDP, setFormDP] = useState<Record<string, string>>({});
  const [salvandoDP, setSalvandoDP] = useState(false);

  const [vagaAtual, setVagaAtual] = useState({
    id: admissao.vaga_id,
    titulo: admissao.vagas?.titulo ?? null,
    clienteNome: admissao.vagas?.clientes?.nome ?? null,
    // Usado só pra filtrar documentos condicionais por cliente no pacote da contabilidade
    // (ver ModalUploadDocumentosContabilidade) — ex: os 2 termos exclusivos da Novacki.
    clienteId: admissao.vagas?.cliente_id ?? null,
  });
  const [funcaoAtual, setFuncaoAtual] = useState(admissao.funcao);
  const [salarioAtual, setSalarioAtual] = useState(admissao.salario);
  const [tipoSalarioAtual, setTipoSalarioAtual] = useState(admissao.tipo_salario);
  const [horarioAtual, setHorarioAtual] = useState(admissao.horario_trabalho);
  const [turnoAtual, setTurnoAtual] = useState(admissao.turno);
  const [entidadeAtual, setEntidadeAtual] = useState(admissao.entidade_contratante);
  const [dataAdmissaoAtual, setDataAdmissaoAtual] = useState(admissao.data_admissao);
  const [editandoDadosAdmissao, setEditandoDadosAdmissao] = useState(false);
  const [formDadosAdmissao, setFormDadosAdmissao] = useState({ vagaId: "", funcao: "", salario: "", tipoSalario: "mensal" as "mensal" | "hora", horario: "", turno: "", entidade: "", dataAdmissao: "" });
  const [vagasDisponiveis, setVagasDisponiveis] = useState<VagaOpcao[]>([]);
  const [carregandoVagas, setCarregandoVagas] = useState(false);
  const [buscaVaga, setBuscaVaga] = useState("");
  const [salvandoDadosAdmissao, setSalvandoDadosAdmissao] = useState(false);

  const [dependentesAtuais, setDependentesAtuais] = useState(dependentes);
  const [editandoDependentes, setEditandoDependentes] = useState(false);
  const [linhasDependentes, setLinhasDependentes] = useState<DependenteForm[]>([]);
  const [salvandoDependentes, setSalvandoDependentes] = useState(false);

  const [valeTransporteAtual, setValeTransporteAtual] = useState(valeTransporte);
  const [editandoVT, setEditandoVT] = useState(false);
  const [formVT, setFormVT] = useState<ValeTransporteForm>({ opcao: "", dias_semana: "", bairro_cidade_trabalho: "", termos_aceitos: "", linhas: [] });
  const [salvandoVT, setSalvandoVT] = useState(false);

  const showToast = (msg: string, ms = 4000) => { setToast(msg); setTimeout(() => setToast(""), ms); };

  const iniciarEdicaoDP = (secao: string) => {
    setFormDP(dpParaFormulario(dp));
    setSecaoDPEditando(secao);
  };

  const cancelarEdicaoDP = () => setSecaoDPEditando(null);

  const atualizarCampoDP = (key: string, valor: string) => {
    setFormDP((prev) => ({ ...prev, [key]: valor }));
  };

  const handleSalvarDP = async () => {
    setSalvandoDP(true);
    try {
      const payload = formularioParaPayload(formDP);
      const res = await fetch(`/api/admissoes/${admissao.id}/dados-pessoais`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) { showToast(json.error || "Erro ao salvar."); return; }
      setDp(json.data);
      setSecaoDPEditando(null);
      router.refresh();
    } catch {
      showToast("Erro de conexão ao salvar.");
    } finally {
      setSalvandoDP(false);
    }
  };

  const iniciarEdicaoDadosAdmissao = () => {
    setFormDadosAdmissao({
      vagaId: vagaAtual.id ?? "",
      funcao: funcaoAtual ?? "",
      salario: salarioAtual != null ? String(salarioAtual) : "",
      tipoSalario: tipoSalarioAtual,
      horario: horarioAtual ?? "",
      turno: turnoAtual ?? "",
      entidade: entidadeAtual ?? "",
      dataAdmissao: dataAdmissaoAtual ?? "",
    });
    setBuscaVaga("");
    setEditandoDadosAdmissao(true);
    if (vagasDisponiveis.length === 0) {
      setCarregandoVagas(true);
      fetch("/api/vagas")
        .then((r) => r.json())
        .then(({ data }) => setVagasDisponiveis(data ?? []))
        .catch(() => showToast("Erro ao carregar lista de vagas."))
        .finally(() => setCarregandoVagas(false));
    }
  };

  const cancelarEdicaoDadosAdmissao = () => setEditandoDadosAdmissao(false);

  const atualizarCampoDadosAdmissao = <K extends keyof typeof formDadosAdmissao>(campo: K, valor: (typeof formDadosAdmissao)[K]) => {
    setFormDadosAdmissao((prev) => ({ ...prev, [campo]: valor }));
  };

  // "Salvar horário" do modelo de jornada: grava SÓ o horário (mesma rota do Salvar da edição) e não mexe nos outros campos do formulário, salvos ou não.
  const salvarHorarioModelo = async (texto: string): Promise<string | null> => {
    const { erro, data } = await salvarHorarioAdmissao(admissao.id, texto);
    if (erro) return erro;
    setHorarioAtual((data?.horario_trabalho as string | null | undefined) ?? texto);
    showToast("Horário salvo.");
    router.refresh();
    return null;
  };

  const vagaTrocada = editandoDadosAdmissao && formDadosAdmissao.vagaId && formDadosAdmissao.vagaId !== (vagaAtual.id ?? "");

  const handleSalvarDadosAdmissao = async () => {
    setSalvandoDadosAdmissao(true);
    try {
      const payload: Record<string, unknown> = {};
      if (formDadosAdmissao.vagaId && formDadosAdmissao.vagaId !== (vagaAtual.id ?? "")) payload.vaga_id = formDadosAdmissao.vagaId;
      if (formDadosAdmissao.funcao.trim()) payload.funcao = formDadosAdmissao.funcao.trim();
      // Vem do CampoMoeda (String(numero), sem separador de milhar) — não usa
      // parseValorAdicional aqui, que corromperia o valor (ver comentário acima).
      const salarioNum = Number(formDadosAdmissao.salario) || 0;
      if (salarioNum > 0) payload.salario = salarioNum;
      payload.tipo_salario = formDadosAdmissao.tipoSalario;
      if (formDadosAdmissao.horario.trim()) payload.horario_trabalho = formDadosAdmissao.horario.trim();
      payload.turno = formDadosAdmissao.turno || null;
      if (formDadosAdmissao.entidade) payload.entidade_contratante = formDadosAdmissao.entidade;
      if (formDadosAdmissao.dataAdmissao) payload.data_admissao = formDadosAdmissao.dataAdmissao;

      const res = await fetch(`/api/admissoes/${admissao.id}/dados-admissao`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) { showToast(json.error || "Erro ao salvar dados da admissão."); return; }

      const novaVaga = json.data.vagas as { id: string; titulo: string; cliente_id: string | null; clientes: { nome: string } | null } | null;
      setVagaAtual({
        id: json.data.vaga_id,
        titulo: novaVaga?.titulo ?? null,
        clienteNome: novaVaga?.clientes?.nome ?? null,
        clienteId: novaVaga?.cliente_id ?? null,
      });
      setFuncaoAtual(json.data.funcao);
      setSalarioAtual(json.data.salario);
      setTipoSalarioAtual(json.data.tipo_salario);
      setHorarioAtual(json.data.horario_trabalho);
      setTurnoAtual(json.data.turno);
      setEntidadeAtual(json.data.entidade_contratante);
      setDataAdmissaoAtual(json.data.data_admissao);
      setEditandoDadosAdmissao(false);
      router.refresh();
    } catch {
      showToast("Erro de conexão ao salvar dados da admissão.");
    } finally {
      setSalvandoDadosAdmissao(false);
    }
  };

  const vagasFiltradas = vagasDisponiveis.filter((v) => {
    if (!buscaVaga.trim()) return true;
    const termo = buscaVaga.trim().toLowerCase();
    return v.titulo.toLowerCase().includes(termo) || (v.clientes?.nome ?? "").toLowerCase().includes(termo);
  });

  const iniciarEdicaoDependentes = () => {
    setLinhasDependentes(dependentesAtuais.map(dependenteParaFormulario));
    setEditandoDependentes(true);
  };

  const cancelarEdicaoDependentes = () => setEditandoDependentes(false);

  const adicionarDependenteLinha = () => setLinhasDependentes((prev) => [...prev, { ...DEPENDENTE_VAZIO }]);

  const removerDependenteLinha = (idx: number) => setLinhasDependentes((prev) => prev.filter((_, i) => i !== idx));

  const atualizarCampoDependente = <K extends keyof DependenteForm>(idx: number, campo: K, valor: DependenteForm[K]) => {
    setLinhasDependentes((prev) => prev.map((d, i) => (i === idx ? { ...d, [campo]: valor } : d)));
  };

  const handleSalvarDependentes = async () => {
    setSalvandoDependentes(true);
    try {
      const idsAtuais = new Set(linhasDependentes.filter((d) => d.id).map((d) => d.id));
      const removidos = dependentesAtuais.filter((d) => !idsAtuais.has(d.id));

      for (const rem of removidos) {
        await fetch(`/api/admissoes/${admissao.id}/dependentes/${rem.id}`, { method: "DELETE" });
      }

      const resultado: AdmissaoDependente[] = [];
      for (const linha of linhasDependentes) {
        if (!linha.nome.trim()) continue;
        const payload = {
          nome: linha.nome.trim(),
          parentesco: linha.parentesco || null,
          data_nascimento: linha.data_nascimento || null,
          cpf: linha.cpf || null,
          nome_mae: linha.nome_mae || null,
          cpf_mae: linha.cpf_mae || null,
          cartorio: linha.cartorio || null,
          local_nascimento: linha.local_nascimento || null,
          declaracao_nascido_vivo: linha.declaracao_nascido_vivo || null,
          num_registro: linha.num_registro || null,
          num_livro: linha.num_livro || null,
          num_folha: linha.num_folha || null,
        };
        const url = linha.id ? `/api/admissoes/${admissao.id}/dependentes/${linha.id}` : `/api/admissoes/${admissao.id}/dependentes`;
        const res = await fetch(url, {
          method: linha.id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (!res.ok) { showToast(json.error || "Erro ao salvar um dos dependentes."); continue; }
        resultado.push(json.data);
      }

      setDependentesAtuais(resultado);
      setEditandoDependentes(false);
      router.refresh();
    } catch {
      showToast("Erro de conexão ao salvar dependentes.");
    } finally {
      setSalvandoDependentes(false);
    }
  };

  const iniciarEdicaoVT = () => {
    setFormVT({
      opcao: valeTransporteAtual?.opcao ?? "",
      dias_semana: valeTransporteAtual?.dias_semana ?? "",
      bairro_cidade_trabalho: valeTransporteAtual?.bairro_cidade_trabalho ?? "",
      termos_aceitos: "",
      linhas: (valeTransporteAtual?.admissao_vt_linhas ?? []).map((l) => ({
        onibus_viacao: l.onibus_viacao ?? "",
        percurso: l.percurso ?? "",
        valor_unitario: l.valor_unitario != null ? String(l.valor_unitario) : "",
        valor_total_diario: l.valor_total_diario != null ? String(l.valor_total_diario) : "",
      })),
    });
    setEditandoVT(true);
  };

  const cancelarEdicaoVT = () => setEditandoVT(false);

  const atualizarCampoVT = <K extends keyof ValeTransporteForm>(campo: K, valor: ValeTransporteForm[K]) => {
    setFormVT((prev) => ({ ...prev, [campo]: valor }));
  };

  const adicionarLinhaVT = () => {
    if (formVT.linhas.length >= 2) return;
    setFormVT((prev) => ({ ...prev, linhas: [...prev.linhas, { onibus_viacao: "", percurso: "", valor_unitario: "", valor_total_diario: "" }] }));
  };

  const removerLinhaVT = (idx: number) => setFormVT((prev) => ({ ...prev, linhas: prev.linhas.filter((_, i) => i !== idx) }));

  const atualizarLinhaVT = <K extends keyof ValeTransporteLinhaForm>(idx: number, campo: K, valor: ValeTransporteLinhaForm[K]) => {
    setFormVT((prev) => ({ ...prev, linhas: prev.linhas.map((l, i) => (i === idx ? { ...l, [campo]: valor } : l)) }));
  };

  const handleSalvarVT = async () => {
    setSalvandoVT(true);
    try {
      const payload = {
        opcao: formVT.opcao || null,
        dias_semana: formVT.dias_semana.trim() || null,
        bairro_cidade_trabalho: formVT.bairro_cidade_trabalho.trim() || null,
        termos_aceitos: formVT.termos_aceitos === "sim" ? true : formVT.termos_aceitos === "nao" ? false : null,
        linhas: formVT.linhas
          .filter((l) => l.onibus_viacao.trim() || l.percurso.trim())
          .map((l) => ({
            onibus_viacao: l.onibus_viacao.trim() || null,
            percurso: l.percurso.trim() || null,
            valor_unitario: l.valor_unitario.trim() || null,
            valor_total_diario: l.valor_total_diario.trim() || null,
          })),
      };
      const res = await fetch(`/api/admissoes/${admissao.id}/vale-transporte`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) { showToast(json.error || "Erro ao salvar o Vale Transporte."); return; }
      setValeTransporteAtual(json.data);
      setEditandoVT(false);
      router.refresh();
    } catch {
      showToast("Erro de conexão ao salvar o Vale Transporte.");
    } finally {
      setSalvandoVT(false);
    }
  };

  const handleStatusChange = async (novoStatus: string) => {
    setSalvandoStatus(true);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: novoStatus }),
      });
      if (res.ok) { setStatus(novoStatus); router.refresh(); }
    } finally {
      setSalvandoStatus(false);
    }
  };

  // Reabre o acesso do candidato ao mesmo link — mesma lógica que hoje é feita "na mão"
  // pelo dropdown de status genérico (levando de volta pra "em_preenchimento", o único
  // valor fora de STATUS_JA_ENVIADO que faz sentido como "retomando o preenchimento").
  const handleSolicitarCorrecao = async () => {
    setEnviandoCorrecao(true);
    try {
      const notaFinal = notaCorrecao.trim()
        ? `[Solicitação de correção — ${new Date().toLocaleString("pt-BR")}] ${notaCorrecao.trim()}`
        : "";
      const observacoesAtualizadas = notaFinal
        ? (observacoes.trim() ? `${observacoes.trim()}\n\n${notaFinal}` : notaFinal)
        : undefined;

      const res = await fetch(`/api/admissoes/${admissao.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "em_preenchimento",
          ...(observacoesAtualizadas !== undefined ? { observacoes_internas: observacoesAtualizadas } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { showToast(json.error || "Erro ao solicitar correção."); return; }

      setStatus("em_preenchimento");
      if (observacoesAtualizadas !== undefined) setObservacoes(observacoesAtualizadas);
      setSolicitandoCorrecao(false);
      setNotaCorrecao("");
      showToast("Acesso do candidato reaberto — ele já pode corrigir o documento pelo mesmo link.");
      router.refresh();
    } catch {
      showToast("Erro de conexão ao solicitar correção.");
    } finally {
      setEnviandoCorrecao(false);
    }
  };

  const handleSalvarObservacoes = async () => {
    setSalvandoObs(true);
    try {
      await fetch(`/api/admissoes/${admissao.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ observacoes_internas: observacoes }),
      });
    } finally {
      setSalvandoObs(false);
    }
  };

  const handleSalvarExameAdmissional = async () => {
    setSalvandoExame(true);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/dados-pessoais`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data_exame_admissional: dataExameAdmissional || null }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        showToast(json.error || "Erro ao salvar a data do exame admissional.");
      }
    } catch {
      showToast("Erro de conexão ao salvar a data do exame admissional.");
    } finally {
      setSalvandoExame(false);
    }
  };

  const iniciarEdicaoAdicionais = () => {
    setLinhasAdicionais(adicionais.map((a) => ({ tipo: a.tipo, valor: String(a.valor), formato_valor: a.formato_valor })));
    setEditandoAdicionais(true);
  };

  const cancelarEdicaoAdicionais = () => {
    setEditandoAdicionais(false);
    setLinhasAdicionais([]);
  };

  const adicionarLinhaAdicional = () => {
    setLinhasAdicionais((prev) => [...prev, { tipo: "", valor: "", formato_valor: "percentual" }]);
  };

  const removerLinhaAdicional = (idx: number) => {
    setLinhasAdicionais((prev) => prev.filter((_, i) => i !== idx));
  };

  const atualizarLinhaAdicional = <K extends keyof AdicionalLinha>(idx: number, campo: K, valor: AdicionalLinha[K]) => {
    setLinhasAdicionais((prev) => prev.map((a, i) => (i === idx ? { ...a, [campo]: valor } : a)));
  };

  const handleSalvarAdicionais = async () => {
    setSalvandoAdicionais(true);
    try {
      const payload = linhasAdicionais
        .filter((a) => a.tipo.trim() && valorAdicionalParaNumero(a) > 0)
        .map((a) => ({ tipo: a.tipo.trim(), formato_valor: a.formato_valor, valor: valorAdicionalParaNumero(a) }));
      const res = await fetch(`/api/admissoes/${admissao.id}/adicionais`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adicionais: payload }),
      });
      const json = await res.json();
      if (!res.ok) { showToast(json.error || "Erro ao salvar os adicionais."); return; }
      setAdicionais(json.data);
      setEditandoAdicionais(false);
      setLinhasAdicionais([]);
    } catch {
      showToast("Erro de conexão ao salvar os adicionais.");
    } finally {
      setSalvandoAdicionais(false);
    }
  };

  const iniciarEdicaoAS = () => {
    setNomeSindicatoEdit(autorizacaoSindicalAtual?.nome_sindicato ?? "");
    setAutorizaAssistencialEdit(
      autorizacaoSindicalAtual?.autoriza_assistencial_confederativa === true ? "sim"
        : autorizacaoSindicalAtual?.autoriza_assistencial_confederativa === false ? "nao" : ""
    );
    setAutorizaSindicalEdit(
      autorizacaoSindicalAtual?.autoriza_sindical === true ? "sim"
        : autorizacaoSindicalAtual?.autoriza_sindical === false ? "nao" : ""
    );
    setEditandoAS(true);
  };

  const cancelarEdicaoAS = () => {
    setEditandoAS(false);
  };

  const handleSalvarAS = async () => {
    setSalvandoAS(true);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/autorizacao-sindical`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome_sindicato: nomeSindicatoEdit.trim() || null,
          autoriza_assistencial_confederativa: autorizaAssistencialEdit === "sim" ? true : autorizaAssistencialEdit === "nao" ? false : null,
          autoriza_sindical: autorizaSindicalEdit === "sim" ? true : autorizaSindicalEdit === "nao" ? false : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) { showToast(json.error || "Erro ao salvar a autorização sindical."); return; }
      setAutorizacaoSindicalAtual(json.data);
      setEditandoAS(false);
    } catch {
      showToast("Erro de conexão ao salvar a autorização sindical.");
    } finally {
      setSalvandoAS(false);
    }
  };

  // Upload feito pela própria equipe em nome do candidato — caminho paralelo ao do
  // candidato (mesmo padrão de doc_id pra tipos multi-arquivo), pros casos em que ele
  // perde acesso, se confunde, ou é mais rápido a equipe resolver direto pelo painel.
  const iniciarUpload = (tipo: string, docId: string | undefined, label: string) => {
    setErroUpload("");
    setUploadAlvo({ tipo, docId, label });
    uploadInputRef.current?.click();
  };

  const handleArquivoSelecionado = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !uploadAlvo) return;

    setErroUpload("");
    if (file.size > 10 * 1024 * 1024) { setErroUpload(`"${file.name}" é maior que 10MB.`); return; }
    const tiposAceitos = ["image/jpeg", "image/png", "image/heic", "application/pdf"];
    if (!tiposAceitos.includes(file.type) && !file.name.toLowerCase().endsWith(".heic")) {
      setErroUpload(`Formato de "${file.name}" não aceito. Envie JPG, PNG, PDF ou HEIC.`);
      return;
    }

    setEnviandoUpload(true);
    try {
      const formData = new FormData();
      formData.append("arquivo", file);
      if (uploadAlvo.docId) formData.append("doc_id", uploadAlvo.docId);
      const res = await fetch(`/api/admissoes/${admissao.id}/documentos-upload/${uploadAlvo.tipo}`, {
        method: "PATCH",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) { setErroUpload(json.error || "Erro ao enviar o documento."); return; }

      setDocumentos((prev) => {
        const existe = prev.some((d) => d.id === json.data.id);
        return existe ? prev.map((d) => (d.id === json.data.id ? json.data : d)) : [...prev, json.data];
      });
      showToast(`"${uploadAlvo.label}" enviado com sucesso — aguardando aprovação.`);
    } catch {
      setErroUpload("Erro de conexão ao enviar o documento.");
    } finally {
      setEnviandoUpload(false);
      setUploadAlvo(null);
    }
  };

  const handleVisualizar = async (doc: AdmissaoDocumento) => {
    const res = await fetch(`/api/admissoes/${admissao.id}/documentos/${doc.id}`);
    const json = await res.json();
    if (res.ok && json.signedUrl) window.open(json.signedUrl, "_blank");
    else showToast(json.error || "Erro ao gerar visualização.");
  };

  // storage_path segue o padrão "<admissaoId>/<tipo>/<timestamp>-<nomeSanitizado>" (ver
  // rotas de upload) — extrai só o nome original pra dar ao arquivo baixado.
  const nomeArquivoDoc = (storagePath: string): string => {
    const ultimoSegmento = storagePath.split("/").pop() ?? storagePath;
    return ultimoSegmento.replace(/^\d+-/, "");
  };

  const handleBaixar = async (doc: AdmissaoDocumento) => {
    if (!doc.storage_path) return;
    const res = await fetch(`/api/admissoes/${admissao.id}/documentos/${doc.id}`);
    const json = await res.json();
    if (!res.ok || !json.signedUrl) { showToast(json.error || "Erro ao gerar download."); return; }
    try {
      const arquivoRes = await fetch(json.signedUrl);
      const blob = await arquivoRes.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nomeArquivoDoc(doc.storage_path);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      showToast("Erro ao baixar o documento.");
    }
  };

  const handleAprovar = async (doc: AdmissaoDocumento) => {
    setProcessandoDocId(doc.id);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/documentos/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "aprovado" }),
      });
      const json = await res.json();
      if (res.ok) setDocumentos((prev) => prev.map((d) => (d.id === doc.id ? json.data : d)));
    } finally {
      setProcessandoDocId(null);
    }
  };

  const isOutroMotivo = motivoSelecionado === OUTRO_MOTIVO_REPROVACAO;
  const motivoValido = isOutroMotivo ? motivoOutro.trim().length > 0 : motivoSelecionado.trim().length > 0;

  const handleConfirmarRejeicao = async (doc: AdmissaoDocumento) => {
    if (!motivoValido) return;
    const motivoFinal = isOutroMotivo ? motivoOutro.trim() : motivoSelecionado;
    setProcessandoDocId(doc.id);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/documentos/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "rejeitado", motivo_rejeicao: motivoFinal }),
      });
      const json = await res.json();
      if (res.ok) {
        setDocumentos((prev) => prev.map((d) => (d.id === doc.id ? json.data : d)));
        setRejeitandoId(null);
        setMotivoSelecionado("");
        setMotivoOutro("");
        if (json.whatsappUrl) {
          showToast("Documento rejeitado. Clique para notificar o candidato.");
          window.open(json.whatsappUrl, "_blank");
        }
      }
    } finally {
      setProcessandoDocId(null);
    }
  };

  // Card de um documento — extraído do loop principal (DOCUMENTOS_ADMISSAO.map abaixo)
  // pra ser reaproveitado também pelo bloco especial de "RG (verso)", que não faz parte
  // desse loop (é posicionado manualmente ao lado do card de "rg", não na ordem do array).
  const renderDocCard = (doc: AdmissaoDocumento, label: string) => {
    const statusBadge: Record<string, { label: string; bg: string; text: string }> = {
      pendente: { label: "Pendente", bg: "#F3F4F6", text: "#6B7280" },
      enviado: { label: "Enviado", bg: "#DBEAFE", text: "#1D4ED8" },
      aprovado: { label: "Aprovado ✅", bg: "#DCFCE7", text: "#15803D" },
      rejeitado: { label: "Rejeitado ❌", bg: "#FEE2E2", text: "#991B1B" },
    };
    const sb = statusBadge[doc.status] ?? statusBadge.pendente;
    const processando = processandoDocId === doc.id;
    const enviandoEsta = enviandoUpload && uploadAlvo?.docId === doc.id;

    return (
      <div key={doc.id} className="card mb-3">
        <div className="flex items-center justify-between mb-1">
          <p className="text-sm font-bold text-gray-900">{label}</p>
          <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 999, background: sb.bg, color: sb.text }}>
            {sb.label}
          </span>
        </div>
        {doc.copiado_de_admissao_id && (
          <span data-selo-anterior style={{ display: "inline-block", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "#FEF3C7", color: "#92400E" }}>
            ↻ Veio da admissão anterior
          </span>
        )}
        {doc.motivo_rejeicao && <p className="text-xs text-red-600 mb-2">Motivo: {doc.motivo_rejeicao}</p>}

        <div className="flex gap-2 flex-wrap mt-2">
          {doc.storage_path && (
            <button onClick={() => handleVisualizar(doc)} className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }}>
              Visualizar
            </button>
          )}
          {doc.storage_path && (
            <button onClick={() => handleBaixar(doc)} className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }}>
              Baixar
            </button>
          )}
          <button
            onClick={() => iniciarUpload(doc.tipo_documento, doc.id, label)}
            disabled={enviandoEsta}
            className="btn-outline" style={{ padding: "5px 12px", fontSize: 12, opacity: enviandoEsta ? 0.6 : 1 }}
          >
            {enviandoEsta ? "Enviando..." : doc.storage_path ? "Substituir arquivo" : "Enviar documento"}
          </button>
          {doc.status === "enviado" && (
            <>
              <button
                onClick={() => handleAprovar(doc)} disabled={processando}
                style={{ padding: "5px 12px", fontSize: 12, fontWeight: 600, borderRadius: 8, border: "1px solid #16A34A", background: "#F0FDF4", color: "#15803D", cursor: "pointer" }}
              >
                ✅ Aprovar
              </button>
              <button
                onClick={() => { setRejeitandoId(rejeitandoId === doc.id ? null : doc.id); setMotivoSelecionado(""); setMotivoOutro(""); }}
                disabled={processando}
                style={{ padding: "5px 12px", fontSize: 12, fontWeight: 600, borderRadius: 8, border: "1px solid #DC2626", background: "#FEF2F2", color: "#991B1B", cursor: "pointer" }}
              >
                ❌ Rejeitar
              </button>
            </>
          )}
        </div>

        {rejeitandoId === doc.id && (
          <div className="mt-3 border-t border-gray-100 pt-3">
            <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Motivo da rejeição *</label>
            <select value={motivoSelecionado} onChange={(e) => setMotivoSelecionado(e.target.value)} className="input-field mb-2">
              <option value="" disabled>Selecione o motivo...</option>
              {MOTIVOS_REJEICAO_DOCUMENTO.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            {isOutroMotivo && (
              <textarea
                value={motivoOutro} onChange={(e) => setMotivoOutro(e.target.value)}
                placeholder="Descreva o motivo..." rows={2}
                className="input-field resize-none mb-2"
              />
            )}
            <div className="flex gap-2 justify-end">
              <button onClick={() => setRejeitandoId(null)} className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }}>Cancelar</button>
              <button
                onClick={() => handleConfirmarRejeicao(doc)}
                disabled={!motivoValido || processando}
                style={{ padding: "5px 12px", fontSize: 12, fontWeight: 700, borderRadius: 8, border: "none", background: "#DC2626", color: "#fff", cursor: "pointer", opacity: !motivoValido || processando ? 0.6 : 1 }}
              >
                {processando ? "Salvando..." : "Confirmar rejeição"}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const handleGerarPdf = async () => {
    setGerandoPdf(true);
    setErroPacote("");
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/gerar-pdf`, { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        const msg = json.error || "Erro ao gerar o PDF.";
        setErroPacote(msg);
        showToast(msg);
        setTab("documentos");
        return;
      }
      // NÃO baixa o PDF automaticamente (decisão do Olver): o pacote fica guardado e segue por "Enviar por e-mail" (o RH vai em cópia).
      // O download é opcional, pelo botão "Baixar PDF", para um envio manual.
      setStatus("enviado_contabilidade");
      // A rota informa (cabeçalho) quais documentos ficaram de fora: em vez do "gerado" de sempre, o aviso diz QUAIS e o cartão do pacote fica em destaque.
      const fora = lerNaoIncorporados(res.headers.get(CABECALHO_NAO_INCORPORADOS));
      setNaoIncorporadosRecentes(fora);
      if (fora.length > 0) showToast(mensagemPacoteSemDocumentos(fora), 15000);
      else showToast("Pacote gerado e guardado. Envie por e-mail; se precisar de envio manual, use \"Baixar PDF\".");
      router.refresh();
    } catch {
      const msg = "Erro de conexão ao gerar o PDF.";
      setErroPacote(msg);
      showToast(msg);
    } finally {
      setGerandoPdf(false);
    }
  };

  // Disponível em qualquer status — inclusive depois de enviado_contabilidade, quando o
  // candidato desiste depois do pacote já ter sido gerado (já aconteceu). A rota decide
  // sozinha se um funcionário órfão criado pelo gatilho automático pode ser removido, ou
  // se precisa de revisão manual (ver aviso).
  const handleCancelarAdmissao = async () => {
    if (!motivoCancelamento.trim()) return;
    setEnviandoCancelamento(true);
    setErroCancelamento("");
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/cancelar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ motivo: motivoCancelamento.trim() }),
      });
      const json = await res.json();
      if (!res.ok) { setErroCancelamento(json.error || "Erro ao cancelar admissão."); return; }
      setStatus("cancelada");
      setCanceladaInfo({ em: json.data.cancelada_em, motivo: json.data.cancelada_motivo });
      setCancelando(false);
      if (json.aviso) setAvisoCancelamento(json.aviso);
      showToast("Admissão cancelada.");
      router.refresh();
    } catch {
      setErroCancelamento("Erro de conexão. Tente novamente.");
    } finally {
      setEnviandoCancelamento(false);
    }
  };

  // Mesmo fluxo de handleGerarPdf, mas envia forcar+justificativa — só chamado quando o
  // botão normal já está bloqueado por pendência (ver podeGerarPdf) e a equipe decidiu
  // seguir mesmo assim. A rota registra em audit_logs quais documentos estavam pendentes
  // no momento e a justificativa escrita.
  const handleForcarGeracaoPacote = async () => {
    if (!justificativaForcar.trim()) return;
    setGerandoPdfForcado(true);
    setErroPacote("");
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/gerar-pdf`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forcar: true, justificativa: justificativaForcar.trim() }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        const msg = json.error || "Erro ao gerar o PDF.";
        setErroPacote(msg);
        showToast(msg);
        return;
      }
      setStatus("enviado_contabilidade");
      setForcandoPacote(false);
      setJustificativaForcar("");
      const fora = lerNaoIncorporados(res.headers.get(CABECALHO_NAO_INCORPORADOS));
      setNaoIncorporadosRecentes(fora);
      if (fora.length > 0) showToast(mensagemPacoteSemDocumentos(fora), 15000);
      else showToast("⚠️ Pacote gerado com pendências e guardado. Envie por e-mail; se precisar de envio manual, use \"Baixar PDF\".");
      router.refresh();
    } catch {
      const msg = "Erro de conexão ao gerar o PDF.";
      setErroPacote(msg);
      showToast(msg);
    } finally {
      setGerandoPdfForcado(false);
    }
  };

  // Download OPCIONAL do pacote já gerado (envio manual à contabilidade): pede a URL assinada com ?baixar=1 (Content-Disposition:
  // attachment) e dispara o download sem sair da tela. O aviso de dado sensível mora aqui, que é onde o arquivo sai do sistema.
  const handleBaixarPacote = async () => {
    setBaixandoPacote(true);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/pacote?baixar=1`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.signedUrl) { showToast(json.error || "Erro ao baixar o pacote."); return; }
      const a = document.createElement("a");
      a.href = json.signedUrl;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast("⚠️ Este PDF contém dados pessoais sensíveis. Envie com segurança e não compartilhe por canais não seguros.");
    } catch {
      showToast("Erro de conexão ao baixar o pacote.");
    } finally {
      setBaixandoPacote(false);
    }
  };

  const handleVerPacote = async () => {
    setAbrindoPacote(true);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/pacote`);
      const json = await res.json();
      if (res.ok && json.signedUrl) window.open(json.signedUrl, "_blank");
      else showToast(json.error || "Erro ao abrir o pacote.");
    } finally {
      setAbrindoPacote(false);
    }
  };

  const handleVerAssinatura = async () => {
    setAbrindoAssinatura(true);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/assinatura`);
      const json = await res.json();
      if (res.ok && json.signedUrl) window.open(json.signedUrl, "_blank");
      else showToast(json.error || "Erro ao abrir o documento assinado.");
    } finally {
      setAbrindoAssinatura(false);
    }
  };

  const handleVerCarta = async () => {
    setAbrindoCarta(true);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/carta-conta-salario`);
      const json = await res.json();
      if (res.ok && json.signedUrl) window.open(json.signedUrl, "_blank");
      else showToast(json.error || "Erro ao abrir a carta.");
    } finally {
      setAbrindoCarta(false);
    }
  };

  const handleVerContrato = async () => {
    setAbrindoContrato(true);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/documentos-contabilidade/envelope`);
      const json = await res.json();
      if (res.ok && json.signedUrl) window.open(json.signedUrl, "_blank");
      else showToast(json.error || "Erro ao abrir o documento assinado.");
    } finally {
      setAbrindoContrato(false);
    }
  };

  // A liberação do botão depende EXCLUSIVAMENTE dos documentos obrigatórios aprovados
  // em admissao_documentos — o campo admissoes.status (editável manualmente pela equipe)
  // nunca deve entrar nessa conta, para não abrir um atalho de aprovação sem revisão.
  const docsObrigatoriosPendentes = documentos.filter((d) => d.obrigatorio && d.status !== "aprovado");
  const nomesDocsPendentes = docsObrigatoriosPendentes.map(
    (d) => DOCUMENTOS_ADMISSAO.find((def) => def.tipo_documento === d.tipo_documento)?.label ?? d.tipo_documento
  );
  const podeGerarPdf = docsObrigatoriosPendentes.length === 0;
  const tituloBotaoPdf = nomesDocsPendentes.length > 0 ? `Faltam aprovar: ${nomesDocsPendentes.join(", ")}` : undefined;
  const docsAprovados = documentos.filter((d) => d.status === "aprovado").length;
  const badge = ADMISSAO_STATUS_BADGE[status] ?? { label: status, bg: "#F3F4F6", text: "#374151" };
  const logGeracaoPacote = auditLogs.find((l) => l.acao === "admissao_pacote_gerado");

  // Carta de abertura de conta salário: só faz sentido pra admissões de fato (MOT ou
  // terceirização) — recrutamento & seleção não passa por este fluxo de admissão digital,
  // então admissao.modalidade nunca é "recrutamento_selecao" aqui, mas a checagem explícita
  // documenta a regra e protege contra mudanças futuras no schema.
  const podeAbrirContaSalario = admissao.modalidade === "MOT" || admissao.modalidade === "terceirizacao";
  const faltaFuncaoOuSalario = !admissao.funcao || admissao.salario == null;
  const docRgAprovadoContaSalario = documentos.some((d) => d.tipo_documento === "rg" && d.status === "aprovado");
  const docComprovanteAprovadoContaSalario = documentos.some((d) => d.tipo_documento === "comprovante_endereco" && d.status === "aprovado");
  const cartaBancoDesabilitada = faltaFuncaoOuSalario || !docRgAprovadoContaSalario || !docComprovanteAprovadoContaSalario;
  const tituloBotaoCartaBanco = faltaFuncaoOuSalario
    ? "Preencha função e salário desta admissão antes de gerar a carta."
    : !docRgAprovadoContaSalario || !docComprovanteAprovadoContaSalario
    ? `Aprove antes: ${[!docRgAprovadoContaSalario && "RG", !docComprovanteAprovadoContaSalario && "Comprovante de endereço"].filter(Boolean).join(", ")}`
    : undefined;
  // Pacote gerado SEM algum documento (ex.: PDF protegido por senha): vale o aviso da geração desta sessão; ao abrir a tela, o registro do último pacote gerado.
  const docsForaDoPacote: DocumentoForaDoPacote[] = admissao.pdf_pacote_path
    ? (naoIncorporadosRecentes ?? naoIncorporadosDaAuditoria(auditLogs.find((l) => ACOES_PACOTE_GERADO.includes(l.acao))?.detalhes))
    : [];
  const logCartaBanco = auditLogs.find(
    (l) => l.acao === "admissao_carta_conta_salario_enviada" || l.acao === "admissao_carta_conta_salario_reenviada_forcada"
  );

  // Assinatura eletrônica: só faz sentido depois que o pacote de contabilidade (o PDF
  // enviado pra assinar) já existe — mesmo pré-requisito de pdf_pacote_path das outras
  // ações desta tela. Nome/e-mail default pra pré-preencher o modal de confirmação vêm
  // de admissao_dados_pessoais, nunca de candidatos (mesma razão da carta de conta
  // salário: candidatos pode vir de extração automática de currículo, não confiável pra
  // um envio formal a terceiros) — mas ficam editáveis só naquela tela antes de enviar.
  const assinaturaConcluida = envelopeInterno?.status === "assinado";
  const assinaturaEmAndamento = envelopeInterno?.status === "pendente";

  const contabilidadeAssinaturaConcluida = envelopeContabilidade?.status === "assinado";
  const contabilidadeAssinaturaEmAndamento = envelopeContabilidade?.status === "pendente";
  const logAssinaturaCriada = auditLogs.find((l) => l.acao === "admissao_assinatura_clicksign_criada");

  // Cancelamento do envelope PENDENTE do pacote da contabilidade — ver
  // cancelar-envelope/route.ts. A rota chama a ZapSign (POST /api/v1/refuse/) e só cai no
  // fallback manual (confirmarCancelamentoManualEnvelope) quando a chamada falha por um
  // motivo que não é "documento já assinado" — nesse caso a própria rota bloqueia sempre,
  // não tem fallback que contorne isso.
  const handleCancelarEnvelopeContabilidade = async () => {
    if (!motivoCancelamentoEnvelope.trim()) return;
    setEnviandoCancelamentoEnvelope(true);
    setErroCancelamentoEnvelope("");
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/documentos-contabilidade/cancelar-envelope`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          motivo: motivoCancelamentoEnvelope.trim(),
          confirmarCancelamentoManual: confirmarCancelamentoManualEnvelope,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErroCancelamentoEnvelope(json.error || "Erro ao cancelar o envelope.");
        return;
      }
      setCancelandoEnvelopeContabilidade(false);
      setMotivoCancelamentoEnvelope("");
      setConfirmarCancelamentoManualEnvelope(false);
      showToast("Envelope cancelado — os documentos já enviados podem ser substituídos e o pacote pode ser reenviado.");
      router.refresh();
    } catch {
      setErroCancelamentoEnvelope("Erro de conexão. Tente novamente.");
    } finally {
      setEnviandoCancelamentoEnvelope(false);
    }
  };
  const urlLinkAdmissao = () => `${window.location.origin}/admissao/${linkAdm.token}`;
  const handleCopiarLinkAdmissao = () => { navigator.clipboard.writeText(urlLinkAdmissao()).then(() => showToast("Link copiado!")); };
  const handleWhatsappLinkAdmissao = () => {
    const tel = admissao.candidatos?.telefone;
    if (!tel) { showToast("Candidato sem telefone cadastrado."); return; }
    const funcao = funcaoParaExibirNaAdmissao({ funcao: admissao.funcao, vagaTitulo: admissao.vagas?.titulo, cargoPretendido: admissao.candidatos?.cargo_pretendido });
    window.open(linkAdmissaoWhatsapp(admissao.candidatos?.nome_completo ?? "", tel, funcao, urlLinkAdmissao()), "_blank");
  };
  const linkVencidoRenovavel = podeRenovarLink(status, linkAdm.expiraEm);
  const [enviandoLinkEmail, setEnviandoLinkEmail] = useState(false);
  const handleEnviarLinkEmail = async () => {
    setEnviandoLinkEmail(true);
    try {
      const res = await fetch(`/api/admissoes/${admissao.id}/enviar-link`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      showToast(res.ok ? "Link enviado por e-mail." : json.error || "Erro ao enviar o link.");
      if (res.ok) router.refresh();
    } catch {
      showToast("Erro de conexão ao enviar o link.");
    } finally {
      setEnviandoLinkEmail(false);
    }
  };
  const aguardandoCandidato = status === "aguardando_candidato" || status === "em_preenchimento";
  const logContabilidadeEnviado = auditLogs.find((l) => l.acao === "admissao_documentos_contabilidade_montado_e_enviado");

  return (
    <div>
      <div className="flex items-start justify-between mb-5">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{admissao.candidatos?.nome_completo ?? "Admissão"}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {admissao.vagas?.titulo ?? "—"} · {MODALIDADE_LABEL[admissao.modalidade] ?? admissao.modalidade}
          </p>
        </div>
        <span style={{ fontSize: 12, fontWeight: 700, padding: "4px 10px", borderRadius: 999, background: badge.bg, color: badge.text }}>
          {badge.label}
        </span>
      </div>

      {/* Link do candidato: vencido (e ainda com o candidato) → "Renovar link"; recém-renovado → Copiar link / WhatsApp já com o token novo. */}
      {linkVencidoRenovavel && (
        <div data-bloco-link-vencido className="card mb-5" style={{ borderColor: "#FCD34D", background: "#FFFBEB" }}>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="text-sm font-bold" style={{ color: "#92400E" }}>⏰ O link de admissão deste candidato expirou</p>
              <p className="text-xs mt-0.5" style={{ color: "#92400E" }}>Ele não consegue mais abrir nem enviar o formulário. O que já preencheu continua salvo.</p>
            </div>
            <button onClick={() => setRenovandoLink(true)} className="btn-outline" style={{ padding: "6px 14px", fontSize: 13, fontWeight: 700, color: "#B45309", borderColor: "#FCD34D" }}>
              Renovar link
            </button>
          </div>
        </div>
      )}
      {linkRenovadoAgora && !linkVencidoRenovavel && (
        <div data-bloco-link-renovado className="card mb-5" style={{ borderColor: "#BBF7D0", background: "#F0FDF4" }}>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="text-sm font-bold" style={{ color: "#166534" }}>✅ Link renovado — válido até {formatarData(linkAdm.expiraEm)}</p>
              <p className="text-xs mt-0.5" style={{ color: "#166534" }}>O link antigo não funciona mais. Envie o novo ao candidato.</p>
            </div>
            <div className="flex gap-2">
              <button onClick={handleCopiarLinkAdmissao} className="btn-outline" style={{ padding: "6px 14px", fontSize: 13 }}>Copiar link</button>
              <button onClick={handleWhatsappLinkAdmissao} className="btn-outline" style={{ padding: "6px 14px", fontSize: 13 }}>WhatsApp</button>
            </div>
          </div>
        </div>
      )}

      {admissao.readmissao_de_admissao_id && (
        <div data-bloco-readmissao className="card mb-5" style={{ borderColor: "#FCD34D", background: "#FFFBEB" }}>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="text-sm font-bold" style={{ color: "#92400E" }}>↻ Readmissão — dados e documentos vieram da admissão anterior</p>
              <p className="text-xs mt-0.5" style={{ color: "#92400E" }}>
                {admissao.readmissao_conferido_em
                  ? `Dados conferidos pelo candidato em ${formatarData(admissao.readmissao_conferido_em)}.`
                  : "O candidato ainda não conferiu os dados."}{" "}
                <a href={`/painel/admissoes/${admissao.readmissao_de_admissao_id}`} className="underline font-semibold">Ver admissão anterior</a>
              </p>
            </div>
            {aguardandoCandidato && !linkVencidoRenovavel && (
              <div className="flex gap-2 flex-wrap">
                <button onClick={handleEnviarLinkEmail} disabled={enviandoLinkEmail} className="btn-outline" style={{ padding: "6px 14px", fontSize: 13 }}>
                  {enviandoLinkEmail ? "Enviando..." : "Enviar por e-mail"}
                </button>
                <button onClick={handleCopiarLinkAdmissao} className="btn-outline" style={{ padding: "6px 14px", fontSize: 13 }}>Copiar link</button>
                <button onClick={handleWhatsappLinkAdmissao} className="btn-outline" style={{ padding: "6px 14px", fontSize: 13 }}>WhatsApp</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dias de teste: o RH lança a folha a partir desta tela. admissoes.modalidade só tem MOT/Terceirização. */}
      {diasTeste && (
        <BlocoDiasTesteRH
          className="mb-5"
          qtd={diasTeste.qtd}
          legado={diasTeste.legado}
          tipo={admissao.modalidade === "MOT" ? "mao_obra_temporaria" : "terceirizacao"}
        />
      )}

      {/* Cancelamento — sempre visível (não depende da aba selecionada), disponível em
          qualquer status atual, inclusive depois de enviado_contabilidade. */}
      {status === "cancelada" ? (
        <div className="card mb-6" style={{ borderColor: "#FECACA", background: "#FEF2F2" }}>
          <p className="text-sm font-bold" style={{ color: "#991B1B" }}>🚫 Admissão cancelada</p>
          {canceladaInfo && (
            <p className="text-xs mt-1" style={{ color: "#991B1B" }}>
              Em {formatarData(canceladaInfo.em)} — Motivo: {canceladaInfo.motivo}
            </p>
          )}
        </div>
      ) : !cancelando ? (
        <div className="mb-6">
          <button
            onClick={() => setCancelando(true)}
            className="text-xs font-semibold"
            style={{ color: "#DC2626" }}
          >
            Cancelar admissão
          </button>
        </div>
      ) : (
        <div className="card mb-6" style={{ borderColor: "#FECACA", background: "#FEF2F2" }}>
          <p className="text-sm font-bold mb-1" style={{ color: "#991B1B" }}>⚠️ Cancelar esta admissão</p>
          <p className="text-xs mb-2" style={{ color: "#991B1B" }}>
            Marca esta admissão como cancelada permanentemente. Documentos e dados preenchidos continuam intactos — isso é só uma mudança de status.
          </p>
          <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
            Motivo (obrigatório) *
          </label>
          <textarea
            value={motivoCancelamento}
            onChange={(e) => setMotivoCancelamento(e.target.value)}
            rows={2}
            placeholder="Ex: Candidato desistiu antes de assinar"
            className="input-field resize-none"
          />
          {erroCancelamento && <p className="text-xs text-red-600 mt-1">{erroCancelamento}</p>}
          <div className="flex gap-2 mt-2">
            <button onClick={() => { setCancelando(false); setErroCancelamento(""); }} className="btn-outline text-sm">
              Voltar
            </button>
            <button
              onClick={handleCancelarAdmissao}
              disabled={!motivoCancelamento.trim() || enviandoCancelamento}
              className="text-sm font-semibold text-white px-4 py-2 rounded-lg disabled:opacity-50"
              style={{ background: "#DC2626" }}
            >
              {enviandoCancelamento ? "Cancelando..." : "Confirmar cancelamento"}
            </button>
          </div>
        </div>
      )}

      {avisoCancelamento && (
        <div className="card mb-6" style={{ borderColor: "#FCD34D", background: "#FFFBEB" }}>
          <p className="text-xs font-semibold" style={{ color: "#92400E" }}>⚠️ {avisoCancelamento}</p>
        </div>
      )}

      {/* Ações principais */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="card">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Pacote para contabilidade</p>
          {admissao.pdf_pacote_path ? (
            <>
              <p className="text-sm text-gray-600 mb-2">
                ✅ Gerado em {admissao.pdf_pacote_gerado_em ? formatarData(admissao.pdf_pacote_gerado_em) : "—"}
              </p>
              {docsForaDoPacote.length > 0 && (
                <div role="alert" className="rounded-lg p-3 mb-3 text-sm" style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#991B1B" }}>
                  <p style={{ fontWeight: 700, margin: "0 0 4px" }}>⚠️ Faltam documentos neste pacote</p>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {docsForaDoPacote.map((d, i) => <li key={`${d.rotulo}-${i}`}>{descreverDocumentoFora(d)}</li>)}
                  </ul>
                  <p style={{ margin: "6px 0 0", fontSize: 12 }}>Baixe o original no painel e junte ao pacote antes de enviar, ou gere o pacote de novo depois de corrigir.</p>
                </div>
              )}
              <button onClick={handleVerPacote} disabled={abrindoPacote} className="btn-outline w-full">
                {abrindoPacote ? "Abrindo..." : "Visualizar"}
              </button>
              <button onClick={handleBaixarPacote} disabled={baixandoPacote} className="btn-outline w-full mt-2" title="Opcional — para envio manual à contabilidade">
                {baixandoPacote ? "Baixando..." : "Baixar PDF"}
              </button>
              <button onClick={() => (docsForaDoPacote.length > 0 ? setConfirmarEnvioFaltando(true) : setModalEmailAberto(true))} className="btn-outline w-full mt-2">
                Enviar por e-mail
              </button>
              {confirmarEnvioFaltando && docsForaDoPacote.length > 0 && (
                // Confirmação NA PRÓPRIA tela (sem janela por cima): lista o que falta e deixa enviar mesmo assim (não bloqueia).
                <div role="alertdialog" aria-labelledby="titulo-envio-incompleto" className="rounded-lg p-3 mt-2 text-sm" style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#991B1B" }}>
                  <p id="titulo-envio-incompleto" style={{ fontWeight: 700, margin: "0 0 4px" }}>⚠️ O pacote está incompleto</p>
                  <p style={{ margin: "0 0 4px" }}>Estes documentos NÃO estão no PDF que será enviado:</p>
                  <ul style={{ margin: "0 0 6px", paddingLeft: 18 }}>
                    {docsForaDoPacote.map((d, i) => <li key={`${d.rotulo}-${i}`}>{descreverDocumentoFora(d)}</li>)}
                  </ul>
                  <p style={{ margin: "0 0 8px" }}>Quer enviar mesmo assim?</p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button className="btn-primary" style={{ minHeight: 44 }} onClick={() => { setConfirmarEnvioFaltando(false); setModalEmailAberto(true); }}>Enviar mesmo assim</button>
                    <button className="btn-outline" style={{ minHeight: 44 }} onClick={() => setConfirmarEnvioFaltando(false)}>Cancelar</button>
                  </div>
                </div>
              )}
              {admissao.pacote_enviado_email_em && (
                <p className="text-xs text-gray-500 mt-2">
                  ✉️ Enviado por e-mail em {formatarDataHoraBR(admissao.pacote_enviado_email_em)}
                  {admissao.pacote_enviado_email_para ? ` para ${admissao.pacote_enviado_email_para}` : ""}
                </p>
              )}
              <button
                onClick={handleGerarPdf}
                disabled={!podeGerarPdf || gerandoPdf}
                title={tituloBotaoPdf}
                className="text-xs font-semibold mt-2"
                style={{ color: "#6B7280", opacity: !podeGerarPdf || gerandoPdf ? 0.5 : 1 }}
              >
                {gerandoPdf ? "Gerando..." : "Gerar novamente"}
              </button>
              {nomesDocsPendentes.length > 0 && (
                <p style={{ fontSize: 12, color: "#DC2626", marginTop: 8 }}>
                  ⚠️ Aprove antes: {nomesDocsPendentes.join(", ")}
                </p>
              )}
              {!podeGerarPdf && !forcandoPacote && (
                <button
                  onClick={() => setForcandoPacote(true)}
                  className="text-xs font-semibold mt-2 block"
                  style={{ color: "#DC2626" }}
                >
                  Forçar geração do pacote
                </button>
              )}
            </>
          ) : (
            <>
              <button
                onClick={handleGerarPdf}
                disabled={!podeGerarPdf || gerandoPdf}
                title={tituloBotaoPdf}
                className="btn-primary w-full"
                style={{ opacity: !podeGerarPdf || gerandoPdf ? 0.5 : 1 }}
              >
                {gerandoPdf ? "Gerando PDF..." : "Gerar pacote para contabilidade"}
              </button>
              {nomesDocsPendentes.length > 0 && (
                <p style={{ fontSize: 12, color: "#DC2626", marginTop: 8 }}>
                  ⚠️ Aprove antes: {nomesDocsPendentes.join(", ")}
                </p>
              )}
              {!podeGerarPdf && !forcandoPacote && (
                <button
                  onClick={() => setForcandoPacote(true)}
                  className="text-xs font-semibold mt-2"
                  style={{ color: "#DC2626" }}
                >
                  Forçar geração do pacote
                </button>
              )}
            </>
          )}
        </div>

        {podeAbrirContaSalario && (
          <div className="card">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Carta de abertura de conta</p>
            {admissao.carta_banco_enviada_em ? (
              <>
                <p className="text-sm text-gray-600 mb-2">
                  ✅ Enviada em {formatarData(admissao.carta_banco_enviada_em)}
                  {admissao.carta_banco_nome ? ` (banco: ${admissao.carta_banco_nome})` : ""}
                </p>
                {admissao.carta_banco_path && (
                  <button onClick={handleVerCarta} disabled={abrindoCarta} className="btn-outline w-full">
                    {abrindoCarta ? "Abrindo..." : "Visualizar"}
                  </button>
                )}
                <button
                  onClick={() => setModalContaSalarioAberto(true)}
                  disabled={cartaBancoDesabilitada}
                  title={tituloBotaoCartaBanco}
                  className="text-xs font-semibold mt-2"
                  style={{ color: "#6B7280", opacity: cartaBancoDesabilitada ? 0.5 : 1 }}
                >
                  Reenviar
                </button>
              </>
            ) : (
              <button
                onClick={() => setModalContaSalarioAberto(true)}
                disabled={cartaBancoDesabilitada}
                title={tituloBotaoCartaBanco}
                className="w-full font-semibold px-6 py-2.5 rounded-lg transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#FFB800]/30 bg-[#1F2937] hover:bg-[#374151] text-[#FDE68A]"
              >
                🏦 Gerar e enviar carta de abertura de conta
              </button>
            )}
          </div>
        )}

        {admissao.pdf_pacote_path && (
          <div className="card">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Assinatura Admissão</p>
            {assinaturaConcluida ? (
              <>
                <p className="text-sm text-gray-600 mb-2">
                  ✅ Assinado em {envelopeInterno?.assinado_em ? formatarData(envelopeInterno.assinado_em) : "—"}
                </p>
                <button onClick={handleVerAssinatura} disabled={abrindoAssinatura} className="btn-outline w-full">
                  {abrindoAssinatura ? "Abrindo..." : "Visualizar"}
                </button>
              </>
            ) : assinaturaEmAndamento ? (
              <p className="text-sm text-gray-600">⏳ Aguardando assinatura eletrônica</p>
            ) : (
              <button
                onClick={() => setModalAssinaturaAberto(true)}
                className="w-full font-semibold px-6 py-2.5 rounded-lg transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#FFB800]/30 bg-[#292524] hover:bg-[#44403C] text-[#FCD34D]"
              >
                Enviar para Assinatura Admissão
              </button>
            )}
          </div>
        )}

        {admissao.pdf_pacote_path && (
          <div className="card">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Assinatura Contrato</p>
            {contabilidadeAssinaturaConcluida ? (
              <>
                <p className="text-sm text-gray-600 mb-2">
                  ✅ Assinado em {envelopeContabilidade?.assinado_em ? formatarData(envelopeContabilidade.assinado_em) : "—"}
                </p>
                <button onClick={handleVerContrato} disabled={abrindoContrato} className="btn-outline w-full">
                  {abrindoContrato ? "Abrindo..." : "Visualizar"}
                </button>
              </>
            ) : contabilidadeAssinaturaEmAndamento ? (
              <p className="text-sm text-gray-600">⏳ Aguardando assinatura eletrônica</p>
            ) : (
              <button
                onClick={() => setModalContabilidadeAberto(true)}
                className="w-full font-semibold px-6 py-2.5 rounded-lg transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#FFB800]/30 bg-[#292524] hover:bg-[#44403C] text-[#FCD34D]"
              >
                📑 Enviar para Assinatura Contrato
              </button>
            )}
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b-2 border-gray-100 mb-5">
        {[{ id: "dados" as Tab, label: "Dados do Candidato" }, { id: "documentos" as Tab, label: "Documentos" }, { id: "notas" as Tab, label: "Anotações Internas" }].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              padding: "10px 18px", fontWeight: tab === t.id ? 700 : 500, fontSize: 14,
              color: tab === t.id ? "#111827" : "#6B7280", background: "none", border: "none",
              borderBottom: tab === t.id ? "2px solid #FFB800" : "2px solid transparent", marginBottom: -2, cursor: "pointer",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "dados" && (
        <>
          <div
            className="rounded-lg p-3 mb-4 text-sm"
            style={
              admissao.lgpd_aceite_em
                ? { background: "#F0FDF4", border: "1px solid #BBF7D0", color: "#166534" }
                : { background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B" }
            }
          >
            {admissao.lgpd_aceite_em ? (
              <>
                ✅ Consentimento LGPD aceito em: {new Date(admissao.lgpd_aceite_em).toLocaleString("pt-BR")}
                {admissao.lgpd_aceite_ip ? ` · IP: ${admissao.lgpd_aceite_ip}` : ""}
              </>
            ) : (
              "⚠️ Consentimento LGPD ainda não registrado — candidato não concluiu o envio final."
            )}
          </div>

          <Secao titulo="Dados da Admissão">
            <div className="flex justify-end mb-1">
              {!editandoDadosAdmissao && (
                <button onClick={iniciarEdicaoDadosAdmissao} className="text-xs font-semibold" style={{ color: "#B45309" }}>
                  Editar
                </button>
              )}
            </div>

            {editandoDadosAdmissao ? (
              <div>
                <div className="mb-2">
                  <label className="block text-xs text-gray-500 mb-1">Vaga vinculada</label>
                  <input
                    type="text" placeholder="Buscar por título ou cliente..." value={buscaVaga}
                    onChange={(e) => setBuscaVaga(e.target.value)}
                    className="input-field text-sm mb-1"
                  />
                  {carregandoVagas ? (
                    <p className="text-xs text-gray-400">Carregando vagas...</p>
                  ) : (
                    <select
                      value={formDadosAdmissao.vagaId}
                      onChange={(e) => atualizarCampoDadosAdmissao("vagaId", e.target.value)}
                      className="input-field text-sm"
                    >
                      <option value="">Selecione a vaga</option>
                      {vagasFiltradas.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.titulo} — {v.clientes?.nome ?? "sem cliente"}{v.status !== "aberta" ? ` (${v.status})` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {vagaTrocada && (
                  <div className="rounded-lg p-2 mb-2 text-xs" style={{ background: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E" }}>
                    ⚠️ Trocar a vaga muda o Cliente exibido no painel e no PDF. Função, salário, horário e entidade contratante <strong>não são atualizados automaticamente</strong> — revise e ajuste manualmente abaixo antes de salvar.
                  </div>
                )}

                <div className="mb-2">
                  <label className="block text-xs text-gray-500 mb-1">Função</label>
                  <input type="text" value={formDadosAdmissao.funcao} onChange={(e) => atualizarCampoDadosAdmissao("funcao", e.target.value)} className="input-field text-sm" />
                </div>
                <div className="mb-2">
                  <label className="block text-xs text-gray-500 mb-1">Salário</label>
                  <div className="flex gap-2">
                    <CampoMoeda value={formDadosAdmissao.salario} onChange={(v) => atualizarCampoDadosAdmissao("salario", v > 0 ? String(v) : "")} className="input-field text-sm" />
                    <div className="grid grid-cols-2 gap-1" style={{ flexShrink: 0 }}>
                      <button type="button"
                        onClick={() => atualizarCampoDadosAdmissao("tipoSalario", "mensal")}
                        className="px-3 py-1 rounded-lg border-2 text-xs font-semibold transition-all"
                        style={formDadosAdmissao.tipoSalario === "mensal"
                          ? { backgroundColor: "#111827", color: "#FFD700", borderColor: "#111827" }
                          : { backgroundColor: "#ffffff", color: "#6b7280", borderColor: "#e5e7eb" }}
                      >
                        Mensal
                      </button>
                      <button type="button"
                        onClick={() => atualizarCampoDadosAdmissao("tipoSalario", "hora")}
                        className="px-3 py-1 rounded-lg border-2 text-xs font-semibold transition-all"
                        style={formDadosAdmissao.tipoSalario === "hora"
                          ? { backgroundColor: "#111827", color: "#FFD700", borderColor: "#111827" }
                          : { backgroundColor: "#ffffff", color: "#6b7280", borderColor: "#e5e7eb" }}
                      >
                        Hora
                      </button>
                    </div>
                  </div>
                </div>
                <div className="mb-2 flex gap-2">
                  <div className="flex-1">
                    <label className="block text-xs text-gray-500 mb-1">Horário de trabalho</label>
                    <input type="text" value={formDadosAdmissao.horario} onChange={(e) => atualizarCampoDadosAdmissao("horario", e.target.value)} className="input-field text-sm" />
                    <BotaoUsarModeloJornada onAplicar={(texto) => atualizarCampoDadosAdmissao("horario", texto)} onSalvar={salvarHorarioModelo} />
                  </div>
                  <div className="flex-1">
                    <label className="block text-xs text-gray-500 mb-1">Turno</label>
                    <select value={formDadosAdmissao.turno} onChange={(e) => atualizarCampoDadosAdmissao("turno", e.target.value)} className="input-field text-sm">
                      <option value="">Selecione</option>
                      {TURNOS_FUNCIONARIO.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="mb-3">
                  <label className="block text-xs text-gray-500 mb-1">Entidade Contratante (CNPJ)</label>
                  <select value={formDadosAdmissao.entidade} onChange={(e) => atualizarCampoDadosAdmissao("entidade", e.target.value)} className="input-field text-sm">
                    <option value="">Selecione</option>
                    {ENTIDADES_CONTRATANTES.map((ent) => (
                      <option key={ent.value} value={ent.value}>{ent.razaoSocial} — {ent.cnpj}</option>
                    ))}
                  </select>
                </div>
                <div className="mb-3">
                  <label className="block text-xs text-gray-500 mb-1">Data de admissão</label>
                  <input
                    type="date"
                    value={formDadosAdmissao.dataAdmissao}
                    onChange={(e) => atualizarCampoDadosAdmissao("dataAdmissao", e.target.value)}
                    className="input-field text-sm"
                  />
                  {documentosContabilidade.length > 0 && (
                    <p className="text-xs mt-1" style={{ color: "#B45309" }}>
                      ⚠️ O pacote da contabilidade já tem documentos gerados — mudar a data aqui não regenera nem reenvia nada automaticamente.
                    </p>
                  )}
                </div>

                <div className="flex gap-2 justify-end">
                  <button onClick={cancelarEdicaoDadosAdmissao} className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoDadosAdmissao}>
                    Cancelar
                  </button>
                  <button onClick={handleSalvarDadosAdmissao} className="btn-primary" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoDadosAdmissao}>
                    {salvandoDadosAdmissao ? "Salvando..." : "Salvar"}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <Linha label="Vaga" value={vagaAtual.titulo} />
                <Linha label="Cliente" value={vagaAtual.clienteNome} />
                <Linha label="Função" value={funcaoAtual} />
                <Linha
                  label="Salário"
                  value={salarioAtual != null
                    ? `${salarioAtual.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} ${tipoSalarioAtual === "hora" ? "/hora" : "/mês"}`
                    : null}
                />
                <Linha label="Horário de trabalho" value={horarioAtual} />
                <Linha label="Turno" value={turnoAtual} />
                <Linha label="Entidade Contratante" value={ENTIDADES_CONTRATANTES.find((e) => e.value === entidadeAtual)?.razaoSocial ?? entidadeAtual} />
                <Linha label="Data de admissão" value={dataAdmissaoAtual && formatarDataSemFuso(dataAdmissaoAtual)} />
              </>
            )}

            {admissao.data_admissao_documentos_gerados && admissao.data_admissao_documentos_gerados !== dataAdmissaoAtual && (
              <div className="rounded-lg p-3 mb-2" style={{ background: "#FEF2F2", border: "1px solid #FECACA" }}>
                <p className="text-xs font-semibold" style={{ color: "#991B1B" }}>
                  ⚠️ Documentos da contabilidade foram gerados com a data anterior ({formatarDataSemFuso(admissao.data_admissao_documentos_gerados)}) — revise antes de reenviar para assinatura.
                </p>
              </div>
            )}
            <div className="flex justify-between items-center py-1.5 border-b border-gray-50 text-sm">
              <span className="text-gray-500">Data do exame admissional</span>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={dataExameAdmissional ?? ""}
                  onChange={(e) => setDataExameAdmissional(e.target.value)}
                  onBlur={handleSalvarExameAdmissional}
                  className="input-field !w-auto !py-1 !text-sm"
                />
                {salvandoExame && <span className="text-xs text-gray-400">Salvando...</span>}
              </div>
            </div>

            <div className="pt-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-sm text-gray-500">Adicionais</span>
                {!editandoAdicionais && (
                  <button onClick={iniciarEdicaoAdicionais} className="text-xs font-semibold" style={{ color: "#B45309" }}>
                    Editar
                  </button>
                )}
              </div>

              {editandoAdicionais ? (
                <div>
                  {linhasAdicionais.length === 0 && (
                    <p className="text-xs text-gray-400 mb-2">Nenhum adicional. Opcional.</p>
                  )}
                  {linhasAdicionais.map((a, idx) => (
                    <div key={idx} className="flex gap-2 items-center mb-2">
                      <input
                        type="text" list="adicionais-sugestoes" placeholder="Tipo (ex: Insalubridade)" value={a.tipo}
                        onChange={(e) => atualizarLinhaAdicional(idx, "tipo", e.target.value)}
                        className="input-field flex-1 text-sm"
                      />
                      {a.formato_valor === "fixo" ? (
                        <CampoMoeda
                          value={a.valor}
                          onChange={(v) => atualizarLinhaAdicional(idx, "valor", v > 0 ? String(v) : "")}
                          placeholder="Valor"
                          className="input-field text-sm" style={{ width: 90 }}
                        />
                      ) : (
                        <input
                          type="text" inputMode="decimal" placeholder="Valor" value={a.valor}
                          onChange={(e) => atualizarLinhaAdicional(idx, "valor", e.target.value)}
                          className="input-field text-sm" style={{ width: 90 }}
                        />
                      )}
                      <select
                        value={a.formato_valor}
                        onChange={(e) => {
                          atualizarLinhaAdicional(idx, "formato_valor", e.target.value as "percentual" | "fixo");
                          atualizarLinhaAdicional(idx, "valor", "");
                        }}
                        className="input-field text-sm" style={{ width: 70 }}
                      >
                        <option value="percentual">%</option>
                        <option value="fixo">R$</option>
                      </select>
                      <button
                        onClick={() => removerLinhaAdicional(idx)}
                        className="text-red-600 text-sm" style={{ padding: 6 }} aria-label="Remover adicional"
                      >
                        🗑️
                      </button>
                    </div>
                  ))}
                  <datalist id="adicionais-sugestoes">
                    <option value="Insalubridade" />
                    <option value="Periculosidade" />
                    <option value="Assiduidade" />
                    <option value="Outros" />
                  </datalist>
                  <div className="flex items-center justify-between mt-2">
                    <button onClick={adicionarLinhaAdicional} className="text-xs font-semibold" style={{ color: "#B45309" }}>
                      + Adicionar
                    </button>
                    <div className="flex gap-2">
                      <button onClick={cancelarEdicaoAdicionais} className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoAdicionais}>
                        Cancelar
                      </button>
                      <button onClick={handleSalvarAdicionais} className="btn-primary" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoAdicionais}>
                        {salvandoAdicionais ? "Salvando..." : "Salvar"}
                      </button>
                    </div>
                  </div>
                </div>
              ) : adicionais.length === 0 ? (
                <p className="text-sm text-gray-400">Nenhum adicional registrado.</p>
              ) : (
                adicionais.map((a) => (
                  <div key={a.id} className="flex justify-between py-1.5 border-b border-gray-50 text-sm">
                    <span className="text-gray-500">{a.tipo}</span>
                    <span className="text-gray-900 font-medium text-right">{formatarAdicionalValor(a.formato_valor, a.valor)}</span>
                  </div>
                ))
              )}
            </div>
          </Secao>

          <SecaoEditavelDP
            titulo="Dados Pessoais" campos={CAMPOS_DADOS_PESSOAIS}
            editando={secaoDPEditando === "pessoais"} formDP={formDP} salvando={salvandoDP}
            onIniciarEdicao={() => iniciarEdicaoDP("pessoais")} onCampo={atualizarCampoDP}
            onSalvar={handleSalvarDP} onCancelar={cancelarEdicaoDP}
          >
            <Linha label="Nome completo" value={dp?.nome_completo} />
            <Linha label="Data de nascimento" value={dp?.data_nascimento ? dataBR(dp.data_nascimento) : ""} />
            <Linha label="Sexo" value={dp?.sexo === "M" ? "Masculino" : dp?.sexo === "F" ? "Feminino" : ""} />
            <Linha label="Estado civil" value={ESTADO_CIVIL_OPTIONS.find((o) => o.value === dp?.estado_civil)?.label} />
            <Linha label="Nacionalidade" value={dp?.nacionalidade} />
            <Linha label="Naturalidade" value={dp?.naturalidade} />
            <Linha label="País de nascimento" value={dp?.pais_nascimento} />
            <Linha label="Cor/Raça" value={COR_RACA_OPTIONS.find((o) => o.value === dp?.cor_raca)?.label} />
            <Linha label="CPF" value={dp?.cpf} />
            <Linha label="RG" value={[dp?.rg_numero, dp?.rg_orgao_emissor, dp?.rg_uf].filter(Boolean).join(" / ")} />
            <Linha label="Nome da mãe" value={dp?.nome_mae} />
            <Linha label="Nome do pai" value={dp?.nome_pai} />
            <Linha label="Grau de instrução" value={GRAU_INSTRUCAO_OPTIONS.find((o) => o.value === dp?.grau_instrucao)?.label} />
          </SecaoEditavelDP>

          <SecaoEditavelDP
            titulo="Documentos Profissionais" campos={CAMPOS_DOCUMENTOS_PROFISSIONAIS}
            editando={secaoDPEditando === "documentos"} formDP={formDP} salvando={salvandoDP}
            onIniciarEdicao={() => iniciarEdicaoDP("documentos")} onCampo={atualizarCampoDP}
            onSalvar={handleSalvarDP} onCancelar={cancelarEdicaoDP}
          >
            <Linha label="PIS/PASEP" value={dp?.pis_pasep} />
            <Linha label="CTPS Digital" value={dp?.possui_ctps_digital ? "Sim" : ""} />
            <Linha label="CTPS Física" value={[dp?.carteira_trabalho_numero, dp?.carteira_trabalho_serie, dp?.carteira_trabalho_uf].filter(Boolean).join(" / ")} />
            <Linha label="Título de eleitor" value={[dp?.titulo_eleitor, dp?.zona_eleitoral, dp?.secao_eleitoral].filter(Boolean).join(" / ")} />
            <Linha label="Reservista" value={dp?.reservista} />
            <Linha label="CNH" value={dp?.cnh_numero ? `${dp.cnh_numero} — Cat. ${dp.cnh_categoria ?? "—"} — Val. ${dp.cnh_validade ? dataBR(dp.cnh_validade) : "—"}` : ""} />
          </SecaoEditavelDP>

          <SecaoEditavelDP
            titulo="Endereço e Contato" campos={CAMPOS_ENDERECO}
            editando={secaoDPEditando === "endereco"} formDP={formDP} salvando={salvandoDP}
            onIniciarEdicao={() => iniciarEdicaoDP("endereco")} onCampo={atualizarCampoDP}
            onSalvar={handleSalvarDP} onCancelar={cancelarEdicaoDP}
          >
            <Linha label="Endereço" value={[dp?.endereco_logradouro, dp?.endereco_numero, dp?.endereco_complemento].filter(Boolean).join(", ")} />
            <Linha label="Bairro / Cidade / UF" value={[dp?.endereco_bairro, dp?.endereco_cidade, dp?.endereco_uf].filter(Boolean).join(" / ")} />
            <Linha label="CEP" value={dp?.endereco_cep} />
            <Linha label="Telefone" value={dp?.telefone} />
            <Linha label="E-mail" value={dp?.email} />
          </SecaoEditavelDP>

          <SecaoEditavelDP
            titulo="Dados Bancários" campos={CAMPOS_BANCARIOS}
            editando={secaoDPEditando === "bancarios"} formDP={formDP} salvando={salvandoDP}
            onIniciarEdicao={() => iniciarEdicaoDP("bancarios")} onCampo={atualizarCampoDP}
            onSalvar={handleSalvarDP} onCancelar={cancelarEdicaoDP}
            edicaoExtra={
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px dashed #E5E7EB" }}>
                <div className="mb-2">
                  <label className="block text-xs text-gray-500 mb-1">{CAMPO_DESEJA_PORTABILIDADE.label}</label>
                  <CampoValor
                    def={CAMPO_DESEJA_PORTABILIDADE}
                    valor={formDP[CAMPO_DESEJA_PORTABILIDADE.key] ?? ""}
                    onChange={(v) => atualizarCampoDP(CAMPO_DESEJA_PORTABILIDADE.key, v)}
                  />
                </div>
                {formDP[CAMPO_DESEJA_PORTABILIDADE.key] === "sim" && CAMPOS_PORTABILIDADE.map((c) => (
                  <div key={c.key} className="mb-2">
                    <label className="block text-xs text-gray-500 mb-1">{c.label}</label>
                    <CampoValor def={c} valor={formDP[c.key] ?? ""} onChange={(v) => atualizarCampoDP(c.key, v)} />
                  </div>
                ))}
              </div>
            }
          >
            <Linha label="Banco" value={dp?.banco} />
            <Linha label="Agência" value={dp?.agencia} />
            <Linha label="Conta" value={dp?.conta} />
            <Linha label="Tipo de conta" value={dp?.tipo_conta === "corrente" ? "Conta Corrente" : dp?.tipo_conta === "poupanca" ? "Conta Poupança" : ""} />
            <Linha label="Chave PIX" value={dp?.pix} />

            {/* Bloco visualmente separado: portabilidade é um conceito diferente do
                cadastro bancário geral acima — pode ser um banco diferente. */}
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px dashed #E5E7EB" }}>
              <div className="flex justify-between py-1.5 text-sm">
                <span className="text-gray-500">Portabilidade de salário</span>
                <span className="text-gray-900 font-medium text-right">
                  {dp?.deseja_portabilidade_salario ? "Sim" : "Não"}
                </span>
              </div>
              {dp?.deseja_portabilidade_salario && (
                <>
                  <Linha label="Banco de destino" value={dp?.banco_portabilidade} />
                  <Linha label="Agência de destino" value={dp?.agencia_portabilidade} />
                  <Linha label="Conta de destino" value={dp?.conta_portabilidade} />
                  <Linha
                    label="Tipo de conta de destino"
                    value={dp?.tipo_conta_portabilidade === "corrente" ? "Conta Corrente" : dp?.tipo_conta_portabilidade === "poupanca" ? "Conta Poupança" : ""}
                  />
                </>
              )}
            </div>
          </SecaoEditavelDP>

          <SecaoEditavelDP
            titulo="Situação Trabalhista e Benefícios" campos={CAMPOS_SITUACAO_TRABALHISTA}
            editando={secaoDPEditando === "trabalhista"} formDP={formDP} salvando={salvandoDP}
            onIniciarEdicao={() => iniciarEdicaoDP("trabalhista")} onCampo={atualizarCampoDP}
            onSalvar={handleSalvarDP} onCancelar={cancelarEdicaoDP}
          >
            <Linha label="Recebendo seguro-desemprego?" value={dp?.recebendo_seguro_desemprego === true ? "Sim" : dp?.recebendo_seguro_desemprego === false ? "Não" : ""} />
            <Linha label="Primeiro emprego?" value={dp?.primeiro_emprego === true ? "Sim" : dp?.primeiro_emprego === false ? "Não" : ""} />
            <Linha label="Já trabalhou nesta empresa antes?" value={dp?.trabalhou_empresa_antes === true ? "Sim" : dp?.trabalhou_empresa_antes === false ? "Não" : ""} />
            <Linha label="Aposentado?" value={dp?.aposentado === true ? "Sim" : dp?.aposentado === false ? "Não" : ""} />
            <Linha label="Dependente para Imposto de Renda?" value={dp?.dependente_ir === true ? "Sim" : dp?.dependente_ir === false ? "Não" : ""} />
            <Linha label="Dependente para Salário Família?" value={dp?.dependente_salario_familia === true ? "Sim" : dp?.dependente_salario_familia === false ? "Não" : ""} />
            <Linha label="Terá adiantamento salarial?" value={dp?.tera_adiantamento === true ? "Sim" : dp?.tera_adiantamento === false ? "Não" : ""} />
          </SecaoEditavelDP>

          <Secao titulo="Dependentes">
            <div className="flex justify-end mb-1">
              {!editandoDependentes && (
                <button onClick={iniciarEdicaoDependentes} className="text-xs font-semibold" style={{ color: "#B45309" }}>
                  Editar
                </button>
              )}
            </div>

            {editandoDependentes ? (
              <div>
                {linhasDependentes.length === 0 && <p className="text-xs text-gray-400 mb-2">Nenhum dependente.</p>}
                {linhasDependentes.map((d, idx) => (
                  <div key={idx} className="border border-gray-200 rounded-lg p-3 mb-3">
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs font-bold text-gray-700">Dependente {idx + 1}</span>
                      <button onClick={() => removerDependenteLinha(idx)} className="text-red-600 text-xs font-semibold">Remover</button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Nome *</label>
                        <input type="text" value={d.nome} onChange={(e) => atualizarCampoDependente(idx, "nome", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Parentesco</label>
                        <select value={d.parentesco} onChange={(e) => atualizarCampoDependente(idx, "parentesco", e.target.value)} className="input-field text-sm">
                          <option value="">Selecione</option>
                          {PARENTESCO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Data de nascimento</label>
                        <input type="date" value={d.data_nascimento} onChange={(e) => atualizarCampoDependente(idx, "data_nascimento", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">CPF</label>
                        <input type="text" value={d.cpf} onChange={(e) => atualizarCampoDependente(idx, "cpf", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Nome da mãe</label>
                        <input type="text" value={d.nome_mae} onChange={(e) => atualizarCampoDependente(idx, "nome_mae", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">CPF da mãe</label>
                        <input type="text" value={d.cpf_mae} onChange={(e) => atualizarCampoDependente(idx, "cpf_mae", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Cartório</label>
                        <input type="text" value={d.cartorio} onChange={(e) => atualizarCampoDependente(idx, "cartorio", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Local de nascimento</label>
                        <input type="text" value={d.local_nascimento} onChange={(e) => atualizarCampoDependente(idx, "local_nascimento", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Declaração de nascido vivo</label>
                        <input type="text" value={d.declaracao_nascido_vivo} onChange={(e) => atualizarCampoDependente(idx, "declaracao_nascido_vivo", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Nº registro</label>
                        <input type="text" value={d.num_registro} onChange={(e) => atualizarCampoDependente(idx, "num_registro", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Nº livro</label>
                        <input type="text" value={d.num_livro} onChange={(e) => atualizarCampoDependente(idx, "num_livro", e.target.value)} className="input-field text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Nº folha</label>
                        <input type="text" value={d.num_folha} onChange={(e) => atualizarCampoDependente(idx, "num_folha", e.target.value)} className="input-field text-sm" />
                      </div>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between mt-2">
                  <button onClick={adicionarDependenteLinha} className="text-xs font-semibold" style={{ color: "#B45309" }}>
                    + Adicionar dependente
                  </button>
                  <div className="flex gap-2">
                    <button onClick={cancelarEdicaoDependentes} className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoDependentes}>
                      Cancelar
                    </button>
                    <button onClick={handleSalvarDependentes} className="btn-primary" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoDependentes}>
                      {salvandoDependentes ? "Salvando..." : "Salvar"}
                    </button>
                  </div>
                </div>
              </div>
            ) : dependentesAtuais.length === 0 ? (
              <p className="text-sm text-gray-400">Nenhum dependente registrado.</p>
            ) : (
              dependentesAtuais.map((d) => (
                <div key={d.id} className="py-2 border-b border-gray-50 last:border-0">
                  <p className="text-sm font-semibold text-gray-900">{d.nome} <span className="text-gray-400 font-normal">({d.parentesco})</span></p>
                  <p className="text-xs text-gray-500">Nascimento: {d.data_nascimento ? dataBR(d.data_nascimento) : "—"} {d.cpf ? `· CPF: ${d.cpf}` : ""}</p>
                  {d.nome_mae && <p className="text-xs text-gray-500">Mãe: {d.nome_mae}</p>}
                </div>
              ))
            )}
          </Secao>

          <Secao titulo="Vale Transporte">
            <div className="flex justify-end mb-1">
              {!editandoVT && (
                <button onClick={iniciarEdicaoVT} className="text-xs font-semibold" style={{ color: "#B45309" }}>
                  Editar
                </button>
              )}
            </div>

            {editandoVT ? (
              <div>
                <div className="mb-2">
                  <label className="block text-xs text-gray-500 mb-1">Opção</label>
                  <select value={formVT.opcao} onChange={(e) => atualizarCampoVT("opcao", e.target.value)} className="input-field text-sm">
                    <option value="">Selecione</option>
                    {Object.entries(OPCAO_VALE_TRANSPORTE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
                <div className="mb-2">
                  <label className="block text-xs text-gray-500 mb-1">Dias na semana</label>
                  <input type="text" value={formVT.dias_semana} onChange={(e) => atualizarCampoVT("dias_semana", e.target.value)} className="input-field text-sm" />
                </div>
                <div className="mb-2">
                  <label className="block text-xs text-gray-500 mb-1">Local de trabalho (bairro/cidade)</label>
                  <input type="text" value={formVT.bairro_cidade_trabalho} onChange={(e) => atualizarCampoVT("bairro_cidade_trabalho", e.target.value)} className="input-field text-sm" />
                </div>
                <div className="mb-3">
                  <label className="block text-xs text-gray-500 mb-1">Termos aceitos?</label>
                  <select value={formVT.termos_aceitos} onChange={(e) => atualizarCampoVT("termos_aceitos", e.target.value)} className="input-field text-sm">
                    <option value="">Não alterar</option>
                    <option value="sim">Sim</option>
                    <option value="nao">Não</option>
                  </select>
                </div>

                {formVT.opcao === "vale_transporte" && (
                  <div className="mb-3">
                    <p className="text-xs font-semibold text-gray-700 mb-2">Linhas de ônibus (até 2)</p>
                    {formVT.linhas.map((l, idx) => (
                      <div key={idx} className="border border-gray-200 rounded-lg p-3 mb-2">
                        <div className="flex justify-between items-center mb-2">
                          <span className="text-xs font-bold text-gray-700">Linha {idx + 1}</span>
                          <button onClick={() => removerLinhaVT(idx)} className="text-red-600 text-xs font-semibold">Remover</button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input type="text" placeholder="Ônibus/Viação" value={l.onibus_viacao} onChange={(e) => atualizarLinhaVT(idx, "onibus_viacao", e.target.value)} className="input-field text-sm" />
                          <input type="text" placeholder="Percurso" value={l.percurso} onChange={(e) => atualizarLinhaVT(idx, "percurso", e.target.value)} className="input-field text-sm" />
                          <input type="text" inputMode="decimal" placeholder="Valor unitário" value={l.valor_unitario} onChange={(e) => atualizarLinhaVT(idx, "valor_unitario", e.target.value)} className="input-field text-sm" />
                          <input type="text" inputMode="decimal" placeholder="Valor total diário" value={l.valor_total_diario} onChange={(e) => atualizarLinhaVT(idx, "valor_total_diario", e.target.value)} className="input-field text-sm" />
                        </div>
                      </div>
                    ))}
                    {formVT.linhas.length < 2 && (
                      <button onClick={adicionarLinhaVT} className="text-xs font-semibold" style={{ color: "#B45309" }}>+ Adicionar linha</button>
                    )}
                  </div>
                )}

                <div className="flex gap-2 justify-end">
                  <button onClick={cancelarEdicaoVT} className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoVT}>
                    Cancelar
                  </button>
                  <button onClick={handleSalvarVT} className="btn-primary" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoVT}>
                    {salvandoVT ? "Salvando..." : "Salvar"}
                  </button>
                </div>
              </div>
            ) : valeTransporteAtual ? (
              <>
                <Linha label="Opção" value={valeTransporteAtual.opcao ? OPCAO_VALE_TRANSPORTE_LABEL[valeTransporteAtual.opcao] ?? valeTransporteAtual.opcao : null} />
                <Linha label="Dias na semana" value={valeTransporteAtual.dias_semana} />
                <Linha label="Local de trabalho" value={valeTransporteAtual.bairro_cidade_trabalho} />
                {valeTransporteAtual.opcao === "vale_transporte" && valeTransporteAtual.admissao_vt_linhas.length > 0 && (
                  <div className="mt-2">
                    {valeTransporteAtual.admissao_vt_linhas.map((l) => (
                      <div key={l.id} className="py-2 border-b border-gray-50 last:border-0">
                        <p className="text-sm font-semibold text-gray-900">
                          {[l.onibus_viacao, l.percurso].filter(Boolean).join(" — ") || "—"}
                        </p>
                        <p className="text-xs text-gray-500">
                          Unitário: {l.valor_unitario != null ? l.valor_unitario.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—"}
                          {" · "}
                          Total diário: {l.valor_total_diario != null ? l.valor_total_diario.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—"}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-gray-400">Nenhum vale transporte registrado ainda.</p>
            )}
          </Secao>

          <Secao titulo="Autorização Sindical">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs text-gray-400">Preenchido pelo analista</span>
              {!editandoAS && (
                <button onClick={iniciarEdicaoAS} className="text-xs font-semibold" style={{ color: "#B45309" }}>
                  Editar
                </button>
              )}
            </div>

            {editandoAS ? (
              <div>
                <div className="mb-2">
                  <label className="block text-xs text-gray-500 mb-1">Nome do sindicato</label>
                  <input
                    type="text" value={nomeSindicatoEdit}
                    onChange={(e) => setNomeSindicatoEdit(e.target.value)}
                    className="input-field text-sm"
                  />
                </div>
                <div className="mb-2">
                  <label className="block text-xs text-gray-500 mb-1">Autoriza desconto das Contribuições Assistencial e Confederativa?</label>
                  <select value={autorizaAssistencialEdit} onChange={(e) => setAutorizaAssistencialEdit(e.target.value as "" | "sim" | "nao")} className="input-field text-sm">
                    <option value="">Selecione</option>
                    <option value="sim">Sim</option>
                    <option value="nao">Não</option>
                  </select>
                </div>
                <div className="mb-3">
                  <label className="block text-xs text-gray-500 mb-1">Autoriza desconto da Contribuição Sindical?</label>
                  <select value={autorizaSindicalEdit} onChange={(e) => setAutorizaSindicalEdit(e.target.value as "" | "sim" | "nao")} className="input-field text-sm">
                    <option value="">Selecione</option>
                    <option value="sim">Sim</option>
                    <option value="nao">Não</option>
                  </select>
                </div>
                <div className="flex gap-2 justify-end">
                  <button onClick={cancelarEdicaoAS} className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoAS}>
                    Cancelar
                  </button>
                  <button onClick={handleSalvarAS} className="btn-primary" style={{ padding: "5px 12px", fontSize: 12 }} disabled={salvandoAS}>
                    {salvandoAS ? "Salvando..." : "Salvar"}
                  </button>
                </div>
              </div>
            ) : autorizacaoSindicalAtual ? (
              <>
                <Linha label="Sindicato" value={autorizacaoSindicalAtual.nome_sindicato} />
                <Linha
                  label="Desconto assistencial/confederativa"
                  value={autorizacaoSindicalAtual.autoriza_assistencial_confederativa === true ? "Autorizado" : autorizacaoSindicalAtual.autoriza_assistencial_confederativa === false ? "Não autorizado" : null}
                />
                <Linha
                  label="Desconto sindical"
                  value={autorizacaoSindicalAtual.autoriza_sindical === true ? "Autorizado" : autorizacaoSindicalAtual.autoriza_sindical === false ? "Não autorizado" : null}
                />
              </>
            ) : (
              <p className="text-sm text-gray-400">Nenhuma autorização sindical registrada.</p>
            )}
          </Secao>
        </>
      )}

      {tab === "documentos" && (
        <div>
          {erroPacote && (
            <div className="rounded-lg p-3 mb-4 text-sm" style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B" }}>
              ⚠️ {erroPacote}
            </div>
          )}
          {erroUpload && (
            <div className="rounded-lg p-3 mb-4 text-sm" style={{ background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B" }}>
              ⚠️ {erroUpload}
            </div>
          )}
          <p className="text-sm font-semibold text-gray-700 mb-4">{docsAprovados} de {documentos.filter(contaNoProgressoDocumentos).length} documentos aprovados</p>
          {DOCUMENTOS_ADMISSAO.filter((def) => !def.apenasPainel).map((def) => {
            const rows = documentos.filter((d) => d.tipo_documento === def.tipo_documento);
            // Admissão criada antes do verso opcional da certidão não tem a linha: oferece adicioná-lo (a rota cria a linha sob demanda).
            if (rows.length === 0 && def.tipo_documento === TIPO_CERTIDAO_VERSO && documentos.some((d) => d.tipo_documento === "certidao_civil")) {
              return (
                <button
                  key={def.tipo_documento}
                  onClick={() => iniciarUpload(def.tipo_documento, undefined, def.label)}
                  disabled={enviandoUpload && uploadAlvo?.tipo === def.tipo_documento}
                  className="btn-outline mb-3" style={{ padding: "6px 12px", fontSize: 12 }}
                >
                  {enviandoUpload && uploadAlvo?.tipo === def.tipo_documento ? "Enviando..." : "+ Adicionar verso da certidão (averbação de divórcio)"}
                </button>
              );
            }
            if (rows.length === 0) return null;
            const aceitaMultiplos = def.multiArquivo === true;

            return (
              <div key={def.tipo_documento}>
                {rows.map((doc, idx) => {
                  const label = rows.length > 1 ? `${def.label} (${idx + 1})` : def.label;
                  return renderDocCard(doc, label);
                })}

                {aceitaMultiplos && (
                  <button
                    onClick={() => iniciarUpload(def.tipo_documento, undefined, def.label)}
                    disabled={enviandoUpload && uploadAlvo?.tipo === def.tipo_documento && !uploadAlvo?.docId}
                    className="btn-outline mb-3" style={{ padding: "6px 12px", fontSize: 12 }}
                  >
                    {enviandoUpload && uploadAlvo?.tipo === def.tipo_documento && !uploadAlvo?.docId
                      ? "Enviando..."
                      : `+ Adicionar novo arquivo (${def.label})`}
                  </button>
                )}
              </div>
            );
          })}
          <input
            ref={uploadInputRef} type="file" accept="image/*,application/pdf" style={{ display: "none" }}
            onChange={handleArquivoSelecionado}
          />
        </div>
      )}

      {tab === "notas" && (
        <div>
          <div className="card mb-4">
            <p className="section-title">Anotações Internas</p>
            <textarea
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              onBlur={handleSalvarObservacoes}
              rows={5}
              placeholder="Observações da equipe sobre esta admissão..."
              className="input-field resize-none"
            />
            {salvandoObs && <p className="text-xs text-gray-400 mt-1">Salvando...</p>}
          </div>

          <div className="card">
            <p className="section-title">Histórico</p>
            {auditLogs.length === 0 ? (
              <p className="text-sm text-gray-400">Nenhum registro ainda.</p>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="py-2 border-b border-gray-50 last:border-0 text-sm">
                  <span className="font-semibold text-gray-800">{ACAO_LABEL[log.acao] ?? log.acao}</span>
                  <span className="text-gray-400"> — {log.usuario_nome ?? "Sistema"} — {formatarData(log.created_at)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Ações */}
      <div className="card mt-6">
        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Status</label>
        <select
          value={status}
          onChange={(e) => handleStatusChange(e.target.value)}
          disabled={salvandoStatus}
          className="input-field"
        >
          {ADMISSAO_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      {!podeGerarPdf && forcandoPacote && (
        <div className="card mt-3" style={{ borderColor: "#FECACA", background: "#FEF2F2" }}>
          <p className="text-sm font-bold mb-1" style={{ color: "#991B1B" }}>⚠️ Forçar geração com documentos pendentes</p>
          <p className="text-xs mb-2" style={{ color: "#991B1B" }}>
            Pendentes: {nomesDocsPendentes.join(", ")}. Essa ação fica registrada no histórico de auditoria e marcada no próprio PDF.
          </p>
          <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
            Justificativa (obrigatória) *
          </label>
          <textarea
            value={justificativaForcar}
            onChange={(e) => setJustificativaForcar(e.target.value)}
            rows={2}
            placeholder="Por que está gerando o pacote com documentos pendentes?"
            className="input-field resize-none mb-2"
          />
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => { setForcandoPacote(false); setJustificativaForcar(""); }}
              className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }}
              disabled={gerandoPdfForcado}
            >
              Cancelar
            </button>
            <button
              onClick={handleForcarGeracaoPacote}
              disabled={!justificativaForcar.trim() || gerandoPdfForcado}
              className="btn-primary" style={{ padding: "5px 12px", fontSize: 12, background: "#DC2626", opacity: !justificativaForcar.trim() || gerandoPdfForcado ? 0.5 : 1 }}
            >
              {gerandoPdfForcado ? "Gerando..." : "Confirmar geração forçada"}
            </button>
          </div>
        </div>
      )}

      {documentos.some((d) => d.status === "rejeitado") && (
        <div className="card mt-3" style={{ borderColor: "#FECACA", background: "#FEF2F2" }}>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="text-sm font-bold" style={{ color: "#991B1B" }}>⚠️ Documento(s) rejeitado(s) pendente(s) de correção</p>
              <p className="text-xs mt-0.5" style={{ color: "#991B1B" }}>
                {STATUS_JA_ENVIADO.includes(status)
                  ? "O candidato não tem mais acesso de edição ao formulário — reabra o link antes de avisá-lo."
                  : "O candidato já tem acesso ao link para reenviar o documento."}
              </p>
            </div>
            {!solicitandoCorrecao && (
              <button onClick={() => setSolicitandoCorrecao(true)} className="btn-primary" style={{ background: "#DC2626" }}>
                Solicitar correção
              </button>
            )}
          </div>

          {solicitandoCorrecao && (
            <div className="mt-3 border-t pt-3" style={{ borderColor: "#FECACA" }}>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                Observação para a equipe (opcional)
              </label>
              <textarea
                value={notaCorrecao}
                onChange={(e) => setNotaCorrecao(e.target.value)}
                rows={2}
                placeholder="Ex: pedir pra reenviar o CPF dos dependentes, o anterior veio ilegível"
                className="input-field resize-none mb-2"
              />
              <div className="flex gap-2 justify-end">
                <button
                  onClick={() => { setSolicitandoCorrecao(false); setNotaCorrecao(""); }}
                  className="btn-outline" style={{ padding: "5px 12px", fontSize: 12 }}
                  disabled={enviandoCorrecao}
                >
                  Cancelar
                </button>
                <button
                  onClick={handleSolicitarCorrecao}
                  className="btn-primary" style={{ padding: "5px 12px", fontSize: 12 }}
                  disabled={enviandoCorrecao}
                >
                  {enviandoCorrecao ? "Enviando..." : "Confirmar e reabrir acesso"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {admissao.pdf_pacote_path && (
        <div className="card mt-3" style={admissao.pacote_gerado_forcado ? { borderColor: "#FECACA", background: "#FEF2F2" } : undefined}>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Pacote para contabilidade</p>
          <p className="text-sm text-gray-600 mb-2">
            Gerado em {admissao.pdf_pacote_gerado_em ? formatarData(admissao.pdf_pacote_gerado_em) : "—"}
            {logGeracaoPacote?.usuario_nome ? ` por ${logGeracaoPacote.usuario_nome}` : ""}
          </p>
          {admissao.pacote_gerado_forcado && (
            <p className="text-xs font-semibold mb-2" style={{ color: "#991B1B" }}>
              ⚠️ Gerado com pendências em {admissao.pdf_pacote_gerado_em ? formatarData(admissao.pdf_pacote_gerado_em) : "—"}
              {logGeracaoPacote?.usuario_nome ? ` por ${logGeracaoPacote.usuario_nome}` : ""}
              {admissao.pacote_gerado_justificativa ? ` — justificativa: ${admissao.pacote_gerado_justificativa}` : ""}
            </p>
          )}
          <button onClick={handleVerPacote} disabled={abrindoPacote} className="btn-outline">
            {abrindoPacote ? "Abrindo..." : "Ver pacote gerado"}
          </button>
        </div>
      )}

      {admissao.pdf_pacote_path && (
        <div className="card mt-3">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Assinatura Admissão</p>
          {assinaturaConcluida ? (
            <>
              <p className="text-sm text-gray-600 mb-2">
                ✅ Documento assinado eletronicamente em {envelopeInterno?.assinado_em ? formatarData(envelopeInterno.assinado_em) : "—"}
              </p>
              <button onClick={handleVerAssinatura} disabled={abrindoAssinatura} className="btn-outline">
                {abrindoAssinatura ? "Abrindo..." : "Ver documento assinado"}
              </button>
            </>
          ) : assinaturaEmAndamento ? (
            <p className="text-sm text-gray-600 mb-0">
              ⏳ Aguardando assinatura eletrônica
              {logAssinaturaCriada?.created_at ? ` — enviado em ${formatarData(logAssinaturaCriada.created_at)}` : ""}
              {logAssinaturaCriada?.usuario_nome ? ` por ${logAssinaturaCriada.usuario_nome}` : ""}
            </p>
          ) : (
            <p className="text-sm text-gray-600 mb-0">
              Envie o pacote gerado para assinatura eletrônica do candidato via Clicksign.
            </p>
          )}
        </div>
      )}

      {admissao.pdf_pacote_path && (
        <div className="card mt-3">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Assinatura Contrato</p>
          {contabilidadeAssinaturaConcluida ? (
            <>
              <p className="text-sm text-gray-600 mb-2">
                ✅ Pacote da contabilidade assinado eletronicamente em{" "}
                {envelopeContabilidade?.assinado_em ? formatarData(envelopeContabilidade.assinado_em) : "—"}
              </p>
              <button onClick={handleVerContrato} disabled={abrindoContrato} className="btn-outline">
                {abrindoContrato ? "Abrindo..." : "Ver documento assinado"}
              </button>
              <p className="text-xs text-gray-500 mt-2">
                Este pacote já foi assinado. Para corrigir algo aqui, cancele o contrato no painel do ZapSign e
                contate o suporte técnico para reabrir o pacote manualmente.
              </p>
            </>
          ) : contabilidadeAssinaturaEmAndamento ? (
            <>
              <p className="text-sm text-gray-600 mb-0">
                ⏳ Aguardando assinatura eletrônica
                {logContabilidadeEnviado?.created_at ? ` — enviado em ${formatarData(logContabilidadeEnviado.created_at)}` : ""}
                {logContabilidadeEnviado?.usuario_nome ? ` por ${logContabilidadeEnviado.usuario_nome}` : ""}
              </p>
              {!cancelandoEnvelopeContabilidade ? (
                <button
                  onClick={() => setCancelandoEnvelopeContabilidade(true)}
                  className="text-xs font-semibold mt-2"
                  style={{ color: "#DC2626" }}
                >
                  Cancelar envelope e permitir novo envio
                </button>
              ) : (
                <div className="rounded-lg p-3 border mt-2" style={{ borderColor: "#FECACA", background: "#FEF2F2" }}>
                  <p className="text-sm font-bold mb-1" style={{ color: "#991B1B" }}>⚠️ Cancelar este envelope</p>
                  <p className="text-xs mb-2" style={{ color: "#991B1B" }}>
                    Cancela o documento na ZapSign (ninguém mais consegue assinar o link atual) e libera a
                    substituição de todos os documentos já enviados neste pacote. Só funciona enquanto ninguém tiver
                    assinado ainda.
                  </p>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                    Motivo do cancelamento (obrigatório) *
                  </label>
                  <textarea
                    value={motivoCancelamentoEnvelope}
                    onChange={(e) => setMotivoCancelamentoEnvelope(e.target.value)}
                    rows={2}
                    placeholder="Ex: documento errado incluído no pacote, precisa reenviar"
                    className="input-field resize-none"
                  />
                  {erroCancelamentoEnvelope && (
                    <div className="mt-1">
                      <p className="text-xs text-red-600">{erroCancelamentoEnvelope}</p>
                      <label className="flex items-center gap-2 text-xs text-gray-600 mt-1">
                        <input
                          type="checkbox"
                          checked={confirmarCancelamentoManualEnvelope}
                          onChange={(e) => setConfirmarCancelamentoManualEnvelope(e.target.checked)}
                        />
                        Confirmo que já cancelei este documento manualmente pelo painel da ZapSign
                      </label>
                    </div>
                  )}
                  <div className="flex gap-2 mt-2">
                    <button
                      onClick={() => {
                        setCancelandoEnvelopeContabilidade(false);
                        setErroCancelamentoEnvelope("");
                        setMotivoCancelamentoEnvelope("");
                        setConfirmarCancelamentoManualEnvelope(false);
                      }}
                      className="btn-outline text-sm"
                    >
                      Voltar
                    </button>
                    <button
                      onClick={handleCancelarEnvelopeContabilidade}
                      disabled={!motivoCancelamentoEnvelope.trim() || enviandoCancelamentoEnvelope}
                      className="text-sm font-semibold text-white px-4 py-2 rounded-lg disabled:opacity-50"
                      style={{ background: "#DC2626" }}
                    >
                      {enviandoCancelamentoEnvelope ? "Cancelando..." : "Confirmar cancelamento"}
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-gray-600 mb-0">
              {documentosContabilidade.length} de 7 documentos possíveis já confirmados. Use o botão acima para enviar
              os PDFs da contabilidade, conferir a identificação automática e montar o pacote final para assinatura.
            </p>
          )}
        </div>
      )}

      {modalEmailAberto && (
        <ModalEnviarPacoteEmail
          admissaoId={admissao.id}
          onClose={() => setModalEmailAberto(false)}
          onEnviado={(msg) => { setModalEmailAberto(false); showToast(msg); router.refresh(); }}
        />
      )}

      <ModalRenovarLink
        alvo={renovandoLink ? { id: admissao.id, nome: admissao.candidatos?.nome_completo ?? "—" } : null}
        onClose={() => setRenovandoLink(false)}
        onRenovado={(_id, link) => {
          setLinkAdm({ token: link.token, expiraEm: link.token_expira_em });
          setRenovandoLink(false);
          setLinkRenovadoAgora(true);
          showToast("Link renovado. O link antigo não funciona mais — envie o novo ao candidato.");
          router.refresh();
        }}
      />

      {toast && (
        <div style={{ position: "fixed", bottom: 20, left: "50%", transform: "translateX(-50%)", maxWidth: 420, textAlign: "center", background: "#111827", color: "#fff", padding: "12px 20px", borderRadius: 10, fontSize: 13, fontWeight: 600, zIndex: 60 }}>
          {toast}
        </div>
      )}

      {podeAbrirContaSalario && (
        <ModalContaSalario
          isOpen={modalContaSalarioAberto}
          onClose={() => setModalContaSalarioAberto(false)}
          admissaoId={admissao.id}
          jaEnviadaEm={admissao.carta_banco_enviada_em}
          jaEnviadaPorNome={logCartaBanco?.usuario_nome ?? null}
          jaEnviadaBancoNome={admissao.carta_banco_nome}
          onEnviado={() => {
            showToast("Carta de abertura de conta salário enviada com sucesso.");
            router.refresh();
          }}
        />
      )}

      {admissao.pdf_pacote_path && (
        <ModalAssinaturaEletronica
          isOpen={modalAssinaturaAberto}
          onClose={() => setModalAssinaturaAberto(false)}
          admissaoId={admissao.id}
          pdfPath={admissao.pdf_pacote_path}
          nomeInicial={dp?.nome_completo ?? ""}
          emailInicial={dp?.email ?? ""}
          onEnviado={() => {
            showToast("Enviado para assinatura eletrônica com sucesso.");
            router.refresh();
          }}
        />
      )}

      {admissao.pdf_pacote_path && (
        <ModalUploadDocumentosContabilidade
          isOpen={modalContabilidadeAberto}
          onClose={() => setModalContabilidadeAberto(false)}
          admissaoId={admissao.id}
          clienteId={vagaAtual.clienteId}
          documentosIniciais={documentosContabilidade}
          nomeInicial={dp?.nome_completo ?? ""}
          emailInicial={dp?.email ?? ""}
          envelopeExiste={envelopeContabilidade !== null && envelopeContabilidade.status !== "cancelado"}
          onEnviado={() => {
            showToast("Documentos da contabilidade montados e enviados para assinatura com sucesso.");
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
