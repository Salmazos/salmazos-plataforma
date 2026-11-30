"use client";

import React, { useEffect, useState } from "react";
import { MAX_CLAUSULAS_ADICIONAIS, MAX_CLAUSULA_ADICIONAL } from "@/lib/propostaClausulas";
import {
  ESCALAS_TS, MAX_CLAUSULA_PADRAO_TS, MAX_CNPJ_TS, MAX_ENDERECO_TS, MAX_EQUIPAMENTOS_TS, MAX_ESCALA_TEXTO_TS, MAX_OBSERVACAO_TS, MAX_SERVICOS_TS, MAX_SUPERVISAO_TS,
  MAX_TEXTO_INTRODUTORIO_TS, MAX_ROTULO_TS, TEXTO_INTRODUTORIO_PADRAO_TS, TIPOS_ADICIONAL_TS, TIPOS_BENEFICIO_TS, VALIDADE_PADRAO_TS_DIAS, type ConteudoTs,
} from "@/lib/propostaTs";
import type { PreviaTs } from "@/lib/propostaServico";
import { CHAVES_CLAUSULAS_TS, CLAUSULAS_PADRAO_TS, ROTULO_CLAUSULA_TS, caracteresOmitidos, type ChaveClausulaTs } from "@/lib/propostaTexto";
import { VALIDADE_MAX_DIAS, VALIDADE_MIN_DIAS } from "@/lib/propostas";
import { moverClausula } from "@/components/propostas/CamposProposta";
import { percentualParaBp } from "@/components/propostas/PercentuaisMotAdmin";
import { PlanilhaTsView } from "@/components/propostas/PlanilhaTsView";
import CampoMoeda from "@/components/ui/CampoMoeda";
import { Aviso, btnSecundario, inputStyle, labelStyle, lerResposta } from "@/components/propostas/propostasUi";

// Formulário da proposta de Terceirização. Cada POSTO da tela vira um serviço do tipo "postos" com um posto só (o schema aceita vários postos por serviço; esta tela não
// os cria). Dinheiro fica em REAIS na tela e vai em CENTAVOS no envio; a tela não calcula nada: o valor vem da prévia do servidor.
export const URL_CONFIGURAR_PERCENTUAIS_TS = "/painel/comercial/propostas?aba=percentuais-ts";
export const AVISO_GANHO_ZERO = "Ganho zero: o preço será igual ao custo";
export const MSG_JUSTIFICATIVA_GANHO = "Informe a justificativa para liberar o ganho abaixo do mínimo.";

export interface AdicionalForm { tipo: string; rotulo: string; modo: "valor" | "percentual"; valor: number; percentual: string }
export type QuemPagaForm = "salmazos" | "cliente";
export interface BeneficioForm { tipo: string; rotulo: string; valor: number; quem_paga: QuemPagaForm }
export interface PostoForm {
  kind: "posto";
  nome: string; // serviço/função
  escopo: string; // opcional
  escala: string;
  escala_texto: string;
  horas_semanais: string; // informativa: sai na descrição do serviço no PDF
  equipamentos: string; // lista livre do serviço, sai no PDF
  observacao: string; // observação do serviço, sai no PDF
  horas_mensais: string;
  efetivos: string;
  salario: number;
  adicionais: AdicionalForm[];
  beneficios: BeneficioForm[];
  uniforme: number; // por efetivo
  uniforme_quem_paga: QuemPagaForm;
  insumos: number; // por efetivo
  insumos_quem_paga: QuemPagaForm;
  operacao: number; // por efetivo
  // Só da diretoria na tela. O preço manual viaja escondido para quem não é gestor, para a edição não apagar o que a diretoria definiu.
  preco_manual: number;
  justificativa_preco_manual: string;
}
// Serviço que esta tela não sabe editar (serviço fechado ou com vários postos): fica guardado como veio e volta igual ao salvar.
export interface BlocoForm { kind: "bloco"; servico: Record<string, unknown> }
export type ItemForm = PostoForm | BlocoForm;
export interface CamposTsForm {
  aos_cuidados: string;
  validade_dias: string;
  itens: ItemForm[];
  vencimentos_dias: string;
  antecedencia_dias: string;
  texto_introdutorio: string;
  cargo_supervisao: string;
  clausulas_adicionais: string[];
  ganho: string | null; // só gestor/diretoria; null = o ganho padrão vigente (é o que o campo mostra preenchido)
  justificativa_ganho: string; // só gestor, e só pedida quando o ganho fica abaixo do mínimo
  cliente_cnpj: string;
  cliente_endereco: string;
  supervisao_tecnica: string;
  clausula_cobertura: boolean;
  clausulas_padrao: Record<ChaveClausulaTs, string>;
}

export const postoTsNovo = (): PostoForm => ({
  kind: "posto", nome: "", escopo: "", escala: "44h", escala_texto: "", horas_semanais: "44", equipamentos: "", observacao: "", horas_mensais: "220", efetivos: "1", salario: 0, adicionais: [], beneficios: [],
  uniforme: 0, uniforme_quem_paga: "salmazos", insumos: 0, insumos_quem_paga: "salmazos", operacao: 0, preco_manual: 0, justificativa_preco_manual: "",
});

export function camposTsPadrao(): CamposTsForm {
  return {
    cliente_cnpj: "", cliente_endereco: "", supervisao_tecnica: "", clausula_cobertura: true, clausulas_padrao: { ...CLAUSULAS_PADRAO_TS },
    aos_cuidados: "", validade_dias: String(VALIDADE_PADRAO_TS_DIAS), itens: [postoTsNovo()], vencimentos_dias: "15, 30", antecedencia_dias: "5",
    texto_introdutorio: TEXTO_INTRODUTORIO_PADRAO_TS, cargo_supervisao: "", clausulas_adicionais: [], ganho: null, justificativa_ganho: "",
  };
}

const centavos = (reais: number): number => Math.round((reais || 0) * 100);
const reais = (c: unknown): number => (typeof c === "number" ? c / 100 : 0);
const quem = (v: unknown): QuemPagaForm => (v === "cliente" ? "cliente" : "salmazos");
const numeroTexto = (v: string) => v.trim().replace(",", ".");
const bpTexto = (bp: unknown): string => (typeof bp === "number" ? String(bp / 100).replace(".", ",") : "");
export const validadeTsDoForm = (f: CamposTsForm) => numeroTexto(f.validade_dias);
function inteiroOuNull(t: string): number | null {
  const x = numeroTexto(t);
  return x === "" || Number.isNaN(Number(x)) ? null : Number(x);
}
function diasDoTexto(t: string): (number | null)[] {
  return t.split(/[^0-9a-zA-Z]+/).filter((x) => x !== "" && !/^e$/i.test(x)).map((x) => (/^[0-9]+$/.test(x) ? Number(x) : null));
}

type Cru = Record<string, any>;
// Conteúdo gravado → formulário. Serviço de um posto vira posto da tela; o resto vira bloco preservado.
export function camposTsDeProposta(p: { aos_cuidados: string | null; validade_dias: number; conteudo: Partial<ConteudoTs> | null }): CamposTsForm {
  const c = (p.conteudo ?? {}) as Cru;
  const itens: ItemForm[] = ((c.servicos ?? []) as Cru[]).map((s): ItemForm => {
    if (s.modo !== "postos" || !Array.isArray(s.postos) || s.postos.length !== 1) return { kind: "bloco", servico: s };
    const po = s.postos[0] as Cru;
    const mensais = typeof po.horas_mensais === "number" ? po.horas_mensais : 220;
    return {
      kind: "posto",
      nome: s.nome ?? po.funcao ?? "", escopo: s.descricao ?? "", escala: po.escala ?? "44h", escala_texto: po.escala_texto ?? "",
      // Sem o dado gravado o campo fica vazio: as horas semanais saem no PDF e não são deduzidas das mensais.
      horas_semanais: typeof po.horas_semanais === "number" ? String(po.horas_semanais) : "", equipamentos: s.equipamentos ?? "", observacao: s.observacao ?? "", horas_mensais: String(mensais), efetivos: String(po.efetivos ?? 1), salario: reais(po.salario_centavos),
      adicionais: ((po.adicionais ?? []) as Cru[]).map((a) => ({ tipo: a.tipo, rotulo: typeof a.rotulo === "string" ? a.rotulo : "", modo: a.modo === "percentual" ? "percentual" : "valor", valor: reais(a.valor_centavos), percentual: bpTexto(a.percentual_bp) })),
      beneficios: ((po.beneficios ?? []) as Cru[]).map((b) => ({ tipo: b.tipo, rotulo: typeof b.rotulo === "string" ? b.rotulo : "", valor: reais(b.valor_centavos), quem_paga: quem(b.quem_paga) })),
      uniforme: reais(po.uniforme_epi_centavos), uniforme_quem_paga: quem(po.uniforme_epi_quem_paga),
      insumos: reais(po.insumos_centavos), insumos_quem_paga: quem(po.insumos_quem_paga), operacao: reais(po.operacao_centavos),
      preco_manual: reais(s.preco_manual_centavos), justificativa_preco_manual: s.justificativa_preco_manual ?? "",
    };
  });
  return {
    aos_cuidados: p.aos_cuidados ?? "",
    validade_dias: String(p.validade_dias),
    itens: itens.length > 0 ? itens : [postoTsNovo()],
    vencimentos_dias: (c.condicoes?.vencimentos_dias ?? [15, 30]).join(", "),
    antecedencia_dias: String(c.condicoes?.antecedencia_dias ?? 5),
    texto_introdutorio: c.texto_introdutorio ?? TEXTO_INTRODUTORIO_PADRAO_TS,
    cargo_supervisao: c.cargo_supervisao ?? "",
    clausulas_adicionais: c.clausulas_adicionais ?? [],
    ganho: typeof c.ganho_bp === "number" ? bpTexto(c.ganho_bp) : null,
    justificativa_ganho: c.justificativa_ganho_minimo ?? "",
    cliente_cnpj: c.cliente_cnpj ?? "",
    cliente_endereco: c.cliente_endereco ?? "",
    supervisao_tecnica: c.supervisao_tecnica ?? "",
    clausula_cobertura: c.clausula_cobertura !== false,
    clausulas_padrao: Object.fromEntries(CHAVES_CLAUSULAS_TS.map((k) => [k, (c.clausulas_padrao?.[k] as string) || CLAUSULAS_PADRAO_TS[k]])) as Record<ChaveClausulaTs, string>,
  };
}

// Posto com o mínimo para o servidor calcular (a prévia só leva os postos completos: um posto pela metade não derruba o cálculo dos outros).
// Linha "Outro" já preenchida (valor/percentual) mas sem descrição: o posto ainda não está completo para a prévia.
const rotuloOutroPendente = (x: { tipo: string; rotulo: string; valor?: number; percentual?: string; quem_paga?: QuemPagaForm }): boolean =>
  x.tipo === "outro" && x.rotulo.trim() === "" && ((x.valor ?? 0) > 0 || (x.percentual ?? "").trim() !== "" || x.quem_paga === "cliente");

export function postoTsPronto(p: PostoForm): boolean {
  const efetivos = inteiroOuNull(p.efetivos), mensais = inteiroOuNull(p.horas_mensais);
  return p.nome.trim() !== "" && p.salario > 0 && efetivos !== null && efetivos >= 1 && mensais !== null && mensais >= 1 && (p.escala !== "outra" || p.escala_texto.trim() !== "") && !p.adicionais.some(rotuloOutroPendente) && !p.beneficios.some(rotuloOutroPendente);
}

// O rótulo só viaja no tipo "outro"; vazio segue vazio para o servidor recusar com a mensagem certa.
const rotuloOutro = (x: { tipo: string; rotulo: string }): { rotulo?: string } => (x.tipo === "outro" ? { rotulo: x.rotulo.trim() } : {});

function servicoDoPosto(p: PostoForm, gestor: boolean) {
  // Linha sem valor é linha que o vendedor não preencheu: sai da lista em vez de virar erro.
  const adicionais = p.adicionais.flatMap((a): Record<string, unknown>[] => {
    if (a.modo === "valor") return a.valor > 0 ? [{ tipo: a.tipo, ...rotuloOutro(a), modo: "valor" as const, valor_centavos: centavos(a.valor) }] : [];
    return a.percentual.trim() === "" ? [] : [{ tipo: a.tipo, ...rotuloOutro(a), modo: "percentual" as const, percentual_bp: percentualParaBp(a.percentual) }];
  });
  // Do cliente entra mesmo sem valor: a proposta registra o que o cliente fornece.
  const beneficios = p.beneficios.filter((b) => b.valor > 0 || b.quem_paga === "cliente").map((b) => ({ tipo: b.tipo, ...rotuloOutro(b), quem_paga: b.quem_paga, valor_centavos: centavos(b.valor) }));
  return {
    modo: "postos" as const,
    nome: p.nome.trim(),
    descricao: p.escopo.trim() || null,
    preco_manual_centavos: p.preco_manual > 0 ? centavos(p.preco_manual) : null,
    equipamentos: p.equipamentos.trim() || null,
    observacao: p.observacao.trim() || null,
    ...(gestor ? { justificativa_preco_manual: p.justificativa_preco_manual.trim() || null } : {}),
    postos: [{
      funcao: p.nome.trim(), escala: p.escala, escala_texto: p.escala_texto.trim() || null, horas_semanais: inteiroOuNull(p.horas_semanais),
      horas_mensais: inteiroOuNull(p.horas_mensais), efetivos: inteiroOuNull(p.efetivos), salario_centavos: centavos(p.salario),
      adicionais, beneficios, uniforme_epi_centavos: centavos(p.uniforme), uniforme_epi_quem_paga: p.uniforme_quem_paga,
      insumos_centavos: centavos(p.insumos), insumos_quem_paga: p.insumos_quem_paga, operacao_centavos: centavos(p.operacao),
    }],
  };
}

// gestor: só ele manda o ganho da proposta e as justificativas. Quem não é gestor NÃO manda esses campos: o servidor devolve o que já estava gravado.
export function conteudoTsDoForm(f: CamposTsForm, opcoes: { gestor: boolean; itens?: ItemForm[] }) {
  const antecedencia = numeroTexto(f.antecedencia_dias);
  const base = {
    texto_introdutorio: f.texto_introdutorio.trim(),
    cargo_supervisao: f.cargo_supervisao.trim() || null,
    servicos: (opcoes.itens ?? f.itens).map((it) => (it.kind === "bloco" ? it.servico : servicoDoPosto(it, opcoes.gestor))),
    condicoes: { vencimentos_dias: diasDoTexto(f.vencimentos_dias), antecedencia_dias: antecedencia === "" ? null : Number(antecedencia) },
    clausulas_adicionais: f.clausulas_adicionais.map((c) => c.trim()).filter(Boolean),
    cliente_cnpj: f.cliente_cnpj.trim() || null,
    cliente_endereco: f.cliente_endereco.trim() || null,
    supervisao_tecnica: f.supervisao_tecnica.trim() || null,
    clausula_cobertura: f.clausula_cobertura,
    // Só o que foi mudado: cláusula igual ao padrão (ou apagada) acompanha o texto padrão.
    clausulas_padrao: Object.fromEntries(CHAVES_CLAUSULAS_TS.flatMap((k) => {
      const texto = f.clausulas_padrao[k].trim();
      return texto !== "" && texto !== CLAUSULAS_PADRAO_TS[k] ? [[k, texto]] : [];
    })),
  };
  if (!opcoes.gestor) return base;
  // Texto que não vira percentual segue como está, para o servidor recusar (em vez de cair no padrão sem ninguém perceber).
  const digitado = (f.ganho ?? "").trim();
  return { ...base, ganho_bp: digitado === "" ? null : percentualParaBp(digitado) ?? digitado, justificativa_ganho_minimo: f.justificativa_ganho.trim() || null };
}

// ── Prévia (servidor) ────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface EstadoPreviaTs {
  previa: PreviaTs | null;
  erro: string | null;
  status: number | null;
  carregando: boolean;
  // Índice (no formulário) do item de cada serviço devolvido pela prévia: ela só leva os postos completos.
  mapa: number[];
}
const PREVIA_VAZIA: EstadoPreviaTs = { previa: null, erro: null, status: null, carregando: false, mapa: [] };

// Motivo que impede salvar com o que a prévia mostrou (null = pode salvar): o cálculo falhou, ou o gestor ainda não justificou o ganho abaixo do mínimo.
export function bloqueioTs(f: CamposTsForm, e: EstadoPreviaTs, gestor: boolean): string | null {
  if (e.erro) return e.erro;
  if (gestor && e.previa?.ganho?.exige_justificativa && f.justificativa_ganho.trim() === "") return MSG_JUSTIFICATIVA_GANHO;
  return null;
}

// Pede ao servidor o cálculo do que está preenchido (uma chamada por pausa na digitação) e DESCARTA a resposta que chega atrasada: só vale a da última digitação.
export function usePreviaTs(f: CamposTsForm, gestor: boolean, propostaId?: string): EstadoPreviaTs {
  const completos = f.itens.map((it, i) => (it.kind === "bloco" || postoTsPronto(it) ? i : -1)).filter((i) => i >= 0);
  const chave = completos.length === 0 ? "" : JSON.stringify({ mapa: completos, conteudo: conteudoTsDoForm(f, { gestor, itens: completos.map((i) => f.itens[i]) }) });
  const [estado, setEstado] = useState<EstadoPreviaTs>(PREVIA_VAZIA);
  useEffect(() => {
    if (chave === "") { setEstado(PREVIA_VAZIA); return; }
    const { mapa, conteudo } = JSON.parse(chave) as { mapa: number[]; conteudo: unknown };
    let cancelado = false;
    setEstado((e) => ({ ...e, carregando: true }));
    const t = setTimeout(async () => {
      try {
        const r = await lerResposta<{ data: PreviaTs }>(await fetch("/api/comercial/propostas/ts/previa", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conteudo, ...(propostaId ? { proposta_id: propostaId, posicoes: mapa } : {}) }),
        }));
        if (cancelado) return;
        if (r.ok) setEstado({ previa: r.json.data, erro: null, status: null, carregando: false, mapa });
        else setEstado({ previa: null, erro: friendly(r.status, r.json.error), status: r.status, carregando: false, mapa });
      } catch {
        if (cancelado) return;
        setEstado({ previa: null, erro: "Não foi possível calcular os valores.", status: null, carregando: false, mapa });
      }
    }, 400);
    return () => { cancelado = true; clearTimeout(t); };
  }, [chave, propostaId]);
  return estado;
}

// 403 vira mensagem amigável (a da rota, quando existe); sem mensagem, uma genérica.
function friendly(status: number, erro: string | undefined): string {
  if (erro) return erro;
  if (status === 403) return "Você não tem permissão para fazer esta alteração.";
  return "Não foi possível calcular os valores.";
}

interface Props {
  valor: CamposTsForm;
  onChange: (v: CamposTsForm) => void;
  gestor: boolean;
  contatos?: { id: string; nome: string; cargo: string | null }[];
  contatoId?: string;
  onContato?: (id: string) => void;
  desabilitado?: boolean;
  onPrevia?: (e: EstadoPreviaTs) => void;
  propostaId?: string; // edição: a prévia usa o ganho e o preço manual já gravados
}

const btnMini: React.CSSProperties = { padding: "6px 10px", background: "#fff", border: "1px solid #D1D5DB", borderRadius: 6, cursor: "pointer", fontSize: 13 };
const linkBotao: React.CSSProperties = { background: "none", border: "none", color: "#B45309", fontWeight: 700, cursor: "pointer", padding: 0, fontSize: 12 };
const ajuda: React.CSSProperties = { fontSize: 12, color: "#6B7280", marginTop: 4 };
const moedaStyle: React.CSSProperties = { ...inputStyle, width: "100%", boxSizing: "border-box" };

export default function CamposPropostaTs({ valor, onChange, gestor, contatos = [], contatoId = "", onContato, desabilitado, onPrevia, propostaId }: Props) {
  const estado = usePreviaTs(valor, gestor, propostaId);
  useEffect(() => { onPrevia?.(estado); }, [estado, onPrevia]);
  const [removendo, setRemovendo] = useState<number | null>(null);
  // Ganho padrão vigente, só para o gestor (a rota é fechada aos demais): é o que o campo mostra enquanto ninguém digita outro.
  const [ganhoPadrao, setGanhoPadrao] = useState<number | null>(null);
  useEffect(() => {
    if (!gestor) return;
    let ativo = true;
    (async () => {
      try {
        const r = await lerResposta<{ vigentes?: { ganho_padrao_bp?: number } | null }>(await fetch("/api/comercial/propostas/ts/parametros"));
        const bp = r.ok ? r.json.vigentes?.ganho_padrao_bp : undefined;
        if (ativo && typeof bp === "number" && bp > 0) setGanhoPadrao(bp);
      } catch {
        // Sem o padrão o campo fica vazio; o servidor continua aplicando o padrão vigente.
      }
    })();
    return () => { ativo = false; };
  }, [gestor]);

  const set = (k: "cliente_cnpj" | "cliente_endereco" | "supervisao_tecnica" | "aos_cuidados" | "validade_dias" | "vencimentos_dias" | "antecedencia_dias" | "texto_introdutorio" | "cargo_supervisao" | "justificativa_ganho") => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...valor, [k]: e.target.value });
  const setItem = (i: number, parte: Partial<PostoForm>) => onChange({ ...valor, itens: valor.itens.map((it, k) => (k === i && it.kind === "posto" ? { ...it, ...parte } : it)) });
  const noLimite = valor.itens.length >= MAX_SERVICOS_TS;
  const abaixoDoMinimo = estado.previa?.ganho?.abaixo ?? [];
  const exigeJustificativa = gestor && estado.previa?.ganho?.exige_justificativa === true;
  const semPercentuais = estado.status === 422 && /percentua/i.test(estado.erro ?? "");
  const ganhoMostrado = valor.ganho ?? bpTexto(ganhoPadrao ?? estado.previa?.planilha.ganho_padrao_bp);
  const seletorQuemPaga = (atual: QuemPagaForm, rotulo: string, campo: string, mudar: (q: QuemPagaForm) => void) => (
    <select style={inputStyle} value={atual} disabled={desabilitado} aria-label={rotulo} data-quem-paga={campo} onChange={(e) => mudar(e.target.value === "cliente" ? "cliente" : "salmazos")}>
      <option value="salmazos">Quem paga: Salmazos</option>
      <option value="cliente">Quem paga: Cliente</option>
    </select>
  );

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
        <div>
          <label style={labelStyle}>A/C (aos cuidados de)</label>
          {contatos.length > 0 && onContato && (
            <select style={{ ...inputStyle, marginBottom: 6 }} value={contatoId} disabled={desabilitado}
              onChange={(e) => {
                const c = contatos.find((x) => x.id === e.target.value);
                onContato(e.target.value);
                if (c) onChange({ ...valor, aos_cuidados: c.nome });
              }}>
              <option value="">Digitar outro nome…</option>
              {contatos.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.cargo ? ` — ${c.cargo}` : ""}</option>)}
            </select>
          )}
          <input style={inputStyle} value={valor.aos_cuidados} onChange={set("aos_cuidados")} placeholder="Nome de quem vai receber a proposta" maxLength={200} disabled={desabilitado} />
        </div>
        <div>
          <label style={labelStyle}>Validade da proposta</label>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input style={inputStyle} inputMode="numeric" value={valor.validade_dias} onChange={set("validade_dias")} disabled={desabilitado} />
            <span style={{ fontSize: 13, color: "#6B7280", whiteSpace: "nowrap" }}>dias ({VALIDADE_MIN_DIAS} a {VALIDADE_MAX_DIAS})</span>
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
        <div><label style={labelStyle}>CNPJ do cliente (opcional)</label><input style={inputStyle} value={valor.cliente_cnpj} maxLength={MAX_CNPJ_TS} onChange={set("cliente_cnpj")} disabled={desabilitado} data-campo="cliente_cnpj" /></div>
        <div><label style={labelStyle}>Endereço do cliente (opcional)</label><input style={inputStyle} value={valor.cliente_endereco} maxLength={MAX_ENDERECO_TS} onChange={set("cliente_endereco")} disabled={desabilitado} data-campo="cliente_endereco" /></div>
        <div>
          <label style={labelStyle}>Supervisão técnica (opcional)</label>
          <input style={inputStyle} value={valor.supervisao_tecnica} maxLength={MAX_SUPERVISAO_TS} onChange={set("supervisao_tecnica")} disabled={desabilitado} data-campo="supervisao_tecnica" />
          <div style={ajuda}>Vazio = a linha não sai no PDF.</div>
        </div>
      </div>

      <div>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#111827", marginBottom: 4 }}>Postos</div>
        <div style={{ fontSize: 12, color: "#6B7280", marginBottom: 8 }}>
          Uma proposta pode ter de 1 a {MAX_SERVICOS_TS} postos. O valor de cada posto aparece logo abaixo, calculado pelo sistema.
        </div>
        {valor.itens.map((it, i) => it.kind === "bloco" ? (
          <div key={i} data-posto-form={i} data-bloco style={{ border: "1px dashed #D1D5DB", borderRadius: 10, padding: 12, marginBottom: 10, background: "#F9FAFB", fontSize: 13, color: "#374151" }}>
            <strong>{String(it.servico.nome ?? `Item ${i + 1}`)}</strong> — {it.servico.modo === "fechado" ? "serviço fechado" : "serviço com mais de um posto"}: esta tela não edita este item; ele é mantido como está ao salvar.
          </div>
        ) : (
          <div key={i} data-posto-form={i} style={{ border: "1px solid #E5E7EB", borderRadius: 10, padding: 12, marginBottom: 10, background: "#FAFAFA" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
              <strong style={{ fontSize: 14 }}>Posto {i + 1}</strong>
              {!desabilitado && (
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <button type="button" aria-label={`Duplicar posto ${i + 1}`} style={btnMini} disabled={noLimite}
                    onClick={() => onChange({ ...valor, itens: [...valor.itens.slice(0, i + 1), structuredClone(it), ...valor.itens.slice(i + 1)] })}>Duplicar</button>
                  {removendo === i ? (
                    <>
                      <span style={{ fontSize: 13, color: "#B91C1C" }}>Remover o posto {i + 1}?</span>
                      <button type="button" aria-label={`Confirmar remoção do posto ${i + 1}`} style={{ ...btnMini, color: "#B91C1C" }}
                        onClick={() => { onChange({ ...valor, itens: valor.itens.filter((_, k) => k !== i) }); setRemovendo(null); }}>Sim, remover</button>
                      <button type="button" aria-label="Manter o posto" style={btnMini} onClick={() => setRemovendo(null)}>Manter</button>
                    </>
                  ) : (
                    <button type="button" aria-label={`Remover posto ${i + 1}`} title={valor.itens.length <= 1 ? "A proposta precisa de pelo menos um posto" : "Remover posto"} disabled={valor.itens.length <= 1}
                      style={{ ...btnMini, color: "#B91C1C" }} onClick={() => setRemovendo(i)}>✕ Remover</button>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
              <div><label style={labelStyle}>Serviço / função *</label><input style={inputStyle} value={it.nome} maxLength={100} disabled={desabilitado} placeholder="Ex.: Auxiliar de Limpeza" onChange={(e) => setItem(i, { nome: e.target.value })} /></div>
              <div><label style={labelStyle}>Escopo (opcional)</label><input style={inputStyle} value={it.escopo} maxLength={300} disabled={desabilitado} placeholder="Ex.: limpeza geral da unidade" onChange={(e) => setItem(i, { escopo: e.target.value })} /></div>
              <div>
                <label style={labelStyle}>Efetivos *</label>
                <input style={inputStyle} inputMode="numeric" value={it.efetivos} disabled={desabilitado} data-campo="efetivos" onChange={(e) => setItem(i, { efetivos: e.target.value })} />
                <div style={ajuda}>Quantas pessoas neste posto.</div>
              </div>
              <div>
                <label style={labelStyle}>Escala *</label>
                <select style={inputStyle} value={it.escala} disabled={desabilitado} onChange={(e) => setItem(i, { escala: e.target.value, ...(e.target.value !== "44h" && it.horas_semanais === "44" ? { horas_semanais: "" } : {}) })}>
                  {ESCALAS_TS.map((e) => <option key={e.codigo} value={e.codigo}>{e.rotulo}</option>)}
                </select>
              </div>
              <div>
                <label style={labelStyle}>{it.escala === "outra" ? "Descrição da escala *" : "Detalhe da escala (opcional)"}</label>
                <input style={inputStyle} value={it.escala_texto} maxLength={MAX_ESCALA_TEXTO_TS} disabled={desabilitado} data-campo="escala_texto" placeholder="Ex.: 12x36, segunda a domingo" onChange={(e) => setItem(i, { escala_texto: e.target.value })} />
                <div style={ajuda}>Quando preenchido, é o que sai no PDF.</div>
              </div>
              <div>
                <label style={labelStyle}>Horas semanais</label>
                <input style={inputStyle} inputMode="numeric" value={it.horas_semanais} disabled={desabilitado} data-campo="horas_semanais"
                  onChange={(e) => {
                    const n = inteiroOuNull(e.target.value);
                    setItem(i, { horas_semanais: e.target.value, ...(n !== null && n > 0 ? { horas_mensais: String(n * 5) } : {}) });
                  }} />
                <div style={ajuda}>Não entra no cálculo; sai na descrição do serviço no PDF. Vazio = não cita horas.</div>
              </div>
              <div>
                <label style={labelStyle}>Horas mensais *</label>
                <input style={inputStyle} inputMode="numeric" value={it.horas_mensais} disabled={desabilitado} data-campo="horas_mensais" onChange={(e) => setItem(i, { horas_mensais: e.target.value })} />
                <div style={ajuda}>Informativa: sugerida como semanais × 5; pode ajustar.</div>
              </div>
              <div>
                <label style={labelStyle}>Salário *</label>
                <CampoMoeda value={it.salario || null} onChange={(v) => setItem(i, { salario: v })} placeholder="R$ 0,00" disabled={desabilitado} style={moedaStyle} />
                <div style={ajuda}>Por efetivo, por mês.</div>
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Adicionais e horas extras</div>
              {it.adicionais.map((a, k) => (
                <div key={k} data-adicional={k} style={{ display: "grid", gridTemplateColumns: "minmax(150px, 1fr) 130px minmax(120px, 1fr) auto", gap: 8, alignItems: "end", marginBottom: 6 }}>
                  <select style={inputStyle} value={a.tipo} disabled={desabilitado} aria-label={`Tipo do adicional ${k + 1}`}
                    onChange={(e) => setItem(i, { adicionais: it.adicionais.map((x, j) => (j === k ? { ...x, tipo: e.target.value } : x)) })}>
                    {TIPOS_ADICIONAL_TS.map((t) => <option key={t.codigo} value={t.codigo}>{t.rotulo}</option>)}
                  </select>
                  <select style={inputStyle} value={a.modo} disabled={desabilitado} aria-label={`Forma do adicional ${k + 1}`}
                    onChange={(e) => setItem(i, { adicionais: it.adicionais.map((x, j) => (j === k ? { ...x, modo: e.target.value as "valor" | "percentual" } : x)) })}>
                    <option value="valor">Valor (R$)</option>
                    <option value="percentual">% do salário</option>
                  </select>
                  {a.modo === "valor" ? (
                    <CampoMoeda value={a.valor || null} onChange={(v) => setItem(i, { adicionais: it.adicionais.map((x, j) => (j === k ? { ...x, valor: v } : x)) })} placeholder="R$ 0,00" disabled={desabilitado} style={moedaStyle} />
                  ) : (
                    <input style={inputStyle} inputMode="decimal" value={a.percentual} placeholder="Ex.: 20" disabled={desabilitado} aria-label={`Percentual do adicional ${k + 1}`}
                      onChange={(e) => setItem(i, { adicionais: it.adicionais.map((x, j) => (j === k ? { ...x, percentual: e.target.value } : x)) })} />
                  )}
                  {!desabilitado && <button type="button" style={{ ...btnMini, color: "#B91C1C" }} aria-label={`Remover adicional ${k + 1}`} onClick={() => setItem(i, { adicionais: it.adicionais.filter((_, j) => j !== k) })}>✕</button>}
                  {a.tipo === "outro" && (
                    <input data-rotulo-adicional={k} style={{ ...inputStyle, gridColumn: "1 / -1" }} value={a.rotulo} maxLength={MAX_ROTULO_TS} disabled={desabilitado} placeholder="Descreva o adicional (ex.: Adicional de risco)" aria-label={`Descrição do adicional ${k + 1}`}
                      onChange={(e) => setItem(i, { adicionais: it.adicionais.map((x, j) => (j === k ? { ...x, rotulo: e.target.value } : x)) })} />
                  )}
                </div>
              ))}
              {!desabilitado && <button type="button" style={btnMini} onClick={() => setItem(i, { adicionais: [...it.adicionais, { tipo: TIPOS_ADICIONAL_TS[0].codigo, rotulo: "", modo: "valor", valor: 0, percentual: "" }] })}>+ Adicionar adicional ou hora extra</button>}
              <div style={ajuda}>Compõem a remuneração. Linhas sem valor são ignoradas.</div>
            </div>

            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Benefícios</div>
              {it.beneficios.map((b, k) => (
                <div key={k} data-beneficio={k} style={{ display: "grid", gridTemplateColumns: "minmax(150px, 1fr) minmax(120px, 1fr) minmax(170px, 200px) auto", gap: 8, alignItems: "end", marginBottom: 6 }}>
                  <select style={inputStyle} value={b.tipo} disabled={desabilitado} aria-label={`Tipo do benefício ${k + 1}`}
                    onChange={(e) => setItem(i, { beneficios: it.beneficios.map((x, j) => (j === k ? { ...x, tipo: e.target.value } : x)) })}>
                    {TIPOS_BENEFICIO_TS.map((t) => <option key={t.codigo} value={t.codigo}>{t.rotulo}</option>)}
                  </select>
                  <CampoMoeda value={b.valor || null} onChange={(v) => setItem(i, { beneficios: it.beneficios.map((x, j) => (j === k ? { ...x, valor: v } : x)) })} placeholder="R$ 0,00" disabled={desabilitado} style={moedaStyle} />
                  {seletorQuemPaga(b.quem_paga, `Quem paga o benefício ${k + 1}`, `beneficio-${k}`, (q) => setItem(i, { beneficios: it.beneficios.map((x, j) => (j === k ? { ...x, quem_paga: q } : x)) }))}
                  {!desabilitado && <button type="button" style={{ ...btnMini, color: "#B91C1C" }} aria-label={`Remover benefício ${k + 1}`} onClick={() => setItem(i, { beneficios: it.beneficios.filter((_, j) => j !== k) })}>✕</button>}
                  {b.tipo === "outro" && (
                    <input data-rotulo-beneficio={k} style={{ ...inputStyle, gridColumn: "1 / -1" }} value={b.rotulo} maxLength={MAX_ROTULO_TS} disabled={desabilitado} placeholder="Descreva o benefício (ex.: Plano odontológico)" aria-label={`Descrição do benefício ${k + 1}`}
                      onChange={(e) => setItem(i, { beneficios: it.beneficios.map((x, j) => (j === k ? { ...x, rotulo: e.target.value } : x)) })} />
                  )}
                </div>
              ))}
              {!desabilitado && <button type="button" style={btnMini} onClick={() => setItem(i, { beneficios: [...it.beneficios, { tipo: TIPOS_BENEFICIO_TS[0].codigo, rotulo: "", valor: 0, quem_paga: "salmazos" }] })}>+ Adicionar benefício</button>}
              <div style={ajuda}>Valor mensal por efetivo. Do cliente: não entra no custo e fica registrado como fornecido pelo cliente. Linha da Salmazos sem valor é ignorada.</div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginTop: 12 }}>
              <div>
                <label style={labelStyle}>Uniforme / EPI</label>
                <CampoMoeda value={it.uniforme || null} onChange={(v) => setItem(i, { uniforme: v })} placeholder="R$ 0,00" disabled={desabilitado} style={moedaStyle} />
                <div style={{ marginTop: 6 }}>{seletorQuemPaga(it.uniforme_quem_paga, "Quem paga o uniforme/EPI", "uniforme", (q) => setItem(i, { uniforme_quem_paga: q }))}</div>
                <div style={ajuda}>Por efetivo, por mês.</div>
              </div>
              <div>
                <label style={labelStyle}>Insumos</label>
                <CampoMoeda value={it.insumos || null} onChange={(v) => setItem(i, { insumos: v })} placeholder="R$ 0,00" disabled={desabilitado} style={moedaStyle} />
                <div style={{ marginTop: 6 }}>{seletorQuemPaga(it.insumos_quem_paga, "Quem paga os insumos", "insumos", (q) => setItem(i, { insumos_quem_paga: q }))}</div>
                <div style={ajuda}>Produtos e equipamentos, por efetivo.</div>
              </div>
              <div>
                <label style={labelStyle}>Operação</label>
                <CampoMoeda value={it.operacao || null} onChange={(v) => setItem(i, { operacao: v })} placeholder="R$ 0,00" disabled={desabilitado} style={moedaStyle} />
                <div style={ajuda}>Custo de operação/supervisão por efetivo. Sempre entra no custo.</div>
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10, marginTop: 12 }}>
              <div>
                <label style={labelStyle}>Equipamentos / produtos, lista livre (opcional)</label>
                <textarea style={{ ...inputStyle, minHeight: 56, resize: "vertical", fontFamily: "inherit" }} value={it.equipamentos} maxLength={MAX_EQUIPAMENTOS_TS} disabled={desabilitado} data-campo="equipamentos"
                  placeholder="Ex.: celular, lanterna recarregável, livro de ocorrência" onChange={(e) => setItem(i, { equipamentos: e.target.value })} />
                <div style={ajuda}>Sai no PDF. Quem fornece vem do campo Insumos.</div>
                <AvisoOmitidos texto={it.equipamentos} />
              </div>
              <div>
                <label style={labelStyle}>Observação do serviço (opcional)</label>
                <textarea style={{ ...inputStyle, minHeight: 56, resize: "vertical", fontFamily: "inherit" }} value={it.observacao} maxLength={MAX_OBSERVACAO_TS} disabled={desabilitado} data-campo="observacao"
                  placeholder="Ex.: Sugestão de horário: 07h às 16h48" onChange={(e) => setItem(i, { observacao: e.target.value })} />
                <div style={ajuda}>Sai no PDF.</div>
                <AvisoOmitidos texto={it.observacao} />
              </div>
            </div>

            {gestor && (
              <div data-campos-diretoria style={{ marginTop: 12, padding: 10, border: "1px solid #FCD34D", background: "#FFFBEB", borderRadius: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#92400E", marginBottom: 6 }}>Só a diretoria</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
                  <div>
                    <label style={labelStyle}>Preço manual do posto</label>
                    <CampoMoeda value={it.preco_manual || null} onChange={(v) => setItem(i, { preco_manual: v })} placeholder="Usa o preço calculado" disabled={desabilitado} style={moedaStyle} />
                    <div style={ajuda}>Substitui o preço calculado deste posto. Vazio = preço calculado.</div>
                  </div>
                  {it.preco_manual > 0 && (
                    <div>
                      <label style={labelStyle}>Justificativa do preço manual</label>
                      <input style={inputStyle} value={it.justificativa_preco_manual} maxLength={500} disabled={desabilitado} onChange={(e) => setItem(i, { justificativa_preco_manual: e.target.value })} />
                    </div>
                  )}
                </div>
              </div>
            )}
            {gestor && abaixoDoMinimo.includes(estado.mapa.indexOf(i)) && estado.mapa.indexOf(i) >= 0 && (
              <div data-abaixo-ganho-posto={i} style={{ marginTop: 8 }}><Aviso tipo="alerta">Este posto ficou abaixo do ganho mínimo.</Aviso></div>
            )}
          </div>
        ))}
        {!desabilitado && (
          <button type="button" style={btnSecundario} disabled={noLimite} onClick={() => onChange({ ...valor, itens: [...valor.itens, postoTsNovo()] })}>
            + Adicionar posto{noLimite ? ` (limite de ${MAX_SERVICOS_TS})` : ""}
          </button>
        )}
      </div>

      {gestor && (
        <div data-campo-ganho style={{ padding: 10, border: "1px solid #FCD34D", background: "#FFFBEB", borderRadius: 8, maxWidth: 360 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#92400E", marginBottom: 6 }}>Só a diretoria e a gestão</div>
          <label style={labelStyle}>Ganho sobre o custo (%)</label>
          <input style={inputStyle} inputMode="decimal" value={ganhoMostrado} placeholder="Ex.: 30" disabled={desabilitado} data-campo="ganho"
            onChange={(e) => onChange({ ...valor, ganho: e.target.value })} onBlur={() => { if (valor.ganho !== null && valor.ganho.trim() === "") onChange({ ...valor, ganho: null }); }} />
          {valor.ganho !== null && percentualParaBp(valor.ganho) === 0 && (
            <div data-ganho-zero role="alert" style={{ marginTop: 6, color: "#B91C1C", fontWeight: 700, fontSize: 13 }}>{AVISO_GANHO_ZERO}</div>
          )}
          <div style={ajuda}>Preço = custo + este percentual. Já vem com o padrão em vigor; mudar vale só para esta proposta (apagar volta ao padrão).</div>
        </div>
      )}

      <div data-bloco-calculo>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#111827", marginBottom: 6 }}>Cálculo do valor mensal</div>
        {estado.erro && (
          <div data-erro-previa style={semPercentuais ? { border: "2px solid #B45309", borderRadius: 10, padding: 10, background: "#FFFBEB" } : undefined}>
            <Aviso tipo={semPercentuais ? "alerta" : "erro"}>{estado.erro}</Aviso>
            {semPercentuais && gestor && <a data-configurar-percentuais href={URL_CONFIGURAR_PERCENTUAIS_TS} style={{ color: "#B45309", fontWeight: 700, fontSize: 13 }}>Configurar percentuais</a>}
          </div>
        )}
        {!estado.erro && !estado.previa && !estado.carregando && <div style={{ fontSize: 13, color: "#6B7280" }}>Preencha serviço, efetivos, horas e salário de um posto para ver o valor mensal.</div>}
        {estado.carregando && !estado.previa && !estado.erro && <div style={{ fontSize: 13, color: "#6B7280" }}>Calculando…</div>}
        {estado.previa && (
          <div style={{ opacity: estado.carregando ? 0.6 : 1 }}>
            <PlanilhaTsView planilha={estado.previa.planilha} gestor={gestor} rotuloVigencia="Cálculo com os percentuais em vigor desde" />
          </div>
        )}
        {exigeJustificativa && (
          <div data-justificativa-ganho style={{ marginTop: 10 }}>
            <Aviso tipo="alerta">O ganho ficou abaixo do mínimo definido pela diretoria. Para salvar, informe a justificativa.</Aviso>
            <label style={labelStyle}>Justificativa do ganho abaixo do mínimo *</label>
            <textarea style={{ ...inputStyle, minHeight: 64, resize: "vertical", fontFamily: "inherit" }} value={valor.justificativa_ganho} maxLength={500} disabled={desabilitado} onChange={set("justificativa_ganho")} />
          </div>
        )}
      </div>

      <div>
        <label style={labelStyle}>Texto introdutório</label>
        <textarea style={{ ...inputStyle, minHeight: 100, resize: "vertical", fontFamily: "inherit" }} value={valor.texto_introdutorio} onChange={set("texto_introdutorio")} maxLength={MAX_TEXTO_INTRODUTORIO_TS} disabled={desabilitado} />
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: "#6B7280", marginTop: 4, flexWrap: "wrap" }}>
          <span>Aparece no começo da proposta. Se ficar vazio, usa o texto padrão.</span>
          <span>
            {valor.texto_introdutorio.length}/{MAX_TEXTO_INTRODUTORIO_TS}
            {!desabilitado && valor.texto_introdutorio !== TEXTO_INTRODUTORIO_PADRAO_TS && (
              <button type="button" style={{ ...linkBotao, marginLeft: 10 }} onClick={() => onChange({ ...valor, texto_introdutorio: TEXTO_INTRODUTORIO_PADRAO_TS })}>Restaurar texto padrão</button>
            )}
          </span>
        </div>
        <AvisoOmitidos texto={valor.texto_introdutorio} />
      </div>

      <div data-clausulas-padrao>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#111827", marginBottom: 4 }}>Cláusulas da proposta</div>
        <div style={{ fontSize: 12, color: "#6B7280", marginBottom: 8 }}>Texto padrão, editável só nesta proposta. Apagado = volta o texto padrão.</div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, marginBottom: 8 }}>
          <input type="checkbox" checked={valor.clausula_cobertura} disabled={desabilitado} data-campo="clausula_cobertura" onChange={(e) => onChange({ ...valor, clausula_cobertura: e.target.checked })} />
          Incluir a cláusula de cobertura de faltas
        </label>
        {CHAVES_CLAUSULAS_TS.filter((k) => k !== "cobertura" || valor.clausula_cobertura).map((k) => (
          <div key={k} data-clausula-padrao={k} style={{ marginBottom: 8 }}>
            <label style={labelStyle}>{ROTULO_CLAUSULA_TS[k]}</label>
            <textarea style={{ ...inputStyle, minHeight: 56, resize: "vertical", fontFamily: "inherit" }} value={valor.clausulas_padrao[k]} maxLength={MAX_CLAUSULA_PADRAO_TS} disabled={desabilitado}
              onChange={(e) => onChange({ ...valor, clausulas_padrao: { ...valor.clausulas_padrao, [k]: e.target.value } })} />
            {!desabilitado && valor.clausulas_padrao[k] !== CLAUSULAS_PADRAO_TS[k] && (
              <button type="button" style={linkBotao} onClick={() => onChange({ ...valor, clausulas_padrao: { ...valor.clausulas_padrao, [k]: CLAUSULAS_PADRAO_TS[k] } })}>Restaurar texto padrão</button>
            )}
            <AvisoOmitidos texto={valor.clausulas_padrao[k]} />
          </div>
        ))}
      </div>

      <div>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#111827", marginBottom: 4 }}>Condições da proposta</div>
        <div style={{ fontSize: 12, color: "#6B7280", marginBottom: 8 }}>Vencimento e antecedência ficam registrados, mas não saem no PDF: o texto do faturamento é a cláusula acima.</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
          <div>
            <label style={labelStyle}>Dias de vencimento da fatura</label>
            <input style={inputStyle} value={valor.vencimentos_dias} onChange={set("vencimentos_dias")} disabled={desabilitado} placeholder="15, 30" />
            <div style={ajuda}>De 1 a 4 dias do mês, separados por vírgula (ex.: 15, 30).</div>
          </div>
          <div>
            <label style={labelStyle}>Antecedência do faturamento</label>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input style={inputStyle} inputMode="numeric" value={valor.antecedencia_dias} onChange={set("antecedencia_dias")} disabled={desabilitado} />
              <span style={{ fontSize: 13, color: "#6B7280", whiteSpace: "nowrap" }}>dias antes do pagamento</span>
            </div>
          </div>
          <div>
            <label style={labelStyle}>Cargo na assinatura (opcional)</label>
            <input style={inputStyle} value={valor.cargo_supervisao} maxLength={100} onChange={set("cargo_supervisao")} disabled={desabilitado} placeholder="Se vazio, usa o cargo do seu perfil" />
          </div>
        </div>
      </div>

      <div>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#111827", marginBottom: 4 }}>Cláusulas adicionais (opcional)</div>
        <div style={{ fontSize: 12, color: "#6B7280", marginBottom: 8 }}>Até {MAX_CLAUSULAS_ADICIONAIS} cláusulas de {MAX_CLAUSULA_ADICIONAL} caracteres.</div>
        {valor.clausulas_adicionais.map((texto, i) => (
          <div key={i} data-clausula={i} style={{ display: "grid", gridTemplateColumns: "44px 1fr auto", gap: 8, alignItems: "start", marginBottom: 8 }}>
            <strong style={{ fontSize: 14, paddingTop: 9 }}>{`1.${(valor.clausula_cobertura ? 5 : 4) + i}`}</strong>
            <div>
              <textarea style={{ ...inputStyle, minHeight: 64, resize: "vertical", fontFamily: "inherit" }} value={texto} maxLength={MAX_CLAUSULA_ADICIONAL} disabled={desabilitado}
                onChange={(e) => onChange({ ...valor, clausulas_adicionais: valor.clausulas_adicionais.map((c, k) => (k === i ? e.target.value : c)) })} />
              <div style={{ fontSize: 12, color: "#6B7280", textAlign: "right" }}>{texto.length}/{MAX_CLAUSULA_ADICIONAL}</div>
              <AvisoOmitidos texto={texto} />
            </div>
            {!desabilitado && (
              <div style={{ display: "flex", gap: 4 }}>
                <button type="button" title="Subir" aria-label={`Subir cláusula ${i + 1}`} style={btnMini} disabled={i === 0}
                  onClick={() => onChange({ ...valor, clausulas_adicionais: moverClausula(valor.clausulas_adicionais, i, i - 1) })}>↑</button>
                <button type="button" title="Descer" aria-label={`Descer cláusula ${i + 1}`} style={btnMini} disabled={i === valor.clausulas_adicionais.length - 1}
                  onClick={() => onChange({ ...valor, clausulas_adicionais: moverClausula(valor.clausulas_adicionais, i, i + 1) })}>↓</button>
                <button type="button" title="Remover" aria-label={`Remover cláusula ${i + 1}`} style={{ ...btnMini, color: "#B91C1C" }}
                  onClick={() => onChange({ ...valor, clausulas_adicionais: valor.clausulas_adicionais.filter((_, k) => k !== i) })}>✕</button>
              </div>
            )}
          </div>
        ))}
        {!desabilitado && (
          <button type="button" style={btnSecundario} disabled={valor.clausulas_adicionais.length >= MAX_CLAUSULAS_ADICIONAIS}
            onClick={() => onChange({ ...valor, clausulas_adicionais: [...valor.clausulas_adicionais, ""] })}>
            + Adicionar cláusula{valor.clausulas_adicionais.length >= MAX_CLAUSULAS_ADICIONAIS ? ` (limite de ${MAX_CLAUSULAS_ADICIONAIS})` : ""}
          </button>
        )}
      </div>
    </div>
  );
}

// O PDF só imprime letras latinas, números e pontuação comum: o resto é omitido, e o vendedor precisa saber disso.
function AvisoOmitidos({ texto }: { texto: string }) {
  const omitidos = caracteresOmitidos(texto);
  if (omitidos.length === 0) return null;
  return <div style={{ fontSize: 12, color: "#B45309", marginTop: 4 }}>O PDF não imprime estes caracteres e eles serão omitidos: {omitidos.join(" ")}</div>;
}
