// Modelos SALVOS de proposta (MOT e TS): o que um modelo guarda, a limpeza do conteúdo e o aviso de data-base. Sem imports de servidor: roda no client, no server e no harness.
// Não confundir com propostaModelos.ts, que trata das MODALIDADES (R&S, MOT, TS).
import { conteudoMotSchema, mensagemErroConteudoMot, type ConteudoMot } from "@/lib/propostaMot";
import { conteudoTsSchema, mensagemErroConteudoTs, VALIDADE_PADRAO_TS_DIAS, type ConteudoTs } from "@/lib/propostaTs";
import { CHAVES_CLAUSULAS_TS } from "@/lib/propostaTexto";
import { VALIDADE_MAX_DIAS, VALIDADE_MIN_DIAS, VALIDADE_PADRAO_DIAS, modeloDisponivel } from "@/lib/propostas";

export const MODELOS_COM_MODELO_SALVO = ["MOT", "TS"] as const;
export type ModalidadeSalva = (typeof MODELOS_COM_MODELO_SALVO)[number];
export const ehModalidadeSalva = (v: unknown): v is ModalidadeSalva => v === "MOT" || v === "TS";

export const MAX_NOME_MODELO = 80;
export const MAX_CONVENCAO_MODELO = 80;
export const MSG_NOME_MODELO_REPETIDO = "Já existe um modelo ativo desta modalidade com este nome. Escolha outro nome ou atualize o modelo existente.";

export interface ModeloSalvoResumo {
  id: string;
  modelo: ModalidadeSalva;
  nome: string;
  convencao: string | null;
  data_base: string | null;
  atualizado_em: string;
}
export interface ModeloSalvoCompleto extends ModeloSalvoResumo {
  validade_dias: number;
  conteudo: Record<string, unknown>;
  aviso: string | null;
}

// Quem usa um modelo é quem pode criar proposta daquela modalidade. A diretoria também lê para administrar, mesmo sem direito de criar.
export function podeUsarModeloSalvo(ctx: { gestor: boolean; podeEscrever: boolean }, modelo: ModalidadeSalva): boolean {
  return ctx.gestor || (ctx.podeEscrever && modeloDisponivel(modelo));
}

// ── Limpeza: LISTA PERMITIDA ────────────────────────────────────────────────────────────────────────────────────────────────────
// Só o que está escrito aqui entra no modelo. Campo novo de proposta fica de FORA até alguém decidir incluí-lo.
// A Supervisão Técnica ENTRA (pedido do Ölver). De fora de propósito: cliente, A/C, CNPJ, endereço, cargo de quem assina (é do vendedor), preço manual e justificativa,
// ganho, justificativa de ganho mínimo e qualquer valor calculado.
const CAMPOS_RAIZ_TS = ["texto_introdutorio", "supervisao_tecnica", "clausula_cobertura", "clausulas_adicionais"] as const;
const CAMPOS_RAIZ_MOT = ["texto_introdutorio", "supervisao_tecnica", "clausulas_adicionais"] as const;
const CAMPOS_CONDICOES = ["vencimentos_dias", "antecedencia_dias"] as const;
const CAMPOS_SERVICO_TS = ["modo", "nome", "descricao", "equipamentos", "observacao"] as const;
const CAMPOS_POSTO_TS = [
  "funcao", "escala", "escala_texto", "horas_semanais", "horas_mensais", "efetivos", "salario_centavos",
  "uniforme_epi_centavos", "uniforme_epi_quem_paga", "insumos_centavos", "insumos_quem_paga", "operacao_centavos",
] as const;
const CAMPOS_ADICIONAL_TS = ["tipo", "rotulo", "modo", "valor_centavos", "percentual_bp"] as const;
const CAMPOS_BENEFICIO_TS = ["tipo", "rotulo", "quem_paga", "valor_dia_centavos", "dias_no_mes"] as const;
const CAMPOS_FUNCAO_MOT = ["area", "descricao", "salario_centavos", "jornada", "horario"] as const;

type Cru = Record<string, unknown>;
function somente(origem: object, campos: readonly string[]): Cru {
  const o = origem as Cru;
  return Object.fromEntries(campos.flatMap((k) => (o[k] === undefined || o[k] === null ? [] : [[k, o[k]]])));
}

function limparTs(c: ConteudoTs): Cru {
  return {
    ...somente(c, CAMPOS_RAIZ_TS),
    clausulas_padrao: somente(c.clausulas_padrao ?? {}, CHAVES_CLAUSULAS_TS),
    condicoes: somente(c.condicoes, CAMPOS_CONDICOES),
    servicos: c.servicos.flatMap((s) => (s.modo !== "postos" ? [] : [{
      ...somente(s, CAMPOS_SERVICO_TS),
      postos: s.postos.map((p) => ({
        ...somente(p, CAMPOS_POSTO_TS),
        adicionais: p.adicionais.map((a) => somente(a, CAMPOS_ADICIONAL_TS)),
        // Refeição por dia: o mensal é calculado pelo servidor e por isso NÃO é guardado.
        beneficios: p.beneficios.map((b) => somente(b, "valor_dia_centavos" in b && b.valor_dia_centavos != null ? CAMPOS_BENEFICIO_TS : [...CAMPOS_BENEFICIO_TS, "valor_centavos"])),
      })),
    }])),
  };
}

function limparMot(c: ConteudoMot): Cru {
  return {
    ...somente(c, CAMPOS_RAIZ_MOT),
    condicoes: somente(c.condicoes, CAMPOS_CONDICOES),
    funcoes: c.funcoes.map((f) => somente(f, CAMPOS_FUNCAO_MOT)),
  };
}

export function validadeDoModelo(modelo: ModalidadeSalva, valor: unknown): number {
  if (typeof valor === "number" && Number.isInteger(valor) && valor >= VALIDADE_MIN_DIAS && valor <= VALIDADE_MAX_DIAS) return valor;
  return modelo === "TS" ? VALIDADE_PADRAO_TS_DIAS : VALIDADE_PADRAO_DIAS;
}

// Valida com o MESMO schema do rascunho e só então recorta. Serve para gravar (a partir de uma proposta) e para ler (o que sai do banco passa de novo pelo filtro).
export function limparConteudoModelo(modelo: ModalidadeSalva, bruto: unknown): { ok: true; conteudo: Cru } | { ok: false; error: string } {
  if (modelo === "MOT") {
    const m = conteudoMotSchema.safeParse(bruto ?? {});
    return m.success ? { ok: true, conteudo: limparMot(m.data) } : { ok: false, error: mensagemErroConteudoMot(m.error.issues) };
  }
  const t = conteudoTsSchema.safeParse(bruto ?? {});
  if (!t.success) return { ok: false, error: mensagemErroConteudoTs(t.error.issues) };
  // Serviço fechado é um CUSTO digitado: um modelo não guarda custo. Recusa em vez de deixar o serviço sumir sem aviso.
  const fechado = t.data.servicos.find((s) => s.modo === "fechado");
  if (fechado) return { ok: false, error: `O serviço "${fechado.nome}" tem custo fechado, que não entra em modelo. Salve o modelo a partir de uma proposta só com serviços de postos.` };
  return { ok: true, conteudo: limparTs(t.data) };
}

// ── Aviso de data-base ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const dataBr = (iso: string) => iso.split("-").reverse().join("/");

export function umAnoAntes(hoje: string): string {
  const [a, m, d] = hoje.split("-");
  return `${Number(a) - 1}-${m}-${m === "02" && d === "29" ? "28" : d}`;
}

export function avisoDataBase(dataBase: string | null, hoje: string): string | null {
  if (!dataBase) return "Modelo sem data-base: confira salários e adicionais.";
  const limite = umAnoAntes(hoje);
  return dataBase < limite ? `Modelo com data-base anterior a ${dataBr(limite)}: confira salários e adicionais.` : null;
}
