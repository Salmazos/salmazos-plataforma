// Aviso de entrada vencida (sino + popup) da Serviços Especializados — Etapa 2 de 2: quem recebe, quando avisa, carimbo, token do cron, popup
// por pessoa, lista configurável travada por acesso, deep-link e Hortolândia inalterada. Banco em memória (harness-mot): a RLS e os
// privilégios da migration NÃO são exercitados aqui, só o texto do SQL. CRON_SECRET aqui é um valor FALSO de teste (o real nunca é lido).
// Rodar: node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-servicos-esp-aviso-atraso.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error módulo .mjs do harness, sem tipos
import { congelarData, AGORA_ISO, novoDb, logar, usuario, importar, chamar } from "./harness-mot/ambiente.mjs";

congelarData(AGORA_ISO); // 07/10/2026, meio-dia em Brasília
process.env.CRON_SECRET = "segredo-falso-de-teste";

const CRON_SE = await importar("src/app/api/cron/lembrete-servicos-especializados-atraso/route.ts");
const CRON_HT = await importar("src/app/api/cron/lembrete-hortolandia-atraso/route.ts");
const POPUP = await importar("src/app/api/servicos-especializados/vencidas-popup/route.ts");
const VISTO = await importar("src/app/api/servicos-especializados/vencidas-popup/marcar-visto/route.ts");
const DEST = await importar("src/app/api/avisos-config/destinatarios/route.ts");
const Pagina = (await importar("src/app/painel/faturamento-hortolandia/page.tsx")).default;

let n = 0;
const ok = async (nome: string, fn: () => void | Promise<void>) => { await fn(); n++; console.log(`OK ${nome}`); };

const EV = "servicos_esp_entrada_atrasada";
const id = (k: number) => `cccccccc-0000-4000-8000-${String(k).padStart(12, "0")}`;
const MM = id(1), SBC = id(2), CLI = id(11), TIPO = id(21), SERV = id(31);
const E_ATRASADA = id(41), E_HOJE = id(42), E_FUTURA = id(43), E_PAGA = id(44), E_CANCELADA = id(45), E_SEM_SERVICO = id(46), E_JA_AVISADA = id(47);
const H_ATRASADA = id(51);
const USUARIOS_COM_ACESSO = ["u-dir", "u-sup3"];
const SE_TABELAS = ["servicos_esp_contas_receber", "servicos_esp_servicos", "servicos_esp_popup_vistos"];

const sup3 = usuario("u-sup3", "supervisor"); // supervisor liberado por exceção E com acesso a todas as unidades: PODE ver a empresa
const superuser = usuario("u-su", "superuser");
const NIVEL: Record<string, string> = { "u-dir": "diretoria", "u-sup1": "supervisor", "u-sup2": "supervisor", "u-ana": "analista" };

function cenario() {
  const db = novoDb();
  logar(db, "dir");
  db.tabelas.unidades = [
    { id: MM, slug: "monte-mor-hortolandia", nome: "Monte Mor / Hortolândia" },
    { id: SBC, slug: "sbc", nome: "São Bernardo do Campo" },
  ];
  for (const p of db.tabelas.analistas_perfil) {
    p.unidade_id = p.unidade_id === "U2" ? SBC : MM;
    p.nivel_acesso = NIVEL[p.user_id];
  }
  db.tabelas.analistas_perfil.push(
    { id: "p-u-sup3", user_id: "u-sup3", unidade_id: MM, acesso_todas_unidades: true, ativo: true, nome_completo: "Nome sup3", nivel_acesso: "supervisor" },
    { id: "p-u-su", user_id: "u-su", unidade_id: MM, acesso_todas_unidades: true, ativo: true, nome_completo: "Nome su", nivel_acesso: "superuser", email: "su@teste.local" },
    { id: "p-u-off", user_id: "u-off", unidade_id: MM, acesso_todas_unidades: true, ativo: false, nome_completo: "Diretoria inativa", nivel_acesso: "diretoria" },
  );
  db.tabelas.usuario_acesso_customizado.push({ id: "x-sup3", analista_perfil_id: "p-u-sup3", chave_aba: "faturamento_hortolandia", liberado: true });
  // sup2 é supervisor de SBC liberado só para a própria unidade (sem acesso a todas): NÃO pode ver a empresa.
  db.tabelas.usuario_acesso_customizado.push({ id: "x-sup2", analista_perfil_id: "p-u-sup2", chave_aba: "faturamento_hortolandia", liberado: true });
  db.tabelas.clientes = [{ id: CLI, nome: "Cliente MM", unidade_id: MM, ativo: true }];
  db.tabelas.servicos_esp_tipos = [{ id: TIPO, nome: "Elétrica", ativo: true }];
  db.tabelas.servicos_esp_servicos = [{ id: SERV, nome: "Orçamento elétrico", tipo_id: TIPO, cliente_id: CLI, valor_orcado: 600, situacao: "em_andamento", observacoes: null }];
  const e = (rid: string, extra: Record<string, unknown>) => ({
    id: rid, cliente_id: CLI, numero_nf: "123", valor: 98765.43, data_vencimento: "2026-10-01", data_pagamento: null, data_emissao_nf: "2026-09-01",
    status: "pendente", observacoes: null, servico_id: SERV, ultimo_lembrete_atraso_em: null, imposto_percentual_manual: null, ...extra,
  });
  db.tabelas.servicos_esp_contas_receber = [
    e(E_ATRASADA, {}),
    e(E_HOJE, { data_vencimento: "2026-10-07" }),
    e(E_FUTURA, { data_vencimento: "2026-10-20" }),
    e(E_PAGA, { status: "pago", data_vencimento: "2026-09-01", data_pagamento: "2026-09-02" }),
    e(E_CANCELADA, { status: "cancelado", data_vencimento: "2026-09-01" }),
    e(E_SEM_SERVICO, { data_vencimento: "2026-09-30", servico_id: null, numero_nf: null }),
    e(E_JA_AVISADA, { data_vencimento: "2026-09-20", ultimo_lembrete_atraso_em: "2026-10-05T12:00:00.000Z" }),
  ];
  db.tabelas.contas_receber_hortolandia = [
    { id: H_ATRASADA, cliente_id: CLI, unidade_id: MM, numero_nf: "H1", valor: 500, data_vencimento: "2026-10-01", status: "pendente", ultimo_lembrete_atraso_em: null },
  ];
  db.tabelas.servicos_esp_popup_vistos = [];
  db.tabelas.notificacoes_analista = [];
  db.tabelas.aviso_eventos_canais = [
    { evento: EV, canal: "sino", ativo: true },
    { evento: EV, canal: "popup", ativo: true },
    { evento: "conta_receber_hortolandia_atrasada", canal: "sino", ativo: true },
  ];
  db.tabelas.aviso_destinatarios = [];
  db.tabelas.aviso_eventos = [{ evento: EV, grupo: "vagas", canais_suportados: ["sino", "popup"] }];
  db.tabelas.audit_logs = [];
  return db;
}

const disparar = (rota: any = CRON_SE, token: string | null = "Bearer segredo-falso-de-teste") =>
  chamar(rota.GET, { headers: token ? { authorization: token } : {} });
const sinos = (db: any, tipo = EV) => db.tabelas.notificacoes_analista.filter((x: any) => x.tipo === tipo);
const carimbada = (db: any, rid: string) => db.tabelas.servicos_esp_contas_receber.find((x: any) => x.id === rid).ultimo_lembrete_atraso_em;
const como = (db: any, u: any) => { db.usuario = u; };

// ── Cron ──
await ok("sem token (ou token errado): 401 e nenhuma tabela é tocada", async () => {
  const db = cenario();
  for (const t of [null, "Bearer errado", "errado", "Bearer "]) {
    const r = await disparar(CRON_SE, t);
    assert.equal(r.status, 401, String(t));
  }
  assert.equal(db.consultas.length, 0);
});

await ok("entrada vencida avisa SÓ quem acessa a empresa; paga, cancelada, vence hoje, futura e já avisada ficam de fora", async () => {
  const db = cenario();
  const r = await disparar();
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo, { processadas: 2, lembretes_enviados: 2 });
  const linhas = sinos(db);
  // 2 entradas × 3 pessoas com acesso (dir, sup3, su): nunca sup1 (outra unidade), sup2 (liberado de uma só unidade), ana nem a diretoria inativa.
  assert.equal(linhas.length, 6);
  assert.deepEqual([...new Set(linhas.map((x: any) => x.user_id))].sort(), ["u-dir", "u-su", "u-sup3"]);
  for (const x of linhas) assert.equal(x.candidato_id ?? null, null);
  assert.deepEqual([...new Set(linhas.map((x: any) => x.servicos_esp_conta_receber_id))].sort(), [E_ATRASADA, E_SEM_SERVICO].sort());
  assert.ok(carimbada(db, E_ATRASADA) && carimbada(db, E_SEM_SERVICO));
  for (const rid of [E_HOJE, E_FUTURA, E_PAGA, E_CANCELADA]) assert.equal(carimbada(db, rid), null, rid);
  assert.equal(carimbada(db, E_JA_AVISADA), "2026-10-05T12:00:00.000Z", "a já avisada não é mexida");
});

await ok("texto: serviço/orçamento, cliente, NF, dias de atraso e vencimento dd/mm/aaaa; nunca o valor", async () => {
  const db = cenario();
  await disparar();
  const a = sinos(db).find((x: any) => x.servicos_esp_conta_receber_id === E_ATRASADA && x.user_id === "u-dir");
  assert.equal(a.titulo, "🔴 Serviços Especializados — entrada atrasada há 6 dias");
  assert.equal(a.mensagem, "Orçamento elétrico — Cliente MM — NF 123 — vencida em 01/10/2026, ainda não paga.");
  const b = sinos(db).find((x: any) => x.servicos_esp_conta_receber_id === E_SEM_SERVICO && x.user_id === "u-dir");
  assert.equal(b.titulo, "🔴 Serviços Especializados — entrada atrasada há 7 dias");
  assert.equal(b.mensagem, "Sem serviço — Cliente MM — vencida em 30/09/2026, ainda não paga.");
  for (const x of sinos(db)) assert.ok(!/98765|98\.765/.test(`${x.titulo}${x.mensagem}`), "sem valor");
});

await ok("não repete: segunda execução não avisa de novo (carimbo)", async () => {
  const db = cenario();
  await disparar();
  const antes = sinos(db).length;
  const r = await disparar();
  assert.deepEqual(r.corpo, { processadas: 0, lembretes_enviados: 0 });
  assert.equal(sinos(db).length, antes);
});

await ok("ninguém com acesso (ou falha ao gravar): não carimba e tenta de novo na próxima execução", async () => {
  const db = cenario();
  db.tabelas.usuario_acesso_customizado.push({ id: "x-dir", analista_perfil_id: "p-u-dir", chave_aba: "faturamento_hortolandia", liberado: false });
  db.tabelas.usuario_acesso_customizado = db.tabelas.usuario_acesso_customizado.filter((x: any) => x.id !== "x-sup3");
  db.tabelas.analistas_perfil = db.tabelas.analistas_perfil.filter((p: any) => p.id !== "p-u-su");
  let r = await disparar();
  assert.deepEqual(r.corpo, { processadas: 2, lembretes_enviados: 0 });
  assert.equal(sinos(db).length, 0);
  assert.equal(carimbada(db, E_ATRASADA), null);
  // Volta o acesso: a próxima execução entrega e carimba.
  db.tabelas.usuario_acesso_customizado = db.tabelas.usuario_acesso_customizado.filter((x: any) => x.id !== "x-dir");
  r = await disparar();
  assert.deepEqual(r.corpo, { processadas: 2, lembretes_enviados: 2 });
  assert.ok(carimbada(db, E_ATRASADA));

  const db2 = cenario();
  db2.falhas["notificacoes_analista.insert"] = "banco fora do ar";
  const r2 = await disparar();
  assert.deepEqual(r2.corpo, { processadas: 2, lembretes_enviados: 0 });
  assert.equal(carimbada(db2, E_ATRASADA), null);
  delete db2.falhas["notificacoes_analista.insert"];
  assert.equal((await disparar()).corpo.lembretes_enviados, 2);
});

await ok("migration ainda não aplicada (coluna/tabela nova ausente): falha ao gravar o sino não carimba nem quebra", async () => {
  const db = cenario();
  db.falhas["notificacoes_analista.insert"] = { code: "42703", message: 'column "servicos_esp_conta_receber_id" does not exist' };
  const r = await disparar();
  assert.equal(r.status, 200);
  assert.equal(r.corpo.lembretes_enviados, 0);
  assert.equal(carimbada(db, E_ATRASADA), null);
});

await ok("sino desligado em Configurações > Avisos: ninguém recebe e o aviso é dado como feito (como em Hortolândia)", async () => {
  const db = cenario();
  db.tabelas.aviso_eventos_canais.find((c: any) => c.evento === EV && c.canal === "sino").ativo = false;
  const r = await disparar();
  assert.deepEqual(r.corpo, { processadas: 2, lembretes_enviados: 2 });
  assert.equal(sinos(db).length, 0);
});

await ok("lista configurável: só soma quem tem acesso; quem não tem NUNCA recebe, mesmo cadastrado direto no banco", async () => {
  const db = cenario();
  // sup2 (liberado de uma só unidade), sup1 (sem acesso ao faturamento), ana, inativo e um id que nem existe: nenhum pode receber.
  for (const uid of ["u-sup2", "u-sup1", "u-ana", "u-off", "u-fantasma"]) {
    db.tabelas.aviso_destinatarios.push({ id: `d-${uid}`, evento: EV, canal: "sino", tipo_destinatario: "usuario", usuario_id: uid, ativo: true });
  }
  await disparar();
  assert.deepEqual([...new Set(sinos(db).map((x: any) => x.user_id))].sort(), ["u-dir", "u-su", "u-sup3"]);
  assert.ok(sinos(db).every((x: any) => x.user_id !== null), "nunca aviso geral (user_id nulo)");
});

await ok("a regra de acesso é a de podeAcessarServicosEspecializados (sem lógica duplicada)", () => {
  const fonte = readFileSync("src/lib/servicosEspecializadosAvisos.ts", "utf8");
  assert.match(fonte, /import \{ podeAcessarServicosEspecializados \} from "@\/lib\/servicosEspecializadosAuth"/);
  assert.ok(!/PAPEIS_FULL_ACCESS|acesso_todas_unidades|usuario_acesso_customizado/.test(fonte));
  const cron = readFileSync("src/app/api/cron/lembrete-servicos-especializados-atraso/route.ts", "utf8");
  assert.ok(!/anthropic|sendEmail|fetch\(/i.test(cron), "sem IA, e-mail nem chamada externa");
});

// ── Popup ──
await ok("popup: quem tem acesso vê as entradas vencidas (sem valor); quem não tem recebe lista vazia", async () => {
  const db = cenario();
  logar(db, "dir");
  const r = await chamar(POPUP.GET);
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.data.map((x: any) => x.id).sort(), [E_ATRASADA, E_SEM_SERVICO, E_JA_AVISADA].sort(), "vencidas e pendentes, avisadas ou não");
  const a = r.corpo.data.find((x: any) => x.id === E_ATRASADA);
  assert.deepEqual(a, { id: E_ATRASADA, servicoNome: "Orçamento elétrico", clienteNome: "Cliente MM", numeroNf: "123", dataVencimento: "2026-10-01", diasAtraso: 6 });
  assert.equal(r.corpo.data.find((x: any) => x.id === E_SEM_SERVICO).servicoNome, "Sem serviço");
  como(db, sup3);
  assert.equal((await chamar(POPUP.GET)).corpo.data.length, 3);
  for (const quem of ["sup1", "sup2", "ana"]) {
    logar(db, quem);
    const x = await chamar(POPUP.GET);
    assert.equal(x.status, 200, quem);
    assert.deepEqual(x.corpo, { data: [] }, quem);
  }
  logar(db, null);
  assert.equal((await chamar(POPUP.GET)).status, 401);
});

await ok("popup: sem linha de canal, desligado ou falha de leitura = não mostra; tabela de vistos ausente = vazio", async () => {
  for (const mexer of [
    (db: any) => { db.tabelas.aviso_eventos_canais = []; },
    (db: any) => { db.tabelas.aviso_eventos_canais.find((c: any) => c.evento === EV && c.canal === "popup").ativo = false; },
    (db: any) => { db.falhas["servicos_esp_contas_receber.select"] = "falha"; },
    (db: any) => { db.falhas["servicos_esp_popup_vistos.select"] = 'relation "servicos_esp_popup_vistos" does not exist'; },
  ]) {
    const db = cenario();
    mexer(db);
    logar(db, "dir");
    assert.deepEqual((await chamar(POPUP.GET)).corpo, { data: [] });
  }
});

await ok("popup: 'visto' é permanente e por pessoa; só grava entrada que existe e só para quem tem acesso", async () => {
  const db = cenario();
  logar(db, "dir");
  const r = await chamar(VISTO.POST, { metodo: "POST", corpo: { ids: [E_ATRASADA, id(99)] } });
  assert.equal(r.status, 200);
  assert.deepEqual(db.tabelas.servicos_esp_popup_vistos.map((v: any) => [v.usuario_id, v.conta_id]), [["u-dir", E_ATRASADA]], "id inexistente não grava");
  assert.deepEqual((await chamar(POPUP.GET)).corpo.data.map((x: any) => x.id).sort(), [E_SEM_SERVICO, E_JA_AVISADA].sort());
  como(db, sup3);
  assert.ok((await chamar(POPUP.GET)).corpo.data.some((x: any) => x.id === E_ATRASADA), "outra pessoa ainda vê");
  // Quem não pode acessar a empresa: 403 e nada gravado.
  for (const quem of ["sup1", "sup2", "ana"]) {
    logar(db, quem);
    assert.equal((await chamar(VISTO.POST, { metodo: "POST", corpo: { ids: [E_HOJE] } })).status, 403, quem);
  }
  assert.equal(db.tabelas.servicos_esp_popup_vistos.length, 1);
  logar(db, null);
  assert.equal((await chamar(VISTO.POST, { metodo: "POST", corpo: { ids: [E_HOJE] } })).status, 401);
  // Marcar de novo não duplica.
  logar(db, "dir");
  await chamar(VISTO.POST, { metodo: "POST", corpo: { ids: [E_ATRASADA] } });
  assert.equal(db.tabelas.servicos_esp_popup_vistos.length, 1);
});

// ── Configurações > Avisos ──
await ok("Configurações > Avisos: adicionar à lista alguém sem acesso à empresa é recusado; com acesso entra", async () => {
  const db = cenario();
  como(db, superuser);
  const add = (uid: string, canal = "sino") =>
    chamar(DEST.POST, { metodo: "POST", corpo: { evento: EV, canal, tipo_destinatario: "usuario", usuario_id: uid } });
  // O schema exige uuid: usa perfis com ids uuid para os testes da API.
  const U_SEM = "dddddddd-0000-4000-8000-000000000001", U_COM = "dddddddd-0000-4000-8000-000000000002";
  db.tabelas.analistas_perfil.push(
    { id: "p-sem", user_id: U_SEM, unidade_id: SBC, acesso_todas_unidades: false, ativo: true, nome_completo: "Sem acesso", nivel_acesso: "supervisor", email: "a@t.local" },
    { id: "p-com", user_id: U_COM, unidade_id: MM, acesso_todas_unidades: true, ativo: true, nome_completo: "Com acesso", nivel_acesso: "diretoria", email: "b@t.local" },
  );
  const recusado = await add(U_SEM);
  assert.equal(recusado.status, 400);
  assert.match(recusado.corpo.error, /não tem acesso à Serviços Especializados/);
  assert.equal((await add(U_SEM, "popup")).status, 400);
  assert.equal(db.tabelas.aviso_destinatarios.length, 0);
  const aceito = await add(U_COM);
  assert.equal(aceito.status, 201, JSON.stringify(aceito.corpo));
  assert.equal(db.tabelas.aviso_destinatarios.length, 1);
  // Outros eventos seguem como sempre (sem a trava): Hortolândia aceita a mesma pessoa sem acesso.
  db.tabelas.aviso_eventos.push({ evento: "conta_receber_hortolandia_atrasada", grupo: "vagas", canais_suportados: ["sino", "popup"] });
  const h = await chamar(DEST.POST, { metodo: "POST", corpo: { evento: "conta_receber_hortolandia_atrasada", canal: "sino", tipo_destinatario: "usuario", usuario_id: U_SEM } });
  assert.equal(h.status, 201);
});

await ok("catálogo: evento novo no grupo Vagas com sino e popup, padrão e rótulo", async () => {
  const cat = await importar("src/lib/avisosCatalogo.ts");
  const padrao = await importar("src/lib/avisosPadrao.ts");
  assert.equal(cat.grupoDoEvento(EV), "vagas");
  assert.deepEqual([...cat.canaisDoEvento(EV)], ["sino", "popup"]);
  assert.ok(cat.ROTULO_EVENTO[EV] && cat.NOTA_EVENTO[EV] && cat.AVISOS_RESTANTES[EV].padrao.sino && cat.AVISOS_RESTANTES[EV].padrao.popup);
  assert.equal(cat.canalSemListaPermitido(EV, "sino"), true);
  assert.equal(cat.canalSoInterruptor(EV, "popup"), true);
  assert.deepEqual(padrao.PADRAO_AVISOS.vagas[EV], { sino: { ativo: true, destinatarios: [] }, popup: { ativo: true, destinatarios: [] } });
});

// ── Clique / deep-link ──
await ok("clique do sino e do popup abre a entrada certa na empresa certa; o ?abrir= de Hortolândia segue igual", async () => {
  const sino = readFileSync("src/components/NotificacoesProvider.tsx", "utf8");
  assert.ok(sino.includes("`/painel/faturamento-hortolandia?empresa=servicos_especializados&abrir=${n.servicos_esp_conta_receber_id}`"));
  assert.ok(sino.includes("`/painel/faturamento-hortolandia?abrir=${n.conta_receber_hortolandia_id}`"), "Hortolândia inalterado");
  const popup = readFileSync("src/components/PopupServicosEspVencida.tsx", "utf8");
  assert.ok(popup.includes("`/painel/faturamento-hortolandia?empresa=servicos_especializados&abrir=${id}`"));
  // A página da empresa já entrega a entrada ao cliente; a tela abre a entrada por ?abrir= entre as linhas carregadas.
  const db = cenario();
  logar(db, "dir");
  const props = ((await Pagina({ searchParams: Promise.resolve({ empresa: "servicos_especializados", abrir: E_ATRASADA }) })) as any).props;
  assert.equal(props.apiBase, "/api/servicos-especializados");
  assert.ok(props.rowsIniciais.some((r: any) => r.id === E_ATRASADA && r.status === "pendente"));
  const cliente = readFileSync("src/components/FaturamentoHortolandiaPageClient.tsx", "utf8");
  assert.match(cliente, /searchParams\.get\("abrir"\)[\s\S]{0,200}rowsTodas\.find\(\(r\) => r\.id === abrirId\)[\s\S]{0,200}setContaAberta\(row\)/);
});

// ── Hortolândia e SBC inalteradas ──
await ok("Hortolândia: cron e tabela seguem como antes; um cron não toca as tabelas do outro", async () => {
  const db = cenario();
  await disparar(CRON_HT);
  const h = sinos(db, "conta_receber_hortolandia_atrasada");
  assert.ok(h.length > 0 && h.every((x: any) => x.conta_receber_hortolandia_id === H_ATRASADA && !("servicos_esp_conta_receber_id" in x)));
  assert.ok(db.tabelas.contas_receber_hortolandia[0].ultimo_lembrete_atraso_em, "Hortolândia carimbou");
  assert.deepEqual(db.consultas.filter((c: any) => SE_TABELAS.includes(c.tabela)), [], "o cron de Hortolândia não toca a empresa nova");

  const db2 = cenario();
  await disparar(CRON_SE);
  assert.deepEqual(db2.consultas.filter((c: any) => /hortolandia|^unidades$/.test(c.tabela)), [], "o cron novo não toca Hortolândia nem unidades");
  assert.equal(db2.tabelas.contas_receber_hortolandia[0].ultimo_lembrete_atraso_em, null);
});

await ok("arquivos de Hortolândia não foram alterados (git)", async () => {
  const { execSync } = await import("node:child_process");
  const alterados = execSync("git diff --name-only HEAD", { encoding: "utf8" }).split("\n").filter(Boolean);
  for (const proibido of [
    "src/app/api/cron/lembrete-hortolandia-atraso/route.ts",
    "src/lib/faturamentoHortolandiaAvisos.ts",
    "src/components/PopupContaReceberHortolandiaVencida.tsx",
    "src/app/api/faturamento-hortolandia/vencidas-popup/route.ts",
    "src/app/api/faturamento-hortolandia/vencidas-popup/marcar-visto/route.ts",
    "src/app/painel/faturamento-hortolandia/page.tsx",
    "src/components/FaturamentoHortolandiaPageClient.tsx",
  ]) assert.ok(!alterados.includes(proibido), proibido);
});

// ── Cron no vercel.json e migration ──
await ok("vercel.json: cron novo no mesmo horário do de Hortolândia, sem repetição e dentro do limite do plano Pro (40)", () => {
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8"));
  const novo = crons.find((c: any) => c.path === "/api/cron/lembrete-servicos-especializados-atraso");
  const ht = crons.find((c: any) => c.path === "/api/cron/lembrete-hortolandia-atraso");
  assert.ok(novo && ht);
  assert.equal(novo.schedule, ht.schedule);
  assert.equal(new Set(crons.map((c: any) => c.path)).size, crons.length);
  assert.ok(crons.length <= 40, `${crons.length} crons`);
  console.log(`   (total de crons: ${crons.length} de 40)`);
});

await ok("migration: marcada APLICADA em 02/12/2026, aditiva, com RLS ligada e sem acesso para anon/authenticated", () => {
  const sql = readFileSync("supabase/migration_servicos_esp_aviso_atraso.sql", "utf8");
  assert.match(sql.split("\n").slice(0, 3).join("\n"), /^-- APLICADA em 02\/12\/2026 pelo revisor\.$/m);
  const ativo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.match(ativo, /alter table public\.notificacoes_analista\s+add column if not exists servicos_esp_conta_receber_id/i);
  assert.match(ativo, /create table if not exists public\.servicos_esp_popup_vistos/i);
  assert.match(ativo, /enable row level security/i);
  assert.match(ativo, /revoke all on public\.servicos_esp_popup_vistos from public, anon, authenticated/i);
  assert.ok(!/\bdrop\b|\btruncate\b|\bdelete\s+from\b|^\s*update\s/im.test(ativo), "nada destrutivo");
  assert.ok(!/contas_receber_hortolandia/.test(ativo), "não toca Hortolândia");
  assert.match(ativo, /servicos_esp_entrada_atrasada/);
});

console.log(`\n${n} verificações OK`);
