// Liberação de MOT e TS para quem escreve em Propostas (vendedores inclusive), em empresa REAL; o que continua só da diretoria; e o modo de TESTE permanente (R&S, MOT e TS). As rotas reais rodam contra o banco em memória
// do harness: nada toca o Supabase, nenhum número real é gasto, nada de IA nem de e-mail.
// Rodar: HARNESS_COMPONENTES_REAIS=1 node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-propostas-liberacao.mts
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { extractTextItems, getDocumentProxy } from "unpdf";
import * as rotaLista from "@/app/api/comercial/propostas/route";
import * as rotaId from "@/app/api/comercial/propostas/[id]/route";
import * as rotaSit from "@/app/api/comercial/propostas/[id]/situacao/route";
import * as rotaPdf from "@/app/api/comercial/propostas/[id]/pdf/route";
import * as rotaPreviaMot from "@/app/api/comercial/propostas/mot/previa/route";
import * as rotaPreviaTs from "@/app/api/comercial/propostas/ts/previa/route";
import * as rotaEmpresas from "@/app/api/comercial/propostas/empresas/route";
import * as rotaPainel from "@/app/api/comercial/propostas/painel/route";
import * as rotaParMot from "@/app/api/comercial/propostas/mot/parametros/route";
import * as rotaParTs from "@/app/api/comercial/propostas/ts/parametros/route";
import * as rotaModelos from "@/app/api/comercial/propostas/modelos/route";
import * as rotaModeloId from "@/app/api/comercial/propostas/modelos/[id]/route";
import * as rotaContatos from "@/app/api/comercial/propostas/empresas/[id]/contatos/route";
import { hojeSaoPaulo } from "@/lib/comercial";
import { MODELOS_ATIVOS } from "@/lib/propostas";
import { MENSAGEM_MODELO_INDISPONIVEL } from "@/lib/propostaModelos";
import { PARAMETROS_MOT_INICIAIS } from "@/lib/propostaMotCalculo";
import { PARAMETROS_TS_INICIAIS } from "@/lib/propostaTsCalculo";
import { PDF_TS_DISPONIVEL } from "@/lib/propostaTs";
import { criarDb } from "../scripts/harness-mot/memdb.mjs";

for (const k of ["HARNESS_PROPOSTA_MOT", "HARNESS_PROPOSTA_TS"]) delete process.env[k];

let total = 0;
async function caso(nome: string, fn: () => Promise<void> | void) {
  try { await fn(); total++; console.log(`OK    ${nome}`); }
  catch (e) { console.log(`FALHA ${nome}\n      ${(e as Error).message.split("\n").join("\n      ")}`); process.exitCode = 1; }
}

const U = "11111111-1111-4111-8111-111111111111";
const G = "33333333-3333-4333-8333-333333333333", DC = "44444444-4444-4444-8444-444444444444", SUP = "77777777-7777-4777-8777-777777777777";
const SUP2 = "88888888-8888-4888-8888-000000000001", SEM = "88888888-8888-4888-8888-000000000002", BLOQ = "88888888-8888-4888-8888-000000000003", ACOMP = "88888888-8888-4888-8888-000000000004";
const MODELO_ID = "99999999-9999-4999-8999-000000000001";
const EMP = "55555555-5555-4555-8555-000000000001", EMP_TESTE = "55555555-5555-4555-8555-000000000002";
const HOJE = hojeSaoPaulo();
const ANO = Number(HOJE.slice(0, 4));
const AA = String(ANO).slice(-2);
const SEMENTE = 71;

function linha(a: Record<string, unknown>, numero: string, teste: boolean, db: any) {
  const agora = new Date().toISOString();
  const nova = {
    id: crypto.randomUUID(), numero, modelo: a.p_modelo, ano: ANO, sequencial: db.tabelas.propostas.length + 1, revisao_atual: 0, situacao: "rascunho", unidade_id: a.p_unidade_id, vendedor_id: a.p_vendedor_id,
    empresa_visitada_id: a.p_empresa_visitada_id, oportunidade_id: a.p_oportunidade_id, cliente_nome: a.p_cliente_nome, aos_cuidados: a.p_aos_cuidados, conteudo: a.p_conteudo,
    template_versao: a.p_template_versao, validade_dias: a.p_validade_dias, validade_ate: null, valor_estimado: null, enviada_em: null, created_at: agora, updated_at: agora, teste,
  };
  db.tabelas.propostas.push(nova);
  return { data: structuredClone(nova), error: null };
}
const quatro = (n: number) => String(n).padStart(4, "0");
const ultima = (db: any, tabela: string) => ({ data: db.tabelas[tabela].slice(-1).map((l: any) => structuredClone(l)), error: null });

function novoDb() {
  const perfil = (id: string, user_id: string, nome: string, nivel: string, comercial: boolean) => ({ id, user_id, nome_completo: nome, email: `${user_id}@salmazos.com.br`, telefone: "(19) 99999-0000", cargo: "Cargo", nivel_acesso: nivel, unidade_id: U, acesso_todas_unidades: nivel !== "supervisor", perfil_comercial: comercial, ativo: true });
  const db: any = criarDb({
    analistas_perfil: [
      perfil(G, "u-g", "Gabriela Torres", "superuser", false), // diretoria SEM perfil comercial: sem Funil
      perfil(DC, "u-dc", "Diretora Comercial", "diretoria", true), // com Funil
      perfil(SUP, "u-sup", "Sergio Prado", "supervisor", true), // vendedor/supervisão: não é diretoria
      perfil(SUP2, "u-sup2", "Vera Lima", "supervisor", true), // outro vendedor da mesma unidade
      perfil(SEM, "u-sem", "Sem Aba", "analista", false), // sem a aba Propostas
      perfil(BLOQ, "u-bloq", "Bruno Bloqueado", "supervisor", true), // perfil comercial, mas com a aba bloqueada
      perfil(ACOMP, "u-acomp", "Diretora Que Acompanha", "diretoria", false), // só acompanha: não escreve
    ],
    usuario_acesso_customizado: [{ analista_perfil_id: G, chave_aba: "comercial_propostas", liberado: true }, { analista_perfil_id: BLOQ, chave_aba: "comercial_propostas", liberado: false }],
    proposta_modelos_salvos: [],
    empresas_visitadas: [{ id: EMP, nome: "Pastifício Selmi", cliente_id: null, unidade_id: U }, { id: EMP_TESTE, nome: "Cliente de homologação", cliente_id: null, unidade_id: U }],
    empresas_teste: [{ empresa_id: EMP_TESTE, marcado_por: G, created_at: "2026-11-20T10:00:00Z" }],
    clientes: [], empresa_contatos: [], oportunidades: [], lembretes: [], oportunidade_interacoes: [], propostas: [], proposta_revisoes: [], proposta_historico: [], audit_logs: [],
    proposta_contador_unico: [{ ano: ANO, ultimo: SEMENTE }], proposta_contadores_teste: [],
    proposta_mot_parametros: [{ id: "m1", vigente_desde: "2026-01-01", ...PARAMETROS_MOT_INICIAIS }],
    proposta_ts_parametros: [{ id: "t1", vigente_desde: "2026-01-01", ...PARAMETROS_TS_INICIAIS, ganho_padrao_bp: 3000, ganho_minimo_bp: 2000 }],
  });
  db.rpcs = {
    criar_proposta: (a: any, d: any) => {
      const c = d.tabelas.proposta_contador_unico[0];
      c.ultimo += 1;
      return linha(a, `${a.p_sigla}-${a.p_modelo === "RS" ? "" : `${a.p_modelo}-`}${quatro(c.ultimo)}/${AA}`, false, d);
    },
    criar_proposta_teste: (a: any, d: any) => {
      let c = d.tabelas.proposta_contadores_teste.find((x: any) => x.modelo === a.p_modelo);
      if (!c) { c = { modelo: a.p_modelo, ano: ANO, ultimo: 0 }; d.tabelas.proposta_contadores_teste.push(c); }
      c.ultimo += 1;
      return linha(a, `TESTE-${a.p_modelo === "RS" ? "" : `${a.p_modelo}-`}${quatro(c.ultimo)}/${AA}`, true, d);
    },
    parametros_mot_vigentes: (_a: unknown, d: any) => ultima(d, "proposta_mot_parametros"),
    parametros_ts_vigentes: (_a: unknown, d: any) => ultima(d, "proposta_ts_parametros"),
  };
  db.imutaveis = ["proposta_revisoes", "proposta_historico"];
  db.cascatas = { oportunidades: [{ tabela: "oportunidade_interacoes", col: "oportunidade_id" }] };
  return db;
}

async function chamar(db: any, usuario: string, fn: (...a: any[]) => Promise<Response>, { metodo = "GET", url = "http://x/api", corpo, id }: { metodo?: string; url?: string; corpo?: unknown; id?: string } = {}) {
  db.usuario = { id: usuario, email: `${usuario}@t.local`, app_metadata: { role: "analista" } };
  globalThis.__DB__ = db;
  globalThis.__PENDENTES__ = [];
  const req = Object.assign(new Request(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) }), { nextUrl: new URL(url) });
  const r = await fn(req, { params: Promise.resolve({ id }) });
  await Promise.all(globalThis.__PENDENTES__ ?? []);
  const tipo = r.headers.get("content-type") ?? "";
  return { status: r.status, body: (tipo.includes("json") ? await r.json() : new Uint8Array(await r.arrayBuffer())) as any };
}

type M = "RS" | "MOT" | "TS";
const conteudo = (m: M, salario = 200000): Record<string, unknown> =>
  m === "RS" ? {}
  : m === "MOT" ? { funcoes: [{ area: "OPERACIONAL", descricao: null, salario_centavos: salario, jornada: "Conforme CCT", horario: "Turno A" }] }
  : { servicos: [{ modo: "postos", nome: "Limpeza", postos: [{ funcao: "Auxiliar de Limpeza", escala: "44h", horas_mensais: 220, efetivos: 2, salario_centavos: salario }] }] };

const criar = (db: any, u: string, m: M, empresa: string) => chamar(db, u, rotaLista.POST, { metodo: "POST", corpo: { modelo: m, empresa_visitada_id: empresa, conteudo: conteudo(m) } });
const proposta = (db: any, id: string) => db.tabelas.propostas.find((p: any) => p.id === id);
const editar = (db: any, u: string, id: string, corpo: Record<string, unknown>) => chamar(db, u, rotaId.PATCH, { metodo: "PATCH", id, corpo: { updated_at: proposta(db, id).updated_at, ...corpo } });
const enviar = (db: any, u: string, id: string, extra: Record<string, unknown> = {}) => chamar(db, u, rotaSit.POST, { metodo: "POST", id, corpo: { para: "enviada", ...extra } });
const detalhe = (db: any, u: string, id: string) => chamar(db, u, rotaId.GET, { id });
const pdf = (db: any, u: string, id: string, rev?: number) => chamar(db, u, rotaPdf.GET, { id, url: `http://x/api${rev === undefined ? "" : `?rev=${rev}`}` });
const previaMot = (db: any, u: string) => chamar(db, u, rotaPreviaMot.POST, { metodo: "POST", corpo: { salarios_centavos: [200000] } });
const previaTs = (db: any, u: string, extra: Record<string, unknown> = {}) => chamar(db, u, rotaPreviaTs.POST, { metodo: "POST", corpo: { conteudo: conteudo("TS"), ...extra } });
const listar = (db: any, u: string, q = "") => chamar(db, u, rotaLista.GET, { url: `http://x/api${q}` });
const real = (db: any) => db.tabelas.proposta_contador_unico[0].ultimo;
const rpcs = (db: any, nome: string) => db.consultas.filter((q: any) => q.tabela === nome);
const escritasNoFunil = (db: any) => db.consultas.filter((q: any) => ["oportunidades", "lembretes", "oportunidade_interacoes"].includes(q.tabela) && q.op !== "select");

async function paginas(bytes: Uint8Array): Promise<string[][]> {
  const { items } = await extractTextItems(await getDocumentProxy(new Uint8Array(bytes)));
  return items.map((p) => p.map((i) => i.str));
}
const temMarca = async (bytes: Uint8Array) => (await paginas(bytes)).every((p) => p.includes("TESTE"));
const semMarca = async (bytes: Uint8Array) => (await paginas(bytes)).every((p) => !p.some((s) => s.includes("TESTE")));

// ═══ Travas que NÃO mudam ═══
await caso("MODELOS_ATIVOS segue ['RS'] e o interruptor de emergência do TS segue ligado (PDF_TS_DISPONIVEL); nenhuma chave de harness neste teste", () => {
  assert.deepEqual(MODELOS_ATIVOS, ["RS"]);
  assert.equal(PDF_TS_DISPONIVEL, true);
  assert.equal(process.env.HARNESS_PROPOSTA_MOT ?? process.env.HARNESS_PROPOSTA_TS, undefined);
});

// ═══ O que continua só da diretoria, e quem continua barrado ═══
const semGanho = (corpo: unknown, rotulo: string) => assert.doesNotMatch(JSON.stringify(corpo), /ganho|justificativa|custo_total|custo_unit|custo_posto|preco_unit|preco_calculado|encargos_sobre/, rotulo);

await caso("VENDEDOR não acessa os percentuais do MOT nem da Terceirização (ler e gravar 403, nada inserido) nem o painel de gestão", async () => {
  const db = novoDb();
  for (const [nome, rota] of [["MOT", rotaParMot], ["TS", rotaParTs]] as const) {
    const ler = await chamar(db, "u-sup", rota.GET);
    assert.equal(ler.status, 403, nome);
    assert.deepEqual(Object.keys(ler.body), ["error"]);
    assert.equal((await chamar(db, "u-sup", rota.POST, { metodo: "POST", corpo: { vigente_desde: HOJE } })).status, 403, nome);
  }
  assert.deepEqual([db.tabelas.proposta_mot_parametros.length, db.tabelas.proposta_ts_parametros.length], [1, 1]);
  assert.equal((await chamar(db, "u-sup", rotaPainel.GET)).status, 403);
});

await caso("VENDEDOR na TS: não informa ganho nem preço manual (403, nada criado nem número gasto); a prévia só traz preços; o ganho e as justificativas que já estejam gravados não saem em resposta nenhuma e sobrevivem à edição dele", async () => {
  const db = novoDb();
  const comGanho = { ...conteudo("TS"), ganho_bp: 5000 };
  const comManual = { servicos: [{ ...(conteudo("TS") as any).servicos[0], preco_manual_centavos: 100 }] };
  for (const c of [comGanho, comManual]) {
    assert.equal((await chamar(db, "u-sup", rotaLista.POST, { metodo: "POST", corpo: { modelo: "TS", empresa_visitada_id: EMP, conteudo: c } })).status, 403);
    assert.equal((await previaTs(db, "u-sup", { conteudo: c })).status, 403);
  }
  assert.deepEqual([db.tabelas.propostas.length, real(db)], [0, SEMENTE]);
  const previa = await previaTs(db, "u-sup");
  assert.equal(previa.status, 200, JSON.stringify(previa.body));
  semGanho(previa.body, "prévia");

  const criada = await criar(db, "u-sup", "TS", EMP);
  assert.equal(criada.status, 201, JSON.stringify(criada.body));
  const id = criada.body.data.id;
  semGanho(criada.body, "criação");
  Object.assign(proposta(db, id).conteudo, { ganho_bp: 5000, justificativa_ganho_minimo: "ZZTEST segredo" });
  const det = await detalhe(db, "u-sup", id);
  assert.equal(det.status, 200);
  semGanho(det.body, "detalhe");
  const ed = await editar(db, "u-sup", id, { conteudo: conteudo("TS", 250000) });
  assert.equal(ed.status, 200, JSON.stringify(ed.body));
  semGanho(ed.body, "edição");
  assert.deepEqual([proposta(db, id).conteudo.ganho_bp, proposta(db, id).conteudo.justificativa_ganho_minimo], [5000, "ZZTEST segredo"]);
  const env = await enviar(db, "u-sup", id);
  assert.equal(env.status, 200, JSON.stringify(env.body));
  semGanho(env.body, "envio");
  semGanho((await detalhe(db, "u-sup", id)).body, "detalhe da revisão");
});

await caso("VENDEDOR abaixo do ganho mínimo é recusado (422) na prévia da edição, ao salvar e ao enviar, mesmo mandando justificativa; nada muda e nada vai ao Funil", async () => {
  const db = novoDb();
  const id = (await criar(db, "u-sup", "TS", EMP)).body.data.id;
  proposta(db, id).conteudo.ganho_bp = 100; // abaixo do mínimo de 20%
  const antes = structuredClone(db.tabelas);
  for (const r of [await previaTs(db, "u-sup", { proposta_id: id }), await editar(db, "u-sup", id, { validade_dias: 60 }), await enviar(db, "u-sup", id)]) {
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.match(r.body.error, /Só a diretoria pode liberar/);
  }
  assert.equal((await editar(db, "u-sup", id, { conteudo: { ...conteudo("TS"), justificativa_ganho_minimo: "ZZTEST" } })).status, 422);
  assert.deepEqual(db.tabelas, antes);
});

for (const m of ["MOT", "TS"] as const) {
  await caso(`VENDEDOR não abre ${m} de outro vendedor nem de teste: detalhe, PDF, edição, envio e prévia de edição 404; a lista não mostra; empresa de teste não aceita (404)`, async () => {
    const db = novoDb();
    const id = (await criar(db, "u-sup2", m, EMP)).body.data.id;
    const teste = (await criar(db, "u-dc", m, EMP_TESTE)).body.data.id;
    proposta(db, teste).vendedor_id = SUP; // mesmo sendo "dele", a flag de teste esconde
    const antes = structuredClone(db.tabelas);
    for (const alvo of [id, teste]) {
      assert.equal((await detalhe(db, "u-sup", alvo)).status, 404);
      assert.equal((await pdf(db, "u-sup", alvo)).status, 404);
      assert.equal((await editar(db, "u-sup", alvo, { validade_dias: 60 })).status, 404);
      assert.equal((await enviar(db, "u-sup", alvo)).status, 404);
      if (m === "TS") assert.equal((await previaTs(db, "u-sup", { proposta_id: alvo })).status, 404);
    }
    assert.equal((await criar(db, "u-sup", m, EMP_TESTE)).status, 404);
    assert.deepEqual((await listar(db, "u-sup", "?teste=1")).body.data, []);
    assert.deepEqual(db.tabelas, antes);
  });
}

await caso("SEM a aba Propostas (sem perfil comercial, ou bloqueado) a API direta responde 403 em tudo; quem só acompanha (diretoria sem escrita) não cria nem pré-visualiza (403); nada é gravado", async () => {
  const db = novoDb();
  for (const u of ["u-sem", "u-bloq"]) {
    for (const m of ["MOT", "TS"] as const) assert.equal((await criar(db, u, m, EMP)).status, 403, `${u} ${m}`);
    for (const r of [await previaMot(db, u), await previaTs(db, u), await listar(db, u), await chamar(db, u, rotaEmpresas.GET), await chamar(db, u, rotaParTs.GET),
      await chamar(db, u, rotaModelos.GET, { url: "http://x/api?modelo=TS" }), await chamar(db, u, rotaModeloId.GET, { id: MODELO_ID })]) assert.equal(r.status, 403, u);
  }
  for (const m of ["MOT", "TS"] as const) assert.equal((await criar(db, "u-acomp", m, EMP)).status, 403, m);
  assert.equal((await previaMot(db, "u-acomp")).status, 403);
  assert.equal((await previaTs(db, "u-acomp")).status, 403);
  assert.deepEqual([db.tabelas.propostas.length, real(db)], [0, SEMENTE]);
  const id = (await criar(db, "u-sup", "MOT", EMP)).body.data.id;
  for (const u of ["u-sem", "u-bloq"]) for (const r of [await detalhe(db, u, id), await pdf(db, u, id), await enviar(db, u, id)]) assert.equal(r.status, 403, u);
  assert.equal(proposta(db, id).situacao, "rascunho");
});

await caso("MODELOS SALVOS: o vendedor lista e abre os de MOT e TS; não vê a tela de gestão, não cria, não altera nem arquiva (403, tabela intacta)", async () => {
  const db = novoDb();
  db.tabelas.proposta_modelos_salvos.push({ id: MODELO_ID, modelo: "MOT", nome: "ZZTEST modelo", convencao: null, data_base: null, ativo: true, updated_at: "2026-12-01T10:00:00Z", conteudo: conteudo("MOT") });
  const antes = structuredClone(db.tabelas.proposta_modelos_salvos);
  for (const m of ["MOT", "TS"]) assert.equal((await chamar(db, "u-sup", rotaModelos.GET, { url: `http://x/api?modelo=${m}` })).status, 200, m);
  const um = await chamar(db, "u-sup", rotaModeloId.GET, { id: MODELO_ID });
  assert.equal(um.status, 200, JSON.stringify(um.body));
  assert.equal(um.body.data.nome, "ZZTEST modelo");
  assert.equal((await chamar(db, "u-sup", rotaModelos.GET)).status, 403);
  const origem = (await criar(db, "u-sup", "MOT", EMP)).body.data.id;
  assert.equal((await chamar(db, "u-sup", rotaModelos.POST, { metodo: "POST", corpo: { proposta_id: origem, nome: "ZZTEST novo" } })).status, 403);
  assert.equal((await chamar(db, "u-sup", rotaModeloId.PATCH, { metodo: "PATCH", id: MODELO_ID, corpo: { nome: "ZZTEST outro" } })).status, 403);
  assert.deepEqual(db.tabelas.proposta_modelos_salvos, antes);
});

// ═══ Empresa REAL ═══
for (const m of ["MOT", "TS"] as const) {
  for (const [usuario, perfilId, comFunil, sigla, quem] of [["u-sup", SUP, true, "SP", "vendedor"], ["u-dc", DC, true, "DC", "diretoria COM perfil comercial"], ["u-g", G, false, "GT", "diretoria SEM perfil comercial"]] as const) {
    await caso(`REAL ${m}, ${quem}: prévia, criar (número real), revisar, PDF sem marca TESTE, enviar com valor do servidor, nova revisão e ${comFunil ? "Funil acompanhando" : "NADA no Funil"}`, async () => {
      const db = novoDb();
      const previa = m === "MOT" ? await previaMot(db, usuario) : await previaTs(db, usuario);
      assert.equal(previa.status, 200, JSON.stringify(previa.body));
      const criada = await criar(db, usuario, m, EMP);
      assert.equal(criada.status, 201, JSON.stringify(criada.body));
      const id = criada.body.data.id;
      assert.equal(criada.body.data.numero, `${sigla}-${m}-0072/${AA}`);
      assert.equal(criada.body.data.teste, false);
      assert.equal(real(db), SEMENTE + 1);
      assert.equal(db.tabelas.proposta_contadores_teste.length, 0);

      const ed = await editar(db, usuario, id, { conteudo: conteudo(m, 250000), aos_cuidados: "Ana" });
      assert.equal(ed.status, 200, JSON.stringify(ed.body));
      const rascunho = await pdf(db, usuario, id);
      assert.equal(rascunho.status, 200);
      assert.ok(await semMarca(rascunho.body), "PDF do rascunho sem TESTE");
      assert.equal(db.tabelas.oportunidades.length, 0, "rascunho não cria oportunidade");

      const env = await enviar(db, usuario, id, { valor_estimado: 1 });
      assert.equal(env.status, 200, JSON.stringify(env.body));
      const snap0 = db.tabelas.proposta_revisoes.find((r: any) => r.proposta_id === id && r.revisao === 0).conteudo;
      const valor0 = snap0.total_mensal_centavos / 100;
      assert.ok(valor0 > 1);
      assert.equal(proposta(db, id).valor_estimado, valor0, "o valor digitado é ignorado");
      if (comFunil) {
        assert.equal(db.tabelas.oportunidades.length, 1);
        const o = db.tabelas.oportunidades[0];
        assert.deepEqual([o.etapa, o.valor_estimado, o.vendedor_id, o.empresa_visitada_id], ["proposta_enviada", valor0, perfilId, EMP]);
        assert.equal(proposta(db, id).oportunidade_id, o.id);
        assert.deepEqual(db.tabelas.lembretes.map((l: any) => [l.tipo, l.status]), [["retorno", "pendente"]]);
      } else {
        assert.equal(escritasNoFunil(db).length, 0);
        assert.equal(db.tabelas.oportunidades.length, 0);
        assert.equal(proposta(db, id).oportunidade_id ?? null, null);
      }

      const rev = await editar(db, usuario, id, { conteudo: conteudo(m, 400000) });
      assert.equal(rev.status, 200, JSON.stringify(rev.body));
      assert.equal(proposta(db, id).revisao_atual, 1);
      const valor1 = db.tabelas.proposta_revisoes.find((r: any) => r.proposta_id === id && r.revisao === 1).conteudo.total_mensal_centavos / 100;
      assert.ok(valor1 > valor0);
      assert.equal(proposta(db, id).valor_estimado, valor1);
      if (comFunil) assert.equal(db.tabelas.oportunidades[0].valor_estimado, valor1);
      else assert.equal(escritasNoFunil(db).length, 0);
      for (const r of [0, 1]) {
        const p = await pdf(db, usuario, id, r);
        assert.equal(p.status, 200);
        assert.ok(await semMarca(p.body), `PDF da Rev. ${r} sem TESTE`);
      }
      // aparece na lista normal e no painel da diretoria; outro vendedor não vê
      assert.deepEqual((await listar(db, usuario)).body.data.map((x: any) => x.id), [id]);
      assert.equal((await chamar(db, "u-dc", rotaPainel.GET)).body.total, 1);
      assert.equal((await detalhe(db, "u-sup2", id)).status, 404);
    });
  }
}

// ═══ Modo de TESTE (permanente) ═══
for (const m of ["RS", "MOT", "TS"] as const) {
  await caso(`TESTE ${m} (permanente): diretoria cria, pré-visualiza, revisa, gera PDF com a marca TESTE e envia; contador próprio (o real não anda); NADA no Funil mesmo com perfil comercial`, async () => {
    const db = novoDb();
    if (m !== "RS") assert.equal((m === "MOT" ? await previaMot(db, "u-dc") : await previaTs(db, "u-dc")).status, 200);
    const criada = await criar(db, "u-dc", m, EMP_TESTE);
    assert.equal(criada.status, 201, JSON.stringify(criada.body));
    const id = criada.body.data.id;
    assert.equal(criada.body.data.numero, `TESTE-${m === "RS" ? "" : `${m}-`}0001/${AA}`);
    assert.equal(criada.body.data.teste, true);
    assert.equal(real(db), SEMENTE, "o contador real não anda");
    assert.equal((await editar(db, "u-dc", id, m === "RS" ? { aos_cuidados: "Ana" } : { conteudo: conteudo(m, 250000) })).status, 200);
    const rascunho = await pdf(db, "u-dc", id);
    assert.equal(rascunho.status, 200);
    assert.ok(await temMarca(rascunho.body), "marca em todas as páginas do rascunho");
    const env = await enviar(db, "u-dc", id, m === "RS" ? { valor_estimado: 3000 } : {});
    assert.equal(env.status, 200, JSON.stringify(env.body));
    assert.equal(proposta(db, id).situacao, "enviada");
    assert.equal((await editar(db, "u-dc", id, m === "RS" ? { aos_cuidados: "Bia" } : { conteudo: conteudo(m, 400000) })).status, 200);
    assert.equal(proposta(db, id).revisao_atual, 1);
    for (const r of [0, 1]) assert.ok(await temMarca((await pdf(db, "u-dc", id, r)).body), `marca na Rev. ${r}`);
    assert.equal(escritasNoFunil(db).length, 0);
    assert.deepEqual([db.tabelas.oportunidades.length, db.tabelas.lembretes.length, proposta(db, id).oportunidade_id ?? null], [0, 0, null]);
    assert.equal(real(db), SEMENTE);
    // o superuser sem perfil comercial também usa o modo de teste
    const outra = await criar(db, "u-g", m, EMP_TESTE);
    assert.equal(outra.status, 201);
    assert.equal(outra.body.data.numero, `TESTE-${m === "RS" ? "" : `${m}-`}0002/${AA}`);
  });
}
await caso("TESTE fica escondido: vendedor não vê na lista (nem com ?teste=1), no detalhe, no PDF nem a empresa de teste na busca; o gestor só vê com 'mostrar testes' e o painel não conta", async () => {
  const db = novoDb();
  const ids: string[] = [];
  for (const m of ["RS", "MOT", "TS"] as const) ids.push((await criar(db, "u-dc", m, EMP_TESTE)).body.data.id);
  // mesmo que a linha fosse do próprio vendedor, a flag de teste a esconde
  for (const id of ids) proposta(db, id).vendedor_id = SUP;
  for (const q of ["", "?teste=1"]) assert.deepEqual((await listar(db, "u-sup", q)).body.data, [], `lista do vendedor ${q}`);
  for (const id of ids) {
    assert.equal((await detalhe(db, "u-sup", id)).status, 404);
    assert.equal((await pdf(db, "u-sup", id)).status, 404);
  }
  const nomes = async (u: string) => (await chamar(db, u, rotaEmpresas.GET)).body.data.map((e: any) => e.nome);
  assert.deepEqual(await nomes("u-sup"), ["Pastifício Selmi"]);
  assert.ok((await nomes("u-dc")).includes("Cliente de homologação"));
  assert.deepEqual((await listar(db, "u-dc")).body.data, []);
  assert.deepEqual((await listar(db, "u-dc", "?teste=1")).body.data.map((x: any) => x.id).sort(), [...ids].sort());
  assert.equal((await chamar(db, "u-dc", rotaPainel.GET)).body.total, 0);
  assert.equal((await chamar(db, "u-dc", rotaPainel.GET, { url: "http://x/api?teste=1" })).body.total, 3);
});

// ═══ A DIRETORIA age em proposta de OUTRO vendedor (decisão do Ölver: o poder da diretoria é irrevogável) ═══
const OUTRA_U = "22222222-2222-4222-8222-222222222222";
const FORA = "88888888-8888-4888-8888-000000000005";
const contatos = (db: any, u: string, propostaId: string) => chamar(db, u, rotaContatos.GET, { id: EMP, url: `http://x/api?proposta_id=${propostaId}` });
const situacao = (db: any, u: string, id: string, corpo: Record<string, unknown>) => chamar(db, u, rotaSit.POST, { metodo: "POST", id, corpo });
const previaSalva = (db: any, u: string, m: M, id: string) =>
  m === "MOT" ? chamar(db, u, rotaPreviaMot.POST, { metodo: "POST", corpo: { salarios_centavos: [200000], proposta_id: id } }) : previaTs(db, u, { proposta_id: id });
const historico = (db: any, id: string) => db.tabelas.proposta_historico.filter((h: any) => h.proposta_id === id);
const auditadas = (db: any) => db.tabelas.audit_logs.filter((a: any) => a.acao === "proposta_acao_diretoria");
const nada = (r: { status: number; body: any }, rotulo: string) => assert.equal(r.status, 200, `${rotulo}: ${JSON.stringify(r.body)}`);

for (const m of ["RS", "MOT", "TS"] as const) {
  for (const [usuario, dirId, quem] of [["u-g", G, "superuser sem Funil"], ["u-dc", DC, "diretoria com Funil"], ["u-acomp", ACOMP, "diretoria que só acompanhava"]] as const) {
    await caso(`DIRETORIA ${m}, ${quem}: edita rascunho, envia, revisa, negocia e aceita proposta de vendedor; Funil e número continuam do vendedor; histórico e auditoria registram quem agiu`, async () => {
      const db = novoDb();
      const criada = await criar(db, "u-sup", m, EMP);
      const id = criada.body.data.id, numero = criada.body.data.numero;

      const det = await detalhe(db, usuario, id);
      nada(det, "detalhe");
      assert.deepEqual([det.body.podeEditar, det.body.somenteLeitura, det.body.agindoComoDiretoria, det.body.temFunil], [true, false, true, true]);
      nada(await contatos(db, usuario, id), "contatos");
      if (m !== "RS") nada(await previaSalva(db, usuario, m, id), "prévia da edição");

      nada(await editar(db, usuario, id, m === "RS" ? { aos_cuidados: "Ana" } : { conteudo: conteudo(m, 250000), aos_cuidados: "Ana" }), "editar rascunho");
      const h1 = historico(db, id).at(-1);
      assert.deepEqual([h1.de, h1.para, h1.autor_id], ["rascunho", "rascunho", dirId]);
      assert.match(h1.observacao, /Rascunho editado\. Ação da diretoria/);

      nada(await enviar(db, usuario, id, m === "RS" ? { valor_estimado: 3000 } : {}), "enviar");
      assert.equal(db.tabelas.oportunidades.length, 1, "uma oportunidade só");
      const opp = () => db.tabelas.oportunidades[0];
      assert.equal(opp().vendedor_id, SUP, "a oportunidade é do vendedor");
      assert.equal(opp().etapa, "proposta_enviada");
      assert.deepEqual(db.tabelas.lembretes.map((l: any) => l.vendedor_id), [SUP]);
      assert.ok(db.tabelas.oportunidade_interacoes.every((i: any) => i.autor_id === SUP));
      assert.equal(proposta(db, id).oportunidade_id, opp().id);
      const rev0 = db.tabelas.proposta_revisoes.find((r: any) => r.proposta_id === id && r.revisao === 0);
      assert.deepEqual([rev0.criado_por, rev0.vendedor_nome], [dirId, "Sergio Prado"]);
      assert.match(JSON.stringify(rev0.conteudo), /Sergio Prado/, "assinatura do vendedor");

      nada(await editar(db, usuario, id, m === "RS" ? { aos_cuidados: "Bia" } : { conteudo: conteudo(m, 400000) }), "revisar");
      const rev1 = db.tabelas.proposta_revisoes.find((r: any) => r.proposta_id === id && r.revisao === 1);
      assert.deepEqual([rev1.criado_por, rev1.vendedor_nome], [dirId, "Sergio Prado"]);
      if (m !== "RS") assert.equal(opp().valor_estimado, proposta(db, id).valor_estimado, "o valor do Funil acompanha a revisão");
      assert.equal((await pdf(db, usuario, id, 1)).status, 200);

      nada(await situacao(db, usuario, id, { para: "em_negociacao" }), "negociar");
      assert.equal(opp().etapa, "negociacao");
      nada(await situacao(db, usuario, id, { para: "aceita", observacao: "ZZTEST fechado" }), "aceitar");
      assert.deepEqual([opp().etapa, opp().vendedor_id], ["ganho", SUP]);
      assert.equal(db.tabelas.oportunidades.length, 1);

      const hist = historico(db, id);
      assert.equal(hist[0].autor_id, SUP, "a criação continua do vendedor");
      assert.ok(hist.slice(1).every((h: any) => h.autor_id === dirId && /Ação da diretoria/.test(h.observacao)), JSON.stringify(hist));
      assert.match(hist.at(-1).observacao, /ZZTEST fechado/);
      const trilha = auditadas(db);
      assert.deepEqual(trilha.map((a: any) => a.detalhes.acao), ["editar_rascunho", "mudar_situacao", "emitir_revisao", "mudar_situacao", "mudar_situacao"]);
      assert.ok(trilha.every((a: any) => a.entidade_id === id && a.detalhes.quem_agiu_id === dirId && a.detalhes.vendedor_id === SUP));
      assert.deepEqual([proposta(db, id).vendedor_id, proposta(db, id).numero], [SUP, numero]);
      assert.equal((await editar(db, usuario, id, { aos_cuidados: "x" })).status, 409, "aceita continua congelada também para a diretoria");
      nada(await detalhe(db, "u-sup", id), "o vendedor continua vendo");
    });
  }

  await caso(`DIRETORIA ${m}: recusada fecha a oportunidade do vendedor (reconectar em nome dele) e cancelada vale em rascunho`, async () => {
    const db = novoDb();
    const id = (await criar(db, "u-sup", m, EMP)).body.data.id;
    nada(await enviar(db, "u-dc", id, m === "RS" ? { valor_estimado: 3000 } : {}), "enviar");
    const det = await detalhe(db, "u-g", id);
    assert.equal(det.body.oportunidadeAbertaPropria, true, "a tela exige o motivo por causa do Funil do vendedor");
    nada(await situacao(db, "u-g", id, { para: "recusada", motivo_perda_categoria: "outro", motivo_perda: "ZZTEST" }), "recusar");
    assert.deepEqual([db.tabelas.oportunidades[0].etapa, db.tabelas.oportunidades[0].vendedor_id], ["perdido", SUP]);
    assert.deepEqual(db.tabelas.lembretes.filter((l: any) => l.tipo === "reconectar").map((l: any) => l.vendedor_id), [SUP]);
    const outra = (await criar(db, "u-sup", m, EMP)).body.data.id;
    nada(await situacao(db, "u-g", outra, { para: "cancelada" }), "cancelar");
    assert.deepEqual([proposta(db, outra).situacao, proposta(db, outra).vendedor_id], ["cancelada", SUP]);
  });

  await caso(`OUTRO VENDEDOR não mexe na ${m} alheia: detalhe, edição, situação e prévia 404; nada muda`, async () => {
    const db = novoDb();
    const id = (await criar(db, "u-sup", m, EMP)).body.data.id;
    const antes = structuredClone(db.tabelas);
    for (const r of [await detalhe(db, "u-sup2", id), await editar(db, "u-sup2", id, { aos_cuidados: "x" }), await situacao(db, "u-sup2", id, { para: "cancelada" })]) assert.equal(r.status, 404, JSON.stringify(r.body));
    if (m !== "RS") assert.equal((await previaSalva(db, "u-sup2", m, id)).status, 404);
    assert.deepEqual(db.tabelas, antes);
  });

  await caso(`DIRETORIA de OUTRA unidade sem acesso a todas: não vê nem edita a ${m} (404), nem lê os contatos; com acesso a todas, age`, async () => {
    const db = novoDb();
    db.tabelas.analistas_perfil.push({ id: FORA, user_id: "u-fora", nome_completo: "Diretora de Fora", email: "f@salmazos.com.br", telefone: null, cargo: null, nivel_acesso: "diretoria", unidade_id: OUTRA_U, acesso_todas_unidades: false, perfil_comercial: true, ativo: true });
    const id = (await criar(db, "u-sup", m, EMP)).body.data.id;
    const antes = structuredClone(db.tabelas);
    for (const r of [await detalhe(db, "u-fora", id), await editar(db, "u-fora", id, { aos_cuidados: "x" }), await enviar(db, "u-fora", id, { valor_estimado: 1 }), await contatos(db, "u-fora", id)]) assert.equal(r.status, 404, JSON.stringify(r.body));
    if (m !== "RS") assert.equal((await previaSalva(db, "u-fora", m, id)).status, 404);
    assert.deepEqual(db.tabelas, antes);
    db.tabelas.analistas_perfil.at(-1).acesso_todas_unidades = true;
    nada(await contatos(db, "u-fora", id), "contatos");
    nada(await editar(db, "u-fora", id, { aos_cuidados: "Ana" }), "editar");
    assert.equal(proposta(db, id).vendedor_id, SUP);
  });
}

await caso("FUNIL: dono SEM Funil continua sem Funil quando a diretoria (que tem Funil) envia e aceita a proposta dele", async () => {
  const db = novoDb();
  const id = (await criar(db, "u-g", "RS", EMP)).body.data.id;
  assert.equal((await detalhe(db, "u-dc", id)).body.temFunil, false);
  nada(await enviar(db, "u-dc", id, { valor_estimado: 3000 }), "enviar");
  nada(await situacao(db, "u-dc", id, { para: "aceita" }), "aceitar");
  assert.equal(escritasNoFunil(db).length, 0);
});

await caso("FUNIL: oportunidade aberta da própria diretoria na empresa barra o envio da proposta do vendedor (409) e nada muda nela", async () => {
  const db = novoDb();
  const id = (await criar(db, "u-sup", "RS", EMP)).body.data.id;
  db.tabelas.oportunidades.push({ id: "op-dc", vendedor_id: DC, empresa_visitada_id: EMP, unidade_id: U, etapa: "contato_feito", valor_estimado: null, servico_interesse: null, proxima_acao: "ZZTEST", proxima_acao_em: HOJE, updated_at: "2026-12-01T10:00:00Z" });
  const antes = structuredClone(db.tabelas.oportunidades);
  const r = await enviar(db, "u-dc", id, { valor_estimado: 3000 });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.deepEqual([db.tabelas.oportunidades, proposta(db, id).situacao, auditadas(db).length], [antes, "rascunho", 0]);
});

await caso("TESTE: a diretoria age na proposta de teste de outra pessoa da diretoria; sem Funil; vendedor segue sem ver", async () => {
  const db = novoDb();
  const id = (await criar(db, "u-dc", "RS", EMP_TESTE)).body.data.id;
  nada(await editar(db, "u-g", id, { aos_cuidados: "Ana" }), "editar");
  nada(await enviar(db, "u-g", id, { valor_estimado: 10 }), "enviar");
  assert.equal(escritasNoFunil(db).length, 0);
  assert.equal((await situacao(db, "u-sup", id, { para: "aceita" })).status, 404);
});

await caso("TS abaixo do ganho mínimo: a diretoria libera na proposta do vendedor (liberação no nome dela); o vendedor continua sem poder enviar (422)", async () => {
  const db = novoDb();
  const id = (await criar(db, "u-sup", "TS", EMP)).body.data.id;
  nada(await editar(db, "u-dc", id, { conteudo: { ...conteudo("TS"), ganho_bp: 100, justificativa_ganho_minimo: "ZZTEST liberado" } }), "liberar");
  assert.equal((await enviar(db, "u-sup", id)).status, 422);
  nada(await enviar(db, "u-dc", id), "enviar");
  assert.equal(db.tabelas.proposta_revisoes.at(-1).conteudo.liberacao_ganho.liberado_por_id, DC);
});

await caso("VENDEDOR na própria proposta: edição de rascunho não gera histórico, nem marca ou auditoria de diretoria", async () => {
  const db = novoDb();
  const id = (await criar(db, "u-sup", "RS", EMP)).body.data.id;
  assert.equal((await detalhe(db, "u-sup", id)).body.agindoComoDiretoria, false);
  nada(await editar(db, "u-sup", id, { aos_cuidados: "Ana" }), "editar");
  assert.equal(historico(db, id).length, 1);
  nada(await enviar(db, "u-sup", id, { valor_estimado: 3000 }), "enviar");
  assert.ok(historico(db, id).every((h: any) => !/diretoria/.test(h.observacao ?? "")));
  assert.equal(auditadas(db).length, 0);
});

console.log(`\n${total} casos OK${process.exitCode ? " (houve FALHAS)" : ""}`);
