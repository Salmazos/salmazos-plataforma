// Modelos salvos de MOT e TS: limpeza do conteúdo (lista permitida), rotas, permissões, auditoria e telas. As rotas rodam contra o banco em memória do harness;
// NADA toca o Supabase real (por isso não há o que limpar depois). A migration não é executada aqui.
// Rodar: HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-propostas-modelos-salvos.mts
// A parte de telas usa react-test-renderer (não é dependência do projeto: npm i react-test-renderer@19.2.6 --no-save --legacy-peer-deps).
import assert from "node:assert/strict";
import crypto from "node:crypto";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import * as rotaLista from "@/app/api/comercial/propostas/route";
import * as rotaId from "@/app/api/comercial/propostas/[id]/route";
import * as rotaModelos from "@/app/api/comercial/propostas/modelos/route";
import * as rotaModelo from "@/app/api/comercial/propostas/modelos/[id]/route";
import * as rotaPrevia from "@/app/api/comercial/propostas/ts/previa/route";
import PropostaNovaClient from "@/components/propostas/PropostaNovaClient";
import ModelosSalvosAdmin from "@/components/propostas/ModelosSalvosAdmin";
import ModalSalvarModelo from "@/components/propostas/ModalSalvarModelo";
import { camposTsDeProposta, camposTsPadrao, conteudoTsDoForm } from "@/components/propostas/CamposPropostaTs";
import { camposMotDeProposta, conteudoMotDoForm } from "@/components/propostas/CamposPropostaMot";
import { avisoDataBase, limparConteudoModelo, umAnoAntes } from "@/lib/propostaModelosSalvos";
import { propostaModeloSalvoCreateSchema, propostaModeloSalvoUpdateSchema } from "@/lib/schemas";
import { PARAMETROS_TS_INICIAIS, type ParametrosTs } from "@/lib/propostaTsCalculo";
import { hojeSaoPaulo } from "@/lib/comercial";
import { MODELOS_ATIVOS } from "@/lib/propostas";
import { criarDb } from "../scripts/harness-mot/memdb.mjs";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let total = 0;
async function caso(nome: string, fn: () => Promise<void> | void) {
  try { await fn(); total++; console.log(`OK    ${nome}`); }
  catch (e) { console.log(`FALHA ${nome}\n      ${(e as Error).message.split("\n").join("\n      ")}`); process.exitCode = 1; }
}

const U = "11111111-1111-4111-8111-111111111111";
const V = "22222222-2222-4222-8222-222222222222", G = "33333333-3333-4333-8333-333333333333", DIR = "66666666-6666-4666-8666-666666666666", SUP = "77777777-7777-4777-8777-777777777777";
const EMP_TESTE = "55555555-5555-4555-8555-000000000002";
const HOJE = hojeSaoPaulo();
const ANO = Number(HOJE.slice(0, 4));
const PAR: ParametrosTs = { ...PARAMETROS_TS_INICIAIS, ganho_padrao_bp: 3000, ganho_minimo_bp: 2000 };
const MOT_PARAMETROS = { taxa_administrativa_bp: 2000, encargos_tributarios_bp: 3120, inss_patronal_bp: 2000, fgts_bp: 800, ret_iss_bp: 300, ret_inss_bp: 1100, ret_ir_bp: 100, ret_cofins_bp: 300, ret_csll_bp: 100, ret_pis_bp: 65 };

// ── Banco em memória ──
function linhaBase(a: Record<string, unknown>, db: any) {
  const agora = new Date().toISOString();
  const n = db.tabelas.propostas.length + 1;
  const linha = {
    id: crypto.randomUUID(), numero: `TESTE-${a.p_modelo}-${String(n).padStart(4, "0")}/${String(ANO).slice(-2)}`, modelo: a.p_modelo, ano: ANO, sequencial: n, revisao_atual: 0, situacao: "rascunho",
    unidade_id: a.p_unidade_id, vendedor_id: a.p_vendedor_id, empresa_visitada_id: a.p_empresa_visitada_id, oportunidade_id: a.p_oportunidade_id, cliente_nome: a.p_cliente_nome, aos_cuidados: a.p_aos_cuidados,
    conteudo: a.p_conteudo, template_versao: a.p_template_versao, validade_dias: a.p_validade_dias, validade_ate: null, valor_estimado: null, enviada_em: null, created_at: agora, updated_at: agora, teste: true,
  };
  db.tabelas.propostas.push(linha);
  return { data: structuredClone(linha), error: null };
}
const vigencia = (db: any, tabela: string) => ({ data: db.tabelas[tabela].slice(-1).map((l: any) => structuredClone(l)), error: null });

function novoDb() {
  const perfil = (id: string, user_id: string, nome: string, nivel: string, comercial: boolean) => ({ id, user_id, nome_completo: nome, email: `${user_id}@salmazos.com.br`, telefone: null, cargo: "Cargo", nivel_acesso: nivel, unidade_id: U, acesso_todas_unidades: nivel !== "analista", perfil_comercial: comercial, ativo: true });
  const db: any = criarDb({
    analistas_perfil: [
      perfil(V, "u-v", "ZZTEST Vendedor", "analista", true),
      perfil(G, "u-g", "ZZTEST Superuser", "superuser", false),
      perfil(DIR, "u-dir", "ZZTEST Diretoria", "diretoria", false),
      // Supervisão com a aba liberada: NÃO é diretoria.
      perfil(SUP, "u-sup", "ZZTEST Supervisao", "supervisor", false),
    ],
    usuario_acesso_customizado: [G, DIR, SUP].map((id) => ({ analista_perfil_id: id, chave_aba: "comercial_propostas", liberado: true })),
    empresas_visitadas: [{ id: EMP_TESTE, nome: "ZZTEST cliente teste", cliente_id: null, unidade_id: U }],
    empresas_teste: [{ empresa_id: EMP_TESTE, marcado_por: G, created_at: "2026-11-20T10:00:00Z" }],
    empresa_contatos: [], oportunidades: [], lembretes: [], propostas: [], proposta_revisoes: [], proposta_historico: [], audit_logs: [], proposta_modelos_salvos: [],
    proposta_ts_parametros: [{ id: "pts-1", vigente_desde: "2026-01-01", ...PAR }],
    proposta_mot_parametros: [{ id: "pmot-1", vigente_desde: "2026-01-01", ...MOT_PARAMETROS }],
  });
  db.rpcs = {
    criar_proposta_teste: linhaBase,
    parametros_ts_vigentes: (_a: unknown, d: any) => vigencia(d, "proposta_ts_parametros"),
    parametros_mot_vigentes: (_a: unknown, d: any) => vigencia(d, "proposta_mot_parametros"),
  };
  db.imutaveis = ["proposta_revisoes", "proposta_historico"];
  return db;
}

async function chamar(db: any, usuario: string | null, fn: (...a: any[]) => Promise<Response>, { metodo = "GET", url = "http://x/api", corpo, id }: { metodo?: string; url?: string; corpo?: unknown; id?: string } = {}) {
  db.usuario = usuario ? { id: usuario, email: `${usuario}@t.local`, app_metadata: { role: "analista" } } : null;
  globalThis.__DB__ = db;
  globalThis.__PENDENTES__ = [];
  const req = Object.assign(new Request(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) }), { nextUrl: new URL(url) });
  const r = await fn(req, { params: Promise.resolve({ id }) });
  await Promise.all(globalThis.__PENDENTES__ ?? []);
  return { status: r.status, body: (await r.json()) as any };
}
const listar = (db: any, u: string | null, modelo?: string) => chamar(db, u, rotaModelos.GET, { url: `http://x/api${modelo ? `?modelo=${modelo}` : ""}` });
const salvar = (db: any, u: string | null, corpo: unknown) => chamar(db, u, rotaModelos.POST, { metodo: "POST", corpo });
const obter = (db: any, u: string | null, id: string) => chamar(db, u, rotaModelo.GET, { id });
const alterar = (db: any, u: string | null, id: string, corpo: unknown) => chamar(db, u, rotaModelo.PATCH, { metodo: "PATCH", id, corpo });
const criarProposta = (db: any, u: string, modelo: string, conteudo: unknown, extra: Record<string, unknown> = {}) =>
  chamar(db, u, rotaLista.POST, { metodo: "POST", corpo: { modelo, empresa_visitada_id: EMP_TESTE, conteudo, ...extra } });
const proposta = (db: any, id: string) => db.tabelas.propostas.find((p: any) => p.id === id);
const modeloNoBanco = (db: any, id: string) => db.tabelas.proposta_modelos_salvos.find((m: any) => m.id === id);

// ── Conteúdo com TUDO o que não pode entrar no modelo (marcado com "SIGILO") ──
const POSTO = {
  funcao: "Auxiliar de Limpeza", escala: "44h", escala_texto: "Segunda a sábado", horas_semanais: 44, horas_mensais: 220, efetivos: 2, salario_centavos: 183740,
  adicionais: [{ tipo: "insalubridade", modo: "percentual", percentual_bp: 2000 }, { tipo: "outro", rotulo: "Adicional de risco", modo: "valor", valor_centavos: 10000 }],
  beneficios: [{ tipo: "refeicao", quem_paga: "salmazos", valor_dia_centavos: 2180, dias_no_mes: 22 }, { tipo: "cesta_basica", quem_paga: "cliente", valor_centavos: 0 }],
  uniforme_epi_centavos: 10000, uniforme_epi_quem_paga: "salmazos", insumos_centavos: 5000, insumos_quem_paga: "cliente", operacao_centavos: 25000,
};
const CONTEUDO_TS = {
  texto_introdutorio: "Introdução do modelo.", cargo_supervisao: "SIGILO cargo", cliente_cnpj: "SIGILO-CNPJ", cliente_endereco: "SIGILO endereço", supervisao_tecnica: "ZZTEST Supervisão do modelo",
  clausulas_padrao: { faturamento: "Faturamento editado no modelo." }, clausula_cobertura: false, condicoes: { vencimentos_dias: [10], antecedencia_dias: 3 }, clausulas_adicionais: ["Cláusula extra."],
  ganho_bp: 1000, justificativa_ganho_minimo: "SIGILO justificativa de ganho",
  servicos: [{ modo: "postos", nome: "Limpeza", descricao: "Limpeza geral", equipamentos: "Enceradeira", observacao: "07h às 16h48", preco_manual_centavos: 9999999, justificativa_preco_manual: "SIGILO preço manual", postos: [POSTO] }],
};
const CONTEUDO_MOT = {
  texto_introdutorio: "Introdução MOT.", cargo_supervisao: "SIGILO cargo", supervisao_tecnica: "ZZTEST Supervisão MOT", condicoes: { vencimentos_dias: [5, 20], antecedencia_dias: 4 }, clausulas_adicionais: ["Extra MOT."],
  funcoes: [{ area: "OPERACIONAL", descricao: "Auxiliar", salario_centavos: 200000, jornada: "Conforme CCT", horario: "Turno A" }],
};

const PERMITIDOS = new Set([
  "texto_introdutorio", "clausulas_padrao", "faturamento", "encargos", "cobertura", "reajuste", "clausula_cobertura", "clausulas_adicionais", "condicoes", "vencimentos_dias", "antecedencia_dias", "validade_dias",
  "servicos", "modo", "nome", "descricao", "equipamentos", "observacao", "postos", "funcao", "escala", "escala_texto", "horas_semanais", "horas_mensais", "efetivos", "salario_centavos",
  "uniforme_epi_centavos", "uniforme_epi_quem_paga", "insumos_centavos", "insumos_quem_paga", "operacao_centavos", "adicionais", "beneficios", "tipo", "rotulo", "valor_centavos", "percentual_bp", "quem_paga", "valor_dia_centavos", "dias_no_mes",
  "funcoes", "area", "jornada", "horario", "supervisao_tecnica",
]);
function chavesDe(v: unknown, saida = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => chavesDe(x, saida));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { saida.add(k); chavesDe(x, saida); }
  return saida;
}
function semProibidos(conteudo: unknown) {
  const texto = JSON.stringify(conteudo);
  assert.doesNotMatch(texto, /SIGILO/);
  assert.doesNotMatch(texto, /9999999/);
  for (const k of chavesDe(conteudo)) assert.ok(PERMITIDOS.has(k), `campo fora da lista permitida: ${k}`);
  assert.doesNotMatch(texto, /ganho|margem|preco_manual|justificativa|custo|cliente_|aos_cuidados|cargo|vendedor|numero|total_/i);
}

// ═══ Limpeza ═══
await caso("LIMPEZA TS: nenhum campo proibido passa, nem campo desconhecido enfiado em qualquer nível; o que é permitido é mantido; mensal da refeição por dia (calculado) não é guardado", () => {
  const sujo = structuredClone(CONTEUDO_TS) as any;
  sujo.aos_cuidados = "SIGILO"; sujo.vendedor_nome = "SIGILO"; sujo.total_mensal_centavos = 9999999;
  sujo.servicos[0].custo_centavos = 9999999;
  sujo.servicos[0].postos[0].preco_posto_centavos = 9999999;
  sujo.servicos[0].postos[0].adicionais[0].custo = "SIGILO";
  sujo.servicos[0].postos[0].beneficios[0].valor_centavos = 9999999; // o servidor recalcularia: não pode ser guardado
  const r = limparConteudoModelo("TS", sujo);
  assert.ok(r.ok);
  semProibidos(r.conteudo);
  const c = r.conteudo as any;
  const { preco_manual_centavos: _p, justificativa_preco_manual: _j, ...servico } = CONTEUDO_TS.servicos[0];
  assert.deepEqual(c.servicos, [servico]);
  assert.equal("valor_centavos" in c.servicos[0].postos[0].beneficios[0], false);
  assert.equal(c.supervisao_tecnica, "ZZTEST Supervisão do modelo");
  assert.deepEqual([c.texto_introdutorio, c.clausulas_padrao, c.clausula_cobertura, c.clausulas_adicionais, c.condicoes],
    [CONTEUDO_TS.texto_introdutorio, CONTEUDO_TS.clausulas_padrao, false, CONTEUDO_TS.clausulas_adicionais, CONTEUDO_TS.condicoes]);
  assert.deepEqual(limparConteudoModelo("TS", r.conteudo), r, "limpar de novo não muda nada");
});
await caso("LIMPEZA MOT: só funções, textos, condições e cláusulas; o cargo da assinatura e qualquer campo desconhecido ficam de fora", () => {
  const sujo = structuredClone(CONTEUDO_MOT) as any;
  sujo.cliente_cnpj = "SIGILO"; sujo.funcoes[0].valor_mensal_centavos = 9999999;
  const r = limparConteudoModelo("MOT", sujo);
  assert.ok(r.ok);
  semProibidos(r.conteudo);
  const { cargo_supervisao: _c, ...esperado } = CONTEUDO_MOT;
  assert.deepEqual(r.conteudo, esperado);
});
await caso("LIMPEZA: serviço de custo FECHADO é recusado (custo não entra em modelo); conteúdo inválido para o rascunho também", () => {
  const f = limparConteudoModelo("TS", { servicos: [{ modo: "fechado", nome: "Jardinagem", fechado: { descricao: "Contrato", custo_centavos: 100000 } }] });
  assert.equal(f.ok, false);
  assert.match((f as any).error, /Jardinagem.*custo fechado/);
  assert.equal(limparConteudoModelo("TS", { servicos: [] }).ok, false);
  assert.equal(limparConteudoModelo("MOT", {}).ok, false);
});
await caso("AVISO de data-base: sem data-base avisa; mais de 12 meses avisa; exatamente 12 meses não; 29/02 não estoura", () => {
  assert.equal(avisoDataBase(null, "2026-11-30"), "Modelo sem data-base: confira salários e adicionais.");
  assert.equal(avisoDataBase("2025-11-29", "2026-11-30"), "Modelo com data-base anterior a 30/11/2025: confira salários e adicionais.");
  assert.equal(avisoDataBase("2025-11-30", "2026-11-30"), null);
  assert.equal(avisoDataBase("2026-05-01", "2026-11-30"), null);
  assert.equal(umAnoAntes("2028-02-29"), "2027-02-28");
});
await caso("SCHEMAS: nome 1–80, convenção até 80, data válida; PATCH vazio é recusado; arquivar só aceita true", () => {
  const base = { proposta_id: crypto.randomUUID(), nome: "ok" };
  assert.ok(propostaModeloSalvoCreateSchema.safeParse(base).success);
  for (const ruim of [{ ...base, nome: "   " }, { ...base, nome: "x".repeat(81) }, { ...base, convencao: "x".repeat(81) }, { ...base, data_base: "2026-02-30" }, { ...base, data_base: "30/11/2026" }, { nome: "sem proposta" }])
    assert.equal(propostaModeloSalvoCreateSchema.safeParse(ruim).success, false, JSON.stringify(ruim));
  assert.equal(propostaModeloSalvoUpdateSchema.safeParse({}).success, false);
  assert.equal(propostaModeloSalvoUpdateSchema.safeParse({ conteudo: { x: 1 } }).success, false, "o conteúdo nunca vem do corpo");
  assert.equal(propostaModeloSalvoUpdateSchema.safeParse({ arquivar: false }).success, false);
  assert.ok(propostaModeloSalvoUpdateSchema.safeParse({ data_base: null }).success);
});

// ═══ Rotas ═══
async function cenario() {
  const db = novoDb();
  const ts = await criarProposta(db, "u-g", "TS", CONTEUDO_TS, { aos_cuidados: "SIGILO contato", validade_dias: 20 });
  assert.equal(ts.status, 201, JSON.stringify(ts.body));
  const mot = await criarProposta(db, "u-g", "MOT", CONTEUDO_MOT, { aos_cuidados: "SIGILO contato", validade_dias: 12 });
  assert.equal(mot.status, 201, JSON.stringify(mot.body));
  const mTs = await salvar(db, "u-g", { proposta_id: ts.body.data.id, nome: "ZZTEST Limpeza Campinas", convencao: "ZZTEST Sindicato", data_base: "2026-01-01" });
  assert.equal(mTs.status, 201, JSON.stringify(mTs.body));
  const mMot = await salvar(db, "u-dir", { proposta_id: mot.body.data.id, nome: "ZZTEST Temporários" });
  assert.equal(mMot.status, 201, JSON.stringify(mMot.body));
  return { db, ts: ts.body.data.id as string, mot: mot.body.data.id as string, mTs: mTs.body.data.id as string, mMot: mMot.body.data.id as string };
}

await caso("CRIAR modelo a partir de proposta TS e MOT (superuser e diretoria): o gravado não tem campo proibido; guarda a validade; auditoria registra; a proposta de origem não muda", async () => {
  const { db, ts, mTs, mMot } = await cenario();
  for (const id of [mTs, mMot]) semProibidos(modeloNoBanco(db, id).conteudo);
  assert.equal(modeloNoBanco(db, mTs).conteudo.validade_dias, 20);
  assert.equal(modeloNoBanco(db, mMot).conteudo.validade_dias, 12);
  assert.equal(modeloNoBanco(db, mTs).criado_por, G);
  assert.equal(proposta(db, ts).conteudo.ganho_bp, 1000);
  assert.equal(proposta(db, ts).conteudo.cliente_cnpj, "SIGILO-CNPJ");
  const logs = db.tabelas.audit_logs.filter((l: any) => l.acao === "proposta_modelo_criado");
  assert.deepEqual(logs.map((l: any) => [l.entidade, l.entidade_id, l.detalhes.nome]), [["proposta_modelos_salvos", mTs, "ZZTEST Limpeza Campinas"], ["proposta_modelos_salvos", mMot, "ZZTEST Temporários"]]);
  assert.doesNotMatch(JSON.stringify(logs), /SIGILO/);
});
await caso("LISTA: só ativos da modalidade, sem conteúdo; sem ?modelo é a gestão (diretoria); R&S e modalidade desconhecida = 400; sem login = 401", async () => {
  const { db, mTs, mMot } = await cenario();
  const l = await listar(db, "u-g", "TS");
  assert.equal(l.status, 200);
  assert.deepEqual(Object.keys(l.body.data[0]).sort(), ["atualizado_em", "convencao", "data_base", "id", "modelo", "nome"]);
  assert.deepEqual(l.body.data.map((m: any) => m.id), [mTs]);
  assert.deepEqual((await listar(db, "u-dir")).body.data.map((m: any) => m.id).sort(), [mTs, mMot].sort());
  assert.equal((await listar(db, "u-g", "RS")).status, 400);
  assert.equal((await listar(db, "u-g", "XX")).status, 400);
  assert.equal((await listar(db, null, "TS")).status, 401);
  assert.equal((await obter(db, null, mTs)).status, 401);
  assert.equal((await salvar(db, null, {})).status, 401);
  assert.equal((await alterar(db, null, mTs, { nome: "x" })).status, 401);
});
await caso("QUEM NÃO É DIRETORIA (vendedor e supervisão com a aba): não cria, não edita, não arquiva (403, nada gravado) e, com MOT/TS fechados, não lista nem lê", async () => {
  assert.deepEqual(MODELOS_ATIVOS, ["RS"]);
  const { db, ts, mTs } = await cenario();
  const antes = structuredClone(db.tabelas.proposta_modelos_salvos);
  const logs = db.tabelas.audit_logs.length;
  for (const u of ["u-v", "u-sup"]) {
    assert.equal((await salvar(db, u, { proposta_id: ts, nome: "ZZTEST outro" })).status, 403, u);
    assert.equal((await alterar(db, u, mTs, { nome: "ZZTEST renomeado" })).status, 403, u);
    assert.equal((await alterar(db, u, mTs, { arquivar: true })).status, 403, u);
    assert.equal((await listar(db, u, "TS")).status, 403, u);
    assert.equal((await listar(db, u)).status, 403, u);
    assert.equal((await obter(db, u, mTs)).status, 404, u);
  }
  assert.deepEqual(db.tabelas.proposta_modelos_salvos, antes);
  assert.equal(db.tabelas.audit_logs.length, logs);
});
await caso("SIGILO com o TS aberto a vendedor (chave só do harness): ele lista e usa o modelo, sem ganho, ganho mínimo nem preço; continua sem criar nem editar", async () => {
  const { db, ts, mTs } = await cenario();
  process.env.HARNESS_PROPOSTA_TS = "1";
  try {
    const l = await listar(db, "u-v", "TS");
    assert.equal(l.status, 200);
    const m = await obter(db, "u-v", mTs);
    assert.equal(m.status, 200);
    semProibidos(m.body.data.conteudo);
    assert.doesNotMatch(JSON.stringify([l.body, m.body]), /ganho|margem|SIGILO|preco/i);
    assert.equal((await listar(db, "u-v")).status, 403, "a lista de gestão é só da diretoria");
    assert.equal((await salvar(db, "u-v", { proposta_id: ts, nome: "ZZTEST v" })).status, 403);
    assert.equal((await alterar(db, "u-v", mTs, { arquivar: true })).status, 403);
  } finally { delete process.env.HARNESS_PROPOSTA_TS; }
});
await caso("LEITURA filtra de novo: registro alterado por fora com ganho/CNPJ não devolve esses campos; registro quebrado responde 422", async () => {
  const { db, mTs } = await cenario();
  Object.assign(modeloNoBanco(db, mTs).conteudo, { ganho_bp: 1, cliente_cnpj: "SIGILO" });
  const r = await obter(db, "u-g", mTs);
  assert.equal(r.status, 200);
  semProibidos(r.body.data.conteudo);
  modeloNoBanco(db, mTs).conteudo = { servicos: [] };
  assert.equal((await obter(db, "u-g", mTs)).status, 422);
});
await caso("USAR o modelo TS: o formulário da tela cria um rascunho igual ao modelo, sem dados do cliente de origem, e o preço é calculado pelo servidor com a vigência ATUAL", async () => {
  const { db, ts, mTs } = await cenario();
  const m = (await obter(db, "u-g", mTs)).body.data;
  assert.equal(m.validade_dias, 20);
  assert.equal(m.aviso, avisoDataBase("2026-01-01", HOJE));
  const form = camposTsDeProposta({ aos_cuidados: null, validade_dias: m.validade_dias, conteudo: m.conteudo });
  assert.deepEqual([form.cliente_cnpj, form.cliente_endereco, form.supervisao_tecnica, form.cargo_supervisao, form.ganho, form.justificativa_ganho], ["", "", "ZZTEST Supervisão do modelo", "", null, ""]);
  assert.equal((form.itens[0] as any).preco_manual, 0);
  const conteudo = conteudoTsDoForm(form, { gestor: true });
  const antes = await chamar(db, "u-g", rotaPrevia.POST, { metodo: "POST", corpo: { conteudo } });
  const r = await criarProposta(db, "u-g", "TS", conteudo, { validade_dias: m.validade_dias });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const novo = proposta(db, r.body.data.id);
  assert.notEqual(novo.id, ts);
  assert.equal(novo.validade_dias, 20);
  assert.equal(novo.aos_cuidados, null);
  assert.equal(novo.conteudo.ganho_bp ?? null, null);
  assert.equal(novo.conteudo.cliente_cnpj ?? null, null);
  const posto = novo.conteudo.servicos[0].postos[0];
  assert.deepEqual([posto.funcao, posto.salario_centavos, posto.efetivos, posto.operacao_centavos, posto.insumos_quem_paga], ["Auxiliar de Limpeza", 183740, 2, 25000, "cliente"]);
  assert.deepEqual(posto.beneficios[0], { tipo: "refeicao", quem_paga: "salmazos", valor_centavos: 2180 * 22, valor_dia_centavos: 2180, dias_no_mes: 22 });
  assert.equal(novo.conteudo.clausulas_padrao.faturamento, "Faturamento editado no modelo.");
  assert.equal(novo.conteudo.clausula_cobertura, false);
  // Vigência nova: o mesmo modelo passa a dar outro preço (nada calculado ficou guardado).
  db.tabelas.proposta_ts_parametros.push({ id: "pts-2", vigente_desde: HOJE, ...PAR, ganho_padrao_bp: 5000 });
  const depois = await chamar(db, "u-g", rotaPrevia.POST, { metodo: "POST", corpo: { conteudo } });
  assert.ok(depois.body.data.planilha.total_mensal_centavos > antes.body.data.planilha.total_mensal_centavos);
});
await caso("USAR o modelo MOT: cria rascunho com as funções, condições, cláusulas e validade do modelo", async () => {
  const { db, mMot } = await cenario();
  const m = (await obter(db, "u-g", mMot)).body.data;
  assert.equal(m.aviso, "Modelo sem data-base: confira salários e adicionais.");
  const form = camposMotDeProposta({ aos_cuidados: null, validade_dias: m.validade_dias, conteudo: m.conteudo });
  assert.equal(form.cargo_supervisao, "");
  const r = await criarProposta(db, "u-g", "MOT", conteudoMotDoForm(form), { validade_dias: m.validade_dias });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const novo = proposta(db, r.body.data.id);
  assert.equal(novo.validade_dias, 12);
  assert.deepEqual(novo.conteudo.funcoes, CONTEUDO_MOT.funcoes);
  assert.deepEqual(novo.conteudo.condicoes, CONTEUDO_MOT.condicoes);
  assert.deepEqual(novo.conteudo.clausulas_adicionais, ["Extra MOT."]);
});
await caso("COPIA, NÃO VINCULA: atualizar o conteúdo a partir de outra proposta e arquivar o modelo não mudam as propostas já criadas", async () => {
  const { db, ts, mTs } = await cenario();
  const outro = structuredClone(CONTEUDO_TS) as any;
  outro.servicos[0].postos[0].salario_centavos = 250000;
  const p2 = await criarProposta(db, "u-g", "TS", outro, { validade_dias: 45 });
  const antigas = structuredClone(db.tabelas.propostas);
  const r = await alterar(db, "u-dir", mTs, { proposta_id: p2.body.data.id });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(modeloNoBanco(db, mTs).conteudo.servicos[0].postos[0].salario_centavos, 250000);
  assert.equal(modeloNoBanco(db, mTs).conteudo.validade_dias, 45);
  semProibidos(modeloNoBanco(db, mTs).conteudo);
  assert.equal((await alterar(db, "u-g", mTs, { arquivar: true })).status, 200);
  assert.deepEqual(db.tabelas.propostas, antigas);
  assert.equal(proposta(db, ts).conteudo.servicos[0].postos[0].salario_centavos, 183740);
  assert.equal((await chamar(db, "u-g", rotaId.GET, { id: ts })).status, 200);
  const logs = db.tabelas.audit_logs.filter((l: any) => l.entidade === "proposta_modelos_salvos").map((l: any) => [l.acao, l.detalhes.conteudo_atualizado]);
  assert.deepEqual(logs.slice(2), [["proposta_modelo_alterado", true], ["proposta_modelo_arquivado", false]]);
});
await caso("NOME repetido entre os ativos da mesma modalidade (mesmo com outra caixa e espaços) = 409, na criação e ao renomear; a outra modalidade aceita; corrida do índice (23505) vira 409", async () => {
  const { db, ts, mot, mTs } = await cenario();
  assert.equal((await salvar(db, "u-g", { proposta_id: ts, nome: "  zztest LIMPEZA campinas " })).status, 409);
  assert.equal((await salvar(db, "u-g", { proposta_id: mot, nome: "ZZTEST Limpeza Campinas" })).status, 201);
  const segundo = await salvar(db, "u-g", { proposta_id: ts, nome: "ZZTEST Portaria" });
  assert.equal(segundo.status, 201);
  assert.equal((await alterar(db, "u-g", segundo.body.data.id, { nome: "ZZTEST limpeza campinas" })).status, 409);
  assert.equal((await alterar(db, "u-g", mTs, { nome: "ZZTEST Limpeza Campinas", convencao: null, data_base: null })).status, 200, "manter o próprio nome");
  assert.deepEqual([modeloNoBanco(db, mTs).convencao, modeloNoBanco(db, mTs).data_base], [null, null]);
  db.falhas["proposta_modelos_salvos.insert"] = { code: "23505", message: "duplicate key" };
  assert.equal((await salvar(db, "u-g", { proposta_id: ts, nome: "ZZTEST corrida" })).status, 409);
  delete db.falhas["proposta_modelos_salvos.insert"];
});
await caso("ARQUIVADO some da lista, não pode ser lido nem alterado, e o nome fica livre; não existe DELETE", async () => {
  const { db, ts, mTs } = await cenario();
  assert.equal((await alterar(db, "u-g", mTs, { arquivar: true })).status, 200);
  assert.equal(modeloNoBanco(db, mTs).ativo, false);
  assert.deepEqual((await listar(db, "u-g", "TS")).body.data, []);
  assert.equal((await obter(db, "u-g", mTs)).status, 404);
  assert.equal((await alterar(db, "u-g", mTs, { nome: "x" })).status, 409);
  assert.equal((await salvar(db, "u-g", { proposta_id: ts, nome: "ZZTEST Limpeza Campinas" })).status, 201);
  assert.equal("DELETE" in rotaModelo || "DELETE" in rotaModelos, false);
});
await caso("RECUSAS: proposta inexistente (404), R&S (400), outra modalidade ao atualizar (400), serviço fechado (422), id inválido (404), falha de leitura (500): nada é gravado", async () => {
  const { db, ts, mot, mTs } = await cenario();
  const n = () => db.tabelas.proposta_modelos_salvos.length;
  const antes = n();
  assert.equal((await salvar(db, "u-g", { proposta_id: crypto.randomUUID(), nome: "a" })).status, 404);
  db.tabelas.propostas.push({ ...structuredClone(proposta(db, ts)), id: "99999999-9999-4999-8999-999999999999", modelo: "RS" });
  assert.equal((await salvar(db, "u-g", { proposta_id: "99999999-9999-4999-8999-999999999999", nome: "a" })).status, 400);
  assert.equal((await alterar(db, "u-g", mTs, { proposta_id: mot })).status, 400);
  proposta(db, ts).conteudo = { servicos: [{ modo: "fechado", nome: "Jardim", fechado: { descricao: "x", custo_centavos: 1000 } }] };
  assert.equal((await salvar(db, "u-g", { proposta_id: ts, nome: "a" })).status, 422);
  assert.equal((await obter(db, "u-g", "nao-e-uuid")).status, 404);
  assert.equal((await alterar(db, "u-g", crypto.randomUUID(), { nome: "a" })).status, 404);
  db.falhas["proposta_modelos_salvos.select"] = "banco fora";
  assert.equal((await listar(db, "u-g", "TS")).status, 500);
  assert.equal(n(), antes);
});

// ═══ Telas (as chamadas vão para as ROTAS reais sobre o banco em memória) ═══
let dbTela = novoDb();
let usuarioTela = "u-g";
let enviados: { url: string; metodo: string; corpo: any }[] = [];
(globalThis as any).fetch = async (url: string, init?: RequestInit) => {
  const u = new URL(String(url), "http://x");
  const metodo = init?.method ?? "GET";
  const corpo = init?.body ? JSON.parse(String(init.body)) : undefined;
  enviados.push({ url: u.pathname + u.search, metodo, corpo });
  const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
  const doModelo = /^\/api\/comercial\/propostas\/modelos\/([^/]+)$/.exec(u.pathname);
  const alvo = u.pathname === "/api/comercial/propostas/modelos" ? (metodo === "POST" ? rotaModelos.POST : rotaModelos.GET)
    : doModelo ? (metodo === "PATCH" ? rotaModelo.PATCH : rotaModelo.GET)
    : u.pathname === "/api/comercial/propostas/ts/previa" ? rotaPrevia.POST : null;
  if (alvo) {
    const r = await chamar(dbTela, usuarioTela, alvo as any, { metodo, url: u.href, corpo, id: doModelo?.[1] });
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
  }
  if (u.pathname === "/api/comercial/propostas/empresas") return json({ data: [{ id: EMP_TESTE, nome: "ZZTEST cliente teste", contatos: [{ id: "c1", nome: "ZZTEST Contato", cargo: null, principal: true }], teste: true }] });
  if (u.pathname.endsWith("/prefill")) return json({ data: { contato: { nome: "ZZTEST Contato", cargo: null }, cnpj: "11222333000181", cidade: "Campinas", endereco: null } });
  return json({ data: [] });
};
const esperar = (ms = 80) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const porData = (r: TestRenderer.ReactTestRenderer, attr: string, valor?: string) => r.root.findAll((n) => typeof n.type === "string" && (valor === undefined ? n.props[attr] !== undefined : n.props[attr] === valor));
const campo = (r: TestRenderer.ReactTestRenderer, c: string) => porData(r, "data-campo", c)[0];
const txt = (n: TestRenderer.ReactTestInstance): string => n.children.map((c) => (typeof c === "string" ? c : txt(c))).join("");
const botao = (r: TestRenderer.ReactTestRenderer, t: string) => r.root.findAll((n) => n.type === "button" && txt(n).includes(t))[0];
const clicar = async (b: TestRenderer.ReactTestInstance | undefined) => { assert.ok(b, "botão existe"); await act(async () => { b!.props.onClick(); }); await esperar(); };
const digitar = async (n: TestRenderer.ReactTestInstance, value: string) => { await act(async () => { n.props.onChange({ target: { value } }); }); await esperar(); };
async function montar(el: React.ReactElement) {
  let r!: TestRenderer.ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(el); });
  await esperar();
  return r;
}
async function prepararTela() {
  const c = await cenario();
  dbTela = c.db; usuarioTela = "u-g"; enviados = [];
  return c;
}

await caso("TELA nova proposta: escolher o modelo carrega serviços, validade e textos, mantém o que é do cliente (contato e CNPJ da empresa escolhida), traz a supervisão do modelo e mostra o aviso de data-base; tudo continua editável", async () => {
  const { mTs } = await prepararTela();
  modeloNoBanco(dbTela, mTs).data_base = "2020-01-01";
  const r = await montar(React.createElement(PropostaNovaClient, { meuNome: "Olver", gestor: true }));
  await clicar(botao(r, "ZZTEST cliente teste"));
  assert.equal(porData(r, "data-seletor-modelo").length, 0, "no R&S não há seletor");
  await clicar(porData(r, "data-modelo", "TS")[0]);
  await digitar(campo(r, "supervisao_tecnica"), "ZZTEST supervisor deste cliente");
  const cnpj = campo(r, "cliente_cnpj").props.value;
  assert.match(cnpj, /11\.222\.333/);
  await digitar(campo(r, "modelo_salvo"), mTs);
  await esperar(600);
  assert.equal(campo(r, "nome_servico").props.value, "Limpeza");
  assert.equal(campo(r, "funcao").props.value, "Auxiliar de Limpeza");
  assert.equal(campo(r, "efetivos").props.value, "2");
  assert.equal(campo(r, "cliente_cnpj").props.value, cnpj);
  assert.equal(campo(r, "supervisao_tecnica").props.value, "ZZTEST Supervisão do modelo");
  assert.match(txt(porData(r, "data-aviso-modelo")[0]), /data-base anterior a .*confira salários e adicionais/);
  assert.equal(porData(r, "data-total-mensal").length, 1, "o valor vem da prévia do servidor");
  await digitar(campo(r, "efetivos"), "3");
  assert.equal(campo(r, "efetivos").props.value, "3");
  assert.equal(modeloNoBanco(dbTela, mTs).conteudo.servicos[0].postos[0].efetivos, 2, "editar a proposta não muda o modelo");
  await act(async () => { r.unmount(); });
});
await caso("TELA nova proposta: modelo SEM supervisão não apaga a que já foi digitada (TS e MOT); o modelo aceita o campo vazio", async () => {
  const { mTs, mMot } = await prepararTela();
  delete modeloNoBanco(dbTela, mTs).conteudo.supervisao_tecnica;
  modeloNoBanco(dbTela, mMot).conteudo.supervisao_tecnica = "";
  const r = await montar(React.createElement(PropostaNovaClient, { meuNome: "Olver", gestor: true }));
  await clicar(botao(r, "ZZTEST cliente teste"));
  for (const [modalidade, id] of [["TS", mTs], ["MOT", mMot]] as const) {
    await clicar(porData(r, "data-modelo", modalidade)[0]);
    await digitar(campo(r, "supervisao_tecnica"), "ZZTEST digitada");
    await digitar(campo(r, "modelo_salvo"), id);
    assert.equal(campo(r, "supervisao_tecnica").props.value, "ZZTEST digitada", modalidade);
  }
  await act(async () => { r.unmount(); });
});
await caso("TELA salvar como modelo: cria um novo e atualiza um existente; só manda o id da proposta e os dados do modelo (nunca conteúdo)", async () => {
  const { ts, mTs } = await prepararTela();
  const mensagens: string[] = [];
  const r = await montar(React.createElement(ModalSalvarModelo, { propostaId: ts, modelo: "TS", onClose: () => {}, onSalvo: (m: string) => mensagens.push(m) }));
  await digitar(campo(r, "nome_modelo"), "ZZTEST da tela");
  await digitar(campo(r, "convencao"), "ZZTEST convenção");
  await clicar(porData(r, "data-confirmar-modelo")[0]);
  assert.deepEqual(mensagens, ['Modelo "ZZTEST da tela" salvo.']);
  const post = enviados.find((e) => e.metodo === "POST")!;
  assert.deepEqual(post.corpo, { proposta_id: ts, nome: "ZZTEST da tela", convencao: "ZZTEST convenção", data_base: null });
  await digitar(campo(r, "modelo_alvo"), mTs);
  assert.equal(campo(r, "nome_modelo").props.value, "ZZTEST Limpeza Campinas");
  assert.equal(campo(r, "data_base").props.value, "2026-01-01");
  await clicar(porData(r, "data-confirmar-modelo")[0]);
  assert.equal(enviados.find((e) => e.metodo === "PATCH")!.url, `/api/comercial/propostas/modelos/${mTs}`);
  assert.match(mensagens[1], /atualizado a partir desta proposta/);
  await act(async () => { r.unmount(); });
});
await caso("TELA de gestão: lista os ativos, renomeia e arquiva (com confirmação); o arquivado some", async () => {
  const { mTs, mMot } = await prepararTela();
  const r = await montar(React.createElement(ModelosSalvosAdmin));
  assert.equal(porData(r, "data-modelo-salvo").length, 2);
  const linha = (id: string) => porData(r, "data-modelo-salvo", id)[0];
  const botaoDe = (id: string, t: string) => linha(id).findAll((n) => n.type === "button" && txt(n) === t)[0];
  await clicar(botaoDe(mTs, "Editar"));
  await digitar(campo(r, "nome_modelo"), "ZZTEST renomeado");
  await clicar(botaoDe(mTs, "Salvar"));
  assert.equal(modeloNoBanco(dbTela, mTs).nome, "ZZTEST renomeado");
  await clicar(botaoDe(mMot, "Arquivar"));
  assert.equal(modeloNoBanco(dbTela, mMot).ativo, true, "sem confirmar, nada muda");
  await clicar(botaoDe(mMot, "Sim, arquivar"));
  assert.equal(modeloNoBanco(dbTela, mMot).ativo, false);
  assert.equal(porData(r, "data-modelo-salvo").length, 1);
  await act(async () => { r.unmount(); });
});
await caso("TELA: sem modelos cadastrados (ou com a lista indisponível) a nova proposta segue como sempre", async () => {
  dbTela = novoDb(); usuarioTela = "u-g";
  const r = await montar(React.createElement(PropostaNovaClient, { meuNome: "Olver", gestor: true }));
  await clicar(botao(r, "ZZTEST cliente teste"));
  await clicar(porData(r, "data-modelo", "TS")[0]);
  assert.equal(porData(r, "data-seletor-modelo").length, 0);
  assert.equal(campo(r, "nome_servico").props.value, (camposTsPadrao().itens[0] as any).nome);
  await act(async () => { r.unmount(); });
});

console.log(`\n${total} casos OK${process.exitCode ? " (houve FALHAS)" : ""}`);
