import { z } from "zod";
import { TIPOS_SERVICO_INDICACAO } from "@/lib/indicacaoSemVaga";
import { erroCentroCusto, erroEscala, erroHorario, erroSalarioHora, erroSalarioMensal, erroTempoContrato, erroTurno } from "@/lib/admissaoCamposPadrao";
import { conteudoRsSchema } from "@/lib/propostaModelos";
import { DESTINOS_REATIVACAO } from "@/lib/etapasCandidatura";
import { validarCnpj, validarCpf } from "@/lib/documentoBr";
import { UNIDADES_FATURAMENTO } from "@/lib/unidadeFaturamento";
import { ESTADOS, CATEGORIAS_HABILITACAO, LIMITE_EXPERIENCIA_MINIMA, erroHorarioGravado, experienciaMinimaDoCorpo } from "@/lib/solicitacaoVagaCampos";
import { VALIDADES_LINK_DIAS, VALIDADE_LINK_PADRAO_DIAS } from "@/lib/solicitacaoVagaLink";
import { salarioPublicoValido } from "@/lib/solicitacaoVagaPublicaForm";
import { TURNOS_FUNCIONARIO, SEGMENTOS_CLIENTE, TIPOS_SERVICO } from "@/lib/constants";
import { nomeArquivoCurriculoValido } from "@/lib/indicacaoEdicao";
import { qtdDiasTesteSchema } from "@/lib/diasTeste";
import { validarSenhaPortal, mensagemSenhaPortalInvalida } from "@/lib/senhaPortal";
import { normalizarLocalEntrevista, LOCAL_ENTREVISTA_MAX } from "@/lib/localEntrevista";
import { formatarDataISO, obterDataHojeBrasil } from "@/lib/dataHojeBrasil";
import { ESCOLARIDADES_FILTRO, FAIXAS_FILTRO, FILHOS_FILTRO, SEXOS_FILTRO, type SexoFiltro } from "@/lib/gestaoPessoasLista";
import type { EstadoFilhos, FaixaEtaria } from "@/lib/gestaoPessoas";
import {
  TIPOS_RESPOSTA as TIPOS_RESPOSTA_ENTREVISTA,
  LIMITE_RESPOSTA_TEXTO as LIMITE_RESPOSTA_TEXTO_ENTREVISTA,
  LIMITE_CAMPO_EXPERIENCIA,
  MAX_EXPERIENCIAS,
} from "@/lib/entrevistaEstruturada";
import { LIMITE_TEXTO_RELATORIO, normalizarTextoRelatorio } from "@/lib/entrevistaRelatorioEdicao";

// ── Helpers ──────────────────────────────────────────────────────────────────

export function parseBody<T>(schema: z.ZodSchema<T>, data: unknown):
  | { success: true; data: T }
  | { success: false; error: string } {
  const result = schema.safeParse(data);
  if (!result.success) {
    const msg = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    return { success: false, error: msg };
  }
  return { success: true, data: result.data };
}

const coerceNumber = z.preprocess((val) => {
  if (val === "" || val === null || val === undefined) return undefined;
  const n = Number(val);
  return isNaN(n) ? val : n;
}, z.number());

const coerceNumberOptional = z.preprocess((val) => {
  if (val === "" || val === null || val === undefined) return undefined;
  const n = Number(val);
  return isNaN(n) ? val : n;
}, z.number().optional());

// ── Dados de admissão no padrão da plataforma (src/lib/admissaoCamposPadrao.ts) ──────────────────────────────────────────────
// Texto livre não entra por requisição direta: horário, turno, escala, centro de custo e tempo de contrato precisam estar no formato que as telas
// geram; salário precisa ser número em reais dentro da faixa, com até 2 casas. Vazio ("" ou só espaços) vira null, como as telas já enviavam.
const campoAdmissaoTexto = (validar: (v: string) => string | null) =>
  z.preprocess(
    (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : v),
    z.string().nullable().optional().superRefine((v, ctx) => {
      if (typeof v === "string") {
        const e = validar(v);
        if (e) ctx.addIssue({ code: "custom", message: e });
      }
    })
  );
// permiteNull: nas indicações null LIMPA o salário (o analista/cliente pode apagá-lo); em portal/avaliar e finalizar continua como era (null = não enviado).
const campoAdmissaoSalario = (validar: (n: number) => string | null, permiteNull: boolean) =>
  z.preprocess(
    (v) => {
      if (v === "" || v === undefined) return undefined;
      if (v === null) return permiteNull ? null : undefined;
      const n = Number(v);
      return Number.isNaN(n) ? v : n;
    },
    z.number({ message: "Salário inválido: informe um valor numérico em reais (ex.: 2000,00), sem texto." }).nullable().optional().superRefine((n, ctx) => {
      if (typeof n === "number") {
        const e = validar(n);
        if (e) ctx.addIssue({ code: "custom", message: e });
      }
    })
  );

const coerceNumberNullable = z.preprocess((val) => {
  if (val === "" || val === null || val === undefined) return null;
  const n = Number(val);
  return isNaN(n) ? val : n;
}, z.number().nullable());

const coerceNumberNonNegative = z.preprocess((val) => {
  if (val === "" || val === null || val === undefined) return undefined;
  const n = Number(val);
  return isNaN(n) ? val : n;
}, z.number().min(0, "Valor não pode ser negativo"));

const coerceNumberNonNegativeNullable = z.preprocess((val) => {
  if (val === "" || val === null || val === undefined) return null;
  const n = Number(val);
  return isNaN(n) ? val : n;
}, z.number().min(0, "Valor não pode ser negativo").nullable());

// ── Candidato ────────────────────────────────────────────────────────────────

export const candidatoCreateSchema = z.object({
  nome_completo: z.string().min(2),
  telefone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  cpf: z.string().optional(),
  cidade: z.string().optional(),
  estado: z.string().max(2).optional(),
  cargo_pretendido: z.string().optional(),
  tempo_experiencia: z.string().optional(),
  turno_disponivel: z.string().optional(),
  pretensao_salarial: z.string().optional().nullable(),
  habilidades: z.array(z.string()).optional(),
  resumo_profissional: z.string().optional().nullable(),
  resumo_candidato: z.string().optional().nullable(),
  experiencias_profissionais: z.string().optional().nullable(),
  curriculo_url: z.string().optional().nullable(),
  idade: z.preprocess((v) => (v === "" || v === null || v === undefined ? null : Number(v)), z.number().min(14).max(100).nullable()).optional(),
  formacao_academica: z.string().optional().nullable(),
  // Sem enum de banco de propósito — validação só aqui, pra facilitar adicionar opções no
  // futuro sem precisar de migration.
  genero: z.enum(["Masculino", "Feminino", "Outro", "Prefiro não informar"]).optional(),
  origem: z.string().optional(),
  vaga_id: z.string().uuid().optional(),
  vaga_ids: z.array(z.string().uuid()).optional(),
  lgpd_consentimento: z.boolean().optional(),
  honeypot: z.string().optional(),
});

export const candidatoUpdateSchema = z.object({
  nome_completo: z.string().min(2).optional(),
  telefone: z.string().optional(),
  email: z.string().email().optional().or(z.literal("")),
  cpf: z.string().optional(),
  cidade: z.string().optional(),
  estado: z.string().max(2).optional(),
  cargo_pretendido: z.string().optional(),
  tempo_experiencia: z.string().optional(),
  turno_disponivel: z.string().optional(),
  pretensao_salarial: z.string().optional().nullable(),
  idade: z.preprocess((v) => (v === "" || v === null || v === undefined ? null : Number(v)), z.number().min(14).max(100).nullable()).optional(),
  formacao_academica: z.string().optional().nullable(),
  resumo_profissional: z.string().optional().nullable(),
  experiencias_profissionais: z.string().optional().nullable(),
});

// ── Vaga ─────────────────────────────────────────────────────────────────────

export const vagaCreateSchema = z.object({
  titulo: z.string().min(2),
  tipo_servico: z.string().min(1),
  num_posicoes: coerceNumber.pipe(z.number().min(1)),
  responsavel: z.string().min(2),
  cliente_id: z.string().uuid().optional().nullable(),
  prazo: z.string().optional().nullable(),
  status: z.enum(["aberta", "fechada", "cancelada", "pausada"]).optional(),
  cidade: z.string().optional().nullable(),
  estado: z.string().max(2).optional().nullable(),
  salario: z.string().optional().nullable(),
  adicionais_salariais: z.string().optional().nullable(),
  requisitos: z.string().optional().nullable(),
  beneficios: z.string().optional().nullable(),
  principais_atividades: z.string().optional().nullable(),
  horario: z.string().optional().nullable(),
  habilidades_desejadas: z.array(z.string()).optional(),
  observacoes: z.string().optional().nullable(),
  fee_rs_percentual: coerceNumberNullable,
  fee_rs_prazo_cobranca: z.string().optional().nullable(),
  confidencial: z.boolean().default(false),
  pcd: z.boolean().default(false),
  taxa_cancelamento: z.boolean().default(false),
  taxa_cancelamento_percentual: coerceNumberOptional.pipe(z.number().min(0).max(100).optional()),
  visivel_publicamente: z.boolean().default(true),
  // Só considerado pra quem tem acesso a todas as unidades criando vaga SEM cliente — com
  // cliente, a unidade vem sempre do cliente (ver POST /api/vagas).
  unidade_id: z.string().uuid().optional().nullable(),
});

export const vagaUpdateSchema = vagaCreateSchema.partial().extend({
  motivo_alteracao: z.string().optional(),
});

// Unidade de faturamento (Monte Mor | Hortolândia). null = "a definir". Quando é obrigatória (cadastro manual de cliente, criação de
// lançamento) quem exige é a rota, porque depende da unidade de visibilidade (SBC não usa o campo).
const unidadeFaturamentoSchema = z.enum(UNIDADES_FATURAMENTO).nullable().optional();

// ── Cliente ──────────────────────────────────────────────────────────────────

export const clienteCreateSchema = z.object({
  nome: z.string().min(2),
  contato_nome: z.string().min(1),
  contato_telefone: z.string().min(1),
  contato_email: z.string().email(),
  cidade: z.string().min(1),
  segmento: z.string().min(1),
  servicos: z.array(z.string()).optional(),
  responsavel_comercial: z.string().optional(),
  entidade_contratante: z.string().optional().nullable(),
  cnpj: z.string().optional().nullable(),
  // Pessoa física (migration_clientes_pessoa_fisica.sql). Omitidos = cadastro PJ de sempre.
  tipo_pessoa: z.enum(["pj", "pf"]).optional(),
  cpf: z.string().optional().nullable(),
  email_nota_fiscal: z.string().trim().email().max(150).optional().nullable().or(z.literal("")),
  endereco: z.string().optional().nullable(),
  processo_simplificado: z.boolean().optional(),
  // Só é respeitado pra quem tem acesso a todas as unidades; os demais criam sempre na
  // própria unidade (ver POST /api/clientes).
  unidade_id: z.string().uuid().optional(),
  unidade_faturamento: unidadeFaturamentoSchema,
  // Trava de duplicidade (lib/clienteDuplicidade.ts): "cadastrar mesmo assim" num aviso, e liberação de um
  // bloqueio por telefone+e-mail (só PAPEIS_FULL_ACCESS; a rota responde 403 pra quem não pode).
  confirmar_duplicidade: z.boolean().optional(),
  liberar_bloqueio: z.boolean().optional(),
});

export const clienteUpdateSchema = z.object({
  nome: z.string().min(2).optional(),
  contato_nome: z.string().optional(),
  contato_telefone: z.string().optional(),
  contato_email: z.string().email().optional(),
  cidade: z.string().optional(),
  segmento: z.string().optional(),
  servicos: z.array(z.string()).optional(),
  ativo: z.boolean().optional(),
  responsavel_comercial: z.string().optional().nullable(),
  entidade_contratante: z.string().optional().nullable(),
  cnpj: z.string().optional().nullable(),
  tipo_pessoa: z.enum(["pj", "pf"]).optional(),
  cpf: z.string().optional().nullable(),
  email_nota_fiscal: z.string().trim().email().max(150).optional().nullable().or(z.literal("")),
  endereco: z.string().optional().nullable(),
  processo_simplificado: z.boolean().optional(),
  unidade_id: z.string().uuid().optional(),
  unidade_faturamento: unidadeFaturamentoSchema,
  confirmar_duplicidade: z.boolean().optional(),
  liberar_bloqueio: z.boolean().optional(),
});

// Cadastro de cliente a partir de uma solicitação do link público (POST /api/solicitacoes-vagas/[id]/vincular-cliente). A unidade NÃO vem
// do corpo (é a da solicitação): qualquer unidade_id enviado é descartado pelo schema.
const textoDoCliente = (max: number) => z.string().trim().max(max);
export const solicitacaoVincularClienteSchema = z.discriminatedUnion("modo", [
  z.object({
    modo: z.literal("criar"),
    cliente: z.object({
      tipo_pessoa: z.enum(["pj", "pf"]),
      nome: textoDoCliente(150).min(2, "Informe o nome do cliente."),
      contato_nome: textoDoCliente(120).min(1, "Informe o nome do contato."),
      contato_telefone: textoDoCliente(30).min(1, "Informe o telefone."),
      contato_email: textoDoCliente(150).email("E-mail inválido."),
      cidade: textoDoCliente(100).min(1, "Informe a cidade."),
      segmento: textoDoCliente(60).refine((v) => SEGMENTOS_CLIENTE.includes(v), "Escolha o segmento da lista."),
      servicos: z.array(z.string().refine((v) => TIPOS_SERVICO.some((t) => t.id === v), "Serviço desconhecido.")).max(10).default([]),
      responsavel_comercial: textoDoCliente(120).optional().nullable(),
      cnpj: textoDoCliente(30).optional().nullable(),
      cpf: textoDoCliente(30).optional().nullable(),
      email_nota_fiscal: textoDoCliente(150).email("E-mail da nota fiscal inválido.").optional().nullable().or(z.literal("")),
      endereco: textoDoCliente(300).optional().nullable(),
    }),
    confirmar_duplicidade: z.boolean().optional(),
    liberar_bloqueio: z.boolean().optional(),
  }),
  z.object({
    modo: z.literal("vincular"),
    cliente_id: z.string().uuid(),
    completar_vazios: z.boolean().optional(),
  }),
]);

export const clienteAtencaoEspecialSchema = z.object({
  atencao_especial: z.boolean(),
  nota: z.string().optional().nullable(),
});

// ── Usuário ──────────────────────────────────────────────────────────────────

export const usuarioCreateSchema = z.object({
  nome_completo: z.string().min(2),
  email: z.string().email(),
  cargo: z.string().optional(),
  departamento: z.string().optional(),
  nivel_acesso: z.enum(["analista", "supervisor", "diretoria", "dp"]).optional(),
  // Obrigatório (não cai no DEFAULT do banco, que é sempre Monte Mor/Hortolândia): quem cria
  // o usuário escolhe a unidade explicitamente.
  unidade_id: z.string().uuid(),
  senha: z.string().min(8),
  confirmar_senha: z.string().optional(),
});

export const usuarioUpdateSchema = z.object({
  nome_completo: z.string().min(2).optional(),
  cargo: z.string().optional(),
  departamento: z.string().optional(),
  nivel_acesso: z.enum(["analista", "supervisor", "diretoria", "dp"]).optional(),
  unidade_id: z.string().uuid().optional(),
  ativo: z.boolean().optional(),
});

export const resetSenhaSchema = z.object({
  senha: z.string().min(8),
});

// ── Encaminhamento ───────────────────────────────────────────────────────────

export const encaminhamentoCreateSchema = z.object({
  candidato_id: z.string().uuid(),
  cliente_id: z.string().uuid(),
  data_entrevista: z.string().min(1).optional().nullable(),
  status: z.enum(["aguardando", "aguardando_agendamento_cliente"]).optional().default("aguardando"),
  tipo_servico: z.string().optional(),
  observacoes: z.string().optional(),
  vaga_id: z.string().uuid().optional().nullable(),
  // Opcional ao encaminhar: a normalização (trim, controles, 200 caracteres) acontece na rota antes de gravar.
  local_entrevista: z.string().max(LOCAL_ENTREVISTA_MAX).optional().nullable(),
}).refine(
  (data) => data.status === "aguardando_agendamento_cliente" || !!data.data_entrevista,
  { message: "Informe a data da entrevista.", path: ["data_entrevista"] }
);

export const encaminhamentoUpdateSchema = z.object({
  status: z.enum(["aguardando", "aprovado", "reprovado", "desistiu", "aguardando_agendamento_cliente"]).optional(),
  observacoes: z.string().optional(),
  data_entrevista: z.string().min(1).refine(v => !isNaN(Date.parse(v)), "Data inválida").optional(),
  // Vazio/null limpa o campo; a normalização acontece na rota antes de gravar.
  local_entrevista: z.string().max(LOCAL_ENTREVISTA_MAX).optional().nullable(),
});

// ── Candidato sub-routes ─────────────────────────────────────────────────────

export const candidatoStatusSchema = z.object({
  action: z.enum(["retornar_banco", "reprovar", "negativar"]),
  motivo: z.string().optional(),
  etapa: z.string().optional(),
});

export const candidatoReprovarInternoSchema = z.object({
  motivo: z.string().trim().min(1, "Motivo é obrigatório"),
});

export const candidatoEmailSchema = z.object({
  template: z.enum([
    "entrevista_salmazos",
    "entrevista_cliente",
    "aprovado_cliente",
    "reprovado",
    "solicitar_documentos",
  ]),
});

export const candidatoResponsavelSchema = z.object({
  responsavel: z.string().min(1),
});

export const candidatoEtapaSchema = z.object({
  etapa_kanban: z.enum([
    "triagem",
    "entrevista_salmazos",
    "entrevista_rh",
    "entrevista_cliente",
    "aprovado_cliente",
    "contratado",
    "reprovado",
    "nao_tem_interesse",
    "nao_compareceu",
    "bloqueado",
  ]),
  comentario: z.string().optional(),
});

export const candidatoAnotacoesSchema = z.object({
  anotacoes: z.string().optional().nullable(),
});

// ── Email ────────────────────────────────────────────────────────────────────

export const emailSendSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(1),
  html: z.string().min(1),
  tipo: z.string().optional(),
  candidato_id: z.string().uuid().optional(),
});

// ── Portal acesso ────────────────────────────────────────────────────────────

const senhaPortalSchema = z.string().refine((s) => validarSenhaPortal(s).ok, {
  error: (iss) => mensagemSenhaPortalInvalida(validarSenhaPortal(typeof iss.input === "string" ? iss.input : "")),
});

export const portalAcessoSchema = z.object({
  cliente_id: z.string().uuid(),
  nome: z.string().optional(),
  email: z.string().email(),
  senha: senhaPortalSchema,
});

export const portalAcessoUpdateSchema = z.object({
  cliente_id: z.string().uuid(),
  user_id: z.string().uuid(),
  nome: z.string().optional(),
  email: z.string().email().optional(),
  senha: senhaPortalSchema.optional(),
});

export const portalAcessoDeleteSchema = z.object({
  cliente_id: z.string().uuid(),
  user_id: z.string().uuid(),
});

// ── SLA ──────────────────────────────────────────────────────────────────────

export const slaConfigUpdateSchema = z.object({
  id: z.string().uuid(),
  prazo_dias_uteis: coerceNumberOptional,
  ativo: z.boolean().optional(),
});

export const slaDestinatarioCreateSchema = z.object({
  nome: z.string().min(1),
  email: z.string().email(),
});

export const slaDestinatarioUpdateSchema = z.object({
  ativo: z.boolean(),
});

// ── Meu perfil ───────────────────────────────────────────────────────────────

export const meuPerfilUpdateSchema = z.object({
  nome_completo: z.string().min(2).optional(),
  telefone: z.string().optional(),
  // Bug corrigido: o campo já existia na tela (MeuPerfilClient.tsx, travado após o
  // primeiro preenchimento) mas nunca foi aceito por este schema nem enviado no payload
  // de salvarDados() — o analista digitava, via "salvo com sucesso", e o CPF nunca era
  // gravado. Achado ao implementar o bloqueio de envio ZapSign por CPF ausente (ver
  // montar-enviar/route.ts) — sem isso, a mensagem de bloqueio mandava o analista pra uma
  // tela que não persistia o dado.
  cpf: z.string().optional(),
  data_nascimento: z.string().optional().nullable(),
  endereco: z.string().optional(),
  cidade: z.string().optional(),
  estado: z.string().max(2).optional(),
  cep: z.string().optional(),
  contato_emergencia_nome: z.string().optional(),
  contato_emergencia_telefone: z.string().optional(),
});

export const meuPerfilSenhaSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

// ── Documentos ───────────────────────────────────────────────────────────────

export const documentoCreateSchema = z.object({
  nome: z.string().min(1),
  // Só obrigatória de fato pra tipo="cliente" (checado no route.ts, mesmo padrão do check
  // de cliente_id) — tipo="salmazos" usa pasta_id em vez de categoria.
  categoria: z.string().min(1).optional().nullable(),
  tipo: z.enum(["salmazos", "cliente"]),
  storage_path: z.string().min(1),
  descricao: z.string().nullable().optional(),
  cliente_id: z.string().uuid().optional().nullable(),
  pasta_id: z.string().uuid().optional().nullable(),
  tamanho_bytes: coerceNumberOptional,
  extensao: z.string().optional(),
  uploaded_by: z.string().optional(),
});

export const documentoCategoriaCustomizadaCreateSchema = z.object({
  cliente_id: z.string().uuid(),
  label: z.string().trim().min(1, "Nome da pasta é obrigatório"),
});

export const documentoPastaSalmazosCreateSchema = z.object({
  nome: z.string().trim().min(1, "Nome da pasta é obrigatório"),
  parent_id: z.string().uuid().optional().nullable(),
});

// ── Candidatos-Vagas ─────────────────────────────────────────────────────────

export const candidatoVagaCreateSchema = z.object({
  vaga_id: z.string().uuid(),
  candidato_id: z.string().uuid(),
  etapa: z.string().optional(),
  responsavel: z.string().optional(),
});

export const candidatoVagaUpdateSchema = z.object({
  etapa: z.string().optional(),
  observacoes: z.string().optional().nullable(),
  cliente_id: z.string().uuid().optional(),
  data_entrevista_salmazos: z.string().optional().nullable(),
});

export const feeStatusSchema = z.object({
  fee_status: z.enum(["pendente", "cobrado", "recebido"]),
});

// Schema permissivo (mesmo padrão de portalAvaliarSchema): obrigatoriedade por
// resultado/tipo_servico é regra de negócio, validada no próprio route.ts.
export const candidatoVagaFinalizarSchema = z.object({
  resultado: z.enum(["contratado", "reprovado_final"]),
  data_inicio: z.string().optional().nullable(),
  data_fim: z.string().optional().nullable(),
  renovavel: z.boolean().optional(),
  tipo_servico: z.string().optional().nullable(),
  motivo_reprovacao: z.string().optional().nullable(),
  responsavel_encerramento: z.string().optional().nullable(),
  vaga_cancelada_cliente: z.boolean().optional(),
  observacoes: z.string().optional().nullable(),
  admissao_salario: campoAdmissaoSalario(erroSalarioMensal, false),
  // Obrigatória só quando a vaga é R&S e não tem fee_rs_percentual configurado — ver
  // guard em finalizar/route.ts. Mesmo padrão de justificativa do forçar geração de
  // pacote (admissaoGerarPdfSchema).
  fee_ausente_justificativa: z.string().optional().nullable(),
  // Obrigatória só quando resultado="contratado" e a vaga é R&S — decisão do analista
  // sobre gerar cobrança R&S para ESSA contratação especificamente (não mais por vaga
  // fechada). Ver guard em finalizar/route.ts e ModalFinalizarProcesso, que já pergunta
  // isso no mesmo formulário antes de chegar aqui.
  gerar_cobranca_rs: z.boolean().optional().nullable(),
});

// Candidato que desistiu depois de "contratado" e antes de ter admissão (POST candidatos-vagas/[id]/desistencia).
// O motivo é obrigatório e fica no histórico do candidato; reabrir_vaga só vale se a vaga estiver fechada.
export const candidatoVagaDesistenciaSchema = z.object({
  motivo: z.string().trim().min(5, "Informe o motivo da desistência (mínimo de 5 caracteres).").max(500, "O motivo vai até 500 caracteres."),
  reabrir_vaga: z.boolean().optional(),
});

// Reativar candidata que saiu do processo (Não tem interesse / Não compareceu) na mesma vaga. O destino é sempre escolhido: nunca assumido no servidor.
export const candidatoVagaReativarSchema = z.object({
  destino: z.enum(DESTINOS_REATIVACAO, { error: "Escolha para onde a candidata volta: Triagem ou Entrevista Salmazos." }),
});

// ── Admissão Digital ─────────────────────────────────────────────────────────

export const admissaoAutorizacaoSindicalCreateSchema = z.object({
  nome_sindicato: z.string().optional().nullable(),
  autoriza_assistencial_confederativa: z.boolean(),
  autoriza_sindical: z.boolean(),
});

export const admissaoAdicionalSchema = z.object({
  tipo: z.string().min(1, "Tipo do adicional é obrigatório"),
  formato_valor: z.enum(["percentual", "fixo"]),
  valor: coerceNumber.refine((v) => v > 0, "Valor deve ser maior que zero"),
});

export const admissaoAdicionaisUpdateSchema = z.object({
  adicionais: z.array(admissaoAdicionalSchema),
});

export const admissaoCreateSchema = z.object({
  candidato_id: z.string().uuid(),
  vaga_id: z.string().uuid().optional().nullable(),
  modalidade: z.enum(["MOT", "terceirizacao"]),
  funcao: z.string().min(1, "Função é obrigatória"),
  salario: coerceNumber.refine((v) => v > 0, "Salário deve ser maior que zero"),
  tipo_salario: z.enum(["mensal", "hora"]).default("mensal"),
  horario_trabalho: z.string().min(1, "Horário de trabalho é obrigatório"),
  data_admissao: z.string().min(1, "Data de admissão é obrigatória"),
  entidade_contratante: z.string().min(1, "Entidade contratante é obrigatória"),
  adicionais: z.array(admissaoAdicionalSchema).optional(),
  autorizacao_sindical: admissaoAutorizacaoSindicalCreateSchema.optional(),
  // Correção do RH na quantidade de dias de teste informada pelo cliente (candidatos_vagas). Ausente = não mexe.
  admissao_qtd_dias_teste: qtdDiasTesteSchema.optional(),
});

// "Vaga casada" (cliente já traz o próprio candidato pra registrar, sem processo seletivo
// real) — ver POST /api/admissoes/admissao-rapida. Cliente sempre precisa já existir
// (decisão confirmada com o Olver, 15/09: nunca cadastra cliente novo por aqui, foge do
// propósito de um formulário rápido) e tipo_servico fica restrito a MOT/Terceirização —
// R&S "vaga casada" não faz sentido (o cliente contrata direto, a Salmazos não guarda
// garantia/fee de uma seleção que nunca existiu) e Avaliação Psicológica não gera admissão.
export const admissaoRapidaSchema = z.object({
  cliente_id: z.string().uuid("Selecione um cliente já cadastrado."),
  tipo_servico: z.enum(["mao_obra_temporaria", "terceirizacao"]),
  funcao: z.string().min(2, "Informe a função/cargo."),
  candidato_nome: z.string().min(2, "Informe o nome do candidato."),
  candidato_telefone: z.string().optional(),
  candidato_email: z.string().email().optional().or(z.literal("")),
  candidato_cpf: z.string().optional(),
  // true só na re-submissão depois que o RH confirmou, na tela, que quer reaproveitar o
  // candidato já cadastrado com esse CPF (ver fluxo de "jaExiste" em ModalCadastroRapido,
  // mesmo padrão) — nunca decide isso no escuro/automaticamente.
  confirmar_duplicata: z.boolean().optional(),
});

// Readmissão de desligado — ver POST /api/funcionarios/[id]/readmitir. A modalidade sai do tipo de serviço.
export const readmissaoSchema = z.object({
  cliente_id: z.string().uuid("Selecione o cliente novo."),
  tipo_servico: z.enum(["mao_obra_temporaria", "terceirizacao"]),
  funcao: z.string().trim().min(2, "Informe a função."),
  salario: coerceNumber.refine((v) => v > 0, "Salário deve ser maior que zero"),
  tipo_salario: z.enum(["mensal", "hora"]).default("mensal"),
  horario_trabalho: z.string().trim().min(1, "Horário de trabalho é obrigatório"),
  turno: z.enum(TURNOS_FUNCIONARIO, { message: "Selecione o turno." }),
  data_admissao: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data de admissão é obrigatória"),
  entidade_contratante: z.string().min(1, "Entidade contratante é obrigatória"),
  enviar_link: z.boolean().default(true),
});

// Edição pelo analista da vaga vinculada + campos que dependem dela (função/salário/
// horário/entidade contratante) — pra corrigir admissões cujo candidato foi reencaminhado
// pra outra vaga/cliente depois de criada. Todos opcionais (edição parcial); a UI sempre
// manda os 5 juntos, mas o schema não exige isso.
export const admissaoDadosAdmissaoUpdateSchema = z.object({
  vaga_id: z.string().uuid().optional(),
  funcao: z.string().min(1, "Função é obrigatória").optional(),
  salario: coerceNumberOptional.refine((v) => v === undefined || v > 0, "Salário deve ser maior que zero"),
  tipo_salario: z.enum(["mensal", "hora"]).optional(),
  horario_trabalho: z.string().min(1, "Horário de trabalho é obrigatório").optional(),
  turno: z.enum(TURNOS_FUNCIONARIO).optional().nullable(),
  entidade_contratante: z.string().min(1, "Entidade contratante é obrigatória").optional(),
  // Editável em qualquer status exceto 'cancelada' (checado na rota, não aqui — motivo:
  // caso real em que o pacote da contabilidade já tinha sido montado/assinado com a data
  // errada, ver admissao_data_admissao_documentos_gerados). Nunca bloqueado por já existir
  // envelope de assinatura — cancelar/invalidar o envelope no provedor é ação manual.
  data_admissao: z.string().min(1, "Data de admissão é obrigatória").optional(),
});

export const admissaoUpdateSchema = z.object({
  status: z.enum([
    "aguardando_candidato", "em_preenchimento", "aguardando_analise",
    "em_analise", "aprovado", "enviado_contabilidade",
  ]).optional(),
  observacoes_internas: z.string().optional().nullable(),
});

// "cancelada" fica de fora do enum acima de propósito — só chega nesse status via
// POST /api/admissoes/[id]/cancelar (que exige motivo e faz a limpeza de funcionário
// órfão), nunca pelo dropdown genérico de status.
export const admissaoCancelarSchema = z.object({
  motivo: z.string().trim().min(1, "Motivo é obrigatório"),
});

const optStr = z.string().optional().nullable();

// Data de nascimento (titular ou dependente da admissão): data REAL entre 01/01/1900 e hoje em Brasília; "" vira vazio (null). Antes era texto livre e só o tipo date
// do banco barrava formato inválido, então um ano absurdo (ex.: 2979) passava. Comparação por texto AAAA-MM-DD, sem new Date em data pura.
export const NASCIMENTO_MINIMO = "1900-01-01";
const MENSAGEM_NASCIMENTO = "Data de nascimento inválida: use uma data real entre 01/01/1900 e hoje.";
export function dataRealISO(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const a = Number(m[1]), mes = Number(m[2]), d = Number(m[3]);
  const t = new Date(Date.UTC(a, mes - 1, d));
  return t.getUTCFullYear() === a && t.getUTCMonth() === mes - 1 && t.getUTCDate() === d;
}
export const dataNascimentoSchema = z.preprocess(
  (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : v),
  z.string().refine((v) => dataRealISO(v) && v >= NASCIMENTO_MINIMO && v <= formatarDataISO(obterDataHojeBrasil()), MENSAGEM_NASCIMENTO).optional().nullable(),
);

export const admissaoDadosPessoaisSchema = z.object({
  nome_completo: optStr,
  data_nascimento: dataNascimentoSchema,
  sexo: z.enum(["M", "F"]).optional().nullable(),
  estado_civil: z.enum(["solteiro", "casado", "divorciado", "viuvo", "uniao_estavel"]).optional().nullable(),
  nacionalidade: optStr,
  naturalidade: optStr,
  pais_nascimento: optStr,
  cor_raca: z.enum(["branca", "preta", "parda", "amarela", "indigena", "nao_informar"]).optional().nullable(),
  nome_mae: optStr,
  nacionalidade_mae: optStr,
  nome_pai: optStr,
  nacionalidade_pai: optStr,
  cpf: optStr,
  rg_numero: optStr,
  rg_orgao_emissor: optStr,
  rg_uf: optStr,
  rg_data_emissao: optStr,
  titulo_eleitor: optStr,
  zona_eleitoral: optStr,
  secao_eleitoral: optStr,
  pis_pasep: optStr,
  pis_data_cadastramento: optStr,
  carteira_trabalho_numero: optStr,
  carteira_trabalho_serie: optStr,
  carteira_trabalho_uf: optStr,
  ctps_data_emissao: optStr,
  possui_ctps_digital: z.boolean().optional().nullable(),
  cnh_numero: optStr,
  cnh_categoria: optStr,
  cnh_validade: optStr,
  cnh_data_emissao: optStr,
  cnh_uf: optStr,
  reservista: optStr,
  grau_instrucao: z.enum([
    "fundamental_incompleto", "fundamental_completo",
    "medio_incompleto", "medio_completo",
    "superior_incompleto", "superior_completo", "pos_graduacao",
  ]).optional().nullable(),
  endereco_cep: optStr,
  endereco_logradouro: optStr,
  endereco_numero: optStr,
  endereco_complemento: optStr,
  endereco_bairro: optStr,
  endereco_cidade: optStr,
  endereco_uf: optStr,
  telefone: optStr,
  email: optStr,
  banco: optStr,
  agencia: optStr,
  conta: optStr,
  tipo_conta: z.enum(["corrente", "poupanca"]).optional().nullable(),
  pix: optStr,
  // Portabilidade de salário — separado do cadastro bancário geral acima (banco/agencia/
  // conta/tipo_conta): o candidato pode ter conta em outro banco e querer portar o
  // salário só pra ela, não necessariamente a mesma da Ficha Cadastral.
  deseja_portabilidade_salario: z.boolean().optional().nullable(),
  banco_portabilidade: optStr,
  agencia_portabilidade: optStr,
  conta_portabilidade: optStr,
  tipo_conta_portabilidade: z.enum(["corrente", "poupanca"]).optional().nullable(),
  // Preenchido pelo RH depois que o exame médico admissional acontece — o candidato não
  // tem esse dado no momento do preenchimento do formulário (ver PassoSituacaoTrabalhista).
  data_exame_admissional: optStr,
  recebendo_seguro_desemprego: z.boolean().optional().nullable(),
  primeiro_emprego: z.boolean().optional().nullable(),
  trabalhou_empresa_antes: z.boolean().optional().nullable(),
  aposentado: z.boolean().optional().nullable(),
  dependente_ir: z.boolean().optional().nullable(),
  dependente_salario_familia: z.boolean().optional().nullable(),
  tera_adiantamento: z.boolean().optional().nullable(),
});

// Edição pelo analista no painel — poder de edição total sobre os mesmos campos que o
// candidato preenche (inclui data_exame_admissional, que já era exclusiva do RH). Substituiu
// o antigo admissaoDadosPessoaisAdminUpdateSchema, que só cobria data_exame_admissional.
export const admissaoDadosPessoaisAdminUpdateSchema = admissaoDadosPessoaisSchema.partial();

export const admissaoVtLinhaSchema = z.object({
  onibus_viacao: optStr,
  percurso: optStr,
  valor_unitario: coerceNumberOptional,
  valor_total_diario: coerceNumberOptional,
});

export const admissaoValeTransporteSchema = z.object({
  // Sem enum rígido no banco (text puro) — validado só aqui, mesmo raciocínio já
  // usado no campo "motivo" do KM.
  opcao: z.enum(["vale_transporte", "transporte_fretado", "nao_opta"]).optional().nullable(),
  dias_semana: optStr,
  bairro_cidade_trabalho: optStr,
  linhas: z.array(admissaoVtLinhaSchema).max(2).optional(),
  termos_aceitos: z.boolean().optional().nullable(),
});

export const admissaoAutorizacaoSindicalSchema = z.object({
  nome_sindicato: optStr,
  autoriza_assistencial_confederativa: z.boolean().optional().nullable(),
  autoriza_sindical: z.boolean().optional().nullable(),
});

export const admissaoTokenUpdateSchema = z.object({
  dados_pessoais: admissaoDadosPessoaisSchema.partial().optional(),
  vale_transporte: admissaoValeTransporteSchema.partial().optional(),
  submit: z.boolean().optional(),
  lgpd_aceite: z.boolean().optional(),
  // "Conferi meus dados": obrigatório só no envio de readmissão (checado na rota, que sabe se é uma).
  conferencia_dados: z.boolean().optional(),
}).refine((d) => !d.submit || d.lgpd_aceite === true, {
  message: "Consentimento LGPD é obrigatório para enviar a admissão.",
  path: ["lgpd_aceite"],
}).refine((d) => !d.submit || d.vale_transporte?.opcao !== "vale_transporte" || d.vale_transporte?.termos_aceitos === true, {
  message: "É necessário aceitar os termos do Vale Transporte para enviar a admissão.",
  path: ["vale_transporte", "termos_aceitos"],
});

export const admissaoDependenteCreateSchema = z.object({
  nome: z.string().min(1),
  parentesco: z.enum(["filho", "filha", "conjuge", "outro"]).optional().nullable(),
  data_nascimento: dataNascimentoSchema,
  cpf: optStr,
  nome_mae: optStr,
  cpf_mae: optStr,
  cartorio: optStr,
  local_nascimento: optStr,
  declaracao_nascido_vivo: optStr,
  num_registro: optStr,
  num_livro: optStr,
  num_folha: optStr,
});

export const admissaoDependenteUpdateSchema = admissaoDependenteCreateSchema.partial();

// "Forçar geração" (Parte 2 — edição total do analista): gera o pacote mesmo com
// documentos obrigatórios pendentes/rejeitados, desde que justificado — refine garante que
// a justificativa não chega em branco quando forcar=true (defesa redundante à checagem no
// próprio componente, que já desabilita o botão sem o campo preenchido).
export const admissaoGerarPdfSchema = z.object({
  forcar: z.boolean().optional(),
  justificativa: z.string().optional(),
}).refine((d) => !d.forcar || !!d.justificativa?.trim(), {
  message: "Justificativa é obrigatória para forçar a geração do pacote.",
  path: ["justificativa"],
});

// Carta de abertura de conta salário: preview=true só gera e devolve o PDF (sem efeitos
// colaterais, "para"/banco_parceiro_id não são obrigatórios nesse modo). Fora do preview,
// ambos são obrigatórios (o banco fica registrado em admissoes pra rastreabilidade) e o
// refine de forcar+justificativa espelha exatamente admissaoGerarPdfSchema acima — mesmo
// padrão de reenvio forçado com justificativa.
export const admissaoCartaBancoSchema = z.object({
  preview: z.boolean().optional(),
  banco_parceiro_id: z.string().uuid().optional(),
  para: z.string().optional(),
  cc: z.string().optional(),
  forcar: z.boolean().optional(),
  justificativa: z.string().optional(),
}).refine((d) => d.preview === true || !!d.para?.trim(), {
  message: "Informe pelo menos um destinatário em \"Para\".",
  path: ["para"],
}).refine((d) => d.preview === true || !!d.banco_parceiro_id, {
  message: "Selecione o banco parceiro.",
  path: ["banco_parceiro_id"],
}).refine((d) => !d.forcar || !!d.justificativa?.trim(), {
  message: "Justificativa é obrigatória para reenviar a carta.",
  path: ["justificativa"],
});

// Configuração da carta de abertura de conta salário — só o responsável RH continua
// aqui (Bloco 2). Os destinatários por banco viraram cadastro próprio (bancoParceiroSchema).
export const configCartaBancoSchema = z.object({
  responsavel_rh_user_id: z.string().uuid().nullable().optional(),
});

// Cadastro de banco parceiro — nome + listas de e-mails (Para/Cc) como string separada
// por vírgula na borda da API (convertida pra TEXT[] em src/lib/bancosParceiros.ts),
// mesmo formato já usado nos campos "Para"/"Cc" em todo o resto do módulo.
export const bancoParceiroSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome do banco."),
  para: z.string().trim().min(1, "Informe pelo menos um destinatário em \"Para\"."),
  cc: z.string().optional(),
});

export const bancoParceiroUpdateSchema = z.object({
  nome: z.string().trim().min(1).optional(),
  para: z.string().trim().min(1).optional(),
  cc: z.string().optional(),
  ativo: z.boolean().optional(),
});

export const admissaoDocumentoContabilidadeConfirmarSchema = z.object({
  storage_path: z.string().min(1),
});

export const admissaoContabilidadeCancelarEnvelopeSchema = z.object({
  motivo: z.string().trim().min(1),
  // Fallback só usado quando a chamada à API da ZapSign falha por um motivo que NÃO é
  // "documento já assinado" (ex: token não encontrado porque alguém já cancelou/excluiu
  // manualmente no painel da ZapSign) — ver cancelar-envelope/route.ts.
  confirmarCancelamentoManual: z.boolean().optional(),
});

export const admissaoContabilidadeMontarEnviarSchema = z.object({
  nomeCandidato: z.string().trim().min(1),
  emailCandidato: z.string().email(),
  // id (analistas_perfil.id) do diretor escolhido pra assinar como Contratante, quando
  // quem está processando a admissão não tem cargo de diretoria (ver ehCargoDiretoria em
  // lib/admissaoAuth.ts). Ignorado quando o próprio operador já é diretor. Sempre
  // revalidado no servidor (cargo + ativo) — nunca confia no id vindo do cliente.
  contratanteSelecionadoId: z.string().uuid().optional(),
});

export const admissaoDocumentoConfirmarSchema = z.object({
  storage_path: z.string().min(1),
  // Só usado pra reenvio de uma linha específica em tipos que aceitam múltiplos arquivos
  // (ex.: documentos de dependente) — sem isso, o backend não sabe qual das várias linhas
  // do mesmo tipo_documento deve ser substituída em vez de virar uma linha nova.
  doc_id: z.string().uuid().optional(),
});

export const admissaoDocumentoRevisarSchema = z.object({
  status: z.enum(["aprovado", "rejeitado"]),
  motivo_rejeicao: z.string().optional().nullable(),
}).refine((d) => d.status !== "rejeitado" || !!d.motivo_rejeicao?.trim(), {
  message: "Motivo da rejeição é obrigatório",
  path: ["motivo_rejeicao"],
});

// ── KM ───────────────────────────────────────────────────────────────────────

export const kmVisitaCreateSchema = z.object({
  registro_id: z.string().uuid(),
  empresa: z.string().min(1),
  // optStr (não z.string().optional() puro) porque o cliente (KmTab.tsx) envia null quando o
  // campo fica em branco — .optional() sozinho só aceita string|undefined, rejeita null com
  // 400. Bug real de produção: causava km_registros órfão (dia salvo, visita perdida) sempre
  // que um desses 5 campos ficava vazio. Mesmo padrão já usado no resto do projeto (ver optStr).
  contato: optStr,
  contato_telefone: optStr,
  contato_email: optStr,
  motivo: optStr,
  resultado: optStr,
  ordem: coerceNumberOptional,
  tipo_visita: z.enum(["supervisao", "comercial"]).optional(),
  cliente_id: z.string().uuid().optional().nullable(),
  checklist_equipe_completa: z.enum(["sim", "parcial", "nao"]).optional().nullable(),
  checklist_epi: z.enum(["sim", "nao", "na"]).optional().nullable(),
  checklist_uniforme: z.enum(["sim", "nao"]).optional().nullable(),
  checklist_pontualidade: z.enum(["sim", "nao"]).optional().nullable(),
  checklist_ambiente: z.enum(["ok", "atencao"]).optional().nullable(),
  checklist_feedback_cliente: z.enum(["positivo", "neutro", "negativo"]).optional().nullable(),
  problema_identificado: z.boolean().optional(),
  problema_descricao: z.string().optional().nullable(),
  plano_acao: z.string().optional().nullable(),
  evidencias_fotos: z.array(z.string()).optional(),
  resultado_comercial: z.enum(["sem_interesse", "retornar", "quer_proposta", "fechou", "nao_encontrou"]).optional().nullable(),
}).superRefine((data, ctx) => {
  if (data.tipo_visita === "supervisao" && !data.cliente_id) {
    ctx.addIssue({ code: "custom", path: ["cliente_id"], message: "cliente_id é obrigatório para visita de supervisão." });
  }
  if (data.problema_identificado && !data.problema_descricao?.trim()) {
    ctx.addIssue({ code: "custom", path: ["problema_descricao"], message: "problema_descricao é obrigatório quando problema_identificado é true." });
  }
  if (data.problema_identificado && !data.plano_acao?.trim()) {
    ctx.addIssue({ code: "custom", path: ["plano_acao"], message: "plano_acao é obrigatório quando problema_identificado é true." });
  }
});

// ── Supervisão de Postos de Trabalho ────────────────────────────────────────

export const clienteMetaSupervisaoCreateSchema = z.object({
  cliente_id: z.string().uuid(),
  frequencia_dias: coerceNumber.pipe(z.number().int().min(1)).optional(),
  supervisor_responsavel_id: z.string().uuid().optional().nullable(),
  modo: z.enum(["padrao", "implantacao"]).optional(),
  data_fim_implantacao: z.string().optional().nullable(),
}).superRefine((data, ctx) => {
  if (data.modo === "implantacao" && !data.data_fim_implantacao) {
    ctx.addIssue({ code: "custom", path: ["data_fim_implantacao"], message: "data_fim_implantacao é obrigatória quando modo é implantação." });
  }
});

export const clienteMetaSupervisaoUpdateSchema = z.object({
  frequencia_dias: coerceNumber.pipe(z.number().int().min(1)).optional(),
  supervisor_responsavel_id: z.string().uuid().optional().nullable(),
  modo: z.enum(["padrao", "implantacao"]).optional(),
  data_fim_implantacao: z.string().optional().nullable(),
});

// km_registros.outros_custos é jsonb com a LISTA de custos do dia. null = "sem custos" (é o que a tela envia e o que apaga os custos numa edição),
// por isso não pode virar undefined. Chaves desconhecidas num item são descartadas.
const kmOutroCustoSchema = z.object({
  tipo: z.string().min(1).max(50),
  descricao: z.string().max(200),
  valor: coerceNumber.pipe(z.number().positive().max(100000)),
  // Vira href de "Ver comprovante" na tela do gestor: só https, para não aceitar javascript: e afins.
  comprovante_url: z.string().max(500).regex(/^https:\/\/\S+$/, "comprovante_url deve ser um endereço https").optional(),
});

export const kmRegistroCreateSchema = z.object({
  analista_id: z.string().uuid(),
  data: z.string().min(1),
  km_inicial: coerceNumber.pipe(z.number().min(0)),
  km_final: coerceNumber.pipe(z.number().min(0)),
  destino: z.string().optional(),
  cliente_visitado: z.string().optional(),
  motivo: z.string().optional(),
  resultado: z.string().optional(),
  tipo_servico: z.string().optional(),
  valor_por_km: coerceNumberOptional,
  outros_custos: z.array(kmOutroCustoSchema).max(20).nullable().optional(),
});

// status não faz parte de kmRegistroCreateSchema (nunca é setado pelo cliente na criação —
// sempre nasce 'enviado' via default do banco) — só de update, e restrito a esses 2 valores:
// KmTab.tsx usa isso pra rebaixar o registro pra 'incompleto' quando 1+ visita falha ao salvar
// depois do registro do dia já ter sido criado (ver handleSubmit), e pra promover de volta a
// 'enviado' se uma edição posterior salva todas as visitas com sucesso.
export const kmRegistroUpdateSchema = kmRegistroCreateSchema.partial().extend({
  status: z.enum(["enviado", "incompleto"]).optional(),
});

export const kmConfigSchema = z.object({
  tipo_servico: z.string().min(1),
  valor_por_km: coerceNumber.pipe(z.number().min(0)),
  analista_id: z.string().uuid().optional().nullable(),
  is_global: z.boolean().optional(),
});

// ── Vaga notificações ────────────────────────────────────────────────────────

export const vagaNotificarEncerramentoSchema = z.object({
  status: z.enum(["fechada", "cancelada"]),
});

// ── Portal ───────────────────────────────────────────────────────────────────

const horarioPadraoSchema = z.object({
  modelo: z.string().optional().nullable(),
  entrada: z.string().optional().nullable(),
  saida: z.string().optional().nullable(),
  intervalo: z.string().optional().nullable(),
  intervalo_inicio: z.string().optional().nullable(),
  intervalo_fim: z.string().optional().nullable(),
  diurno_noturno: z.string().optional().nullable(),
  turno: z.string().optional().nullable(),
  // Tipos com compensação de horas (jornadaTrabalho.ts): sexta reduzida / sábado reduzido. Sem estas chaves o zod as descartaria ao gravar o padrão.
  sexta_saida: z.string().optional().nullable(),
  sabado_entrada: z.string().optional().nullable(),
  sabado_saida: z.string().optional().nullable(),
  texto: z.string().optional().nullable(),
});

// Perfil do candidato da solicitação do portal (solicitacoes_vagas.perfil_extra). As mesmas chaves e validações do link para sexo, PCD, veículo e
// categoria; idade_min e idade_max são inteiros de 14 a 90 (mín. <= máx.). Chaves desconhecidas são descartadas.
export const perfilExtraPortalSchema = z
  .object({
    sexo: z.enum(["masc", "fem", "indiferente"]).default("indiferente"),
    pcd: z.enum(["sim", "nao"]).default("nao"),
    habilitacao_categoria: z
      .union([z.enum(CATEGORIAS_HABILITACAO), z.literal("")])
      .optional()
      .nullable()
      .transform((v) => v || null),
    veiculo_proprio: z.enum(["sim", "nao"]).default("nao"),
    idade_min: z.number("Idade mínima inválida.").int("Idade mínima inválida.").min(14, "A idade mínima é 14 anos.").max(90, "A idade máxima permitida é 90 anos.").optional().nullable(),
    idade_max: z.number("Idade máxima inválida.").int("Idade máxima inválida.").min(14, "A idade mínima é 14 anos.").max(90, "A idade máxima permitida é 90 anos.").optional().nullable(),
    local_trabalho: z.string().trim().max(300, "Use no máximo 300 caracteres.").optional().nullable().transform((v) => v || null),
    // Tempo de experiência (uso interno): texto de até 80 caracteres. Vazio ou "Sem exigência" = a chave nem existe no resultado (ver transform abaixo).
    experiencia_minima: z.string().trim().max(LIMITE_EXPERIENCIA_MINIMA, `Use no máximo ${LIMITE_EXPERIENCIA_MINIMA} caracteres.`).optional().nullable(),
  })
  .superRefine((d, ctx) => {
    if (typeof d.idade_min === "number" && typeof d.idade_max === "number" && d.idade_min > d.idade_max) {
      ctx.addIssue({ code: "custom", path: ["idade_max"], message: "A idade máxima não pode ser menor que a mínima." });
    }
  })
  .transform(({ experiencia_minima, ...resto }): typeof resto & { experiencia_minima?: string } => {
    const experiencia = experienciaMinimaDoCorpo(experiencia_minima);
    return experiencia ? { ...resto, experiencia_minima: experiencia } : resto;
  });

export const portalSolicitarVagaSchema = z.object({
  cargo: z.string().min(1),
  tipo_servico: z.string().min(1),
  cidade: z.string().min(1),
  estado: z.string().max(2),
  num_posicoes: coerceNumberOptional,
  salario: z.string().optional().nullable(),
  adicionais_salariais: z.string().optional().nullable(),
  horario_tipo: z.string().optional().nullable(),
  horario_texto: z.string().optional().nullable(),
  previsao_inicio: z.string().optional().nullable(),
  requisitos: z.string().optional().nullable(),
  requisitos_chips: z.array(z.string()).optional().nullable(),
  beneficios: z.string().optional().nullable(),
  beneficios_chips: z.record(z.string(), z.boolean()).optional().nullable(),
  // Obrigatório só na criação pelo cliente (vai para a vaga publicada); a edição e as vagas do RH seguem opcionais.
  principais_atividades: z.string("Informe as principais atividades do cargo.").trim().min(1, "Informe as principais atividades do cargo."),
  observacoes: z.string().optional().nullable(),
  horario_padrao: horarioPadraoSchema.optional().nullable(),
  confidencial: z.boolean().optional().default(false),
  perfil_extra: perfilExtraPortalSchema.optional().nullable(),
}).superRefine((d, ctx) => {
  const erro = erroHorarioGravado(d.horario_tipo, d.horario_texto);
  if (erro) ctx.addIssue({ code: "custom", path: ["horario_texto"], message: erro });
});

// ── Link público de solicitação de vaga (R&S) ──────────────────────────────────────────────────────────────────────────

// Geração do link pelo analista. As condições comerciais são as da proposta R&S (propostaModelos.ts é a fonte única):
// omitidas = padrões da proposta (PADROES_RS); taxa de cancelamento em branco ou 0 = não cobra e a cláusula some.
export const solicitacaoLinkCreateSchema = z.object({
  nome_empresa: z.string().trim().max(150, "Use no máximo 150 caracteres.").optional().nullable(),
  validade_dias: z
    .number()
    .int()
    .refine((d) => (VALIDADES_LINK_DIAS as readonly number[]).includes(d), "Escolha a validade de 7, 15 ou 30 dias.")
    .default(VALIDADE_LINK_PADRAO_DIAS),
  condicoes: conteudoRsSchema.shape.condicoes,
  clausulas_adicionais: conteudoRsSchema.shape.clausulas_adicionais,
});

export const solicitacaoLinkRevogarSchema = z.object({ id: z.string().uuid("Link inválido.") });

const textoOpcionalPublico = (max: number) =>
  z.string().trim().max(max, `Use no máximo ${max} caracteres.`).optional().nullable().transform((v) => v || null);

// Corpo do formulário público (sem login). Limite em TODOS os textos. Campos que o cliente não deve decidir (tipo de serviço,
// unidade, condições comerciais) não existem aqui: o servidor os fixa ou lê do link, e chaves desconhecidas são descartadas.
export const publicoSolicitarVagaSchema = z
  .object({
    website: z.string().max(200).optional().nullable(), // honeypot (tratado na rota antes desta validação)
    tipo_pessoa: z.enum(["pj", "pf"], "Informe se é pessoa física ou jurídica."),
    nome: z.string().trim().min(2, "Informe o nome.").max(150, "Use no máximo 150 caracteres."),
    documento: z.string().trim().max(30, "Documento inválido."),
    contato_nome: textoOpcionalPublico(120),
    telefone: z
      .string()
      .trim()
      .max(30, "Telefone inválido.")
      .refine((v) => {
        const digitos = v.replace(/\D/g, "");
        return digitos.length >= 10 && digitos.length <= 11;
      }, "Informe um telefone com DDD."),
    endereco: textoOpcionalPublico(300),
    email: z.string().trim().email("E-mail inválido.").max(150, "Use no máximo 150 caracteres."),
    email_nf: z.string().trim().email("E-mail para nota fiscal inválido.").max(150, "Use no máximo 150 caracteres."),
    cargo: z.string().trim().min(1, "Informe o cargo.").max(120, "Use no máximo 120 caracteres."),
    num_posicoes: z.coerce.number().int("Informe um número inteiro.").min(1, "Informe ao menos 1 vaga.").max(99, "Use até 99 vagas."),
    cidade: z.string().trim().min(1, "Informe a cidade.").max(100, "Use no máximo 100 caracteres."),
    estado: z.enum(ESTADOS, "Estado inválido."),
    local_trabalho: textoOpcionalPublico(300),
    previsao_inicio: z
      .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida."), z.literal("")])
      .optional()
      .nullable()
      .transform((v) => v || null),
    // Só o que o seletor de salário do formulário gera (ver salarioPublicoValido): texto livre é recusado.
    salario: textoOpcionalPublico(100).refine((v) => v === null || salarioPublicoValido(v), "Informe o salário pelas opções do formulário."),
    adicionais_salariais: textoOpcionalPublico(300),
    horario_tipo: textoOpcionalPublico(40),
    horario_texto: textoOpcionalPublico(300),
    requisitos: textoOpcionalPublico(3000),
    requisitos_chips: z.array(z.string().trim().min(1).max(200)).max(60, "Muitos requisitos.").optional().nullable(),
    beneficios: textoOpcionalPublico(2000),
    beneficios_chips: z
      .record(z.string().max(100), z.boolean())
      .optional()
      .nullable()
      .refine((r) => !r || Object.keys(r).length <= 60, "Muitos benefícios."),
    principais_atividades: z.string("Informe as principais atividades do cargo.").trim().min(1, "Informe as principais atividades do cargo.").max(3000, "Use no máximo 3000 caracteres."),
    observacoes: textoOpcionalPublico(2000),
    sexo: z.enum(["masc", "fem", "indiferente"]).default("indiferente"),
    idade: textoOpcionalPublico(60),
    // Tempo de experiência (uso interno), mesma regra do portal: a rota só grava a chave quando há exigência.
    experiencia_minima: textoOpcionalPublico(LIMITE_EXPERIENCIA_MINIMA),
    pcd: z.enum(["sim", "nao"]).default("nao"),
    habilitacao_categoria: z
      .union([z.enum(CATEGORIAS_HABILITACAO), z.literal("")])
      .optional()
      .nullable()
      .transform((v) => v || null),
    veiculo_proprio: z.enum(["sim", "nao"]).default("nao"),
    aceite_condicoes: z.literal(true, "Para enviar, é preciso concordar com as condições comerciais."),
  })
  .superRefine((d, ctx) => {
    const erroDoHorario = erroHorarioGravado(d.horario_tipo, d.horario_texto);
    if (erroDoHorario) ctx.addIssue({ code: "custom", path: ["horario_texto"], message: erroDoHorario });
    const documentoValido = d.tipo_pessoa === "pj" ? validarCnpj(d.documento) : validarCpf(d.documento);
    if (!documentoValido) {
      ctx.addIssue({ code: "custom", path: ["documento"], message: d.tipo_pessoa === "pj" ? "CNPJ inválido." : "CPF inválido." });
    }
    if (d.tipo_pessoa === "pj" && !d.contato_nome) {
      ctx.addIssue({ code: "custom", path: ["contato_nome"], message: "Informe o nome do contato." });
    }
  });

// admissao_salario/admissao_salario_hora são numeric no banco (candidatos_vagas) e
// admissao_vt é boolean — o schema antigo pedia string pros três, e nenhum campo
// aceitava null, embora o formulário (PortalAvaliacaoBtn) sempre mande null pros
// campos que não se aplicam ao tipo_servico da vaga (ex: campos de R&S numa vaga
// MOT). Nunca dava erro porque esse fluxo nunca tinha sido usado de verdade em
// produção antes — só veio à tona no primeiro uso real. O "obrigatório por tipo de
// serviço" continua sendo aplicado no cliente (validateRequired em
// PortalAvaliacaoBtn.tsx), igual o padrão já usado em admissaoDadosAdmissaoUpdateSchema
// (schema permissivo, obrigatoriedade por tipo é regra de negócio, não de schema).
export const portalAvaliarSchema = z.object({
  encaminhamento_id: z.string().uuid(),
  status: z.enum(["aprovado", "reprovado"]),
  feedback_cliente: z.string().min(1),
  cv_id: z.string().uuid().optional(),
  tipo_servico: z.string().optional(),
  admissao_data_inicio: z.string().optional().nullable(),
  admissao_salario: campoAdmissaoSalario(erroSalarioMensal, false),
  admissao_setor: z.string().optional().nullable(),
  admissao_centro_custo: campoAdmissaoTexto(erroCentroCusto),
  admissao_horario: campoAdmissaoTexto(erroHorario),
  admissao_gestor: z.string().optional().nullable(),
  admissao_periodo_experiencia: z.string().optional().nullable(),
  admissao_observacoes: z.string().optional().nullable(),
  admissao_funcao: z.string().optional().nullable(),
  admissao_salario_hora: campoAdmissaoSalario(erroSalarioHora, false),
  admissao_turno: campoAdmissaoTexto(erroTurno),
  // Só usado no fluxo MOT — Terceirização continua com o valor combinado em
  // admissao_turno (ver TURNO_OPCOES vs TURNO_OPCOES_MOT em PortalAvaliacaoBtn.tsx).
  admissao_escala: campoAdmissaoTexto(erroEscala),
  admissao_tempo_contrato: campoAdmissaoTexto(erroTempoContrato),
  admissao_vt: z.boolean().optional().nullable(),
  admissao_exame_responsavel: z.string().optional().nullable(),
  admissao_local_integracao: z.string().optional().nullable(),
  admissao_dia_teste: z.string().optional().nullable(),
  admissao_qtd_dias_teste: qtdDiasTesteSchema.optional().nullable(),
  admissao_telefone_candidato: z.string().optional().nullable(),
});

export const portalAgendarSchema = z.object({
  encaminhamento_id: z.string().uuid(),
  data_entrevista: z.string().min(1),
  // Obrigatório no portal: depois de normalizar (trim, quebras de linha, espaços repetidos) não pode ficar vazio.
  local_entrevista: z
    .string()
    .max(LOCAL_ENTREVISTA_MAX, `O local deve ter no máximo ${LOCAL_ENTREVISTA_MAX} caracteres.`)
    .refine((v) => normalizarLocalEntrevista(v) !== null, "Informe o local da entrevista."),
});

// ── Indicação direta de candidato pelo cliente (portal) ────────────────────────
// Mesmo padrão permissivo de portalAvaliarSchema: obrigatoriedade por tipo de serviço é
// regra de negócio validada no cliente (ver IndicarCandidatoPage), não no schema. CPF/
// e-mail do candidato não entram aqui de propósito — ficam pro RH completar depois
// (ASSUNÇÃO DE NEGÓCIO CONFIRMADA COM O OLVER, set/2026).
// Campos da indicação COM vaga (o formato de sempre). As variantes de edição derivam daqui; a criação (abaixo) também aceita
// indicação SEM vaga. Não vira ZodEffects de propósito: precisa continuar aceitando .partial()/.extend().
const portalIndicarCandidatoBaseSchema = z.object({
  vaga_id: z.string().uuid(),
  candidato_nome: z.string().trim().min(1),
  candidato_telefone: z.string().trim().min(1),
  curriculo_url: z.string().optional().nullable(),
  admissao_data_inicio: z.string().optional().nullable(),
  admissao_salario: campoAdmissaoSalario(erroSalarioMensal, true),
  admissao_salario_hora: campoAdmissaoSalario(erroSalarioHora, true),
  admissao_setor: z.string().optional().nullable(),
  admissao_centro_custo: campoAdmissaoTexto(erroCentroCusto),
  admissao_horario: campoAdmissaoTexto(erroHorario),
  admissao_gestor: z.string().optional().nullable(),
  admissao_periodo_experiencia: z.string().optional().nullable(),
  admissao_funcao: z.string().optional().nullable(),
  admissao_turno: campoAdmissaoTexto(erroTurno),
  admissao_escala: campoAdmissaoTexto(erroEscala),
  admissao_tempo_contrato: campoAdmissaoTexto(erroTempoContrato),
  admissao_vt: z.boolean().optional().nullable(),
  admissao_exame_responsavel: z.string().optional().nullable(),
  admissao_local_integracao: z.string().optional().nullable(),
  admissao_dia_teste: z.string().optional().nullable(),
  admissao_qtd_dias_teste: qtdDiasTesteSchema.optional().nullable(),
  admissao_observacoes: z.string().optional().nullable(),
});

// Revisão do analista antes de aprovar — ele pode ajustar qualquer campo que o cliente
// mandou (inclusive nome/telefone/vaga, se tiver digitado errado) antes de confirmar.
// Criação pelo portal. COM vaga: idêntica à de antes (vaga_id uuid). SEM vaga (vaga_id ausente/nulo — "A Salmazos direciona"): o
// cliente informa só o mínimo — tipo de serviço e cargo/função além de nome e telefone; o analista completa o resto depois.
export const portalIndicarCandidatoSchema = portalIndicarCandidatoBaseSchema
  .extend({
    vaga_id: z.string().uuid().optional().nullable(),
    tipo_servico: z.enum(TIPOS_SERVICO_INDICACAO, { message: "Tipo de serviço inválido" }).optional().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.vaga_id) return;
    if (!v.tipo_servico) ctx.addIssue({ code: "custom", path: ["tipo_servico"], message: "Informe o tipo de serviço." });
    if (!v.admissao_funcao?.trim()) ctx.addIssue({ code: "custom", path: ["admissao_funcao"], message: "Informe o cargo/função do candidato." });
  });

export const indicacaoCandidatoEditSchema = portalIndicarCandidatoBaseSchema.extend({ tipo_servico: z.enum(TIPOS_SERVICO_INDICACAO) }).partial();

// Edição da indicação pelo PRÓPRIO cliente (portal). Mesmos campos da criação, todos opcionais, e
// `.strict()` de propósito: cliente_id, status, candidato_id e campos de decisão nunca vêm do body —
// chave desconhecida é rejeitada em vez de ignorada em silêncio.
// curriculo_url na edição aceita só o nome gerado pela tela (sem "/" nem ".."): a criação não muda.
export const portalEditarIndicacaoSchema = portalIndicarCandidatoBaseSchema
  .partial()
  .extend({ curriculo_url: z.string().refine(nomeArquivoCurriculoValido, "nome de arquivo inválido").nullable().optional() })
  .strict();

// Indicação sem vaga: direcionar para uma vaga existente / criar a vaga a partir da indicação (analista).
export const indicacaoDirecionarSchema = z.object({ vaga_id: z.string().uuid("Vaga inválida") }).strict();
// Só o título pode vir do corpo: tipo, cliente, unidade, posições, status e visibilidade pública NUNCA vêm do cliente da requisição.
export const indicacaoCriarVagaSchema = z.object({ titulo: z.string().trim().min(1).max(200).optional() }).strict();

export const indicacaoCandidatoDecisaoSchema = z.discriminatedUnion("acao", [
  z.object({
    acao: z.literal("aprovar"),
    candidato_existente_id: z.string().uuid().optional(),
    confirmar_criar_novo: z.boolean().optional(),
    // Data de término da contratação (AAAA-MM-DD). Obrigatória para vaga MOT e Terceirização — a regra (não anterior ao início, máx. 180 dias)
    // é validada na rota, que conhece a data de início da indicação.
    data_fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data de término inválida.").optional(),
  }),
  z.object({ acao: z.literal("recusar"), motivo: z.string().trim().min(1) }),
]);

// ── From solicitação ─────────────────────────────────────────────────────────

export const fromSolicitacaoSchema = z.object({
  solicitacao_id: z.string().uuid(),
});

// Ajustes feitos pela equipe numa solicitação do portal ainda pendente (PATCH
// /api/solicitacoes-vagas/[id]) — mesmos campos que o card mostra e que viram a vaga.
export const solicitacaoVagaUpdateSchema = z.object({
  cargo: z.string().trim().min(1).optional(),
  tipo_servico: z.enum(["recrutamento_selecao", "mao_obra_temporaria", "terceirizacao"]).optional(),
  num_posicoes: z.coerce.number().int().min(1).optional(),
  cidade: z.string().trim().min(1).optional(),
  estado: z.string().trim().max(2).optional(),
  salario: z.string().optional().nullable(),
  adicionais_salariais: z.string().optional().nullable(),
  previsao_inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  horario_texto: z.string().optional().nullable(),
  requisitos: z.string().optional().nullable(),
  beneficios: z.string().optional().nullable(),
  principais_atividades: z.string().optional().nullable(),
  observacoes: z.string().optional().nullable(),
  confidencial: z.boolean().optional(),
});

// Decisão da Salmazos sobre o pedido de alteração que o cliente fez pelo portal (POST
// /api/solicitacoes-vagas/[id]/alteracao) — recusa exige motivo, que vai no e-mail pro cliente.
export const solicitacaoAlteracaoDecisaoSchema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("aprovar") }),
  z.object({ acao: z.literal("recusar"), motivo: z.string().trim().min(1) }),
]);

// ── Pausa/reabertura de vaga pedida pelo cliente (ver vagaPausaReativacao.ts) ──────────────

export const vagaSolicitarPausaSchema = z.object({
  motivo_tipo: z.enum(["preenchida_internamente", "nao_precisa_mais", "outro"]),
  motivo_texto: z.string().trim().optional().nullable(),
});

export const vagaSolicitarReativacaoSchema = z.object({
  motivo_texto: z.string().trim().optional().nullable(),
});

// Decisão da Salmazos sobre o pedido de pausa/reabertura (POST /api/vagas/[id]/solicitacao-status)
// — mesmo padrão da decisão de alteração: recusa exige motivo pro e-mail do cliente.
export const vagaSolicitacaoStatusDecisaoSchema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("aprovar") }),
  z.object({ acao: z.literal("recusar"), motivo: z.string().trim().min(1) }),
]);

// ── Storage paths ────────────────────────────────────────────────────────────

export const storagePathSchema = z.object({
  path: z.string().min(1),
});

// ── Aniversariantes ──────────────────────────────────────────────────────────

const aniversarianteEmailSchema = z.preprocess(
  (v) => (v === "" ? null : v),
  z.string().email("E-mail inválido").nullable().optional()
);

const aniversarianteBaseSchema = z.object({
  cliente_id: z.string().uuid().optional().nullable(),
  empresa_nome: z.string().min(1).optional().nullable(),
  nome_contato: z.string().min(1, "Nome do contato é obrigatório"),
  cargo: optStr,
  data_nascimento: z.string().min(1, "Data de nascimento é obrigatória"),
  email: aniversarianteEmailSchema,
  telefone: optStr,
  observacoes: optStr,
});

// cliente_id XOR empresa_nome — exatamente um dos dois preenchido, nunca os dois nem nenhum.
function xorClienteEmpresa(d: { cliente_id?: string | null; empresa_nome?: string | null }): boolean {
  return Boolean(d.cliente_id) !== Boolean(d.empresa_nome?.trim());
}

const XOR_MENSAGEM = "Selecione um cliente cadastrado OU informe o nome da empresa — não os dois, nem nenhum.";

export const aniversarianteCreateSchema = aniversarianteBaseSchema.refine(xorClienteEmpresa, {
  message: XOR_MENSAGEM,
  path: ["cliente_id"],
});

export const aniversarianteUpdateSchema = aniversarianteBaseSchema
  .partial()
  .extend({ ativo: z.boolean().optional() })
  .refine((d) => {
    // Edição parcial: só reforça o XOR se o payload realmente tocou em algum dos dois
    // campos — uma chamada que só muda "cargo", por exemplo, não precisa reenviar os dois.
    if (d.cliente_id === undefined && d.empresa_nome === undefined) return true;
    return xorClienteEmpresa(d);
  }, {
    message: XOR_MENSAGEM,
    path: ["cliente_id"],
  });

export const aniversarianteFelicitacaoSchema = z.object({
  assunto: z.string().trim().min(1, "Assunto é obrigatório"),
  corpo: z.string().trim().min(1, "Mensagem é obrigatória"),
});

// ── Assinatura eletrônica (Clicksign) ───────────────────────────────────────

export const assinaturaClicksignCriarSchema = z.object({
  admissaoId: z.string().uuid(),
  pdfPath: z.string().min(1),
  nomeCandidato: z.string().trim().min(1),
  emailCandidato: z.string().email(),
});

// ── Funcionários ─────────────────────────────────────────────────────────────

export const funcionarioCreateSchema = z.object({
  nome_completo: z.string().trim().min(1, "Nome completo é obrigatório"),
  cliente_id: z.string().uuid().optional().nullable(),
  empresa: z.string().trim().min(1, "Empresa é obrigatória"),
  cargo: z.string().trim().optional().nullable(),
  data_admissao: z.string().optional().nullable(),
  // R&S fica de fora aqui de propósito — quem é R&S nunca é funcionário nosso, então esse
  // cadastro (manual ou automático) nunca deve aceitar esse valor.
  tipo_servico: z.enum(["mao_obra_temporaria", "terceirizacao"], {
    message: "Tipo de serviço é obrigatório",
  }),
  // Texto livre (propagado de admissoes.horario_trabalho quando existe, editável direto
  // aqui pra casos legados) + menu fixo (mesma lógica, ver admissaoDadosAdmissaoUpdateSchema).
  horario_trabalho: z.string().trim().optional().nullable(),
  turno: z.enum(TURNOS_FUNCIONARIO).optional().nullable(),
});

// Edição — mesmo padrão de vagaUpdateSchema (.partial() sobre o schema de criação): cada
// campo enviado é validado com a mesma regra do cadastro, mas nenhum é obrigatório aqui —
// a rota só aplica os campos presentes no body.
export const funcionarioUpdateSchema = funcionarioCreateSchema.partial();

// Upload de foto (thumbnail) — só RH pelo painel (decisão do Olver, 27/09: portal do
// cliente continua só leitura). base64 pequeno o bastante (rota valida <=3MB decodificado)
// pra caber no limite padrão de body do App Router sem precisar do fluxo de signed-upload-url
// usado por ASO/Contrato/Admissão (esse fluxo existe pra upload grande vindo de formulário
// público sem sessão — aqui é o RH já autenticado subindo uma imagem pequena).
export const funcionarioFotoUploadSchema = z.object({
  base64: z.string().min(1, "Arquivo é obrigatório"),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"], {
    message: "Formato não suportado. Use JPG, PNG ou WEBP.",
  }),
});

// ── ASO Periódico (funcionario_asos) ──────────────────────────────────────────
// Admissional/periódico, renovação a cada 12 meses, para funcionários ativos —
// completamente separado do ASO demissional (rescisoes.aso_documento_path).

export const funcionarioAsoCreateSchema = z.object({
  data_exame: z.string().min(1, "Data do exame é obrigatória"),
  arquivo_path: z.string().optional().nullable(),
});

// ── Contrato (funcionario_contratos) ───────────────────────────────────────────
// Só histórico de versões — sem vencimento, sem cron, sem avisos. Diferente do ASO,
// arquivo_path é obrigatório aqui: não faz sentido um registro de "contrato" sem documento.

export const funcionarioContratoCreateSchema = z.object({
  arquivo_path: z.string().min(1, "Arquivo é obrigatório"),
  nome_arquivo_original: z.string().optional().nullable(),
  observacoes: z.string().trim().optional().nullable(),
});

// ── Eventos do contrato MOT (funcionario_mot_eventos) ──────────────────────────
// Prorrogação e afastamento do aviso "Vencimentos de contrato MOT". funcionario_id e criado_por NUNCA vêm
// do body (funcionario_id é o [id] da URL; criado_por é o usuário logado) — chaves extras são descartadas
// pelo zod. A data do evento é limitada a [data_admissao, hoje] na rota (precisa do funcionário).

export const TIPOS_EVENTO_MOT = ["prorrogacao", "afastamento_inicio", "afastamento_fim"] as const;
export const TIPOS_BENEFICIO_MOT = ["auxilio_doenca", "acidentario", "outro"] as const;

const dataISOValida = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida")
  .refine((v) => {
    // 2026-13-40 passa no regex mas não é data: new Date() dá Invalid Date e toISOString() lançaria exceção.
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Data inválida");

// Efetivação (POST /api/funcionarios/[id]/efetivacao). A janela da data [admissão, hoje] é conferida na rota (precisa do funcionário).
export const funcionarioEfetivarSchema = z.object({
  data_efetivacao: dataISOValida,
  observacao: z.string().trim().max(2000, "Observação muito longa").optional().nullable(),
});

// ── Férias (aviso de vencimento) ─────────────────────────────────────────────
// Filtros da lista e da exportação CSV. `a_vencer` = só quem está em amarelo ou vermelho (90 dias ou menos, ou vencido).
export const feriasFiltrosSchema = z.object({
  funcionario_id: z.string().uuid("Funcionário inválido").optional(),
  cliente_id: z.string().uuid("Cliente inválido").optional(),
  unidade_id: z.string().uuid("Unidade inválida").optional(),
  situacao: z.enum(["a_programar", "programada", "em_gozo", "gozada"]).optional(),
  semaforo: z.enum(["verde", "amarelo", "vermelho", "cinza"]).optional(),
  // Faixas do resumo da tela (vencidos, até 30 dias, de 31 a 90 dias, saldo pendente): a exportação respeita o mesmo recorte da tela.
  faixa: z.enum(["vencidos", "ate30", "ate90", "pendente"]).optional(),
  a_vencer: z.boolean().optional(),
  busca: z.string().trim().max(100, "Busca muito longa").optional(),
});

// Programar: datas de gozo combinadas com a contabilidade. As janelas (início de hoje em diante, depois do fim do aquisitivo, até a data-limite) são
// conferidas na rota, que precisa do período.
export const feriasProgramarSchema = z.object({
  periodo_id: z.string().uuid("Período inválido"),
  gozo_inicio: dataISOValida,
  gozo_fim: dataISOValida,
  observacao: z.string().trim().max(2000, "Observação muito longa").optional().nullable(),
});

// Mudar situação: em_gozo, gozada ou reabrir (volta para "a programar"; exige motivo). As datas de gozo só são necessárias quando o período ainda não as tem.
export const feriasSituacaoSchema = z
  .object({
    periodo_id: z.string().uuid("Período inválido"),
    acao: z.enum(["em_gozo", "gozada", "reabrir"], { message: "Ação inválida" }),
    gozo_inicio: dataISOValida.optional(),
    gozo_fim: dataISOValida.optional(),
    observacao: z.string().trim().max(2000, "Observação muito longa").optional().nullable(),
    motivo: z.string().trim().max(1000, "Motivo muito longo").optional(),
  })
  .refine((d) => d.acao !== "reabrir" || (d.motivo ?? "").length >= 3, { message: "Informe o motivo da reabertura", path: ["motivo"] });

// Ajuste da data-base (intervalo entre contratos, admissão divergente, legado): data nula volta a usar a data de admissão. Motivo obrigatório.
// `confirmar_reinicio`: o ajuste apaga os períodos e zera o saldo inicial; sem a confirmação a rota responde 409 explicando.
export const feriasDataBaseSchema = z.object({
  data_base: dataISOValida.nullable(),
  motivo: z.string().trim().min(3, "Informe o motivo do ajuste").max(1000, "Motivo muito longo"),
  confirmar_reinicio: z.boolean().optional(),
});

// Saldo inicial: fim do último período aquisitivo já quitado (null = "nenhum"). `fim_confirmado`: o RH confirma o período mais próximo quando a data
// informada não bate com o fim de nenhum período.
export const feriasSaldoInicialSchema = z.object({
  quitado_ate: dataISOValida.nullable(),
  fim_confirmado: dataISOValida.optional(),
});

export const funcionarioMotEventoCreateSchema = z
  .object({
    tipo: z.enum(TIPOS_EVENTO_MOT, { message: "Tipo de evento inválido" }),
    data_evento: dataISOValida,
    tipo_beneficio: z.enum(TIPOS_BENEFICIO_MOT).optional().nullable(),
    observacoes: z.string().trim().max(2000, "Observação muito longa").optional().nullable(),
    arquivo_path: z.string().optional().nullable(),
    nome_arquivo_original: z.string().optional().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.tipo === "afastamento_inicio" && !v.tipo_beneficio) {
      ctx.addIssue({ code: "custom", path: ["tipo_beneficio"], message: "Tipo de benefício é obrigatório no início do afastamento" });
    }
    if (v.tipo !== "afastamento_inicio" && v.tipo_beneficio) {
      ctx.addIssue({ code: "custom", path: ["tipo_beneficio"], message: "Tipo de benefício só vale no início do afastamento" });
    }
    if (v.tipo !== "prorrogacao" && v.arquivo_path) {
      ctx.addIssue({ code: "custom", path: ["arquivo_path"], message: "Anexo só vale para prorrogação" });
    }
  });

// Correção = linha compensatória (nunca apaga nem edita o evento): só PAPEIS_FULL_ACCESS, com motivo.
export const funcionarioMotEventoCorrigirSchema = z.object({
  motivo: z.string().trim().min(1, "Motivo é obrigatório").max(2000, "Motivo muito longo"),
});

// Soft-delete de ASO/Contrato (corrige upload errado sem apagar de verdade — documento
// trabalhista precisa manter rastro de auditoria). Mesmo shape pros dois, reaproveitado
// pelas duas rotas de exclusão (ver api/funcionarios/asos/[asoId] e
// api/funcionarios/contratos/[contratoId]).
export const funcionarioDocumentoExcluirSchema = z.object({
  motivo: z.string().trim().min(1, "Motivo é obrigatório"),
});

// ── Avisos de ASO periódico — configuração global (Fase 3) ────────────────────
// Lista própria e separada dos avisos de rescisão (público de compliance/segurança
// ocupacional, não financeiro) — espelha rescisaoAvisoEmail/PlataformaCreateSchema.

export const funcionarioAsoAvisoEmailCreateSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório"),
  email: z.string().trim().email("E-mail inválido"),
});

export const funcionarioAsoAvisoEmailUpdateSchema = z.object({
  ativo: z.boolean(),
});

export const funcionarioAsoAvisoPlataformaCreateSchema = z.object({
  usuario_id: z.string().uuid(),
});

// ── Espelho de Ponto ─────────────────────────────────────────────────────────

export const pontoFechamentoImportarSchema = z.object({
  cliente_id: z.string().uuid("Selecione um cliente"),
});

export const pontoDiaEditarSchema = z.object({
  marcacoes: z.array(z.string()).optional(),
  campos: z.record(z.string(), z.string()).optional(),
  tipo_ocorrencia: z
    .enum(["atraso", "falta", "atestado_medico", "atestado_horas", "suspensao", "marcacao_incompleta", "outro"])
    .nullable()
    .optional(),
  justificativa_rh: z.string().trim().nullable().optional(),
});

export const pontoFuncionarioVincularSchema = z.object({
  funcionario_id: z.string().uuid().nullable(),
  ignorar: z.boolean().optional(),
});

// ── Rescisões (Fase 2) ───────────────────────────────────────────────────────

export const rescisaoCreateSchema = z.object({
  funcionario_id: z.string().uuid(),
  empresa: z.string().trim().min(1, "Empresa é obrigatória"),
  // AAAA-MM-DD: a regra de rescisão programada compara a data como string com "hoje" (rescisaoProgramada.ts).
  data_desligamento: z.string().min(1, "Data de desligamento é obrigatória").regex(/^\d{4}-\d{2}-\d{2}$/, "Data de desligamento inválida"),
  modalidade: z.enum(["pedido_demissao", "desligamento_pela_empresa", "efetivado"]),
  entrevista_desligamento: z.boolean().optional().default(false),
  funcionario_assinou: z.boolean().optional().default(false),
  valor_rescisao: coerceNumberNonNegative,
  data_pagamento_rescisao: z.string().min(1, "Data de pagamento da rescisão é obrigatória"),
  valor_guia: coerceNumberNonNegativeNullable.optional(),
  data_pagamento_guia: z.string().optional().nullable(),
  pensao: coerceNumberNullable.optional(),
  farmacia: coerceNumberNullable.optional(),
  faturado: z.boolean().optional().default(false),
  aso_documento_path: z.string().optional().nullable(),
});

// Edição (Fase 2): funcionario_id e empresa ficam de fora — são identidade do registro,
// travados desde a criação, nunca editáveis por esta rota.
export const rescisaoUpdateSchema = rescisaoCreateSchema
  .omit({ funcionario_id: true, empresa: true })
  .partial();

// Anexar/substituir o ASO demissional direto da lista (PATCH /api/rescisoes/[id]/aso-demissional): só o caminho
// devolvido por aso-upload-url (conferido contra o funcionário na rota) e a data do exame, opcional.
export const rescisaoAsoDemissionalSchema = z.object({
  path: z.string().trim().min(1, "Arquivo do ASO é obrigatório"),
  data_exame: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data do exame inválida")
    .optional()
    .nullable(),
});

// Toggle isolado do badge "Faturado" na tabela (PATCH /api/rescisoes/[id]/faturado) —
// mesmo padrão de rota dedicada já usado em cobrancaRsVencimentoSchema.
export const rescisaoFaturadoSchema = z.object({
  faturado: z.boolean(),
});

// ── Avisos de rescisão — configuração global (Fase 3.1) ───────────────────────
//
// Substituiu os destinatários por-rescisão da Fase 3 original: agora é uma lista fixa,
// configurada uma vez em /painel/rescisoes-avisos-config, valendo para todos os
// lançamentos. Schema de e-mail espelha slaDestinatarioCreateSchema/UpdateSchema de
// propósito (mesmo padrão de validação já usado pra listas de destinatário livre).

export const rescisaoAvisoEmailCreateSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório"),
  email: z.string().trim().email("E-mail inválido"),
});

export const rescisaoAvisoEmailUpdateSchema = z.object({
  ativo: z.boolean(),
});

// Liga/desliga o canal de e-mail dos avisos de rescisão inteiro (configuracoes_gerais).
export const rescisaoAvisosEmailAtivoSchema = z.object({
  ativo: z.boolean(),
});

// ── Avisos de Cobrança R&S — mesmo padrão de rescisaoAvisoEmail (lista fixa e
// configurável de destinatários, desacoplada de nivel_acesso/role).

export const cobrancaRsAvisoEmailCreateSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório"),
  email: z.string().trim().email("E-mail inválido"),
});

export const cobrancaRsAvisoEmailUpdateSchema = z.object({
  ativo: z.boolean(),
});

// ── Acesso à tela de Cobrança R&S — lista configurável de analistas/supervisores
// liberados individualmente (além de PAPEIS_FULL_ACCESS), ver lib/fullAccessAuth.ts.
export const cobrancaRsAcessoUpdateSchema = z.object({
  ativo: z.boolean(),
});

// ── Destinatários do popup "Cobrança R&S enviada" — lista separada de quem tem acesso à
// revisão (cobrancaRsAcessoUpdateSchema acima); ver cobranca_rs_destinatarios_popup_enviada.
export const cobrancaRsNotificacaoEnviadaUpdateSchema = z.object({
  ativo: z.boolean(),
});

// ── Destinatários do popup "Fatura vencida" — lista separada tanto da revisão quanto do
// popup "Cobrança enviada" acima; ver cobranca_rs_destinatarios_popup_vencida.
export const cobrancaRsNotificacaoVencidaUpdateSchema = z.object({
  ativo: z.boolean(),
});

// ── Sistema central de exceção de acesso por pessoa × aba (Fase 2a) ───────────────
// liberado: true/false grava a exceção; null volta pro estado "sem exceção" (comportamento
// de papel padrão), fazendo a rota deletar a linha em vez de gravar.
export const acessoCustomizadoUpdateSchema = z.object({
  analista_perfil_id: z.string().uuid(),
  chave_aba: z.string().min(1),
  liberado: z.boolean().nullable(),
});

// ── Cobrança R&S — revisão do rascunho (Fase 2b) ──────────────────────────────
// Mesmo payload serve pra "Salvar rascunho" (sem validação obrigatória, salva parcial)
// e como primeiro passo de "Aprovar e enviar" (o cliente sempre salva antes de aprovar,
// pra garantir que a validação do lado do servidor em POST /aprovar reflita exatamente
// o que está persistido).

export const cobrancaRsRascunhoSchema = z.object({
  cargo: z.string().optional().nullable(),
  salario: coerceNumberNullable.optional(),
  data_inicio: z.string().optional().nullable(),
  cliente_cnpj: z.string().optional().nullable(),
  cliente_endereco: z.string().optional().nullable(),
  prazo_cobranca: z.string().optional().nullable(),
  unidade_faturamento: unidadeFaturamentoSchema,
});

// ── Cobrança R&S — data de vencimento (rota dedicada, editável fora de
// pendente_revisao — ver PATCH /api/cobrancas-rs/[id]/vencimento).
export const cobrancaRsVencimentoSchema = z.object({
  data_vencimento: z.string().nullable(),
});

// ── Cobrança R&S — correção da taxa (%) depois de aprovada (rota dedicada, ver POST
// /api/cobrancas-rs/[id]/corrigir-taxa). O PATCH genérico segue congelado fora de pendente_revisao.
export const cobrancaRsCorrigirTaxaSchema = z.object({
  fee_percentual: z
    .number("Informe uma taxa maior que 0 e até 100.")
    .refine((v) => Number.isFinite(v) && v > 0 && v <= 100, "Informe uma taxa maior que 0 e até 100."),
});

// ── Cobrança R&S — cancelamento via justificativa (rota dedicada, ver POST
// /api/cobrancas-rs/[id]/cancelar). Caso de negociação com a diretoria em que a cobrança
// deixa de ser cobrada — sempre exige justificativa registrada, nunca cancelamento silencioso.
// Gerar cobrança R&S DEPOIS de a contratação ter sido registrada como "não gerar" (POST /api/candidatos-vagas/[id]/gerar-cobranca-retroativa).
// A justificativa é obrigatória: fica na auditoria junto com a decisão anterior.
export const cobrancaRsRetroativaSchema = z.object({
  justificativa: z.string().trim().min(5, "Informe a justificativa (mín. 5 caracteres)").max(1000),
}).strict();

export const cobrancaRsCancelarSchema = z.object({
  justificativa: z.string().trim().min(1, "Justificativa é obrigatória"),
});

// ── Faturamento R&S — percentual de imposto informado manualmente por mês/ano
// (upsert em faturamento_rs_impostos_mensais, ver PATCH /api/faturamento-rs/imposto).
export const faturamentoRsImpostoSchema = z.object({
  ano: z.number().int().min(2000).max(2100),
  mes: z.number().int().min(1).max(12),
  percentual: z.number().min(0).max(100),
});

// ── Faturamento R&S — ajuste manual de receita (positivo ou negativo), imutável
// (ver POST /api/faturamento-rs/ajustes). Sem edição/exclusão — corrige-se com um novo
// ajuste de sinal oposto.
export const faturamentoRsAjusteCreateSchema = z.object({
  ano: z.number().int().min(2000).max(2100),
  mes: z.number().int().min(1).max(12),
  valor: z.number().refine((v) => v !== 0, "Valor não pode ser zero"),
  descricao: z.string().trim().min(1, "Descrição é obrigatória"),
});

// ── Faturamento Hortolândia — contas a receber, planilha manual (ver
// /api/faturamento-hortolandia). cliente_id sempre obrigatório e vinculado a um cliente já
// cadastrado (decisão explícita do usuário — sem snapshot de texto livre como cobrancas_rs).
// Valor único por lançamento (sem bruto/líquido) — o líquido depende do imposto do MÊS,
// não de cada lançamento (ver faturamentoHortolandiaImpostoSchema).
// Unidade fica fora da base de propósito: entra só na criação (Faturamento Unidades, decisão
// do Olver 24/09) — a edição de um lançamento nunca troca a unidade dele.
const contaReceberHortolandiaBase = z.object({
  cliente_id: z.string().uuid("Selecione um cliente"),
  numero_nf: z.string().trim().optional().nullable(),
  valor: coerceNumber,
  data_vencimento: z.string().min(1, "Vencimento é obrigatório"),
  data_pagamento: z.string().optional().nullable(),
  data_emissao_nf: z.string().optional().nullable(),
  status: z.enum(["pendente", "pago", "cancelado"]).optional(),
  observacoes: z.string().trim().optional().nullable(),
  unidade_faturamento: unidadeFaturamentoSchema,
});

export const contaReceberHortolandiaCreateSchema = contaReceberHortolandiaBase.extend({
  unidade_id: z.string().uuid("Unidade é obrigatória"),
});

export const contaReceberHortolandiaUpdateSchema = contaReceberHortolandiaBase.partial().extend({
  // ASSUNÇÃO DE NEGÓCIO CONFIRMADA COM O OLVER: exceção por lançamento ao imposto do mês
  // (que fica em faturamento_hortolandia_impostos_mensais) — null (ou omitido) faz o
  // lançamento seguir o imposto do mês normalmente; um valor aqui trava esse lançamento
  // nessa alíquota, mesmo que o imposto do mês mude depois.
  imposto_percentual_manual: z.number().min(0).max(100).nullable().optional(),
});

// ── Faturamento Hortolândia — percentual de imposto informado manualmente por mês/ano
// (upsert em faturamento_hortolandia_impostos_mensais, ver PATCH
// /api/faturamento-hortolandia/imposto) — mesmo padrão de faturamentoRsImpostoSchema.
export const faturamentoHortolandiaImpostoSchema = z.object({
  // Imposto do mês é por unidade (UNIQUE unidade_id+ano+mes, Faturamento Unidades).
  unidade_id: z.string().uuid("Unidade é obrigatória"),
  ano: z.number().int().min(2000).max(2100),
  mes: z.number().int().min(1).max(12),
  percentual: z.number().min(0).max(100),
});

// ── Faturamento Hortolândia — contas a pagar (saída), contraparte de
// contaReceberHortolandiaCreateSchema acima. Sem cliente_id/status/vencimento — a saída já
// nasce paga (planilha manual do Olver só tem Data de Pagamento, Descrição, Valor,
// Responsável), diferente da entrada que nasce como expectativa (ver migration
// contas_pagar_hortolandia.sql).
const contaPagarHortolandiaBase = z.object({
  data_pagamento: z.string().min(1, "Data de pagamento é obrigatória"),
  descricao: z.string().trim().min(1, "Descrição é obrigatória"),
  valor: coerceNumber,
  responsavel: z.string().trim().min(1, "Responsável é obrigatório"),
  unidade_faturamento: unidadeFaturamentoSchema,
});

// Mesma regra da entrada: unidade só na criação, a edição nunca troca.
// rescisao_id (botão da tela Rescisões) também só na criação: serve ao aviso "já lançada" e nunca muda depois.
export const contaPagarHortolandiaCreateSchema = contaPagarHortolandiaBase.extend({
  unidade_id: z.string().uuid("Unidade é obrigatória"),
  rescisao_id: z.string().uuid("Rescisão inválida").optional(),
});

export const contaPagarHortolandiaUpdateSchema = contaPagarHortolandiaBase.partial();

// ── Serviços Especializados — mesmos campos do Faturamento Unidades, sem unidade_id nem unidade_faturamento (a empresa não é
// uma unidade; o que vier a mais no corpo é descartado pelo zod).
// DECISÃO DO ÖLVER: lançamento NOVO exige o serviço (servico_id). Na edição o campo é opcional (omitido = não muda), mas a rota
// recusa salvar um lançamento antigo que continue sem serviço (ver servicosEspecializadosAuth.checarServicoDoLancamento).
const servicoIdSchema = z.string().uuid("Serviço inválido");
export const servicosEspContaReceberCreateSchema = contaReceberHortolandiaBase
  .omit({ unidade_faturamento: true })
  .extend({ servico_id: z.string({ error: "Serviço é obrigatório" }).uuid("Serviço é obrigatório") });
export const servicosEspContaReceberUpdateSchema = contaReceberHortolandiaUpdateSchema
  .omit({ unidade_faturamento: true })
  .extend({ servico_id: servicoIdSchema.optional() });
export const servicosEspContaPagarCreateSchema = contaPagarHortolandiaBase
  .omit({ unidade_faturamento: true })
  .extend({ servico_id: z.string({ error: "Serviço é obrigatório" }).uuid("Serviço é obrigatório") });
export const servicosEspContaPagarUpdateSchema = servicosEspContaPagarCreateSchema.partial();
export const servicosEspImpostoSchema = faturamentoHortolandiaImpostoSchema.omit({ unidade_id: true });

// ── Serviços Especializados — tipos de serviço e serviços/orçamentos.
export const servicosEspTipoCreateSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório").max(60, "Nome muito longo"),
});
export const servicosEspTipoUpdateSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório").max(60, "Nome muito longo").optional(),
  ativo: z.boolean().optional(),
});

const servicosEspServicoBase = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório").max(120, "Nome muito longo"),
  tipo_id: z.string({ error: "Tipo é obrigatório" }).uuid("Tipo é obrigatório"),
  cliente_id: z.string({ error: "Cliente é obrigatório" }).uuid("Cliente é obrigatório"),
  valor_orcado: coerceNumber.refine((v) => v > 0, "Valor orçado deve ser maior que zero"),
  observacoes: z.string().trim().optional().nullable(),
  situacao: z.enum(["em_andamento", "concluido", "cancelado"]),
});
export const servicosEspServicoCreateSchema = servicosEspServicoBase.extend({ situacao: servicosEspServicoBase.shape.situacao.optional() });
export const servicosEspServicoUpdateSchema = servicosEspServicoBase.partial();

export const rescisaoAvisoPlataformaCreateSchema = z.object({
  usuario_id: z.string().uuid(),
});

// ── Avisos de Vagas ──────────────────────────────────────────────────────────

export const avisoVagaEmailCreateSchema = z.object({
  evento: z.enum(["vaga_criada", "solicitacao_vaga", "vaga_fechada", "vaga_cancelada", "vaga_reativada"]),
  nome: z.string().trim().min(1, "Nome é obrigatório"),
  email: z.string().trim().email("Email inválido"),
});

export const avisoVagaEmailUpdateSchema = z.object({
  ativo: z.boolean(),
});

export const avisoVagaEmailAtivoSchema = z.object({
  evento: z.enum(["vaga_criada", "solicitacao_vaga", "vaga_fechada", "vaga_cancelada", "vaga_reativada"]),
  email_ativo: z.boolean(),
});

export const avisoVagaPlataformaCreateSchema = z.object({
  evento: z.enum(["vaga_criada", "solicitacao_vaga", "vaga_fechada", "vaga_cancelada", "vaga_reativada"]),
  usuario_id: z.string().uuid(),
});

// ── Avisos unificados (Configurações > Avisos) ───────────────────────────────

const avisoConfigEvento = z.string().trim().min(1).max(80);
const avisoConfigCanal = z.enum(["email", "sino", "popup"]);

export const avisoConfigCanalSchema = z.object({
  evento: avisoConfigEvento,
  canal: avisoConfigCanal,
  ativo: z.boolean(),
});

export const avisoConfigDestinatarioCreateSchema = z.discriminatedUnion("tipo_destinatario", [
  z.object({
    evento: avisoConfigEvento,
    canal: avisoConfigCanal,
    tipo_destinatario: z.literal("usuario"),
    usuario_id: z.string().uuid(),
  }),
  z.object({
    evento: avisoConfigEvento,
    canal: avisoConfigCanal,
    tipo_destinatario: z.literal("email"),
    nome: z.string().trim().min(1, "Nome é obrigatório").max(120),
    email: z.string().trim().email("E-mail inválido").max(200),
  }),
]);

// Vagas e Portal do cliente têm "padrão do sistema"; rescisão e aso entram aqui depois.
export const avisoConfigRestaurarPadraoSchema = z.object({
  grupo: z.enum(["vagas", "portal_cliente"]),
});

export const avisoConfigDestinatarioUpdateSchema = z.object({
  ativo: z.boolean(),
});

// ── Comercial (funil de oportunidades) ───────────────────────────────────────

const dataIsoComercial = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use AAAA-MM-DD).");
// "negociacao" é legado: continua no banco, mas não é mais aceita em escrita.
const etapaComercial = z.enum(["prospeccao", "contato_feito", "reuniao_visita", "proposta_enviada", "ganho", "perdido"]);
const motivoPerdaCategoria = z.enum(["sem_necessidade", "valor_acima_orcamento", "outro_fornecedor", "sem_retorno", "resolveu_internamente", "outro"]);
const textoOpcionalComercial = z.string().trim().max(500).optional().nullable();

export const oportunidadeCreateSchema = z.object({
  empresa_visitada_id: z.string().uuid("Escolha uma empresa da Carteira."),
  contato_id: z.string().uuid().optional().nullable(),
  origem: z.enum(["ligacao", "indicacao", "outro"]).default("ligacao"),
  servico_interesse: textoOpcionalComercial,
  valor_estimado: z.coerce.number().nonnegative().max(100000000).optional().nullable(),
  etapa: z.enum(["prospeccao", "contato_feito", "reuniao_visita", "proposta_enviada"]).default("prospeccao"),
  proxima_acao: z.string().trim().min(1, "Próxima ação obrigatória.").max(300),
  proxima_acao_em: dataIsoComercial,
});

export const oportunidadeUpdateSchema = z.object({
  etapa: etapaComercial.optional(),
  proxima_acao: z.string().trim().min(1).max(300).optional(),
  proxima_acao_em: dataIsoComercial.optional(),
  valor_estimado: z.coerce.number().nonnegative().max(100000000).optional().nullable(),
  servico_interesse: textoOpcionalComercial,
  contato_nome: textoOpcionalComercial,
  contato_telefone: textoOpcionalComercial,
  contato_email: textoOpcionalComercial,
  motivo_perda: z.string().trim().max(500).optional().nullable(),
  motivo_perda_categoria: motivoPerdaCategoria.optional(),
  contato_id: z.string().uuid().optional().nullable(),
  reconectar_em: dataIsoComercial.optional(),
});

export const oportunidadeInteracaoCreateSchema = z.object({
  tipo: z.enum(["ligacao", "visita", "email", "whatsapp", "anotacao"]),
  resultado: z.enum(["sem_interesse", "retornar", "quer_proposta", "fechou", "nao_encontrou"]).optional().nullable(),
  descricao: z.string().trim().max(2000).optional().nullable(),
  proxima_acao: z.string().trim().min(1).max(300).optional(),
  proxima_acao_em: dataIsoComercial.optional(),
  contato_id: z.string().uuid().optional().nullable(),
});

export const empresaComercialCreateSchema = z.object({
  nome: z.string().trim().min(2, "Informe o nome da empresa.").max(200),
});

const textoContatoOpcional = z.string().trim().max(200).optional().nullable();
// E-mail do contato: vazio continua permitido; preenchido tem que ser nome@dominio.com. Grava em minúsculas.
const emailContatoOpcional = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), "E-mail inválido. Use o formato nome@empresa.com")
  .optional()
  .nullable();
export const contatoEmpresaCreateSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome do contato.").max(200),
  cargo: textoContatoOpcional,
  telefone: textoContatoOpcional,
  email: emailContatoOpcional,
});

// Empresa nova criada direto na tela de proposta (prospect, só para registro). O contato é opcional, mas se
// vier precisa de nome; CNPJ não entra aqui porque empresas_visitadas não tem a coluna (ele vai no conteúdo da proposta).
export const empresaPropostaCreateSchema = z.object({
  nome: z.string().trim().min(2, "Informe o nome da empresa.").max(200),
  contato_nome: textoContatoOpcional,
  contato_telefone: textoContatoOpcional,
  contato_email: emailContatoOpcional,
}).refine((d) => !(d.contato_telefone || d.contato_email) || !!d.contato_nome, {
  message: "Informe o nome do contato para salvar telefone ou e-mail.",
  path: ["contato_nome"],
});

// Escolha de um cliente cadastrado, sem empresa na Carteira, na tela de proposta: a empresa é criada na hora e ligada a ele. Só o id vem do corpo;
// nome, unidade e contato são lidos do cadastro do cliente pelo servidor.
export const empresaDeClienteSchema = z.object({
  cliente_id: z.string({ error: "Cliente inválido." }).uuid("Cliente inválido."),
});

export const empresaVincularClienteSchema = z.object({
  cliente_id: z.string().uuid("Cliente inválido."),
});

export const contatoEmpresaUpdateSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome do contato.").max(200).optional(),
  cargo: textoContatoOpcional,
  telefone: textoContatoOpcional,
  email: emailContatoOpcional,
  principal: z.boolean().optional(),
});

export const contatoRegistroCreateSchema = z.object({
  contato_id: z.string().uuid().optional().nullable(),
  tipo: z.enum(["ligacao", "visita", "email", "whatsapp", "anotacao"]),
  resultado: z.enum(["sem_interesse", "retornar", "quer_proposta", "fechou", "nao_encontrou"]).optional().nullable(),
  descricao: z.string().trim().max(2000).optional().nullable(),
  // As regras "não pode ser futuro" / ">= hoje" dependem do dia em Brasília e ficam na rota.
  ocorrido_em: dataIsoComercial.optional(),
  proximo_contato_em: dataIsoComercial.optional(),
});

export const lembreteAcaoSchema = z.object({
  acao: z.enum(["adiar", "concluir", "cancelar"]),
  nova_data: dataIsoComercial.optional(),
});

// ── Admissão: e-mail do pacote para a contabilidade ──────────────────────────
const emailComDominio = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v), "E-mail inválido. Use o formato nome@empresa.com");

export const admissaoContabilidadeEmailCreateSchema = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório").max(200),
  email: emailComDominio,
  // false = destinatário "Para"; true = "Cópia (Cc)".
  copia: z.boolean().default(false),
});

export const admissaoContabilidadeEmailUpdateSchema = z
  .object({
    ativo: z.boolean().optional(),
    nome: z.string().trim().min(1, "Nome é obrigatório").max(200).optional(),
  })
  .refine((v) => v.ativo !== undefined || v.nome !== undefined, "Informe o que alterar.");

// Campos corrigidos no modal (valem só para o e-mail; o servidor valida e normaliza de novo, e monta o corpo).
const textoCampoEmail = z.string().max(2000).optional().nullable();
export const admissaoEnviarEmailContabilidadeSchema = z.object({
  tempoContrato: z.string().trim().max(200).optional().nullable(),
  reenviar: z.boolean().optional(),
  campos: z
    .object({
      nome: textoCampoEmail,
      funcao: textoCampoEmail,
      salarioValor: z.number().nullable().optional(),
      salarioTipo: z.enum(["hora", "mensal"]).nullable().optional(),
      adicionais: textoCampoEmail,
      horario: textoCampoEmail,
      telefone: textoCampoEmail,
      dataInicio: textoCampoEmail,
      tempoContrato: textoCampoEmail,
      // Só 0, 1 ou 2 (qtdDiasTesteSchema); null = não informado. O servidor ainda ignora o valor em R&S.
      diasTeste: qtdDiasTesteSchema.nullable().optional(),
    })
    .optional(),
});

// ── Propostas (Comercial) ────────────────────────────────────────────────────
// Empresa, cliente, vendedor e unidade nunca vêm do corpo: o servidor os resolve pela empresa da Carteira e pelo contexto.

export const propostaCreateSchema = z.object({
  modelo: z.enum(["RS", "MOT", "TS"]),
  empresa_visitada_id: z.string().uuid("Escolha uma empresa da Carteira."),
  contato_id: z.string().uuid().optional().nullable(),
  aos_cuidados: z.string().trim().max(200).optional().nullable(),
  validade_dias: z.coerce.number().int().min(1, "A validade vai de 1 a 90 dias.").max(90, "A validade vai de 1 a 90 dias.").optional(),
  // Validado por modelo em propostaModelos.ts (validarConteudo).
  conteudo: z.unknown().optional(),
});

export const propostaUpdateSchema = z.object({
  // Versão que a tela carregou: se a proposta mudou desde então, a gravação é recusada (409).
  updated_at: z.string().min(1, "Recarregue a proposta antes de salvar."),
  contato_id: z.string().uuid().optional().nullable(),
  aos_cuidados: z.string().trim().max(200).optional().nullable(),
  validade_dias: z.coerce.number().int().min(1, "A validade vai de 1 a 90 dias.").max(90, "A validade vai de 1 a 90 dias.").optional(),
  conteudo: z.unknown().optional(),
});

// Modelos salvos de MOT e TS. O conteúdo nunca vem do corpo: o servidor o copia (limpo) da proposta indicada.
const nomeModeloSalvo = z.string({ error: "Informe o nome do modelo." }).trim().min(1, "Informe o nome do modelo.").max(80, "O nome do modelo vai até 80 caracteres.");
const convencaoModeloSalvo = z.string().trim().max(80, "A convenção vai até 80 caracteres.").nullable().optional();
const dataBaseModeloSalvo = z
  .string()
  .refine((s) => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().startsWith(s), "Informe a data-base no formato AAAA-MM-DD.")
  .nullable()
  .optional();

export const propostaModeloSalvoCreateSchema = z.object({
  proposta_id: z.string({ error: "Informe a proposta de origem." }).uuid("Informe a proposta de origem."),
  nome: nomeModeloSalvo,
  convencao: convencaoModeloSalvo,
  data_base: dataBaseModeloSalvo,
});

export const propostaModeloSalvoUpdateSchema = z
  .object({
    nome: nomeModeloSalvo.optional(),
    convencao: convencaoModeloSalvo,
    data_base: dataBaseModeloSalvo,
    // Substitui o conteúdo pelo de outra proposta da mesma modalidade.
    proposta_id: z.string().uuid("Informe a proposta de origem.").optional(),
    arquivar: z.literal(true).optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), "Nada para alterar.");

export const propostaSituacaoSchema = z.object({
  para: z.enum(["rascunho", "enviada", "em_negociacao", "aceita", "recusada", "vencida", "cancelada"]),
  // Obrigatório ao marcar como enviada (é o valor que vai para a oportunidade do Funil).
  valor_estimado: z.coerce.number().positive("Informe o valor estimado (maior que zero).").max(100000000).optional(),
  // Opcionais ao recusar (mesma lista de motivos do Funil); "outro" exige o texto em motivo_perda.
  motivo_perda_categoria: motivoPerdaCategoria.optional(),
  motivo_perda: z.string().trim().max(500).optional().nullable(),
  observacao: z.string().trim().max(500).optional().nullable(),
});

// ── Comissão de analistas (Fase 1) ──────────────────────────────────────────────
export const comissaoMarcarSchema = z.object({
  cobranca_id: z.string().uuid(),
  competencia_escolhida: z.enum(["atual", "anterior"]).optional(),
  motivo: z.string().trim().max(500).optional().nullable(),
});
export const comissaoDesmarcarSchema = z.object({ lancamento_id: z.string().uuid() });
export const comissaoContestarSchema = z.object({ motivo: z.string().trim().min(3, "Informe o motivo da contestação.") });
export const comissaoRetroativoDecisaoSchema = z.discriminatedUnion("decisao", [
  z.object({ decisao: z.literal("aprovar") }),
  z.object({ decisao: z.literal("recusar"), motivo: z.string().trim().min(3, "Informe o motivo da recusa.") }),
]);
export const comissaoResolverContestacaoSchema = z.object({
  acao: z.enum(["mantem", "ajuste", "remover"]),
  valor: coerceNumber.optional(),
  nota: z.string().trim().min(3, "Informe a justificativa da decisão."),
});
export const comissaoAjusteSchema = z.object({
  lancamento_origem_id: z.string().uuid(),
  tipo: z.enum(["ajuste", "estorno"]),
  valor: coerceNumber,
  motivo: z.string().trim().min(3, "Informe o motivo."),
});
export const comissaoBeneficiarioSchema = z.object({
  analista_perfil_id: z.string().uuid(),
  percentual: coerceNumber.refine((v) => v >= 0 && v <= 100, "Percentual deve estar entre 0 e 100."),
  ativo: z.boolean(),
});

// ── Comissão de analistas (Fase 2: fechamento e pagamento) ──────────────────────
export const comissaoFecharSchema = z.object({
  competencia: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês inválido."),
  unidade_id: z.string().uuid(),
  // O que a diretoria viu na prévia: se o conjunto mudou desde então, o fechamento inteiro é abortado.
  esperado_qtd: z.number().int().nonnegative().optional(),
  esperado_total: z.number().optional(),
});
export const comissaoPagarSchema = z.object({ pago_em: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data do pagamento.") });

// ── Gestão de Pessoas interativa ─────────────────────────────────────────────
// Só os FILTROS vêm do navegador. Chave desconhecida (ex.: cliente_id forjado no corpo do portal) é descartada pelo zod, nunca lida.
export const gestaoPessoasFiltrosSchema = z.object({
  sexo: z.enum(SEXOS_FILTRO as [SexoFiltro, ...SexoFiltro[]]).optional(),
  faixa: z.enum(FAIXAS_FILTRO as [FaixaEtaria, ...FaixaEtaria[]]).optional(),
  escolaridade: z.string().refine((v) => ESCOLARIDADES_FILTRO.includes(v), "Escolaridade inválida.").optional(),
  cargo: z.string().trim().min(1).max(200).optional(),
  filhos: z.enum(FILHOS_FILTRO as [EstadoFilhos, ...EstadoFilhos[]]).optional(),
  admitidoNoMes: z.literal(true).optional(),
  aniversario: z.number().int().min(0).max(11).optional(),
  ordenarPorTempoDeCasa: z.literal(true).optional(),
});
// RH: a empresa escolhida na tela (validada contra a unidade no servidor). Portal: SÓ os filtros; a empresa vem da sessão.
export const gestaoPessoasListaRHSchema = z.object({ clienteId: z.string().uuid(), filtros: gestaoPessoasFiltrosSchema.default({}) });
export const gestaoPessoasListaPortalSchema = z.object({ filtros: gestaoPessoasFiltrosSchema.default({}) });

// ── Editor de dados pessoais e filhos de funcionários sem admissão digital ────
// sexo e instrução: os mesmos valores (CHECK) de admissao_dados_pessoais. Nascimento: data real entre 1900 e hoje (dataNascimentoSchema); idade de funcionário fora de
// 14 a 90 NÃO bloqueia: a rota responde 422 com aviso e só salva com confirmado:true.
export const funcionarioPerfilSchema = z.object({
  sexo: z.enum(["M", "F"]).optional().nullable(),
  data_nascimento: dataNascimentoSchema,
  grau_instrucao: admissaoDadosPessoaisSchema.shape.grau_instrucao,
  confirmado: z.boolean().optional(),
});
const nascimentoDoFilho = dataNascimentoSchema.refine((v) => typeof v === "string", "Informe a data de nascimento do filho.");
export const funcionarioFilhoCreateSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome do filho.").max(120, "Nome do filho muito longo."),
  data_nascimento: nascimentoDoFilho,
});
export const funcionarioFilhoUpdateSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome do filho.").max(120, "Nome do filho muito longo.").optional(),
  data_nascimento: nascimentoDoFilho.optional(),
});

// ── Entrevista estruturada ──────────────────────────────────────────────────
export const entrevistaPerguntaCriarSchema = z.object({
  texto: z.string().trim().min(1, "Informe o texto da pergunta.").max(300, "Pergunta muito longa."),
  tipo_resposta: z.enum(TIPOS_RESPOSTA_ENTREVISTA),
  visivel_cliente: z.boolean().optional(),
  ativo: z.boolean().optional(),
});
export const entrevistaPerguntaEditarSchema = z
  .object({
    texto: z.string().trim().min(1, "Informe o texto da pergunta.").max(300, "Pergunta muito longa.").optional(),
    tipo_resposta: z.enum(TIPOS_RESPOSTA_ENTREVISTA).optional(),
    visivel_cliente: z.boolean().optional(),
    ativo: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nada para alterar.");
export const entrevistaReordenarSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(100) });
// Iniciar a entrevista não exige mais ciência do candidato: o corpo é vazio e qualquer "ciente_candidato" enviado é descartado (nunca é gravado).
export const entrevistaIniciarSchema = z.object({});
const campoExperiencia = (campo: keyof typeof LIMITE_CAMPO_EXPERIENCIA) =>
  z.string().max(LIMITE_CAMPO_EXPERIENCIA[campo], "Texto muito longo.").nullable().optional();
// Relatório editado à mão: o tamanho é conferido DEPOIS de normalizar as quebras de linha.
export const entrevistaRelatorioSchema = z.object({
  texto: z
    .string({ error: "Informe o texto do relatório." })
    .transform(normalizarTextoRelatorio)
    .pipe(
      z
        .string()
        .min(1, "O relatório não pode ficar vazio.")
        .max(LIMITE_TEXTO_RELATORIO, `O relatório deve ter no máximo ${LIMITE_TEXTO_RELATORIO} caracteres.`)
    ),
});
// "Gerar de novo" de um relatório editado à mão só vale com este pedido explícito.
export const entrevistaFinalizarSchema = z.object({ substituir_edicao: z.boolean().optional() });
// Salva respostas e/ou experiências (edição por id; remover é a rota DELETE explícita, nunca por omissão aqui).
export const entrevistaRespostasSchema = z
  .object({
    respostas: z
      .array(
        z.object({
          id: z.string().uuid(),
          resposta_sim_nao: z.boolean().nullable().optional(),
          resposta_texto: z.string().max(LIMITE_RESPOSTA_TEXTO_ENTREVISTA, "Resposta muito longa.").nullable().optional(),
        })
      )
      .max(100)
      .default([]),
    experiencias: z
      .array(
        z.object({
          id: z.string().uuid(),
          empresa: campoExperiencia("empresa"),
          cargo: campoExperiencia("cargo"),
          remuneracao: campoExperiencia("remuneracao"),
          atividades: campoExperiencia("atividades"),
          motivo_saida: campoExperiencia("motivo_saida"),
          // Texto como digitado ("dd/mm/aaaa", "mm/aaaa" ou "aaaa"); a rota interpreta e valida (e devolve a mensagem clara em português).
          // O limite só barra lixo muito longo: "abril de 2022" tem que chegar à rota para ganhar a mensagem certa.
          inicio: z.string().max(40, "Data inválida.").nullable().optional(),
          fim: z.string().max(40, "Data inválida.").nullable().optional(),
        })
      )
      .max(MAX_EXPERIENCIAS, `No máximo ${MAX_EXPERIENCIAS} experiências.`)
      .default([]),
  })
  .refine((v) => v.respostas.length + v.experiencias.length > 0, "Nada para salvar.");
