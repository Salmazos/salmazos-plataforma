// Verificação da Readmissão de funcionário desligado. Rotas reais contra o banco em memória do harness; nada toca produção.
// Não cobre o que só existe no Postgres (índice único parcial e trigger de supabase/migration_readmissao.sql).
// Rodar: node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-readmissao.mts
import assert from "node:assert/strict";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { congelarData, novoDb, logar, importar, chamar, auditoria } from "./harness-mot/ambiente.mjs";

congelarData();
const readmitir = await importar("src/app/api/funcionarios/[id]/readmitir/route.ts");
const enviar = await importar("src/app/api/admissoes/[id]/enviar-link/route.ts");
const publica = await importar("src/app/api/admissoes/token/[token]/route.ts");
const { DOCUMENTOS_PERMANENTES, CAMPOS_NAO_COPIADOS, lerReadmissao } = await importar("src/lib/readmissao.ts");

let n = 0;
const ok = async (nome: string, fn: () => Promise<void>) => { await fn(); n++; console.log(`OK ${nome}`); };
const id = (x: string) => `cccccccc-0000-4000-8000-${x.padStart(12, "0")}`;
const F = id("f1"), ADM = id("a1"), CAND = id("c1"), VAGA = id("b1"), CLI = id("d1"), CLI_U2 = id("d2");
const t = (db: any, nome: string): any[] => db.tabelas[nome] ?? [];

const TIPOS_ANTIGOS = [...DOCUMENTOS_PERMANENTES, "comprovante_endereco", "cnh", "cnh_verso", "ctps_todas_paginas", "caderneta_vacinacao", "frequencia_escolar", "aso_admissional"];
const BANCARIOS = { banco: "ZZ Banco", agencia: "1", conta: "2", tipo_conta: "corrente", pix: "zz", deseja_portabilidade_salario: true, banco_portabilidade: "x", agencia_portabilidade: "3", conta_portabilidade: "4", tipo_conta_portabilidade: "corrente" };
const SITUACAO = { recebendo_seguro_desemprego: true, primeiro_emprego: false, trabalhou_empresa_antes: false, aposentado: false, dependente_ir: true, dependente_salario_familia: true, tera_adiantamento: true };

function cenario() {
  const db = novoDb(); logar(db, "dir");
  let tk = 0;
  db.padroes = { admissoes: () => ({ token: `zz-token-${++tk}`, status: "aguardando_candidato" }), admissao_documentos: () => ({ status: "pendente", storage_path: null }) };
  db.cascatas = { admissoes: ["admissao_documentos", "admissao_dados_pessoais", "admissao_dependentes"].map((tabela) => ({ tabela, col: "admissao_id" })) };
  db.tabelas.clientes.push({ id: CLI, nome: "ZZTEST Cliente Novo", unidade_id: "U1", ativo: true }, { id: CLI_U2, nome: "ZZTEST Cliente U2", unidade_id: "U2", ativo: true });
  db.tabelas.candidatos = [{ id: CAND, nome_completo: "ZZTEST Readmitida", email: "zztest@example.com", telefone: "19999999999", cargo_pretendido: null, status_alocacao: "disponivel" }];
  db.tabelas.vagas = [{ id: VAGA, titulo: "ZZTEST Vaga Antiga", slug: "zztest-vaga-antiga", tipo_servico: "terceirizacao", status: "fechada" }];
  db.tabelas.candidatos_vagas = [];
  db.tabelas.admissoes = [{ id: ADM, candidato_id: CAND, vaga_id: VAGA, unidade_id: "U1", status: "aprovada", token: "zz-antigo", criado_em: "2025-01-10T00:00:00Z", lgpd_aceite_em: "2025-01-11T00:00:00Z" }];
  db.tabelas.funcionarios.push({ id: F, nome_completo: "ZZTEST Readmitida", status: "desligado", admissao_id: ADM, unidade_id: "U1", cliente_id: "C1" });
  db.tabelas.admissao_dados_pessoais = [{ id: "dp1", admissao_id: ADM, nome_completo: "ZZTEST Readmitida", cpf: "00000000000", sexo: "M", endereco_cidade: "Monte Mor", data_exame_admissional: "2025-01-09", ...BANCARIOS, ...SITUACAO }];
  db.tabelas.admissao_dependentes = [{ id: "dep1", admissao_id: ADM, nome: "ZZTEST Filho", parentesco: "filho", data_nascimento: "2020-01-01" }];
  db.tabelas.admissao_documentos = TIPOS_ANTIGOS.map((tipo, i) => ({ id: `doc-${i}`, admissao_id: ADM, tipo_documento: tipo, status: i % 2 ? "aprovado" : "enviado", storage_path: `${ADM}/${tipo}/arq.jpg`, obrigatorio: true }));
  db.arquivos = Object.fromEntries(db.tabelas.admissao_documentos.map((d: any) => [d.storage_path, Buffer.from(d.tipo_documento)]));
  return db;
}

const corpo = (extra: Record<string, unknown> = {}) => ({ cliente_id: CLI, tipo_servico: "mao_obra_temporaria", funcao: "ZZTEST Operador", salario: 2000, tipo_salario: "mensal", horario_trabalho: "08h às 17h", turno: "Turno B", data_admissao: "2026-10-12", entidade_contratante: "recrutamento_selecao_terceirizacao", ...extra });
const chamarReadmitir = (extra: Record<string, unknown> = {}, funcionario = F) => chamar(readmitir.POST, { metodo: "POST", params: { id: funcionario }, corpo: corpo(extra) });
const retrato = (db: any) => JSON.stringify({
  f: t(db, "funcionarios"), a: t(db, "admissoes").filter((x) => x.id === ADM), r: t(db, "rescisoes"),
  d: t(db, "admissao_documentos").filter((x) => x.admissao_id === ADM), dp: t(db, "admissao_dados_pessoais").filter((x) => x.admissao_id === ADM),
  dep: t(db, "admissao_dependentes").filter((x) => x.admissao_id === ADM),
});
const contagem = (db: any) => ["vagas", "candidatos_vagas", "admissoes", "admissao_documentos", "admissao_dados_pessoais", "admissao_dependentes"].map((x) => t(db, x).length).join(",") + "," + Object.keys(db.arquivos).length;

await ok("caminho feliz: vaga fechada + candidatura + admissão nova, cadastro antigo intacto", async () => {
  const db = cenario();
  const antes = retrato(db);
  const r = await chamarReadmitir();
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  assert.equal(retrato(db), antes, "nada do vínculo antigo muda");
  const nova = t(db, "admissoes").find((a) => a.id === r.corpo.data.admissaoId);
  assert.equal(nova.candidato_id, CAND);
  assert.equal(nova.readmissao_de_admissao_id, ADM);
  assert.equal(nova.turno, "Turno B");
  assert.equal(nova.modalidade, "MOT");
  assert.equal(nova.status, "aguardando_candidato");
  assert.equal(nova.lgpd_aceite_em, undefined);
  const vaga = t(db, "vagas").find((v) => v.id === nova.vaga_id);
  assert.equal(vaga.status, "fechada");
  assert.equal(vaga.visivel_publicamente, false);
  const cv = t(db, "candidatos_vagas").find((c) => c.vaga_id === vaga.id);
  assert.equal(cv.etapa, "contratado");
  assert.equal(t(db, "candidatos")[0].status_alocacao, "alocado_mot");
  assert.equal(t(db, "candidatos").length, 1, "não duplica candidato");
  const a = auditoria(db).find((x: any) => x.acao === "funcionario_readmitido");
  assert.equal(a.entidade_id, F);
  assert.equal(a.detalhes.admissao_nova_id, nova.id);
  assert.ok(t(db, "historico_candidato").some((h) => h.candidato_id === CAND));
  assert.equal(db.emails.filter((e: any) => e.tipo === "admissao_link").length, 1);
  assert.equal(r.corpo.data.emailEnviado, true);
  assert.ok(r.corpo.data.whatsappUrl);
});

await ok("copia dados sem exame, situação trabalhista e dados bancários; copia dependentes", async () => {
  const db = cenario();
  const r = await chamarReadmitir();
  const nova = r.corpo.data.admissaoId;
  const dp = t(db, "admissao_dados_pessoais").find((x) => x.admissao_id === nova);
  assert.equal(dp.cpf, "00000000000");
  assert.equal(dp.endereco_cidade, "Monte Mor");
  for (const campo of CAMPOS_NAO_COPIADOS.filter((c: string) => !["id", "admissao_id", "created_at", "updated_at"].includes(c))) assert.equal(dp[campo], undefined, campo);
  for (const campo of Object.keys(BANCARIOS)) assert.equal(dp[campo], undefined, campo);
  assert.equal(t(db, "admissao_dependentes").filter((x) => x.admissao_id === nova)[0].nome, "ZZTEST Filho");
});

await ok("documentos: só os permanentes, arquivo próprio, marcados; reservista obrigatória para M", async () => {
  const db = cenario();
  const r = await chamarReadmitir();
  const nova = r.corpo.data.admissaoId;
  const copiados = t(db, "admissao_documentos").filter((d) => d.admissao_id === nova && d.storage_path);
  assert.deepEqual(copiados.map((d) => d.tipo_documento).sort(), [...DOCUMENTOS_PERMANENTES].sort());
  assert.equal(r.corpo.data.documentosCopiados, DOCUMENTOS_PERMANENTES.length);
  for (const d of copiados) {
    assert.ok(d.storage_path.startsWith(`${nova}/${d.tipo_documento}/`), d.storage_path);
    assert.ok(db.arquivos[d.storage_path], "arquivo existe");
    assert.equal(d.copiado_de_admissao_id, ADM);
  }
  const tipos = t(db, "admissao_documentos").filter((d) => d.admissao_id === nova).map((d) => d.tipo_documento);
  assert.equal(tipos.length, new Set(tipos).size, "sem linha duplicada por tipo");
  assert.equal(t(db, "admissao_documentos").find((d) => d.admissao_id === nova && d.tipo_documento === "reservista").obrigatorio, true);
});

await ok("sem a caixa marcada: não envia; o RH envia depois pela admissão", async () => {
  const db = cenario();
  const r = await chamarReadmitir({ enviar_link: false });
  assert.equal(r.status, 201);
  assert.equal((db.emails ?? []).length, 0);
  assert.equal(r.corpo.data.emailEnviado, false);
  assert.ok(r.corpo.data.url.includes("/admissao/zz-token-"));
  const e = await chamar(enviar.POST, { metodo: "POST", params: { id: r.corpo.data.admissaoId } });
  assert.equal(e.status, 200, JSON.stringify(e.corpo));
  assert.equal(db.emails.length, 1);
  assert.ok(auditoria(db).some((x: any) => x.acao === "admissao_link_enviado"));
  const velha = await chamar(enviar.POST, { metodo: "POST", params: { id: ADM } });
  assert.equal(velha.status, 409, "admissão concluída não reenvia");
});

await ok("falha de e-mail não desfaz a readmissão", async () => {
  const db = cenario(); db.falhas.sendEmail = "smtp fora";
  const r = await chamarReadmitir();
  assert.equal(r.status, 201);
  assert.equal(r.corpo.data.emailEnviado, false);
  assert.equal(t(db, "admissoes").length, 2);
});

await ok("permissões e unidade", async () => {
  const db = cenario();
  const antes = contagem(db);
  logar(db, null); assert.equal((await chamarReadmitir()).status, 401);
  logar(db, "ana"); assert.equal((await chamarReadmitir()).status, 403);
  logar(db, "sup2"); assert.equal((await chamarReadmitir()).status, 404);
  logar(db, "sup1"); assert.equal((await chamarReadmitir({ cliente_id: CLI_U2 })).status, 400);
  assert.equal(contagem(db), antes);
  assert.equal((await chamarReadmitir()).status, 201);
});

await ok("travas: ativo, admissão em andamento, vínculo mais novo, manual, repetição, campos", async () => {
  let db = cenario();
  db.tabelas.funcionarios.find((f: any) => f.id === F).status = "ativo";
  assert.equal((await chamarReadmitir()).status, 409);

  db = cenario();
  db.tabelas.admissoes.push({ id: id("a2"), candidato_id: CAND, vaga_id: VAGA, unidade_id: "U1", status: "em_preenchimento", criado_em: "2026-09-01T00:00:00Z" });
  let r = await chamarReadmitir();
  assert.equal(r.status, 409); assert.match(r.corpo.error, /em andamento/);
  db.tabelas.funcionarios.push({ id: id("f2"), status: "ativo", admissao_id: id("a2"), unidade_id: "U1" });
  assert.match((await chamarReadmitir()).corpo.error, /ativo/);
  db.tabelas.funcionarios.find((f: any) => f.id === id("f2")).status = "desligado";
  assert.match((await chamarReadmitir()).corpo.error, /mais recente/);

  db = cenario();
  db.tabelas.funcionarios.find((f: any) => f.id === F).admissao_id = null;
  assert.equal((await chamarReadmitir()).status, 400);

  db = cenario();
  assert.equal((await chamarReadmitir()).status, 201);
  r = await chamarReadmitir();
  assert.equal(r.status, 409, "segunda vez: já há admissão em andamento");

  db = cenario();
  for (const campo of ["cliente_id", "turno", "funcao", "salario", "data_admissao", "horario_trabalho", "entidade_contratante"]) {
    assert.equal((await chamarReadmitir({ [campo]: undefined })).status, 400, campo);
  }
  db.falhas["funcionarios.select"] = "banco fora";
  assert.ok((await chamarReadmitir()).status >= 400);
  assert.equal(t(db, "admissoes").length, 1);
});

for (const chave of ["vagas.insert", "candidatos_vagas.insert", "admissoes.insert", "admissao_documentos.insert", "admissao_dados_pessoais.insert", "admissao_dependentes.insert", "storage.copy", "admissao_documentos.update"]) {
  await ok(`falha em ${chave}: não sobra nada e dá para tentar de novo`, async () => {
    const db = cenario();
    const antes = contagem(db), intacto = retrato(db);
    db.falhas[chave] = "falha simulada";
    const r = await chamarReadmitir();
    assert.equal(r.status, 500, JSON.stringify(r.corpo));
    assert.match(r.corpo.error, /Nada foi alterado/);
    assert.equal(contagem(db), antes);
    assert.equal(retrato(db), intacto);
    assert.equal(t(db, "candidatos")[0].status_alocacao, "disponivel");
    assert.equal((db.emails ?? []).length, 0);
    delete db.falhas[chave];
    assert.equal((await chamarReadmitir()).status, 201);
  });
}

const enviarFormulario = (token: string, extra: Record<string, unknown> = {}) => chamar(publica.PATCH, { metodo: "PATCH", params: { token }, corpo: { submit: true, lgpd_aceite: true, ...extra } });

await ok("link público: avisa que é readmissão e exige 'conferi meus dados' no envio", async () => {
  const db = cenario();
  const r = await chamarReadmitir();
  const nova = t(db, "admissoes").find((a) => a.id === r.corpo.data.admissaoId);
  logar(db, null);
  const g = await chamar(publica.GET, { params: { token: nova.token } });
  assert.equal(g.status, 200, JSON.stringify(g.corpo));
  assert.equal(g.corpo.data.admissao.readmissao, true);
  assert.equal(g.corpo.data.admissao.conferido, false);
  assert.equal(g.corpo.data.documentos.filter((d: any) => d.copiado_de_admissao_id === ADM).length, DOCUMENTOS_PERMANENTES.length);
  for (const d of t(db, "admissao_documentos").filter((x) => x.admissao_id === nova.id)) if (!d.storage_path) Object.assign(d, { status: "enviado", storage_path: "x" });
  const sem = await enviarFormulario(nova.token);
  assert.equal(sem.status, 400); assert.match(sem.corpo.error, /conferiu/);
  assert.notEqual(nova.status, "aguardando_analise");
  const com = await enviarFormulario(nova.token, { conferencia_dados: true });
  assert.equal(com.status, 200, JSON.stringify(com.corpo));
  assert.equal(nova.status, "aguardando_analise");
  assert.ok(nova.lgpd_aceite_em);
  assert.ok(nova.readmissao_conferido_em);
});

await ok("admissão comum: sem exigência nova", async () => {
  const db = cenario(); logar(db, null);
  db.tabelas.admissoes.push({ id: id("a9"), candidato_id: CAND, vaga_id: VAGA, unidade_id: "U1", status: "em_preenchimento", token: "zz-comum", token_expira_em: "2027-01-01T00:00:00Z" });
  const g = await chamar(publica.GET, { params: { token: "zz-comum" } });
  assert.equal(g.corpo.data.admissao.readmissao, undefined);
  const s = await enviarFormulario("zz-comum");
  assert.equal(s.status, 200, JSON.stringify(s.corpo));
  assert.equal(db.tabelas.admissoes.at(-1).readmissao_conferido_em, undefined);
});

await ok("banco sem a migração (42703) = não é readmissão; outro erro não passa", async () => {
  const svc = (error: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error }) }) }) }) });
  assert.deepEqual(await lerReadmissao(svc({ code: "42703", message: "column does not exist" })), { readmissao: false, conferido: false, erro: null });
  assert.equal((await lerReadmissao(svc({ code: "57014", message: "timeout" }))).erro, "timeout");
});

console.log(`\n${n} verificações OK`);
