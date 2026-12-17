export type EtapaKanban =
  | "triagem"
  | "entrevista_salmazos"
  | "entrevista_cliente"
  | "aprovado_cliente";

export type StatusCandidato = "ativo" | "reprovado" | "negativado";

export type StatusEncaminhamento =
  | "aguardando"
  | "aprovado"
  | "reprovado"
  | "desistiu"
  | "aguardando_agendamento_cliente";

// ── Admissão Digital ─────────────────────────────────────────────────────────

export type ModalidadeAdmissao = "MOT" | "terceirizacao";

export type StatusAdmissao =
  | "aguardando_candidato"
  | "em_preenchimento"
  | "aguardando_analise"
  | "em_analise"
  | "aprovado"
  | "enviado_contabilidade";

export interface Admissao {
  id: string;
  candidato_id: string;
  vaga_id: string | null;
  modalidade: ModalidadeAdmissao;
  status: StatusAdmissao;
  token: string;
  token_expira_em: string;
  token_usado_em: string | null;
  criado_por: string | null;
  criado_em: string;
  updated_at: string;
  observacoes_internas: string | null;
  lgpd_aceite_em: string | null;
  lgpd_aceite_ip: string | null;
}

export interface AdmissaoDadosPessoais {
  id: string;
  admissao_id: string;
  nome_completo: string | null;
  data_nascimento: string | null;
  sexo: "M" | "F" | null;
  estado_civil: "solteiro" | "casado" | "divorciado" | "viuvo" | "uniao_estavel" | null;
  nacionalidade: string | null;
  naturalidade: string | null;
  pais_nascimento: string | null;
  cor_raca: "branca" | "preta" | "parda" | "amarela" | "indigena" | "nao_informar" | null;
  nome_mae: string | null;
  nacionalidade_mae: string | null;
  nome_pai: string | null;
  nacionalidade_pai: string | null;
  cpf: string | null;
  rg_numero: string | null;
  rg_orgao_emissor: string | null;
  rg_uf: string | null;
  rg_data_emissao: string | null;
  titulo_eleitor: string | null;
  zona_eleitoral: string | null;
  secao_eleitoral: string | null;
  pis_pasep: string | null;
  pis_data_cadastramento: string | null;
  carteira_trabalho_numero: string | null;
  carteira_trabalho_serie: string | null;
  carteira_trabalho_uf: string | null;
  ctps_data_emissao: string | null;
  possui_ctps_digital: boolean | null;
  cnh_numero: string | null;
  cnh_categoria: string | null;
  cnh_validade: string | null;
  cnh_data_emissao: string | null;
  cnh_uf: string | null;
  reservista: string | null;
  grau_instrucao:
    | "fundamental_incompleto" | "fundamental_completo"
    | "medio_incompleto" | "medio_completo"
    | "superior_incompleto" | "superior_completo" | "pos_graduacao" | null;
  endereco_cep: string | null;
  endereco_logradouro: string | null;
  endereco_numero: string | null;
  endereco_complemento: string | null;
  endereco_bairro: string | null;
  endereco_cidade: string | null;
  endereco_uf: string | null;
  telefone: string | null;
  email: string | null;
  banco: string | null;
  agencia: string | null;
  conta: string | null;
  tipo_conta: "corrente" | "poupanca" | null;
  pix: string | null;
  // Portabilidade de salário — conceito diferente de banco/agencia/conta/tipo_conta
  // acima (o cadastro bancário geral, usado desde a Ficha Cadastral). O candidato pode
  // ter conta em outro banco e querer portar o salário só pra ela.
  deseja_portabilidade_salario: boolean;
  banco_portabilidade: string | null;
  agencia_portabilidade: string | null;
  conta_portabilidade: string | null;
  tipo_conta_portabilidade: "corrente" | "poupanca" | null;
  data_exame_admissional: string | null;
  recebendo_seguro_desemprego: boolean | null;
  primeiro_emprego: boolean | null;
  trabalhou_empresa_antes: boolean | null;
  aposentado: boolean | null;
  dependente_ir: boolean | null;
  dependente_salario_familia: boolean | null;
  tera_adiantamento: boolean | null;
  created_at: string;
  updated_at: string;
}

export interface AdmissaoDependente {
  id: string;
  admissao_id: string;
  nome: string;
  parentesco: "filho" | "filha" | "conjuge" | "outro" | null;
  data_nascimento: string | null;
  cpf: string | null;
  nome_mae: string | null;
  cpf_mae: string | null;
  cartorio: string | null;
  local_nascimento: string | null;
  declaracao_nascido_vivo: string | null;
  num_registro: string | null;
  num_livro: string | null;
  num_folha: string | null;
  created_at: string;
}

export interface AdmissaoAdicional {
  id: string;
  admissao_id: string;
  tipo: string;
  formato_valor: "percentual" | "fixo";
  valor: number;
  criado_em: string;
}

export interface AdmissaoDocumento {
  copiado_de_admissao_id?: string | null;
  id: string;
  admissao_id: string;
  tipo_documento: string;
  storage_path: string | null;
  status: "pendente" | "enviado" | "aprovado" | "rejeitado";
  motivo_rejeicao: string | null;
  obrigatorio: boolean;
  condicional: "masculino" | "motorista" | "dependente" | null;
  created_at: string;
  updated_at: string;
}

// Um envelope de assinatura Clicksign por (admissao_id, tipo_pacote) — substitui o
// modelo antigo, singular, de admissoes.assinatura_* (que só suportava 1 envelope por
// admissão). 'interno' é o pacote já existente (Ficha Cadastral + Autorização Sindical +
// Solicitação de VT); 'contabilidade' é o pacote montado a partir dos documentos
// enviados pela contabilidade.
export type TipoPacoteAssinatura = "interno" | "contabilidade";
export type StatusEnvelopeAssinatura = "pendente" | "assinado" | "cancelado";

export interface AdmissaoEnvelopeAssinatura {
  id: string;
  admissao_id: string;
  tipo_pacote: TipoPacoteAssinatura;
  documento_externo_id: string | null;
  status: StatusEnvelopeAssinatura;
  assinado_em: string | null;
  path: string | null;
  provedor: string;
  criado_em: string;
}

// Um PDF individual enviado pela contabilidade — no máximo 1 por tipo_documento por
// admissão (ver lib/contabilidadeDocumentosMatch.ts para os 7 tipos possíveis).
export interface AdmissaoDocumentoContabilidade {
  id: string;
  admissao_id: string;
  tipo_documento: string;
  storage_path: string;
  criado_em: string;
}

export interface Candidato {
  id: string;
  nome_completo: string;
  cpf: string;
  telefone: string;
  email: string;
  cidade: string;
  estado: string;
  cargo_pretendido: string;
  tempo_experiencia: string;
  turno_disponivel: string;
  pretensao_salarial?: string;
  habilidades: string[];
  resumo_profissional?: string;
  resumo_candidato?: string | null;
  experiencias_profissionais?: string | null;
  curriculo_url?: string;
  etapa_kanban: EtapaKanban;
  status: StatusCandidato;
  motivo_reprovacao?: string;
  etapa_reprovacao?: string;
  anotacoes?: string;
  origem?: string;
  responsavel?: string;
  idade?: number | null;
  formacao_academica?: string | null;
  triagem_score?: number | null;
  triagem_label?: string | null;
  triagem_resumo?: string | null;
  triagem_calculada_em?: string | null;
  ultima_atualizacao_ia?: string | null;
  atualizacao_resumo?: string | null;
  juridico_consultado_em?: string | null;
  juridico_tem_trabalhista?: boolean | null;
  juridico_total_processos?: number | null;
  juridico_resumo?: unknown[] | null;
  melhor_match_score?: number | null;
  melhor_match_vaga_titulo?: string | null;
  escavador_status?: "limpo" | "consta" | null;
  bloqueado?: boolean | null;
  status_alocacao?: string | null;
  alocacao_cliente_nome?: string | null;
  alocacao_vaga_titulo?: string | null;
  alocacao_data_inicio?: string | null;
  alocacao_data_fim?: string | null;
  alocacao_tipo_servico?: string | null;
  alocacao_renovavel?: boolean | null;
  reprovado_internamente?: boolean | null;
  reprovacao_motivo?: string | null;
  reprovado_por_id?: string | null;
  reprovado_por_nome?: string | null;
  reprovado_em?: string | null;
  created_at: string;
  updated_at: string;
}

export interface KanbanCard {
  cv_id: string;
  etapa: string;
  vaga_id: string;
  vaga_titulo: string;
  vaga_tipo_servico: string | null;
  vaga_confidencial: boolean;
  vaga_unidade_id?: string | null;
  encaminhamento_id: string | null;
  encaminhamento_tipo_servico: string | null;
  encaminhamento_status: string | null;
  encaminhamento_data_entrevista: string | null;
  encaminhamento_local_entrevista: string | null;
  cliente_id: string | null;
  cliente_nome: string | null;
  processo_simplificado: boolean;
  observacoes: string | null;
  candidato_id: string;
  nome_completo: string;
  cargo_pretendido: string;
  cidade: string;
  estado: string;
  triagem_score: number | null;
  triagem_label: string | null;
  origem: string | null;
  bloqueado: boolean | null;
  responsavel: string | null;
  habilidades: string[] | null;
  resumo_profissional: string | null;
  created_at: string;
  candidato_created_at: string;
  // Estado da entrevista estruturada (botão do card). Ausente = não foi possível saber: o card mostra o botão padrão.
  entrevista_status?: "nenhuma" | "em_andamento" | "finalizada";
}

export interface Notificacao {
  id: string;
  tipo: string;
  titulo: string;
  mensagem: string;
  candidato_id: string | null;
  lida: boolean;
  created_at: string;
}

export interface Cliente {
  id: string;
  nome: string;
  contato_nome: string;
  contato_telefone: string;
  contato_email: string;
  cidade: string;
  segmento: string;
  servicos: string[];
  ativo: boolean;
  responsavel_comercial?: string;
  entidade_contratante?: string | null;
  cnpj?: string | null;
  // Pessoa física (migration_clientes_pessoa_fisica.sql): ausentes até a migração rodar; sem tipo_pessoa vale "pj".
  tipo_pessoa?: "pj" | "pf";
  cpf?: string | null;
  email_nota_fiscal?: string | null;
  endereco?: string | null;
  processo_simplificado?: boolean;
  logo_url?: string | null;
  unidade_id?: string;
  // Unidade de faturamento (monte_mor | hortolandia); null/ausente = "a definir" (migration_unidade_faturamento.sql).
  unidade_faturamento?: string | null;
  created_at: string;
}

export interface AniversarianteContato {
  id: string;
  cliente_id: string | null;
  empresa_nome: string | null;
  nome_contato: string;
  cargo: string | null;
  data_nascimento: string;
  email: string | null;
  telefone: string | null;
  observacoes: string | null;
  ativo: boolean;
  criado_por: string | null;
  criado_em: string;
  atualizado_em: string;
  clientes: { id: string; nome: string } | null;
}

export type StatusVaga = "aberta" | "fechada" | "cancelada" | "pausada";

export interface Vaga {
  id: string;
  titulo: string;
  cliente_id: string | null;
  tipo_servico: string;
  num_posicoes: number;
  prazo: string | null;
  status: StatusVaga;
  cidade: string | null;
  estado: string | null;
  salario: string | null;
  adicionais_salariais?: string | null;
  requisitos: string | null;
  beneficios: string | null;
  principais_atividades?: string | null;
  horario: string | null;
  habilidades_desejadas: string[];
  responsavel: string;
  observacoes: string | null;
  fee_rs_percentual?: number | null;
  fee_rs_prazo_cobranca?: string | null;
  confidencial?: boolean;
  pcd?: boolean;
  taxa_cancelamento?: boolean;
  taxa_cancelamento_percentual?: number | null;
  visivel_publicamente?: boolean;
  unidade_id?: string;
  reposicao_de_candidato_vaga_id?: string | null;
  tipo_servico_original?: string | null;
  tipo_servico_alterado_em?: string | null;
  tipo_servico_alterado_por?: string | null;
  tipo_servico_motivo?: string | null;
  data_abertura?: string | null;
  data_fechamento?: string | null;
  created_at: string;
  cliente_nome_temp?: string | null;
  clientes?: { id: string; nome: string; processo_simplificado?: boolean } | null;
}

export interface MatchDetalhes {
  cargo_match: number;
  habilidades_match: number;
  localizacao_match: number;
  experiencia_match: number;
  resumo: string;
}

export interface CandidatoVaga {
  id: string;
  // Estado da entrevista estruturada (botão da linha na tela da vaga). Ausente = não foi possível saber: botão padrão.
  entrevista_status?: "nenhuma" | "em_andamento" | "finalizada";
  vaga_id: string;
  candidato_id: string;
  etapa: string | null;
  created_at: string;
  updated_at: string;
  match_score?: number | null;
  match_detalhes?: MatchDetalhes | null;
  match_calculado_em?: string | null;
  retencao_score?: number | null;
  retencao_label?: string | null;
  retencao_resumo?: string | null;
  retencao_calculado_em?: string | null;
  candidatos?: Pick<Candidato, "id" | "nome_completo" | "etapa_kanban" | "responsavel" | "cargo_pretendido"> | null;
  vagas?: Pick<Vaga, "id" | "titulo" | "cidade" | "estado"> | null;
}

export interface Encaminhamento {
  id: string;
  candidato_id: string;
  cliente_id: string;
  data_entrevista: string | null;
  local_entrevista?: string | null;
  status: StatusEncaminhamento;
  tipo_servico?: string;
  observacoes?: string;
  feedback_cliente?: string | null;
  vaga_id?: string | null;
  created_at: string;
  updated_at: string;
  cliente?: Pick<Cliente, "id" | "nome" | "cidade" | "segmento" | "servicos">;
}
