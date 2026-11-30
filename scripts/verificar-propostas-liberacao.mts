// Liberação de MOT e TS para a diretoria/superuser, em empresa REAL, e o modo de TESTE permanente (R&S, MOT e TS). As rotas reais rodam contra o banco em memória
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
    ],
    usuario_acesso_customizado: [{ analista_perfil_id: G, chave_aba: "comercial_propostas", liberado: true }],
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

// ═══ Quem não é diretoria ═══
await caso("NÃO DIRETORIA (supervisão com perfil comercial): não cria MOT nem TS em empresa real (400) nem de teste (404), não pré-visualiza (400), não gasta número; o R&S segue como sempre", async () => {
  const db = novoDb();
  for (const m of ["MOT", "TS"] as const) {
    const r = await criar(db, "u-sup", m, EMP);
    assert.equal(r.status, 400, m);
    assert.equal(r.body.error, MENSAGEM_MODELO_INDISPONIVEL);
    assert.equal((await criar(db, "u-sup", m, EMP_TESTE)).status, 404, m);
  }
  for (const r of [await previaMot(db, "u-sup"), await previaTs(db, "u-sup")]) {
    assert.equal(r.status, 400);
    assert.equal(r.body.error, MENSAGEM_MODELO_INDISPONIVEL);
    assert.equal(r.body.data, undefined);
  }
  assert.equal(db.tabelas.propostas.length, 0);
  assert.equal(real(db), SEMENTE);
  const rs = await criar(db, "u-sup", "RS", EMP);
  assert.equal(rs.status, 201, JSON.stringify(rs.body));
  assert.equal(rs.body.data.numero, `SP-0072/${AA}`);
});
await caso("NÃO DIRETORIA: proposta MOT/TS que já fosse dele (ex.: quem deixou a diretoria) não é editada, nem só validade/A-C, nem pré-visualizada: 400 e nada é gravado", async () => {
  const db = novoDb();
  for (const m of ["MOT", "TS"] as const) {
    const criada = await criar(db, "u-dc", m, EMP);
    assert.equal(criada.status, 201, JSON.stringify(criada.body));
    const id = criada.body.data.id;
    proposta(db, id).vendedor_id = SUP;
    const antes = structuredClone(proposta(db, id));
    for (const corpo of [{ conteudo: conteudo(m, 300000) }, { validade_dias: 60 }, { aos_cuidados: "Outra pessoa" }]) {
      const r = await editar(db, "u-sup", id, corpo);
      assert.equal(r.status, 400, `${m} ${JSON.stringify(corpo)}`);
      assert.equal(r.body.error, MENSAGEM_MODELO_INDISPONIVEL);
    }
    assert.deepEqual(proposta(db, id), antes);
    if (m === "TS") assert.equal((await previaTs(db, "u-sup", { proposta_id: id })).status, 400);
  }
});

await caso("NÃO DIRETORIA dono de rascunho MOT/TS não marca como enviada (400): nada é gravado (situação, valor, revisão, histórico) e nada vai ao Funil, mesmo com perfil comercial; o R&S dele envia como sempre", async () => {
  const db = novoDb();
  for (const m of ["MOT", "TS"] as const) {
    const id = (await criar(db, "u-dc", m, EMP)).body.data.id;
    proposta(db, id).vendedor_id = SUP;
    const antes = structuredClone(db.tabelas);
    const consultas = db.consultas.length;
    const r = await enviar(db, "u-sup", id, { valor_estimado: 5000 });
    assert.equal(r.status, 400, `${m} ${JSON.stringify(r.body)}`);
    assert.equal(r.body.error, MENSAGEM_MODELO_INDISPONIVEL);
    assert.deepEqual(db.consultas.slice(consultas).filter((q: any) => q.op !== "select"), [], "nenhuma escrita");
    assert.deepEqual(db.tabelas, antes);
    assert.equal(proposta(db, id).situacao, "rascunho");
    assert.deepEqual([db.tabelas.oportunidades.length, db.tabelas.lembretes.length, db.tabelas.proposta_revisoes.length], [0, 0, 0]);
  }
  const rs = (await criar(db, "u-sup", "RS", EMP)).body.data.id;
  const env = await enviar(db, "u-sup", rs, { valor_estimado: 3000 });
  assert.equal(env.status, 200, JSON.stringify(env.body));
  assert.deepEqual([proposta(db, rs).situacao, proposta(db, rs).valor_estimado, db.tabelas.oportunidades.length, db.tabelas.lembretes.length], ["enviada", 3000, 1, 1]);
});

// ═══ Empresa REAL ═══
for (const m of ["MOT", "TS"] as const) {
  for (const [usuario, comFunil, sigla] of [["u-dc", true, "DC"], ["u-g", false, "GT"]] as const) {
    await caso(`REAL ${m}, diretoria ${comFunil ? "COM" : "SEM"} perfil comercial: prévia, criar (número real), revisar, PDF sem marca TESTE, enviar com valor do servidor, nova revisão e ${comFunil ? "Funil acompanhando" : "NADA no Funil"}`, async () => {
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
        assert.deepEqual([o.etapa, o.valor_estimado, o.vendedor_id, o.empresa_visitada_id], ["proposta_enviada", valor0, DC, EMP]);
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
      // aparece na lista normal e no painel; o vendedor não vê a proposta da diretoria
      assert.deepEqual((await listar(db, usuario)).body.data.map((x: any) => x.id), [id]);
      assert.equal((await chamar(db, usuario, rotaPainel.GET)).body.total, 1);
      assert.equal((await detalhe(db, "u-sup", id)).status, 404);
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

console.log(`\n${total} casos OK${process.exitCode ? " (houve FALHAS)" : ""}`);
