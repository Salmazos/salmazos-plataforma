// Verificação do link público de solicitação de vaga (o projeto não tem runner de testes). Sem banco: só a lógica pura.
// Rodar (mesmo loader do verificar-propostas, que resolve "@/" e imports sem extensão, e traz propostaModelos.ts):
//   node --no-warnings --import ./scripts/harness-mot/register.mjs scripts/verificar-solicitacao-link.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { validarCnpj, validarCpf, mascararCnpj, mascararCpf, mascararTelefone } from "../src/lib/documentoBr";
import { escaparHtml } from "../src/lib/escaparHtml";
import { montarHtmlSolicitacaoPublica } from "../src/lib/solicitacaoVagaLinkNotificacao";
import {
  MAX_USOS_LINK, MENSAGEM_LINK_INDISPONIVEL, calcularExpiraEm, statusDoLink, validarLink,
} from "../src/lib/solicitacaoVagaLink";
import * as campos from "../src/lib/solicitacaoVagaCampos";
import {
  erroHorarioSolicitacao, gerarBeneficiosChips, gerarBeneficiosTexto, gerarHorarioTexto, gerarRequisitosTexto, listarRequisitos, requisitosPublicaveis, HORARIO_VAZIO,
  REQ_CNH, REQ_CONHECIMENTOS, REQ_ESCOLARIDADE, REQ_EXPERIENCIA, REQ_NR, BEN_ALIMENTACAO, BEN_QUALIDADE, BEN_SAUDE, BEN_TRANSPORTE,
} from "../src/lib/solicitacaoVagaCampos";
import {
  formularioInicial, formularioPreenchido, formularioProximaVaga, montarCorpoEnvio, resumoDaSolicitacao, validarEtapa, validarTudo, type FormPublico,
} from "../src/lib/solicitacaoVagaPublicaForm";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import EtapaPerfil from "../src/components/solicitacao-publica/EtapaPerfil";
import EtapaEnvio from "../src/components/solicitacao-publica/EtapaEnvio";
import TelaSucesso from "../src/components/solicitacao-publica/TelaSucesso";
import ResumoSolicitacao from "../src/components/solicitacao-publica/ResumoSolicitacao";
import ConteudoEnviado from "../src/components/solicitacao-publica/ConteudoEnviado";
import PortalSolicitacaoEnviada from "../src/components/PortalSolicitacaoEnviada";
import { ESTILOS as ESTILOS_ENVIADO } from "../src/components/solicitacao-publica/estilos";
import { readFileSync, writeFileSync } from "node:fs";
import { itensDasCondicoes, condicoesPersonalizadas, lerCondicoesDoLink, montarSnapshotCondicoes } from "../src/lib/solicitacaoVagaCondicoes";
import { SALARIO_A_COMBINAR as CONST_A_COMBINAR, SALARIO_ENVIAR_PRETENSAO as CONST_PRETENSAO, formatarSalarioHora } from "../src/lib/constants";
import { PADROES_RS } from "../src/lib/propostaModelos";
import { portalSolicitarVagaSchema, publicoSolicitarVagaSchema, solicitacaoLinkCreateSchema } from "../src/lib/schemas";
import { gerarTextoJornada } from "../src/lib/jornadaTrabalho";
import * as rotaPublica from "../src/app/api/solicitacao-vaga-publica/[token]/route";
import * as rotaLinks from "../src/app/api/solicitacoes-vagas/links/route";
import {
  ALFABETO_BASE62, aleatorioBase62, formatoTokenValido, gerarTokenLink, inserirComTokenNovo, slugDaEmpresa, TAMANHO_MAX_SLUG,
} from "../src/lib/solicitacaoVagaToken";
import { CONDICOES_VAGA_VAZIAS, condicoesParaVaga } from "../src/lib/solicitacaoVagaCondicoesVaga";
import * as rotaFromSolicitacao from "../src/app/api/vagas/from-solicitacao/route";
import { TITULO_AVISO_VAGA_SEM_CLIENTE, gerarCobrancaCancelamentoRSSeAplicavel, gerarCobrancaRSSeAplicavel } from "../src/lib/cobrancaRS";
import { criarDb } from "./harness-mot/memdb.mjs";

let total = 0;
function caso(nome: string, fn: () => void) {
  fn();
  total++;
  console.log(`OK    ${nome}`);
}

async function casoRota(nome: string, fn: () => Promise<void>) {
  await fn();
  total++;
  console.log(`OK    ${nome}`);
}

const AGORA = new Date("2026-10-26T12:00:00.000Z");
const AMANHA = "2026-10-27T12:00:00.000Z";
const ONTEM = "2026-10-25T12:00:00.000Z";
const CNPJ_OK = "11.222.333/0001-81";
const CPF_OK = "529.982.247-25";
const TOKEN = "acme-industria-7kQ2mXp9RbTw"; // formato novo: slug + 12 aleatórios
const TOKEN_B = "outra-empresa-Bq3Zr8LmN5Tc";
const TOKEN_LEGADO = "AbCdEfGhIjKlMnOpQrStUvWxYz012345"; // formato antigo: 32 caracteres (base64url de 24 bytes)

// ── Link: validade ───────────────────────────────────────────────────────────
caso("validarLink: link válido", () => {
  assert.deepEqual(validarLink({ expira_em: AMANHA, revogado_em: null, usos: 0 }, AGORA), { ok: true });
  assert.deepEqual(validarLink({ expira_em: AMANHA, revogado_em: null, usos: MAX_USOS_LINK - 1 }, AGORA), { ok: true });
});
caso("validarLink: expirado, revogado, limite atingido e inexistente → 410/404 com a mesma mensagem amigável", () => {
  const casos = [
    [{ expira_em: ONTEM, revogado_em: null, usos: 0 }, "expirado", 410],
    [{ expira_em: AMANHA, revogado_em: ONTEM, usos: 0 }, "revogado", 410],
    [{ expira_em: AMANHA, revogado_em: null, usos: MAX_USOS_LINK }, "limite", 410],
    [null, "inexistente", 404],
  ] as const;
  for (const [link, status, httpStatus] of casos) {
    const r = validarLink(link, AGORA);
    assert.ok(!r.ok);
    if (!r.ok) {
      assert.equal(r.status, status);
      assert.equal(r.httpStatus, httpStatus);
      assert.equal(r.mensagem, MENSAGEM_LINK_INDISPONIVEL);
    }
  }
  assert.ok(!/revog|expir|limite|usos|token/i.test(MENSAGEM_LINK_INDISPONIVEL), "mensagem sem motivo técnico");
});
caso("statusDoLink: prioridade revogado > expirado > limite; expira exatamente agora = expirado", () => {
  assert.equal(statusDoLink({ expira_em: ONTEM, revogado_em: ONTEM, usos: 99 }, AGORA), "revogado");
  assert.equal(statusDoLink({ expira_em: ONTEM, revogado_em: null, usos: 99 }, AGORA), "expirado");
  assert.equal(statusDoLink({ expira_em: AGORA.toISOString(), revogado_em: null, usos: 0 }, AGORA), "expirado");
  assert.equal(statusDoLink({ expira_em: AMANHA, revogado_em: null, usos: 99 }, AGORA), "limite");
  assert.equal(MAX_USOS_LINK, 30);
});
caso("calcularExpiraEm soma os dias", () => {
  assert.equal(calcularExpiraEm(AGORA, 15), "2026-11-10T12:00:00.000Z");
});

// ── escaparHtml ──────────────────────────────────────────────────────────────
caso("escaparHtml: neutraliza tags, aspas e &; aceita nulo e número", () => {
  assert.equal(escaparHtml(`<script>alert("x")</script> & 'a'`), "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;a&#39;");
  assert.equal(escaparHtml(null), "");
  assert.equal(escaparHtml(undefined), "");
  assert.equal(escaparHtml(12), "12");
  assert.ok(!escaparHtml("<img src=x onerror=1>").includes("<"));
});

// ── CPF / CNPJ ───────────────────────────────────────────────────────────────
caso("CPF: válidos (com e sem máscara) e inválidos", () => {
  assert.ok(validarCpf(CPF_OK) && validarCpf("52998224725"));
  for (const ruim of ["529.982.247-24", "111.111.111-11", "123", "", "abcdefghijk", "529.982.247-2"]) assert.ok(!validarCpf(ruim), ruim);
});
caso("CNPJ: válidos (com e sem máscara) e inválidos", () => {
  assert.ok(validarCnpj(CNPJ_OK) && validarCnpj("11222333000181"));
  for (const ruim of ["11.222.333/0001-80", "00.000.000/0000-00", "11.111.111/1111-11", "123", "", "1122233300018"]) assert.ok(!validarCnpj(ruim), ruim);
});
caso("máscaras de CPF, CNPJ e telefone", () => {
  assert.equal(mascararCpf("52998224725"), CPF_OK);
  assert.equal(mascararCnpj("11222333000181"), CNPJ_OK);
  assert.equal(mascararCpf(CPF_OK + "999"), CPF_OK, "corta no tamanho do documento");
  assert.equal(mascararTelefone("19999998888"), "(19) 99999-8888");
  assert.equal(mascararTelefone("1932177899"), "(19) 3217-7899");
  assert.equal(mascararTelefone(""), "");
});

// ── Requisitos publicáveis ───────────────────────────────────────────────────
caso("requisitosPublicaveis: só habilitação e veículo próprio entram; sexo, idade e PCD NUNCA", () => {
  const perfil = { sexo: "fem", idade: "até 30 anos", pcd: "sim", habilitacao_categoria: "B", veiculo_proprio: "sim", local_trabalho: "Rua Secreta, 1" };
  const texto = requisitosPublicaveis("• Ensino Médio — Completo", perfil)!;
  assert.ok(texto.includes("• Ensino Médio — Completo"));
  assert.ok(texto.includes("• Habilitação categoria B") && texto.includes("• Veículo próprio"));
  for (const proibido of ["fem", "Feminino", "30 anos", "idade", "Sexo", "PCD", "pcd", "Rua Secreta", "masc"]) assert.ok(!texto.includes(proibido), proibido);
});
caso("requisitosPublicaveis: sem habilitação/veículo mantém o texto; sem nada devolve null; não duplica", () => {
  assert.equal(requisitosPublicaveis("• Excel", { habilitacao_categoria: null, veiculo_proprio: "nao", sexo: "masc", idade: "25" }), "• Excel");
  assert.equal(requisitosPublicaveis(null, { veiculo_proprio: "nao" }), null);
  assert.equal(requisitosPublicaveis(null, { veiculo_proprio: "sim" }), "• Veículo próprio");
  assert.equal(requisitosPublicaveis("• Veículo próprio", { veiculo_proprio: "sim" }), "• Veículo próprio");
  assert.equal(requisitosPublicaveis("  ", null), null);
});
caso("requisitosPublicaveis: categoria do perfil NÃO é acrescentada quando o texto já tem linha de CNH ou de habilitação", () => {
  const perfil = (categoria: string, veiculo = "nao") => ({ habilitacao_categoria: categoria, veiculo_proprio: veiculo });
  // chip "CNH B/C/D/E"
  assert.equal(requisitosPublicaveis("• CNH B", perfil("B")), "• CNH B");
  assert.equal(requisitosPublicaveis("• CNH C", perfil("B")), "• CNH C", "mesmo com categoria diferente: já há linha de CNH");
  assert.equal(requisitosPublicaveis("• Ensino Médio\n• CNH D\n• NR-10", perfil("B")), "• Ensino Médio\n• CNH D\n• NR-10");
  // "Habilitação categoria X" já escrito, em qualquer caixa
  assert.equal(requisitosPublicaveis("• Habilitação categoria D", perfil("D")), "• Habilitação categoria D");
  assert.equal(requisitosPublicaveis("• habilitacao categoria A", perfil("B")), "• habilitacao categoria A");
  // CNH digitada à mão (requisito personalizado)
  assert.equal(requisitosPublicaveis("• Possuir cnh A", perfil("A")), "• Possuir cnh A");
  // sem linha de habilitação: a categoria é acrescentada, depois do texto do cliente
  assert.equal(requisitosPublicaveis("• Ensino Médio", perfil("B")), "• Ensino Médio\n• Habilitação categoria B");
  assert.equal(requisitosPublicaveis(null, perfil("AB")), "• Habilitação categoria AB");
  assert.equal(requisitosPublicaveis("• Experiência em vendas", perfil("C")), "• Experiência em vendas\n• Habilitação categoria C");
  // palavra que só parece: "CNHs" colado em letras não é a sigla
  assert.equal(requisitosPublicaveis("• Conhece CNHx", perfil("B")), "• Conhece CNHx\n• Habilitação categoria B");
  // o veículo próprio continua sendo acrescentado mesmo com linha de CNH, e sexo/idade/PCD nunca entram
  assert.equal(requisitosPublicaveis("• CNH B", { ...perfil("B", "sim"), sexo: "fem", idade: "30", pcd: "sim" }), "• CNH B\n• Veículo próprio");
  assert.equal(requisitosPublicaveis("• CNH B", perfil("B", "nao")), "• CNH B");
});

// ── Geradores de texto (mesmo formato do portal) ─────────────────────────────
caso("geradores: horário, requisitos e benefícios no mesmo formato do portal", () => {
  const h = { ...HORARIO_VAZIO, tipo: "seg_sex" as const, entrada: "08:00", saida: "17:00", intervalo: "1h" };
  assert.equal(gerarHorarioTexto(h), "Segunda a Sexta, 08h00 às 17h00 (intervalo de 1h)");
  assert.equal(gerarHorarioTexto({ ...HORARIO_VAZIO, tipo: "12x36", diurnoNoturno: "noturno", entrada: "19:00", saida: "07:00", intervalo: "sem intervalo" }), "Escala 12x36 — Turno Noturno, 19h00 às 07h00 (sem intervalo)");
  assert.equal(gerarHorarioTexto({ ...HORARIO_VAZIO, tipo: "a_combinar" }), "A combinar");
  assert.equal(gerarHorarioTexto(HORARIO_VAZIO), "");
  const req = { chips: { "Ensino Superior": true, "CNH B": true }, cursos: { "Ensino Superior": "Administração" }, condicoes: { "Ensino Superior": "Completo" }, custom: ["Boa comunicação"] };
  assert.equal(gerarRequisitosTexto(req), "• Ensino Superior em Administração — Completo\n• CNH B\n• Boa comunicação");
  assert.deepEqual(gerarBeneficiosChips({ chips: { "Vale Transporte": true, "Day Off": false }, custom: ["Auxílio creche"] }), { "Vale Transporte": true, "Auxílio creche": true });
});


// ── Paridade com o formulário do portal ──────────────────────────────────────
// O portal (portal/solicitar-vaga/page.tsx) gera o texto em closures dentro da página. Aqui elas são EXTRAÍDAS do código-fonte atual do
// portal, transpiladas e executadas com as mesmas listas, e a saída é comparada com os geradores puros do link público.
const FONTE_PORTAL = fs.readFileSync("src/app/portal/(app)/solicitar-vaga/page.tsx", "utf8");
function trecho(fonte: string, inicio: string, fim: string): string {
  const i = fonte.indexOf(inicio);
  assert.ok(i >= 0, `trecho não encontrado no portal: ${inicio}`);
  const j = fonte.indexOf(fim, i);
  assert.ok(j >= 0, `fim não encontrado no portal: ${fim}`);
  return fonte.slice(i, j + fim.length);
}
const CODIGO_PORTAL = [
  trecho(FONTE_PORTAL, "const gerarRequisitosTexto = ", "\n  };\n"),
  trecho(FONTE_PORTAL, "const gerarBeneficiosTexto = ", "\n  };\n"),
  trecho(FONTE_PORTAL, "const gerarBeneficiosChips = ", "\n  };\n"),
  trecho(FONTE_PORTAL, "const reqChipsList: string[] = [];", "reqChipsList.push(...reqCustom);"),
].join("\n");
const portalJs = ts.transpileModule(
  `const executar = (REQ_ESCOLARIDADE, REQ_EXPERIENCIA, REQ_CNH, REQ_NR, REQ_CONHECIMENTOS, BEN_TRANSPORTE, BEN_ALIMENTACAO, BEN_SAUDE, BEN_QUALIDADE, reqChips, reqCursos, reqCondicoes, reqCustom, benChips, benCustom) => {\n${CODIGO_PORTAL}\nreturn { requisitosTexto: gerarRequisitosTexto(), beneficiosTexto: gerarBeneficiosTexto(), beneficiosChips: gerarBeneficiosChips(), reqChipsList };\n};\nmodule.exports = executar;`,
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }
).outputText;
const modPortal: any = { exports: {} };
new Function("module", "exports", portalJs)(modPortal, modPortal.exports);
function noPortal(sel: { chips: Record<string, boolean>; cursos: Record<string, string>; condicoes: Record<string, string>; custom: string[] }, ben: { chips: Record<string, boolean>; custom: string[] }) {
  return modPortal.exports(REQ_ESCOLARIDADE, REQ_EXPERIENCIA, REQ_CNH, REQ_NR, REQ_CONHECIMENTOS, BEN_TRANSPORTE, BEN_ALIMENTACAO, BEN_SAUDE, BEN_QUALIDADE, sel.chips, sel.cursos, sel.condicoes, sel.custom, ben.chips, ben.custom) as {
    requisitosTexto: string; beneficiosTexto: string; beneficiosChips: Record<string, boolean>; reqChipsList: string[];
  };
}
function noPublico(sel: Parameters<typeof gerarRequisitosTexto>[0], ben: Parameters<typeof gerarBeneficiosTexto>[0]) {
  const lista = listarRequisitos(sel);
  return { requisitosTexto: gerarRequisitosTexto(sel), beneficiosTexto: gerarBeneficiosTexto(ben), beneficiosChips: gerarBeneficiosChips(ben), reqChipsList: lista };
}
const VAZIO_REQ = { chips: {}, cursos: {}, condicoes: {}, custom: [] as string[] };
const VAZIO_BEN = { chips: {}, custom: [] as string[] };

caso("paridade com o portal: saída esperada escrita à mão (chip simples, com curso, com condição, curso + condição, personalizados, nenhum)", () => {
  const casos: { nome: string; req: typeof VAZIO_REQ; texto: string; chips: string[] | null }[] = [
    { nome: "chip simples", req: { ...VAZIO_REQ, chips: { "Experiência na função": true } }, texto: "• Experiência na função", chips: ["Experiência na função"] },
    { nome: "chip com curso", req: { ...VAZIO_REQ, chips: { "Ensino Técnico": true }, cursos: { "Ensino Técnico": "Mecânica" } }, texto: "• Ensino Técnico em Mecânica", chips: ["Ensino Técnico em Mecânica"] },
    { nome: "chip com condição", req: { ...VAZIO_REQ, chips: { "Ensino Médio": true }, condicoes: { "Ensino Médio": "Completo" } }, texto: "• Ensino Médio — Completo", chips: ["Ensino Médio — Completo"] },
    {
      nome: "curso + condição",
      req: { ...VAZIO_REQ, chips: { "Ensino Superior": true }, cursos: { "Ensino Superior": "Administração" }, condicoes: { "Ensino Superior": "A partir do 6º semestre" } },
      texto: "• Ensino Superior em Administração — A partir do 6º semestre",
      chips: ["Ensino Superior em Administração — A partir do 6º semestre"],
    },
    { nome: "itens personalizados", req: { ...VAZIO_REQ, custom: ["Boa comunicação", "Trabalho em equipe"] }, texto: "• Boa comunicação\n• Trabalho em equipe", chips: ["Boa comunicação", "Trabalho em equipe"] },
    { nome: "nenhum item", req: VAZIO_REQ, texto: "", chips: [] },
    {
      nome: "ordem das listas (não a do clique) e chip desmarcado/curso em branco ignorados",
      req: { chips: { "NR-10": true, "Ensino Superior": true, "Excel avançado": false, "CNH B": true }, cursos: { "Ensino Superior": "   ", "Excel avançado": "Ignorado" }, condicoes: {}, custom: ["Extra"] },
      texto: "• Ensino Superior\n• CNH B\n• NR-10\n• Extra",
      chips: ["Ensino Superior", "CNH B", "NR-10", "Extra"],
    },
  ];
  for (const c of casos) {
    const publico = noPublico(c.req, VAZIO_BEN);
    const portal = noPortal(c.req, VAZIO_BEN);
    assert.equal(publico.requisitosTexto, c.texto, `${c.nome}: texto (público)`);
    assert.equal(portal.requisitosTexto, c.texto, `${c.nome}: texto (portal)`);
    assert.deepEqual(publico.reqChipsList, c.chips ?? [], `${c.nome}: requisitos_chips (público)`);
    assert.deepEqual(portal.reqChipsList, c.chips ?? [], `${c.nome}: requisitos_chips (portal)`);
  }
  const ben = { chips: { "Vale Transporte": true, "Day Off": false, "Fretado": true, "PLR": true }, custom: ["Auxílio creche"] };
  const esperadoTexto = "• Vale Transporte\n• Fretado\n• PLR\n• Auxílio creche";
  const esperadoChips = JSON.stringify({ "Vale Transporte": true, "Fretado": true, "PLR": true, "Auxílio creche": true });
  assert.equal(noPublico(VAZIO_REQ, ben).beneficiosTexto, esperadoTexto);
  assert.equal(noPortal(VAZIO_REQ, ben).beneficiosTexto, esperadoTexto);
  assert.equal(JSON.stringify(noPublico(VAZIO_REQ, ben).beneficiosChips), esperadoChips, "benefícios_chips (ordem das chaves incluída)");
  assert.equal(JSON.stringify(noPortal(VAZIO_REQ, ben).beneficiosChips), esperadoChips);
  assert.equal(noPublico(VAZIO_REQ, VAZIO_BEN).beneficiosTexto, "");
  assert.deepEqual(noPublico(VAZIO_REQ, VAZIO_BEN).beneficiosChips, {});
  assert.deepEqual(noPortal(VAZIO_REQ, VAZIO_BEN).beneficiosChips, {});
});

caso("paridade com o portal: 2.000 seleções aleatórias dão EXATAMENTE a mesma saída nas closures do portal (extraídas do código atual) e nos geradores do link público", () => {
  let semente = 20261026;
  const aleatorio = () => {
    semente = (semente + 0x6d2b79f5) | 0;
    let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const escolhe = <T,>(lista: readonly T[]) => lista[Math.floor(aleatorio() * lista.length)];
  const todosReq = [...REQ_ESCOLARIDADE, ...REQ_EXPERIENCIA, ...REQ_CNH, ...REQ_NR, ...REQ_CONHECIMENTOS];
  const todosBen = [...BEN_TRANSPORTE, ...BEN_ALIMENTACAO, ...BEN_SAUDE, ...BEN_QUALIDADE];
  const cursos = ["", "  ", "Administração", " Mecânica ", "Direito"];
  const condicoes = ["", "Completo", "Cursando", "Completo ou Cursando", "A partir do 3º semestre"];
  const extras = ["Boa comunicação", "Pacote Office avançado", "Disponibilidade para viagens", "Inglês intermediário", "NR-33"];
  let comparadas = 0;
  for (let n = 0; n < 2000; n++) {
    const chips: Record<string, boolean> = {};
    const cursosSel: Record<string, string> = {};
    const condSel: Record<string, string> = {};
    for (const c of todosReq) {
      if (aleatorio() < 0.3) chips[c] = aleatorio() < 0.85;
      if (aleatorio() < 0.5) cursosSel[c] = escolhe(cursos);
      if (aleatorio() < 0.5) condSel[c] = escolhe(condicoes);
    }
    const custom = extras.filter(() => aleatorio() < 0.3);
    const benChips: Record<string, boolean> = {};
    for (const c of todosBen) if (aleatorio() < 0.3) benChips[c] = aleatorio() < 0.85;
    const benCustom = extras.filter(() => aleatorio() < 0.3);
    const req = { chips, cursos: cursosSel, condicoes: condSel, custom };
    const ben = { chips: benChips, custom: benCustom };
    const a = noPortal(req, ben);
    const b = noPublico(req, ben);
    assert.equal(b.requisitosTexto, a.requisitosTexto, `requisitos #${n}`);
    assert.deepEqual(b.reqChipsList, a.reqChipsList, `requisitos_chips #${n}`);
    assert.equal(b.beneficiosTexto, a.beneficiosTexto, `beneficios #${n}`);
    assert.equal(JSON.stringify(b.beneficiosChips), JSON.stringify(a.beneficiosChips), `beneficios_chips #${n}`);
    comparadas++;
  }
  assert.equal(comparadas, 2000);
});

caso("mesmas constantes: o portal e o link público importam as listas do MESMO módulo, sem definição local duplicada", () => {
  const CAMINHO = "src/lib/solicitacaoVagaCampos";
  const compartilhadas = [
    "ESTADOS", "HORARIO_TIPOS", "REQ_ESCOLARIDADE", "REQ_COM_CURSO", "REQ_COM_CONDICAO_SIMPLES", "REQ_EXPERIENCIA", "REQ_CNH", "REQ_NR",
    "REQ_CONHECIMENTOS", "BEN_TRANSPORTE", "BEN_ALIMENTACAO", "BEN_SAUDE", "BEN_QUALIDADE", "CONDICOES_TECNICO", "CONDICOES_SUPERIOR", "CONDICOES_SIMPLES",
  ];
  const publicos = [
    "src/components/solicitacao-publica/EtapaVaga.tsx", "src/components/solicitacao-publica/EtapaPerfil.tsx",
    "src/components/solicitacao-publica/ChipGroupPublico.tsx", "src/lib/solicitacaoVagaPublicaForm.ts",
  ];
  const portalArquivo = "src/app/portal/(app)/solicitar-vaga/page.tsx";
  const normaliza = (origem: string, arquivo: string) => {
    if (origem.startsWith("@/")) return `src/${origem.slice(2)}`;
    const partes = arquivo.split("/").slice(0, -1);
    for (const parte of origem.split("/")) {
      if (parte === "..") partes.pop();
      else if (parte !== ".") partes.push(parte);
    }
    return partes.join("/");
  };
  function importados(arquivo: string): Map<string, string> {
    const fonte = fs.readFileSync(arquivo, "utf8");
    const mapa = new Map<string, string>();
    for (const m of fonte.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)"/g)) {
      for (const nome of m[1].split(",").map((x) => x.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean)) mapa.set(nome, normaliza(m[2], arquivo));
    }
    return mapa;
  }
  const portalImp = importados(portalArquivo);
  const publicoImp = new Map<string, string>();
  for (const f of publicos) for (const [nome, de] of importados(f)) if (de === CAMINHO) publicoImp.set(nome, de);
  const fontePortal = fs.readFileSync(portalArquivo, "utf8");
  const fontesPublicas = publicos.map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const linhas: string[] = [];
  for (const nome of compartilhadas) {
    const noPortalImporta = portalImp.get(nome) === CAMINHO;
    const definidaNoPortal = new RegExp(`(?:const|let|var)\\s+${nome}\\b`).test(fontePortal);
    const definidaNoPublico = new RegExp(`(?:const|let|var)\\s+${nome}\\b`).test(fontesPublicas);
    const publicoUsa = new RegExp(`\\b${nome}\\b`).test(fontesPublicas);
    assert.ok((campos as any)[nome] !== undefined, `${nome} exportada pela lib`);
    assert.ok(noPortalImporta, `${nome}: o portal precisa importar de ${CAMINHO}`);
    assert.ok(!definidaNoPortal && !definidaNoPublico, `${nome}: sem definição local duplicada`);
    if (publicoUsa) assert.ok(publicoImp.has(nome), `${nome}: o link público precisa importar de ${CAMINHO}`);
    linhas.push(`      ${nome.padEnd(26)} portal: importa da lib | público: ${publicoUsa ? "importa da lib" : "(não usa)"} | definição local: nenhuma`);
  }
  console.log(linhas.join("\n"));
  // Rótulos dos tipos de horário e dos intervalos iguais aos do portal (o portal mantém só as opções de intervalo inline no JSX).
  assert.deepEqual(campos.HORARIO_TIPOS.map((h) => h.label), ["Segunda a Sexta", "Segunda a quinta-feira + sexta reduzida", "Segunda a sexta-feira + sábado reduzido", "Escala 6x1", "Escala 6x2", "Escala 12x36", "Turno Fixo", "A combinar", "Personalizado"]);
});

// ── Condições comerciais do link ─────────────────────────────────────────────
caso("itens renderizados com taxa de cancelamento > 0: 1.1 a 1.7 e adicionais a partir de 1.8", () => {
  const itens = itensDasCondicoes(PADROES_RS, ["Extra A", "Extra B"]);
  assert.deepEqual(itens.map((i) => i.numero), ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "1.9"]);
  assert.ok(itens[2].texto.includes("cancelado ou congelado") && itens[2].texto.includes("25%"));
});
caso("itens renderizados com taxa 0: cláusula de cancelamento ausente e adicionais a partir de 1.7", () => {
  const itens = itensDasCondicoes({ ...PADROES_RS, taxa_cancelamento_pct: 0 }, ["Extra A", "Extra B"]);
  assert.deepEqual(itens.map((i) => i.numero), ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8"]);
  assert.ok(!itens.some((i) => i.texto.includes("cancelado ou congelado")), "sem a cláusula");
  assert.deepEqual(itens.slice(-2).map((i) => i.texto), ["Extra A", "Extra B"]);
  assert.equal(itens[5].numero, "1.6");
  assert.ok(itens[5].texto.startsWith("INSTRUMENTOS DE AVALIAÇÃO PSICOLÓGICA"));
});
caso("snapshot das condições sai SÓ do link (corpo da requisição não entra) e é independente do link depois", () => {
  const link = { id: "L1", condicoes: { ...PADROES_RS, taxa_sem_reposicao_pct: 40, taxa_cancelamento_pct: 0 }, clausulas_adicionais: ["Extra"] };
  const snap = montarSnapshotCondicoes(link);
  assert.equal(snap.link_id, "L1");
  assert.equal(snap.condicoes.taxa_sem_reposicao_pct, 40);
  assert.equal(snap.condicoes.taxa_cancelamento_pct, 0);
  assert.deepEqual(snap.clausulas_adicionais, ["Extra"]);
  assert.equal(snap.itens.at(-1)!.numero, "1.7");
  // O schema público descarta qualquer tentativa de mandar condições no corpo.
  const form = baseForm({ principais_atividades: "Atender clientes" });
  const corpo = { ...montarCorpoEnvio(form), condicoes: { taxa_sem_reposicao_pct: 1 }, condicoes_aceitas: { x: 1 }, tipo_servico: "terceirizacao", unidade_id: "outra", link_id: "outro" };
  const r = publicoSolicitarVagaSchema.safeParse(corpo);
  assert.ok(r.success);
  if (r.success) for (const chave of ["condicoes", "condicoes_aceitas", "tipo_servico", "unidade_id", "link_id"]) assert.ok(!(chave in r.data), chave);
  // Mexer no link depois não altera a foto já tirada.
  link.condicoes.taxa_sem_reposicao_pct = 99;
  assert.equal(snap.condicoes.taxa_sem_reposicao_pct, 40);
});
caso("lerCondicoesDoLink: coluna nula ou lixo cai nos padrões da proposta", () => {
  assert.deepEqual(lerCondicoesDoLink({ condicoes: null, clausulas_adicionais: null }), { condicoes: PADROES_RS, clausulas: [] });
  assert.deepEqual(lerCondicoesDoLink({ condicoes: { taxa_sem_reposicao_pct: -5 }, clausulas_adicionais: [1, "ok", " "] }), { condicoes: PADROES_RS, clausulas: ["ok"] });
});
caso("condicoesPersonalizadas: padrão não é personalizado; qualquer mudança ou cláusula adicional é", () => {
  assert.equal(condicoesPersonalizadas({ condicoes: PADROES_RS, clausulas_adicionais: [] }), false);
  assert.equal(condicoesPersonalizadas({ condicoes: { ...PADROES_RS, prazo_faturamento_dias: 30 }, clausulas_adicionais: [] }), true);
  assert.equal(condicoesPersonalizadas({ condicoes: { ...PADROES_RS, taxa_cancelamento_pct: 0 }, clausulas_adicionais: [] }), true);
  assert.equal(condicoesPersonalizadas({ condicoes: PADROES_RS, clausulas_adicionais: ["x"] }), true);
  assert.equal(condicoesPersonalizadas(null), false);
});

// ── Geração do link (schema do analista) ─────────────────────────────────────
caso("schema do link: omitido usa PADROES_RS e 15 dias; taxa de cancelamento em branco vira 0; validade e limite de cláusulas", () => {
  const padrao = solicitacaoLinkCreateSchema.parse({});
  assert.deepEqual(padrao.condicoes, PADROES_RS);
  assert.equal(padrao.validade_dias, 15);
  assert.deepEqual(padrao.clausulas_adicionais, []);
  const semTaxa = solicitacaoLinkCreateSchema.parse({ condicoes: { taxa_cancelamento_pct: "" } });
  assert.strictEqual(semTaxa.condicoes.taxa_cancelamento_pct, 0);
  for (const dias of [7, 15, 30]) assert.ok(solicitacaoLinkCreateSchema.safeParse({ validade_dias: dias }).success);
  for (const dias of [0, 10, 31, "7"]) assert.ok(!solicitacaoLinkCreateSchema.safeParse({ validade_dias: dias }).success, String(dias));
  assert.ok(!solicitacaoLinkCreateSchema.safeParse({ condicoes: { taxa_sem_reposicao_pct: "", taxa_com_reposicao_pct: "" } }).success, "pelo menos uma das duas taxas");
  assert.ok(!solicitacaoLinkCreateSchema.safeParse({ clausulas_adicionais: Array(11).fill("x") }).success);
  assert.ok(!solicitacaoLinkCreateSchema.safeParse({ clausulas_adicionais: ["x".repeat(601)] }).success);
});

// ── Formulário público: validação por etapa ──────────────────────────────────
function baseForm(sobrescrever: Partial<FormPublico> = {}): FormPublico {
  return {
    ...formularioInicial(null),
    nome: "Indústria Exemplo Ltda",
    documento: CNPJ_OK,
    contato_nome: "Maria Souza",
    telefone: "(19) 99999-8888",
    email: "contato@exemplo.com.br",
    email_nf: "financeiro@exemplo.com.br",
    cargo: "Auxiliar administrativo",
    cidade: "Hortolândia",
    estado: "SP",
    aceite: true,
    ...sobrescrever,
  };
}
caso("etapa 1: PJ válida passa; PJ sem contato falha; PF sem contato passa", () => {
  assert.deepEqual(validarEtapa(1, baseForm()), {});
  assert.ok("contato_nome" in validarEtapa(1, baseForm({ contato_nome: "  " })));
  assert.deepEqual(validarEtapa(1, baseForm({ tipo_pessoa: "pf", nome: "João da Silva", documento: CPF_OK, contato_nome: "" })), {});
});
caso("etapa 1: documento conforme o tipo (CPF no lugar de CNPJ e vice-versa falham), telefone, e-mails", () => {
  assert.ok("documento" in validarEtapa(1, baseForm({ documento: CPF_OK })), "CPF em PJ");
  assert.ok("documento" in validarEtapa(1, baseForm({ tipo_pessoa: "pf", documento: CNPJ_OK })), "CNPJ em PF");
  assert.ok("documento" in validarEtapa(1, baseForm({ documento: "11.222.333/0001-80" })));
  assert.ok("telefone" in validarEtapa(1, baseForm({ telefone: "123" })));
  assert.ok("email" in validarEtapa(1, baseForm({ email: "sem-arroba" })));
  assert.ok("email_nf" in validarEtapa(1, baseForm({ mesmo_email: false, email_nf: "" })));
  assert.deepEqual(validarEtapa(1, baseForm({ mesmo_email: true, email_nf: "" })), {}, "usar o mesmo e-mail dispensa o campo");
  assert.ok(Object.keys(validarEtapa(1, baseForm({ nome: "", documento: "", telefone: "", email: "" }))).join() === "nome,documento,telefone,email", "ordem dos erros = ordem da tela");
});
caso("etapas 2 a 4: obrigatórios, limites e aceite", () => {
  assert.ok("cargo" in validarEtapa(2, baseForm({ cargo: "" })));
  assert.ok("cargo" in validarEtapa(2, baseForm({ cargo: "x".repeat(121) })));
  assert.ok("num_posicoes" in validarEtapa(2, baseForm({ num_posicoes: "0" })));
  assert.ok("num_posicoes" in validarEtapa(2, baseForm({ num_posicoes: "100" })));
  assert.ok("cidade" in validarEtapa(2, baseForm({ cidade: "" })));
  assert.ok("estado" in validarEtapa(2, baseForm({ estado: "" })));
  assert.deepEqual(validarEtapa(2, baseForm()), {});
  assert.ok("habilitacao_categoria" in validarEtapa(3, baseForm({ habilitacao: "sim", habilitacao_categoria: "" })));
  assert.deepEqual(validarEtapa(3, baseForm({ habilitacao: "sim", habilitacao_categoria: "B", principais_atividades: "Atender clientes" })), {});
  assert.ok("aceite" in validarEtapa(4, baseForm({ aceite: false })));
  assert.equal(validarTudo(baseForm({ principais_atividades: "Atender clientes" })), null);
  assert.equal(validarTudo(baseForm({ cidade: "" }))?.etapa, 2);
});
caso("formularioPreenchido: vazio não avisa; digitar algo avisa; nome vindo do link não conta", () => {
  assert.equal(formularioPreenchido(formularioInicial(null), null), false);
  assert.equal(formularioPreenchido(formularioInicial("Acme"), "Acme"), false);
  assert.equal(formularioPreenchido({ ...formularioInicial("Acme"), cargo: "Motorista" }, "Acme"), true);
  assert.equal(formularioPreenchido({ ...formularioInicial(null), sexo: "fem" }, null), true);
});

// ── Corpo de envio × schema do servidor ──────────────────────────────────────
caso("corpo de envio completo passa no schema público e leva só o permitido", () => {
  const form = baseForm({
    principais_atividades: "Atender clientes",
    local_trabalho: "Rua A, 10", previsao_inicio: "2026-11-10", salario: "2500", sexo: "fem", idade: "até 35", pcd: "sim",
    habilitacao: "sim", habilitacao_categoria: "B", veiculo_proprio: "sim",
    horario: { ...HORARIO_VAZIO, tipo: "seg_sex", entrada: "08:00", saida: "17:00" },
    beneficios: { chips: { "Vale Transporte": true }, custom: ["Auxílio creche"] },
    requisitos: { chips: { "CNH B": true }, cursos: {}, condicoes: {}, custom: ["Boa comunicação"] },
  });
  const r = publicoSolicitarVagaSchema.safeParse(montarCorpoEnvio(form));
  assert.ok(r.success, JSON.stringify(!r.success && r.error.issues));
  if (r.success) {
    assert.equal(r.data.habilitacao_categoria, "B");
    assert.equal(r.data.num_posicoes, 1);
    assert.deepEqual(r.data.requisitos_chips, ["CNH B", "Boa comunicação"]);
    assert.equal(r.data.contato_nome, "Maria Souza");
  }
});
caso("schema público: aceite obrigatório, honeypot aceito (a rota é que descarta), PJ sem contato falha, PF sem contato passa", () => {
  const corpo = montarCorpoEnvio(baseForm({ principais_atividades: "Atender clientes" }));
  assert.ok(!publicoSolicitarVagaSchema.safeParse({ ...corpo, aceite_condicoes: false }).success);
  const semAceite: Record<string, unknown> = { ...corpo };
  delete semAceite.aceite_condicoes;
  assert.ok(!publicoSolicitarVagaSchema.safeParse(semAceite).success);
  assert.ok(publicoSolicitarVagaSchema.safeParse({ ...corpo, website: "http://spam" }).success);
  assert.ok(!publicoSolicitarVagaSchema.safeParse({ ...corpo, contato_nome: null }).success, "PJ sem contato");
  const pf = montarCorpoEnvio(baseForm({ tipo_pessoa: "pf", nome: "João", documento: CPF_OK, principais_atividades: "Atender clientes" }));
  assert.equal(pf.contato_nome, null);
  assert.ok(publicoSolicitarVagaSchema.safeParse(pf).success, "PF sem contato");
  assert.ok(!publicoSolicitarVagaSchema.safeParse({ ...pf, documento: CNPJ_OK.replace(/\D/g, "") }).success, "CNPJ em PF");
});
caso("schema público: limite em TODOS os textos, e-mail/CNPJ/telefone/UF inválidos, valores fora da lista", () => {
  const corpo = montarCorpoEnvio(baseForm({ principais_atividades: "Atender clientes" }));
  const falha = (parcial: Record<string, unknown>) => !publicoSolicitarVagaSchema.safeParse({ ...corpo, ...parcial }).success;
  const longo = (n: number) => "x".repeat(n + 1);
  const limites: [string, number][] = [
    ["nome", 150], ["contato_nome", 120], ["endereco", 300], ["cargo", 120], ["cidade", 100], ["local_trabalho", 300], ["salario", 100],
    ["adicionais_salariais", 300], ["horario_tipo", 40], ["horario_texto", 300], ["requisitos", 3000], ["beneficios", 2000],
    ["principais_atividades", 3000], ["observacoes", 2000], ["idade", 60],
  ];
  for (const [campo, max] of limites) assert.ok(falha({ [campo]: longo(max) }), `${campo} > ${max}`);
  assert.ok(falha({ email: `${"a".repeat(145)}@exemplo.com.br` }), "e-mail longo");
  assert.ok(falha({ email: "sem-arroba" }));
  assert.ok(falha({ email_nf: "x" }));
  assert.ok(falha({ telefone: "123" }));
  assert.ok(falha({ estado: "XX" }));
  assert.ok(falha({ num_posicoes: 0 }) && falha({ num_posicoes: 100 }) && falha({ num_posicoes: 1.5 }));
  assert.ok(falha({ sexo: "outro" }) && falha({ pcd: "talvez" }) && falha({ veiculo_proprio: "x" }) && falha({ tipo_pessoa: "mei" }));
  assert.ok(falha({ habilitacao_categoria: "Z" }));
  assert.ok(falha({ previsao_inicio: "amanhã" }));
  assert.ok(falha({ documento: "11.222.333/0001-80" }));
  assert.ok(falha({ requisitos_chips: Array(61).fill("a") }));
  assert.ok(falha({ requisitos_chips: ["x".repeat(201)] }));
  assert.ok(falha({ beneficios_chips: Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`b${i}`, true])) }));
});

// ── Token do link: formato, slug, aleatoriedade e retentativas ───────────────
caso("slug da empresa: sem acento, minúsculo, só letras/números/hífen, até 30 caracteres, sem hífen nas pontas", () => {
  assert.equal(slugDaEmpresa("Acme Indústria"), "acme-industria");
  assert.equal(slugDaEmpresa("Açaí & Café — São João Ltda."), "acai-cafe-sao-joao-ltda");
  assert.equal(slugDaEmpresa("  --Padaria   do   Zé!!  "), "padaria-do-ze");
  assert.equal(slugDaEmpresa("<script>alert(1)</script>"), "script-alert-1-script");
  assert.equal(slugDaEmpresa("../../etc/passwd"), "etc-passwd");
  assert.equal(slugDaEmpresa("Ünïcödé Çomércio"), "unicode-comercio");
  const longo = slugDaEmpresa("Indústria e Comércio de Máquinas e Equipamentos Industriais do Brasil Ltda");
  assert.ok(longo.length <= TAMANHO_MAX_SLUG && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(longo), longo);
  assert.equal(longo, "industria-e-comercio-de-maquin", "corta em 30 caracteres");
  assert.equal(slugDaEmpresa("a".repeat(29) + " bcd"), "a".repeat(29), "se o corte cai num hífen, ele não sobra");
  assert.equal(slugDaEmpresa("Empresa de Teste Muito Extensa Ltda"), "empresa-de-teste-muito-extensa", "corte em 30 caracteres");
  for (const vazio of ["", "   ", "!!!", "😀😀", null, undefined]) assert.equal(slugDaEmpresa(vazio as string | null), "", String(vazio));
});
caso("token novo: com nome = slug-12aleatórios; sem nome = só os 12; comprimento máximo 43; todo token gerado é válido", () => {
  const comNome = gerarTokenLink("Acme Indústria");
  assert.match(comNome, /^acme-industria-[A-Za-z0-9]{12}$/);
  assert.match(gerarTokenLink(null), /^[A-Za-z0-9]{12}$/);
  assert.match(gerarTokenLink(""), /^[A-Za-z0-9]{12}$/);
  assert.match(gerarTokenLink("!!!"), /^[A-Za-z0-9]{12}$/, "só símbolos = sem slug");
  const maximo = gerarTokenLink("a".repeat(200));
  assert.equal(maximo.length, TAMANHO_MAX_SLUG + 1 + 12);
  for (const nome of ["Acme", "Açaí & Café", "x", "", null, "Empresa Muito Longa ".repeat(10), "<b>x</b>"]) {
    const t = gerarTokenLink(nome as string | null);
    assert.ok(formatoTokenValido(t), t);
    assert.ok(!t.includes("_") && !t.includes("."), "nada de caracteres que quebrem a URL");
  }
});
caso("aleatoriedade: vem de crypto.randomBytes (nunca Math.random), sem viés (descarta bytes >= 248) e é única em 10.000 gerações", () => {
  const fonte = fs.readFileSync("src/lib/solicitacaoVagaToken.ts", "utf8");
  assert.ok(fonte.includes('from "node:crypto"') && fonte.includes("randomBytes"), "usa crypto.randomBytes");
  assert.ok(!fonte.includes("Math.random"), "sem Math.random");
  assert.equal(ALFABETO_BASE62.length, 62);
  assert.equal(new Set(ALFABETO_BASE62).size, 62);
  // Bytes controlados: 255, 254 e 248 (a partir do limite) são descartados; 247 % 62 = 61; 0 e 61 são aproveitados; 62 % 62 = 0.
  const entrada = [255, 254, 248, 247, 0, 61, 62, 123, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
  const sorteado = aleatorioBase62(12, () => Uint8Array.from(entrada));
  assert.equal(sorteado, [247, 0, 61, 62, 123, 1, 2, 3, 4, 5, 6, 7].map((b) => ALFABETO_BASE62[b % 62]).join(""));
  // Sem viés na prática: distribuição quase uniforme em 310.000 caracteres (5.000 por símbolo esperados).
  const contagem = new Map<string, number>();
  for (let i = 0; i < 25_000; i++) for (const c of aleatorioBase62(12)) contagem.set(c, (contagem.get(c) ?? 0) + 1);
  assert.equal(contagem.size, 62);
  const valores = [...contagem.values()];
  assert.ok(Math.max(...valores) / Math.min(...valores) < 1.15, `distribuição ${Math.min(...valores)}..${Math.max(...valores)}`);
  const unicos = new Set<string>();
  for (let i = 0; i < 10_000; i++) unicos.add(gerarTokenLink("Acme Indústria"));
  assert.equal(unicos.size, 10_000);
  const semNome = new Set<string>();
  for (let i = 0; i < 10_000; i++) semNome.add(gerarTokenLink(null));
  assert.equal(semNome.size, 10_000);
});
caso("formato do token: aceita o novo e o legado de 32 caracteres; rejeita lixo", () => {
  for (const ok of [TOKEN, TOKEN_B, TOKEN_LEGADO, "7kQ2mXp9RbTw", "a-b-c-7kQ2mXp9RbTw", "x".repeat(19) + "-7kQ2mXp9RbTw", "A_b-C_d-E_f-G_h-I_j-K_l-M_n-O_p-"]) assert.ok(formatoTokenValido(ok), ok);
  const lixo = [
    "", "curto", "7kQ2mXp9Rb", "7kQ2mXp9RbTwX", "tok_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345", "acme-industria-7kQ2mXp9Rb", "acme industria-7kQ2mXp9RbTw",
    "ACME-7kQ2mXp9RbTw", "acme--7kQ2mXp9RbTw", "-acme-7kQ2mXp9RbTw", "acme-7kQ2mXp9RbT!", "../../etc/passwd", "acme/7kQ2mXp9RbTw", "a".repeat(31) + "-7kQ2mXp9RbTw",
    "%00", "<script>", "a".repeat(100), TOKEN_LEGADO + "x", TOKEN_LEGADO.slice(1),
  ];
  for (const ruim of lixo) assert.ok(!formatoTokenValido(ruim), JSON.stringify(ruim));
  for (const naoTexto of [null, undefined, 12, {}, []]) assert.ok(!formatoTokenValido(naoTexto));
});
// ── Rotas (banco em memória) ─────────────────────────────────────────────────
const U1 = "unid-1";
const U2 = "unid-2";
const FUTURO = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
const PASSADO = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
function linhaLink(extra: Record<string, unknown> = {}) {
  return {
    id: "link-1", token: TOKEN, unidade_id: U1, nome_empresa: "Acme Indústria", criado_por_user_id: "user-1", criado_por_nome: "Ana", expira_em: FUTURO,
    revogado_em: null, usos: 0, created_at: new Date().toISOString(), condicoes: { ...PADROES_RS, taxa_sem_reposicao_pct: 40, taxa_cancelamento_pct: 0 },
    clausulas_adicionais: ["Cláusula extra"], ...extra,
  };
}
function novoBanco(links: Record<string, unknown>[] = [linhaLink()]) {
  return criarDb({
    solicitacao_vaga_links: links,
    solicitacoes_vagas: [],
    notificacoes_analista: [],
    analistas_perfil: [
      { id: "a1", user_id: "user-1", unidade_id: U1, acesso_todas_unidades: false, nome_completo: "Ana Analista", ativo: true, nivel_acesso: "analista" },
      { id: "a2", user_id: "user-2", unidade_id: U2, acesso_todas_unidades: false, nome_completo: "Bia Outra Unidade", ativo: true, nivel_acesso: "analista" },
    ],
  });
}
async function chamarRota(db: any, fn: (...a: any[]) => Promise<Response>, { metodo = "GET", url = "http://x/api", corpo, token = TOKEN, usuario = null, ip }: { metodo?: string; url?: string; corpo?: unknown; token?: string; usuario?: string | null; ip?: string } = {}) {
  db.usuario = usuario ? { id: usuario, email: `${usuario}@t.local`, app_metadata: { role: "analista" } } : null;
  (globalThis as any).__DB__ = db;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (ip) headers["x-forwarded-for"] = ip;
  const req = Object.assign(new Request(url, { method: metodo, headers, body: corpo === undefined ? undefined : JSON.stringify(corpo) }), { nextUrl: new URL(url) });
  const r = await fn(req, { params: Promise.resolve({ token }) });
  return { status: r.status, body: await r.json() };
}
const postPublico = (db: any, corpo: unknown, opcoes: { token?: string; ip?: string } = {}) => chamarRota(db, rotaPublica.POST, { metodo: "POST", corpo, ...opcoes });
const corpoValido = (extra: Record<string, unknown> = {}) => ({ ...montarCorpoEnvio(baseForm({ principais_atividades: "Atender clientes", nome: "Cliente Digitado SA", requisitos: { chips: { "CNH B": true }, cursos: {}, condicoes: {}, custom: [] }, sexo: "masc", idade: "até 40" })), ...extra });

const esperarPendentes = async () => { await Promise.all((globalThis as any).__PENDENTES__ ?? []); };
const silencio = console.error;
console.error = () => undefined; // as rotas registram falhas de notificação (sem banco de avisos aqui); o que importa é o resultado
await casoRota("GET público: link válido devolve nome e o texto numerado já renderizado (taxa 0 = sem cláusula de cancelamento; adicional em 1.7)", async () => {
  const r = await chamarRota(novoBanco(), rotaPublica.GET);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.nome_empresa, "Acme Indústria");
  assert.equal(r.body.data.condicoes.taxa_sem_reposicao_pct, 40);
  const itens = r.body.data.itens as { numero: string; texto: string }[];
  assert.ok(!itens.some((i) => i.texto.includes("cancelado ou congelado")));
  assert.deepEqual(itens.at(-1), { numero: "1.7", texto: "Cláusula extra" });
  assert.ok(!("token" in r.body.data) && !("unidade_id" in r.body.data) && !("id" in r.body.data), "só o necessário");
});
await casoRota("GET público: inexistente (404), expirado, revogado e no limite (410), todos com a mesma mensagem amigável", async () => {
  assert.equal((await chamarRota(novoBanco(), rotaPublica.GET, { token: "naoexiste-Zz9Yy8Xx7Ww6" })).status, 404);
  assert.equal((await chamarRota(novoBanco(), rotaPublica.GET, { token: "curto" })).status, 404, "formato inválido nem consulta o banco");
  for (const extra of [{ expira_em: PASSADO }, { revogado_em: PASSADO }, { usos: MAX_USOS_LINK }]) {
    const r = await chamarRota(novoBanco([linhaLink(extra)]), rotaPublica.GET);
    assert.equal(r.status, 410);
    assert.equal(r.body.error, MENSAGEM_LINK_INDISPONIVEL);
  }
});
await casoRota("link antigo de 32 caracteres continua funcionando (GET e POST) e token malformado dá 404 sem consultar o banco", async () => {
  const db = novoBanco([linhaLink({ token: TOKEN_LEGADO })]);
  const get = await chamarRota(db, rotaPublica.GET, { token: TOKEN_LEGADO });
  assert.equal(get.status, 200);
  assert.equal(get.body.data.nome_empresa, "Acme Indústria");
  assert.equal((await postPublico(db, corpoValido(), { token: TOKEN_LEGADO })).status, 201);
  assert.equal(db.tabelas.solicitacao_vaga_links[0].usos, 1);
  const semBanco = novoBanco();
  for (const ruim of ["curto", "tok_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345", "../etc/passwd", "ACME-7kQ2mXp9RbTw", "a".repeat(80), "acme--7kQ2mXp9RbTw"]) {
    assert.equal((await chamarRota(semBanco, rotaPublica.GET, { token: ruim })).status, 404, `GET ${ruim}`);
    assert.equal((await postPublico(semBanco, corpoValido(), { token: ruim })).status, 404, `POST ${ruim}`);
  }
  assert.equal(semBanco.consultas.length, 0, "nenhuma consulta ao banco para token fora do formato");
  assert.equal(semBanco.tabelas.solicitacoes_vagas.length, 0);
});
await casoRota("POST público: grava na fila (cliente_id nulo, R&S fixo, origem link, snapshot do LINK, IP do 1º x-forwarded-for) e conta o uso", async () => {
  const db = novoBanco();
  const r = await postPublico(db, corpoValido({ tipo_servico: "terceirizacao", unidade_id: U2, condicoes: { taxa_sem_reposicao_pct: 1 }, condicoes_aceitas: { forjado: true }, experiencia_minima: "6 meses" }), { ip: "203.0.113.7, 10.0.0.1" });
  assert.equal(r.status, 201);
  const sol = db.tabelas.solicitacoes_vagas;
  assert.equal(sol.length, 1);
  const s = sol[0];
  assert.equal(s.cliente_id, null);
  assert.equal(s.solicitado_por_user_id, null);
  assert.equal(s.tipo_servico, "recrutamento_selecao");
  assert.equal(s.unidade_id, U1, "unidade vem do link");
  assert.equal(s.origem, "link_publico");
  assert.equal(s.link_id, "link-1");
  assert.equal(s.cliente_nome, "Cliente Digitado SA");
  assert.equal(s.confidencial, false);
  assert.equal(s.aceite_ip, "203.0.113.7");
  assert.ok(s.aceite_taxa_cancelamento_em);
  assert.equal(s.condicoes_aceitas.condicoes.taxa_sem_reposicao_pct, 40, "condições do link, nunca as do corpo");
  assert.equal(s.condicoes_aceitas.condicoes.taxa_cancelamento_pct, 0);
  assert.equal(s.condicoes_aceitas.link_id, "link-1");
  assert.equal(s.condicoes_aceitas.itens.at(-1).numero, "1.7");
  assert.equal(s.dados_empresa.cnpj_cpf, CNPJ_OK, "documento gravado com máscara");
  assert.equal(s.dados_empresa.tipo_pessoa, "pj");
  assert.deepEqual(Object.keys(s.perfil_extra).sort(), ["experiencia_minima", "habilitacao_categoria", "idade", "local_trabalho", "pcd", "sexo", "veiculo_proprio"]);
  assert.equal(s.perfil_extra.sexo, "masc");
  assert.equal(s.perfil_extra.experiencia_minima, "6 meses");
  assert.equal(db.tabelas.solicitacao_vaga_links[0].usos, 1);
});
await casoRota("POST público: PF sem contato grava; honeypot responde 201 mas NÃO grava nem conta uso", async () => {
  const db = novoBanco();
  const pf = await postPublico(db, montarCorpoEnvio(baseForm({ tipo_pessoa: "pf", nome: "João da Silva", documento: CPF_OK, contato_nome: "", principais_atividades: "Atender clientes" })));
  assert.equal(pf.status, 201);
  assert.equal(db.tabelas.solicitacoes_vagas[0].dados_empresa.tipo_pessoa, "pf");
  assert.equal(db.tabelas.solicitacoes_vagas[0].dados_empresa.cnpj_cpf, CPF_OK);
  const antes = db.tabelas.solicitacoes_vagas.length;
  const robo = await postPublico(db, corpoValido({ website: "http://spam.example" }));
  assert.equal(robo.status, 201);
  assert.equal(db.tabelas.solicitacoes_vagas.length, antes);
  assert.equal(db.tabelas.solicitacao_vaga_links[0].usos, 1);
});
await casoRota("POST público: sem aceite → 400 e nada muda; link expirado/revogado → 410 sem gravar", async () => {
  const db = novoBanco();
  const semAceite = await postPublico(db, corpoValido({ aceite_condicoes: false }));
  assert.equal(semAceite.status, 400);
  assert.equal(db.tabelas.solicitacoes_vagas.length, 0);
  assert.equal(db.tabelas.solicitacao_vaga_links[0].usos, 0, "validação falhou: o envio não é consumido");
  for (const extra of [{ expira_em: PASSADO }, { revogado_em: PASSADO }]) {
    const bloqueado = novoBanco([linhaLink(extra)]);
    const r = await postPublico(bloqueado, corpoValido());
    assert.equal(r.status, 410);
    assert.equal(bloqueado.tabelas.solicitacoes_vagas.length, 0);
  }
  assert.equal((await postPublico(novoBanco(), "texto")).status, 400);
});
await casoRota("POST público: teto de 30 envios por link — o 31º é recusado e nada é gravado", async () => {
  const db = novoBanco();
  for (let i = 0; i < MAX_USOS_LINK; i++) assert.equal((await postPublico(db, corpoValido())).status, 201, `envio ${i + 1}`);
  assert.equal(db.tabelas.solicitacao_vaga_links[0].usos, MAX_USOS_LINK);
  const extra = await postPublico(db, corpoValido());
  assert.equal(extra.status, 410);
  assert.equal(extra.body.error, MENSAGEM_LINK_INDISPONIVEL);
  assert.equal(db.tabelas.solicitacoes_vagas.length, MAX_USOS_LINK);
  assert.equal((await chamarRota(db, rotaPublica.GET)).status, 410, "a página pública também passa a mostrar indisponível");
});
await casoRota("POST público: falha ao gravar devolve o envio ao link e responde 500 sem vazar dados", async () => {
  const db = novoBanco();
  db.falhas["solicitacoes_vagas.insert"] = "falha simulada com 11.222.333/0001-81";
  const r = await postPublico(db, corpoValido());
  assert.equal(r.status, 500);
  assert.ok(!JSON.stringify(r.body).includes("11.222"));
  assert.equal(db.tabelas.solicitacao_vaga_links[0].usos, 0);
});
await casoRota("rota do analista: gera link na unidade de quem gera, com condições (padrão se omitidas, taxa em branco = 0) e sem expor o token na auditoria", async () => {
  const db = novoBanco([]);
  const sem = await chamarRota(db, rotaLinks.POST, { metodo: "POST", usuario: "user-1", corpo: {} });
  assert.equal(sem.status, 201);
  const criado = db.tabelas.solicitacao_vaga_links[0];
  assert.equal(criado.unidade_id, U1);
  assert.equal(criado.criado_por_user_id, "user-1");
  assert.match(criado.token, /^[A-Za-z0-9]{12}$/, "sem nome de empresa: só os 12 aleatórios");
  assert.deepEqual(criado.condicoes, PADROES_RS);
  assert.ok(sem.body.data.url.endsWith(`/solicitar-vaga/${criado.token}`));
  assert.ok(new Date(criado.expira_em).getTime() > Date.now() + 14 * 24 * 3600 * 1000, "15 dias por padrão");
  const comTaxaVazia = await chamarRota(db, rotaLinks.POST, { metodo: "POST", usuario: "user-1", corpo: { validade_dias: 7, condicoes: { taxa_cancelamento_pct: "" }, clausulas_adicionais: ["x"] } });
  assert.equal(comTaxaVazia.status, 201);
  assert.strictEqual(db.tabelas.solicitacao_vaga_links[1].condicoes.taxa_cancelamento_pct, 0);
  assert.equal((await chamarRota(db, rotaLinks.POST, { metodo: "POST", usuario: "user-1", corpo: { validade_dias: 99 } })).status, 400);
  assert.equal((await chamarRota(db, rotaLinks.POST, { metodo: "POST", usuario: null, corpo: {} })).status, 401);
  await esperarPendentes();
  const auditorias = db.tabelas.audit_logs.filter((a: any) => a.acao === "solicitacao_link_criado");
  assert.equal(auditorias.length, 2);
  assert.deepEqual(Object.keys(auditorias[1].detalhes).sort(), ["clausulas_adicionais", "condicoes", "validade_dias"]);
  assert.strictEqual(auditorias[1].detalhes.condicoes.taxa_cancelamento_pct, 0);
  for (const a of auditorias) assert.ok(!JSON.stringify(a).includes(db.tabelas.solicitacao_vaga_links[0].token) && !JSON.stringify(a).includes(db.tabelas.solicitacao_vaga_links[1].token), "token fora da auditoria");
});
await casoRota("rota do analista: lista só os links da própria unidade; revogar de outra unidade = 404; revogar de verdade derruba o link público", async () => {
  const ID1 = "00000000-0000-4000-8000-000000000001";
  const ID2 = "00000000-0000-4000-8000-0000000000b2";
  const db = novoBanco([linhaLink({ id: ID1 }), linhaLink({ id: ID2, token: TOKEN_B, unidade_id: U2, nome_empresa: "Outra" })]);
  const lista = await chamarRota(db, rotaLinks.GET, { usuario: "user-1" });
  assert.equal(lista.status, 200);
  assert.deepEqual(lista.body.data.map((l: any) => l.id), [ID1]);
  assert.equal(lista.body.data[0].status, "ativo");
  assert.equal(lista.body.data[0].max_usos, MAX_USOS_LINK);
  assert.equal((await chamarRota(db, rotaLinks.PATCH, { metodo: "PATCH", usuario: "user-2", corpo: { id: ID1 } })).status, 404, "analista de outra unidade não revoga");
  assert.equal((await chamarRota(db, rotaLinks.PATCH, { metodo: "PATCH", usuario: "user-1", corpo: { id: ID2 } })).status, 404, "link de outra unidade");
  assert.equal(db.tabelas.solicitacao_vaga_links[0].revogado_em, null);
  assert.equal((await chamarRota(db, rotaLinks.PATCH, { metodo: "PATCH", usuario: "user-1", corpo: { id: "nao-e-uuid" } })).status, 400);
  const ok = await chamarRota(db, rotaLinks.PATCH, { metodo: "PATCH", usuario: "user-1", corpo: { id: ID1 } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.status, "revogado");
  assert.equal((await chamarRota(db, rotaPublica.GET)).status, 410, "o link público deixa de abrir");
  const via = await chamarRota(db, rotaLinks.DELETE, { metodo: "DELETE", usuario: "user-1", url: `http://x/api?id=${ID1}` });
  assert.equal(via.status, 200, "revogar de novo é idempotente");
  await esperarPendentes();
  assert.equal(db.tabelas.audit_logs.filter((a: any) => a.acao === "solicitacao_link_revogado").length, 1, "audita só a primeira revogação");
});

await casoRota("colisão de token: nova tentativa com outro token, no máximo 3; outro erro não repete; o token não vai a log nem a auditoria", async () => {
  const tentados: string[] = [];
  const colisao = { code: "23505", message: "duplicate key value violates unique constraint" };
  const duasColisoes = await inserirComTokenNovo<{ id: string }>("Acme", async (t) => {
    tentados.push(t);
    return tentados.length < 3 ? { data: null, error: colisao } : { data: { id: "ok" }, error: null };
  });
  assert.equal(duasColisoes.tentativas, 3);
  assert.deepEqual(duasColisoes.data, { id: "ok" });
  assert.equal(new Set(tentados).size, 3, "cada tentativa usa um token novo");
  tentados.length = 0;
  const sempreColide = await inserirComTokenNovo<{ id: string }>("Acme", async (t) => { tentados.push(t); return { data: null, error: colisao }; });
  assert.equal(tentados.length, 3, "no máximo 3 tentativas");
  assert.equal(sempreColide.error?.code, "23505");
  tentados.length = 0;
  const outroErro = await inserirComTokenNovo<{ id: string }>("Acme", async (t) => { tentados.push(t); return { data: null, error: { code: "42501", message: "x" } }; });
  assert.equal(tentados.length, 1, "erro que não é colisão não repete");
  assert.equal(outroErro.error?.code, "42501");
  // Na rota: três colisões seguidas → 500 com mensagem genérica, exatamente 3 inserts, log só com o código.
  const db = novoBanco([]);
  db.falhas["solicitacao_vaga_links.insert"] = colisao;
  const logs: unknown[][] = [];
  console.error = (...args: unknown[]) => { logs.push(args); };
  const r = await chamarRota(db, rotaLinks.POST, { metodo: "POST", usuario: "user-1", corpo: { nome_empresa: "Acme Indústria" } });
  console.error = () => undefined;
  assert.equal(r.status, 500);
  assert.equal(r.body.error, "Não foi possível gerar o link.");
  assert.equal(db.consultas.filter((c: any) => c.tabela === "solicitacao_vaga_links" && c.op === "insert").length, 3);
  assert.deepEqual(logs, [["[POST /api/solicitacoes-vagas/links]", "23505"]]);
  assert.equal(db.tabelas.solicitacao_vaga_links.length, 0);
  await esperarPendentes();
  assert.equal((db.tabelas.audit_logs ?? []).filter((a: any) => a.acao === "solicitacao_link_criado").length, 0, "falhou: nada auditado");
  // Rota gerando o link: token no formato novo com o slug do nome e fora da auditoria.
  const ok = await chamarRota(novoBanco([]), rotaLinks.POST, { metodo: "POST", usuario: "user-1", corpo: { nome_empresa: "Acme Indústria" } });
  assert.equal(ok.status, 201);
  assert.match(ok.body.data.url, /\/solicitar-vaga\/acme-industria-[A-Za-z0-9]{12}$/);
});

// ── Condições aceitas no link -> campos da vaga (Fase 2A) ────────────────────
const snap = (condicoes: Record<string, unknown>) => ({ link_id: "link-1", condicoes, clausulas_adicionais: [], itens: [] });
const COND_PADRAO = { taxa_sem_reposicao_pct: 45, taxa_com_reposicao_pct: 55, prazo_envio_curriculos_dias_uteis: 8, taxa_cancelamento_pct: 25, prazo_faturamento_dias: 14 };
caso("condicoesParaVaga: padrão da proposta (45 / 14 dias / cancelamento 25) e a taxa com reposição (55) fica só no snapshot", () => {
  assert.deepEqual(condicoesParaVaga(snap(COND_PADRAO)), {
    fee_rs_percentual: 45, fee_rs_prazo_cobranca: "14 dias", taxa_cancelamento: true, taxa_cancelamento_percentual: 25,
  });
  const diferente = condicoesParaVaga(snap({ ...COND_PADRAO, taxa_sem_reposicao_pct: 40, taxa_com_reposicao_pct: 60 }));
  assert.equal(diferente.fee_rs_percentual, 40, "usa a taxa SEM reposição, não a com reposição");
  assert.ok(!JSON.stringify(diferente).includes("60"));
  assert.equal(condicoesParaVaga(snap({ ...COND_PADRAO, taxa_sem_reposicao_pct: 45.5 })).fee_rs_percentual, 45.5, "percentual de percentual (45,5), nunca 0,45");
  assert.equal(condicoesParaVaga(snap({ ...COND_PADRAO, prazo_faturamento_dias: 30 })).fee_rs_prazo_cobranca, "30 dias");
  assert.equal(condicoesParaVaga(snap({ ...COND_PADRAO, taxa_sem_reposicao_pct: 100 })).fee_rs_percentual, 100);
});
caso("condicoesParaVaga: taxa de cancelamento 0 = false e percentual nulo; maior que 0 = true e o próprio valor", () => {
  assert.deepEqual(condicoesParaVaga(snap({ ...COND_PADRAO, taxa_cancelamento_pct: 0 })), {
    fee_rs_percentual: 45, fee_rs_prazo_cobranca: "14 dias", taxa_cancelamento: false, taxa_cancelamento_percentual: null,
  });
  const vinteCinco = condicoesParaVaga(snap({ ...COND_PADRAO, taxa_cancelamento_pct: 25 }));
  assert.equal(vinteCinco.taxa_cancelamento, true);
  assert.strictEqual(vinteCinco.taxa_cancelamento_percentual, 25);
  const meio = condicoesParaVaga(snap({ ...COND_PADRAO, taxa_cancelamento_pct: 0.5 }));
  assert.equal(meio.taxa_cancelamento, true);
  assert.strictEqual(meio.taxa_cancelamento_percentual, 0.5);
  assert.strictEqual(condicoesParaVaga(snap({ ...COND_PADRAO, taxa_cancelamento_pct: 100 })).taxa_cancelamento_percentual, 100);
});
caso("condicoesParaVaga: snapshot ausente, nulo, de outro tipo ou incompleto devolve tudo nulo/false, sem completar com padrões", () => {
  const invalidos: unknown[] = [
    undefined, null, "texto", "{}", 42, true, [], [COND_PADRAO], {}, { condicoes: null }, { condicoes: "x" }, { condicoes: [] }, { condicoes: {} },
    { itens: [{ numero: "1.1", texto: "x" }], link_id: "l" },
    { condicoes: { taxa_sem_reposicao_pct: 45 } },
    { condicoes: { taxa_sem_reposicao_pct: 45, prazo_faturamento_dias: 14 } },
    { condicoes: { taxa_sem_reposicao_pct: 45, taxa_cancelamento_pct: 25 } },
    { condicoes: { prazo_faturamento_dias: 14, taxa_cancelamento_pct: 25 } },
    snap({ ...COND_PADRAO, taxa_sem_reposicao_pct: undefined }),
    snap({ ...COND_PADRAO, taxa_sem_reposicao_pct: null }),
    snap({ ...COND_PADRAO, prazo_faturamento_dias: null }),
    snap({ ...COND_PADRAO, taxa_cancelamento_pct: null }),
  ];
  for (const ruim of invalidos) assert.deepEqual(condicoesParaVaga(ruim), CONDICOES_VAGA_VAZIAS, JSON.stringify(ruim));
  assert.deepEqual(CONDICOES_VAGA_VAZIAS, { fee_rs_percentual: null, fee_rs_prazo_cobranca: null, taxa_cancelamento: false, taxa_cancelamento_percentual: null });
});
caso("condicoesParaVaga: valores fora de faixa, de outro tipo ou não finitos são recusados por inteiro (nada parcial)", () => {
  const fora: Record<string, unknown>[] = [
    { taxa_sem_reposicao_pct: 0, taxa_com_reposicao_pct: 0 }, { taxa_sem_reposicao_pct: 0, taxa_com_reposicao_pct: undefined }, { taxa_sem_reposicao_pct: 0, taxa_com_reposicao_pct: "55" }, { taxa_sem_reposicao_pct: 0, taxa_com_reposicao_pct: 101 }, { taxa_sem_reposicao_pct: -45 }, { taxa_sem_reposicao_pct: 100.01 }, { taxa_sem_reposicao_pct: 101 }, { taxa_sem_reposicao_pct: 4500 },
    { taxa_sem_reposicao_pct: "45" }, { taxa_sem_reposicao_pct: "45,5" }, { taxa_sem_reposicao_pct: NaN }, { taxa_sem_reposicao_pct: Infinity }, { taxa_sem_reposicao_pct: [45] }, { taxa_sem_reposicao_pct: {} },
    { prazo_faturamento_dias: 0 }, { prazo_faturamento_dias: -1 }, { prazo_faturamento_dias: 1.5 }, { prazo_faturamento_dias: 366 }, { prazo_faturamento_dias: "14" }, { prazo_faturamento_dias: "14 dias" }, { prazo_faturamento_dias: NaN },
    { taxa_cancelamento_pct: -1 }, { taxa_cancelamento_pct: 100.5 }, { taxa_cancelamento_pct: 101 }, { taxa_cancelamento_pct: "25" }, { taxa_cancelamento_pct: NaN }, { taxa_cancelamento_pct: -Infinity }, { taxa_cancelamento_pct: true },
  ];
  for (const f of fora) assert.deepEqual(condicoesParaVaga(snap({ ...COND_PADRAO, ...f })), CONDICOES_VAGA_VAZIAS, JSON.stringify(f));
  assert.equal(condicoesParaVaga(snap({ ...COND_PADRAO, prazo_faturamento_dias: 365 })).fee_rs_prazo_cobranca, "365 dias", "limites válidos passam");
  assert.equal(condicoesParaVaga(snap({ ...COND_PADRAO, prazo_faturamento_dias: 1 })).fee_rs_prazo_cobranca, "1 dia", "singular só para 1");
  for (const n of [2, 7, 14, 30, 365]) assert.equal(condicoesParaVaga(snap({ ...COND_PADRAO, prazo_faturamento_dias: n })).fee_rs_prazo_cobranca, `${n} dias`);
});
caso("condicoesParaVaga: nunca lança (acesso que explode) nem altera a entrada", () => {
  const explosivo = new Proxy({}, { get() { throw new Error("boom"); } });
  assert.deepEqual(condicoesParaVaga(explosivo), CONDICOES_VAGA_VAZIAS);
  assert.deepEqual(condicoesParaVaga({ get condicoes(): unknown { throw new Error("boom"); } }), CONDICOES_VAGA_VAZIAS);
  const entrada = snap({ ...COND_PADRAO });
  const copia = structuredClone(entrada);
  condicoesParaVaga(entrada);
  assert.deepEqual(entrada, copia);
  const a = condicoesParaVaga(null);
  a.fee_rs_percentual = 99;
  assert.equal(CONDICOES_VAGA_VAZIAS.fee_rs_percentual, null, "devolve cópia: mexer no resultado não contamina a constante");
});

const SOL_PEND = "00000000-0000-4000-8000-0000000000aa";
function solicitacaoLinha(extra: Record<string, unknown> = {}) {
  return {
    id: SOL_PEND, status: "pendente", origem: "link_publico", tipo_servico: "recrutamento_selecao", unidade_id: U1, cliente_id: null,
    cliente_nome: "Cliente Digitado SA", cargo: "Auxiliar administrativo", num_posicoes: 1, cidade: "Hortolândia", estado: "SP", salario: "2500",
    dados_empresa: { tipo_pessoa: "pj", nome: "Cliente Digitado SA", cnpj_cpf: CNPJ_OK, contato_nome: "Maria Souza", telefone: "(19) 99999-8888", email: "maria@cliente.com.br", email_nf: "fin@cliente.com.br" },
    perfil_extra: { sexo: "fem", idade: "até 35", veiculo_proprio: "nao" },
    condicoes_aceitas: snap({ ...COND_PADRAO, taxa_sem_reposicao_pct: 40, taxa_com_reposicao_pct: 55, prazo_faturamento_dias: 15, taxa_cancelamento_pct: 20 }),
    aceite_ip: "203.0.113.7", confidencial: false, created_at: new Date().toISOString(), ...extra,
  };
}
function bancoDeAprovacao(solicitacao: Record<string, unknown>) {
  return criarDb({
    solicitacoes_vagas: [solicitacao],
    vagas: [],
    analistas_perfil: [{ id: "a1", user_id: "user-1", unidade_id: U1, acesso_todas_unidades: false, nome_completo: "Ana Analista", ativo: true, nivel_acesso: "analista" }],
    audit_logs: [],
  });
}
const aprovar = (db: any, id = SOL_PEND) => chamarRota(db, rotaFromSolicitacao.POST, { metodo: "POST", usuario: "user-1", corpo: { solicitacao_id: id } });
const CAMPOS_DA_TAXA = ["fee_rs_percentual", "fee_rs_prazo_cobranca", "taxa_cancelamento", "taxa_cancelamento_percentual"];

await casoRota("Criar Vaga de solicitação do LINK (R&S): a vaga nasce com a taxa, o prazo e a taxa de cancelamento do snapshot", async () => {
  const db = bancoDeAprovacao(solicitacaoLinha());
  const r = await aprovar(db);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const vaga = db.tabelas.vagas[0];
  assert.equal(vaga.fee_rs_percentual, 40, "taxa SEM reposição do snapshot");
  assert.equal(vaga.fee_rs_prazo_cobranca, "15 dias");
  assert.equal(vaga.taxa_cancelamento, true);
  assert.equal(vaga.taxa_cancelamento_percentual, 20);
  assert.equal(db.tabelas.solicitacoes_vagas[0].status, "aprovada");
  assert.equal(db.tabelas.solicitacoes_vagas[0].vaga_id, vaga.id);
  // sem taxa de cancelamento no snapshot: false e nulo
  const semTaxa = bancoDeAprovacao(solicitacaoLinha({ condicoes_aceitas: snap({ ...COND_PADRAO, taxa_cancelamento_pct: 0 }) }));
  assert.equal((await aprovar(semTaxa)).status, 201);
  const v2 = semTaxa.tabelas.vagas[0];
  assert.deepEqual([v2.fee_rs_percentual, v2.fee_rs_prazo_cobranca, v2.taxa_cancelamento, v2.taxa_cancelamento_percentual], [45, "14 dias", false, null]);
});
await casoRota("Criar Vaga de solicitação do PORTAL: nenhum dos 4 campos é enviado ao banco, mesmo com condicoes_aceitas presente", async () => {
  for (const extra of [{ origem: "portal", condicoes_aceitas: null }, { origem: "portal" }, { origem: undefined }]) {
    const sol: Record<string, unknown> = solicitacaoLinha({ cliente_id: "cliente-1", dados_empresa: null, ...extra });
    if (extra.origem === undefined) delete sol.origem;
    const db = bancoDeAprovacao(sol);
    const r = await aprovar(db);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const vaga = db.tabelas.vagas[0];
    for (const campo of CAMPOS_DA_TAXA) assert.ok(!(campo in vaga), `${campo} não deve ser enviado para vaga do portal`);
    await esperarPendentes();
    assert.equal(db.tabelas.audit_logs.filter((a: any) => a.acao === "vaga_condicoes_copiadas_do_link").length, 0, "portal não gera auditoria de condições");
  }
});
await casoRota("Criar Vaga: pcd da vaga = perfil_extra.pcd === 'sim' (link e portal); 'nao', ausente ou perfil nulo = false; 'PCD' nunca entra nos requisitos", async () => {
  for (const origem of ["link_publico", "portal"]) {
    for (const [pcd, esperado] of [["sim", true], ["nao", false], [undefined, false], [null, false]] as const) {
      const sol = solicitacaoLinha({ origem, cliente_id: origem === "portal" ? "cliente-1" : null, requisitos: "• Ensino Médio", perfil_extra: { sexo: "fem", veiculo_proprio: "nao", ...(pcd === undefined ? {} : { pcd }) } });
      const db = bancoDeAprovacao(sol);
      const r = await aprovar(db);
      assert.equal(r.status, 201, `${origem}/${pcd}: ${JSON.stringify(r.body)}`);
      const vaga = db.tabelas.vagas[0];
      assert.strictEqual(vaga.pcd, esperado, `${origem}/${String(pcd)}`);
      assert.ok(!/pcd|defici/i.test(String(vaga.requisitos ?? "")), "a marca PCD não é repetida nos requisitos");
      assert.equal(vaga.requisitos, "• Ensino Médio", "requisitos iguais aos de antes");
    }
    const semPerfil = solicitacaoLinha({ origem, cliente_id: origem === "portal" ? "cliente-1" : null, perfil_extra: null });
    const db2 = bancoDeAprovacao(semPerfil);
    assert.equal((await aprovar(db2)).status, 201);
    assert.strictEqual(db2.tabelas.vagas[0].pcd, false, `${origem}: sem perfil_extra`);
  }
});
await casoRota("Criar Vaga do link: só copia em R&S; outro tipo de serviço não recebe nada", async () => {
  const db = bancoDeAprovacao(solicitacaoLinha({ tipo_servico: "terceirizacao" }));
  assert.equal((await aprovar(db)).status, 201);
  for (const campo of CAMPOS_DA_TAXA) assert.ok(!(campo in db.tabelas.vagas[0]), campo);
  await esperarPendentes();
  assert.equal(db.tabelas.audit_logs.length, 0);
});
await casoRota("Criar Vaga do link com snapshot ausente ou inválido: a vaga é criada normalmente, sem taxa (nada inventado) e a auditoria registra que nada foi copiado", async () => {
  const invalidos: unknown[] = [null, {}, "lixo", { condicoes: { taxa_sem_reposicao_pct: "45" } }, snap({ ...COND_PADRAO, prazo_faturamento_dias: 0 }), { itens: [], link_id: "l" }];
  for (const condicoes_aceitas of invalidos) {
    const db = bancoDeAprovacao(solicitacaoLinha({ condicoes_aceitas }));
    const r = await aprovar(db);
    assert.equal(r.status, 201, JSON.stringify(condicoes_aceitas));
    const vaga = db.tabelas.vagas[0];
    assert.equal(vaga.titulo, "Auxiliar administrativo");
    assert.deepEqual([vaga.fee_rs_percentual, vaga.fee_rs_prazo_cobranca, vaga.taxa_cancelamento, vaga.taxa_cancelamento_percentual], [null, null, false, null]);
    assert.equal(db.tabelas.solicitacoes_vagas[0].status, "aprovada");
    await esperarPendentes();
    const [aud] = db.tabelas.audit_logs.filter((a: any) => a.acao === "vaga_condicoes_copiadas_do_link");
    assert.equal(aud.detalhes.copiadas, false);
    assert.equal(aud.detalhes.fee_rs_percentual, null);
  }
});
await casoRota("auditoria da cópia: só ids, números e o texto do prazo — nenhum dado do cliente, do contato, do IP nem o token", async () => {
  const db = bancoDeAprovacao(solicitacaoLinha());
  const r = await aprovar(db);
  assert.equal(r.status, 201);
  await esperarPendentes();
  const [aud] = db.tabelas.audit_logs.filter((a: any) => a.acao === "vaga_condicoes_copiadas_do_link");
  assert.ok(aud, "auditoria gravada");
  assert.equal(aud.entidade, "vagas");
  assert.equal(aud.entidade_id, db.tabelas.vagas[0].id);
  assert.deepEqual(aud.detalhes, {
    solicitacao_id: SOL_PEND, copiadas: true, fee_rs_percentual: 40, fee_rs_prazo_cobranca: "15 dias", taxa_cancelamento: true, taxa_cancelamento_percentual: 20,
  });
  const texto = JSON.stringify(aud);
  for (const proibido of ["11.222", "11222333", "@", "(19)", "99999", "Maria", "Cliente Digitado", "203.0.113", TOKEN, TOKEN_LEGADO, "token", "cnpj", "telefone", "email"]) {
    assert.ok(!texto.includes(proibido), `auditoria não pode conter "${proibido}"`);
  }
  assert.equal(aud.usuario_id, "user-1");
});
await casoRota("falha na auditoria ou na leitura do snapshot nunca impede a criação da vaga", async () => {
  const db = bancoDeAprovacao(solicitacaoLinha());
  db.falhas["audit_logs.insert"] = "falha simulada na auditoria";
  const r = await aprovar(db);
  assert.equal(r.status, 201);
  assert.equal(db.tabelas.vagas.length, 1);
  assert.equal(db.tabelas.vagas[0].fee_rs_percentual, 40);
  // condicoes_aceitas fora do formato esperado (texto) também não derruba nada
  const lixo = bancoDeAprovacao(solicitacaoLinha({ condicoes_aceitas: "isto não é um snapshot" }));
  assert.equal((await aprovar(lixo)).status, 201);
  assert.equal(lixo.tabelas.vagas.length, 1);
});


// ── O select da aprovação traz as colunas que a cópia das condições usa ──────
caso("from-solicitacao lê solicitacoes_vagas com select que traz origem, tipo_servico e condicoes_aceitas (se o select for reduzido, este teste quebra)", () => {
  const fonte = fs.readFileSync("src/app/api/vagas/from-solicitacao/route.ts", "utf8");
  const achado = fonte.match(/\.from\("solicitacoes_vagas"\)\s*\.select\(("[^"]*")\)/);
  assert.ok(achado, "select de solicitacoes_vagas não encontrado");
  const colunas = achado![1].slice(1, -1);
  if (colunas.trim() !== "*") {
    for (const c of ["origem", "tipo_servico", "condicoes_aceitas", "cliente_id", "unidade_id"]) assert.ok(colunas.split(",").map((x) => x.trim()).includes(c), `select sem a coluna ${c}`);
  }
  // E o uso das três colunas continua no código (não só o select).
  for (const uso of ["sol.origem", "sol.tipo_servico", "sol.condicoes_aceitas"]) assert.ok(fonte.includes(uso), `a rota não usa mais ${uso}`);
});

// ── Cobrança R&S sem cliente: aviso interno (aditivo), retorno e demais caminhos iguais ──
function bancoDeCobranca(vagaExtra: Record<string, unknown> = {}) {
  return criarDb({
    vagas: [{
      id: "vaga-1", titulo: "Auxiliar administrativo", tipo_servico: "recrutamento_selecao", fee_rs_percentual: 40, fee_rs_prazo_cobranca: "15 dias",
      cliente_id: null, cliente_nome: null, cliente_nome_temp: "Cliente Digitado SA", unidade_id: U1, taxa_cancelamento: true, taxa_cancelamento_percentual: 20,
      salario: "2500", ...vagaExtra,
    }],
    candidatos_vagas: [{ id: "cv-1", candidato_id: "cand-1", vaga_id: "vaga-1" }],
    candidatos: [{ id: "cand-1", nome_completo: "Fulano de Tal" }],
    clientes: [],
    cobrancas_rs: [],
    notificacoes_analista: [],
    analistas_perfil: [{ id: "a1", user_id: "user-1", unidade_id: U1, acesso_todas_unidades: false, nome_completo: "Ana Analista", ativo: true, nivel_acesso: "analista" }],
  });
}
const avisosSemCliente = (db: any) => db.tabelas.notificacoes_analista.filter((n: any) => n.titulo === TITULO_AVISO_VAGA_SEM_CLIENTE);
// O memdb grava criado_em, não created_at (o Postgres grava created_at por padrão): copia, para a janela de 24h enxergar a linha.
const comoNoBanco = (db: any) => { for (const n of db.tabelas.notificacoes_analista) n.created_at ??= new Date().toISOString(); };

await casoRota("cobrança de contratação: vaga com taxa e SEM cliente (cliente_id e cliente_nome nulos) avisa o analista, não cria cobrança e o retorno é o de sempre", async () => {
  const db = bancoDeCobranca();
  (globalThis as any).__DB__ = db;
  const r = await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1");
  assert.deepEqual(r, { criada: false, motivo: "sem_cliente_vinculado" });
  assert.equal(db.tabelas.cobrancas_rs.length, 0);
  const avisos = avisosSemCliente(db);
  assert.ok(avisos.length >= 1, "aviso gravado");
  for (const a of avisos) {
    assert.equal(a.tipo, "fee_rs_nao_configurado", "mesmo tipo de notificação do aviso de taxa");
    assert.equal(a.vaga_id, "vaga-1");
    assert.equal(a.unidade_id, U1);
    assert.equal(a.candidato_id, "cand-1");
    assert.ok(a.mensagem.includes('"Auxiliar administrativo"'), "cita o título da vaga");
    assert.match(a.mensagem, /cadastre ou vincule o cliente à vaga para a cobrança ser gerada/i);
    assert.match(a.mensagem, /contratado/);
    const texto = JSON.stringify(a);
    for (const proibido of ["Fulano", "Cliente Digitado", "@", "11.222", "(19)", "cnpj", "telefone"]) assert.ok(!texto.includes(proibido), `aviso não pode conter "${proibido}"`);
  }
});
await casoRota("cobrança sem cliente: o aviso não repete em 24h (mesma vaga e candidato) e volta a valer depois da janela", async () => {
  const db = bancoDeCobranca();
  (globalThis as any).__DB__ = db;
  await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1");
  comoNoBanco(db);
  const primeiros = avisosSemCliente(db).length;
  assert.ok(primeiros >= 1);
  for (let i = 0; i < 3; i++) assert.deepEqual(await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1"), { criada: false, motivo: "sem_cliente_vinculado" });
  assert.equal(avisosSemCliente(db).length, primeiros, "não repetiu dentro de 24h");
  for (const n of db.tabelas.notificacoes_analista) n.created_at = new Date(Date.now() - 25 * 3600 * 1000).toISOString();
  await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1");
  assert.ok(avisosSemCliente(db).length > primeiros, "passadas 24h, avisa de novo");
});
await casoRota("cobrança: vaga com cliente_nome legado preenchido continua gerando a cobrança normalmente, sem o aviso novo", async () => {
  const db = bancoDeCobranca({ cliente_nome: "Cliente Legado SA" });
  (globalThis as any).__DB__ = db;
  const r = await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1");
  assert.equal(r.criada, true);
  assert.equal(db.tabelas.cobrancas_rs.length, 1);
  assert.equal(db.tabelas.cobrancas_rs[0].cliente_nome_snapshot, "Cliente Legado SA");
  assert.equal(db.tabelas.cobrancas_rs[0].fee_percentual, 40);
  assert.equal(avisosSemCliente(db).length, 0);
});
await casoRota("cobrança sem cliente: falha ao notificar não impede o retorno (nem lança)", async () => {
  const db = bancoDeCobranca();
  db.falhas["notificacoes_analista.insert"] = "falha simulada";
  (globalThis as any).__DB__ = db;
  assert.deepEqual(await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1"), { criada: false, motivo: "sem_cliente_vinculado" });
  const db2 = bancoDeCobranca();
  db2.falhas["notificacoes_analista.select"] = "falha simulada na checagem de repetição";
  (globalThis as any).__DB__ = db2;
  assert.deepEqual(await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1"), { criada: false, motivo: "sem_cliente_vinculado" });
  assert.equal(db2.tabelas.cobrancas_rs.length, 0);
});
await casoRota("demais caminhos da cobrança não mudam: sem taxa continua 'sem_fee_configurado' (com o aviso de sempre, sem o novo); não-R&S e 'já existe' idem", async () => {
  const semTaxa = bancoDeCobranca({ fee_rs_percentual: null });
  (globalThis as any).__DB__ = semTaxa;
  assert.deepEqual(await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1"), { criada: false, motivo: "sem_fee_configurado" });
  assert.equal(avisosSemCliente(semTaxa).length, 0, "ramo da taxa ausente não usa o aviso novo");
  assert.ok(semTaxa.tabelas.notificacoes_analista.some((n: any) => n.titulo === "Taxa de R&S não configurada"), "aviso de taxa ausente, como antes");
  const terc = bancoDeCobranca({ tipo_servico: "terceirizacao" });
  (globalThis as any).__DB__ = terc;
  assert.deepEqual(await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1"), { criada: false, motivo: "nao_e_rs" });
  assert.equal(terc.tabelas.notificacoes_analista.length, 0);
  const jaExiste = bancoDeCobranca();
  jaExiste.tabelas.cobrancas_rs.push({ id: "c1", candidato_vaga_id: "cv-1", vaga_id: "vaga-1", tipo: "contratacao" });
  (globalThis as any).__DB__ = jaExiste;
  assert.deepEqual(await gerarCobrancaRSSeAplicavel("vaga-1", "cv-1"), { criada: false, motivo: "ja_existe" });
  assert.equal(jaExiste.tabelas.notificacoes_analista.length, 0);
});
await casoRota("cobrança de cancelamento: vaga sem cliente avisa e não cria; com cliente_nome legado cria como antes; sem taxa de cancelamento segue 'sem_taxa_cancelamento_configurada'", async () => {
  const sem = bancoDeCobranca();
  (globalThis as any).__DB__ = sem;
  assert.deepEqual(await gerarCobrancaCancelamentoRSSeAplicavel("vaga-1"), { criada: false, motivo: "sem_cliente_vinculado" });
  assert.equal(sem.tabelas.cobrancas_rs.length, 0);
  const [aviso] = avisosSemCliente(sem);
  assert.ok(aviso, "aviso gravado");
  assert.equal(aviso.candidato_id, null);
  assert.equal(aviso.vaga_id, "vaga-1");
  assert.ok(aviso.mensagem.includes('"Auxiliar administrativo"') && /foi cancelada/.test(aviso.mensagem) && /cadastre ou vincule o cliente/i.test(aviso.mensagem));
  const legado = bancoDeCobranca({ cliente_nome: "Cliente Legado SA" });
  (globalThis as any).__DB__ = legado;
  const r = await gerarCobrancaCancelamentoRSSeAplicavel("vaga-1");
  assert.equal(r.criada, true);
  assert.equal(legado.tabelas.cobrancas_rs[0].tipo, "cancelamento");
  assert.equal(legado.tabelas.cobrancas_rs[0].cliente_nome_snapshot, "Cliente Legado SA");
  assert.equal(avisosSemCliente(legado).length, 0);
  const semTaxa = bancoDeCobranca({ taxa_cancelamento: false, taxa_cancelamento_percentual: null });
  (globalThis as any).__DB__ = semTaxa;
  assert.deepEqual(await gerarCobrancaCancelamentoRSSeAplicavel("vaga-1"), { criada: false, motivo: "sem_taxa_cancelamento_configurada" });
  assert.equal(avisosSemCliente(semTaxa).length, 0);
});

// ── Salário: mesmo formato gravado do portal + o servidor só aceita o que o seletor gera ───────────────────────────────────
import { salarioParaEnvio, salarioLegivel, escolherOpcaoSalario, opcaoSalarioAtual, salarioPublicoValido } from "../src/lib/solicitacaoVagaPublicaForm";
caso("salário: valor por mês, por hora, à combinar, pretensão e vazio geram o mesmo texto do portal", () => {
  const f = formularioInicial(null);
  const mes = escolherOpcaoSalario(f, "mes");
  assert.equal(salarioParaEnvio({ ...mes, salario: "2500" }), "2500");
  assert.equal(salarioLegivel({ ...mes, salario: "2500" })?.replace(/\u00a0/g, " "), "R$ 2.500,00 por mês");
  const hora = escolherOpcaoSalario(f, "hora");
  assert.equal(opcaoSalarioAtual(hora), "hora");
  assert.equal(salarioParaEnvio({ ...hora, salario: "9.5" }), formatarSalarioHora(9.5));
  assert.equal(salarioParaEnvio({ ...hora, salario: "9.5" }), "R$ 9,50/hora");
  assert.equal(salarioLegivel({ ...hora, salario: "9.5" })?.replace(/\u00a0/g, " "), "R$ 9,50 por hora");
  const comb = escolherOpcaoSalario(f, "a_combinar");
  assert.equal(salarioParaEnvio(comb), CONST_A_COMBINAR);
  assert.equal(salarioLegivel(comb), "À combinar");
  assert.equal(salarioParaEnvio(escolherOpcaoSalario(f, "pretensao")), CONST_PRETENSAO);
  assert.equal(salarioParaEnvio(mes), null);
  assert.equal(salarioParaEnvio({ ...hora, salario: "0" }), null);
  // trocar de opção zera o valor; clicar na opção já escolhida preserva o que foi digitado
  assert.equal(escolherOpcaoSalario({ ...mes, salario: "2500" }, "hora").salario, "");
  assert.equal(escolherOpcaoSalario({ ...mes, salario: "2500" }, "mes").salario, "2500");
});
caso("salário: o corpo de envio leva o formato do portal e Adicionais só no valor fixo", () => {
  const hora = { ...escolherOpcaoSalario(formularioInicial(null), "hora"), salario: "9.5" };
  const corpo = montarCorpoEnvio(baseForm({ ...hora, adicionais_salariais: "comissão" })) as any;
  assert.equal(corpo.salario, "R$ 9,50/hora");
  assert.equal(corpo.adicionais_salariais, "comissão");
  const comb = montarCorpoEnvio(baseForm({ ...escolherOpcaoSalario(formularioInicial(null), "a_combinar"), adicionais_salariais: "comissão" })) as any;
  assert.equal(comb.salario, CONST_A_COMBINAR);
  assert.equal(comb.adicionais_salariais, null);
});
caso("salário no servidor: aceita só número positivo, R$ x,xx/hora, as duas sentinelas ou vazio", () => {
  const corpo = montarCorpoEnvio(baseForm({ principais_atividades: "Atender clientes" }));
  const ok = (v: unknown) => publicoSolicitarVagaSchema.safeParse({ ...corpo, salario: v }).success;
  for (const v of ["2500", "2500.5", "R$ 9,50/hora", "R$ 1.234,56/hora", CONST_A_COMBINAR, CONST_PRETENSAO, "", null]) assert.ok(ok(v), String(v));
  for (const v of ["R$ 2.500,00", "uns 3 mil", "0", "-5", "R$ 0,00/hora", "R$ 9,5/hora", "2500,00", "1e3", "Salário a combinar"]) assert.ok(!ok(v), String(v));
  const r = publicoSolicitarVagaSchema.safeParse({ ...corpo, salario: "uns 3 mil" });
  assert.ok(!r.success && r.error.issues.some((i) => i.message === "Informe o salário pelas opções do formulário."));
  assert.equal(salarioPublicoValido("2500"), true);
});

// ── CNH uma só vez no link (Fase 1): só a pergunta "Precisa de habilitação (CNH)?" com categoria; os chips CNH B/C/D/E saíram da tela ──
caso("link, etapa de perfil: há UMA pergunta de habilitação e nenhum chip 'CNH B/C/D/E'; o portal segue com a lista de chips", () => {
  const tela = (habilitacao: "sim" | "nao") =>
    renderToStaticMarkup(createElement(EtapaPerfil, { form: { ...formularioInicial(null), habilitacao, habilitacao_categoria: habilitacao === "sim" ? "B" : "" }, atualizar: () => undefined, erros: {} }));
  for (const h of ["nao", "sim"] as const) {
    const html = tela(h);
    assert.equal((html.match(/Precisa de habilitação \(CNH\)\?/g) ?? []).length, 1, `${h}: uma pergunta`);
    for (const chip of REQ_CNH) assert.ok(!html.includes(chip), `${h}: sem o chip ${chip}`);
    assert.ok(!html.includes(">Habilitação<"), `${h}: sem o grupo de chips 'Habilitação'`);
  }
  assert.ok(tela("sim").includes("Qual categoria?"));
  assert.deepEqual([...REQ_CNH], ["CNH B", "CNH C", "CNH D", "CNH E"], "a lista compartilhada com o portal não mudou");
});
caso("resumo do link: habilitação aparece uma vez, em 'Habilitação'; 'Qualificações' não repete CNH (qualquer categoria)", () => {
  for (const cat of campos.CATEGORIAS_HABILITACAO) {
    const f = baseForm({ habilitacao: "sim", habilitacao_categoria: cat, requisitos: { ...formularioInicial(null).requisitos, chips: { "Ensino Médio": true }, custom: ["Boa comunicação"] } });
    const linhas = resumoDaSolicitacao(f).flatMap((sec) => sec.linhas);
    const comCnh = linhas.filter((l) => /CNH|habilita/i.test(`${l.rotulo} ${l.valor}`));
    assert.equal(comCnh.length, 1, `categoria ${cat}`);
    assert.deepEqual(comCnh[0], { rotulo: "Habilitação", valor: `Categoria ${cat}` });
  }
  const sem = resumoDaSolicitacao(baseForm()).flatMap((sec) => sec.linhas).find((l) => l.rotulo === "Habilitação");
  assert.deepEqual(sem, { rotulo: "Habilitação", valor: "Não" });
});
caso("vaga criada do link: 'Habilitação categoria X' sai UMA vez para qualquer categoria, com ou sem outros requisitos", () => {
  for (const cat of campos.CATEGORIAS_HABILITACAO) {
    for (const base of [null, "• Ensino Médio — Completo\n• Boa comunicação"]) {
      const texto = requisitosPublicaveis(base, { habilitacao_categoria: cat, veiculo_proprio: "sim" })!;
      assert.equal((texto.match(new RegExp(`Habilitação categoria ${cat}\\b`, "g")) ?? []).length, 1, `${cat} / ${base}`);
      assert.equal(texto.split("\n").filter((l) => /CNH|habilita/i.test(l)).length, 1, `${cat} / ${base}: uma só linha de habilitação`);
    }
  }
  // sem chip de CNH no link, o fluxo novo nunca chega a ter "CNH B" + categoria; a trava do texto livre continua valendo
  assert.equal(requisitosPublicaveis("• Possuir CNH B", { habilitacao_categoria: "B" }), "• Possuir CNH B");
});

// ── Equivalência do HTML do resumo e da tela de enviado (Fase 2: extração para componentes reutilizáveis) ──
// scripts/fixtures/solicitacaoPublica.antes-da-extracao.json é o HTML capturado ANTES da extração (renderToStaticMarkup); depois dela o HTML tem
// de ser byte a byte o mesmo. GRAVAR_SNAPSHOT=1 regrava o arquivo (só para recapturar de propósito).
const ARQUIVO_SNAPSHOT = new URL("./fixtures/solicitacaoPublica.antes-da-extracao.json", import.meta.url);
const ITENS_EXEMPLO = [
  { numero: "1.", texto: "O fee de Recrutamento & Seleção é de 45% do salário." },
  { numero: "2.", texto: "Prazo de cobrança: 14 dias.\nSegunda linha <com> \"aspas\"." },
  { numero: "3.", texto: "Taxa de cancelamento de 25%." },
];
const FORM_COMPLETO_PJ: Partial<FormPublico> = {
  num_posicoes: "3", local_trabalho: "Rua das Flores, 100", previsao_inicio: "2026-11-15", sexo: "fem", idade: "21 a 35 anos", pcd: "sim", habilitacao: "sim",
  habilitacao_categoria: "AB", veiculo_proprio: "sim", principais_atividades: "Atender clientes\nLançar notas", observacoes: "Só a equipe vê & <b>isto</b>",
  endereco: "Av. Brasil, 10 - Campinas/SP", requisitos: { chips: { "Ensino Médio": true, "Experiência na função": true }, cursos: {}, condicoes: { "Ensino Médio": "Completo" }, custom: ["Boa comunicação"] },
};
const CASOS_SNAPSHOT: Record<string, () => ReturnType<typeof renderToStaticMarkup>> = {
  "envio PJ simples, com condições, aceite marcado": () => renderToStaticMarkup(createElement(EtapaEnvio, { form: baseForm(), itens: ITENS_EXEMPLO, aceite: true, onAceite: () => undefined })),
  "envio PJ completo, com condições, aceite desmarcado e erro": () =>
    renderToStaticMarkup(createElement(EtapaEnvio, { form: baseForm(FORM_COMPLETO_PJ), itens: ITENS_EXEMPLO, aceite: false, onAceite: () => undefined, erroAceite: "Para enviar, é preciso concordar com as condições comerciais." })),
  "envio PF completo, com condições, aceite marcado": () =>
    renderToStaticMarkup(createElement(EtapaEnvio, { form: baseForm({ ...FORM_COMPLETO_PJ, tipo_pessoa: "pf", nome: "João da Silva", documento: CPF_OK, contato_nome: "" }), itens: ITENS_EXEMPLO, aceite: true, onAceite: () => undefined })),
  "envio PF simples, sem condições, aceite desmarcado": () =>
    renderToStaticMarkup(createElement(EtapaEnvio, { form: baseForm({ tipo_pessoa: "pf", nome: "Maria Souza", documento: CPF_OK, contato_nome: "" }), itens: [], aceite: false, onAceite: () => undefined })),
  "envio PJ completo, sem condições, com erro": () =>
    renderToStaticMarkup(createElement(EtapaEnvio, { form: baseForm(FORM_COMPLETO_PJ), itens: [], aceite: false, onAceite: () => undefined, erroAceite: "Marque para continuar." })),
  "enviado, prazo de 8 dias úteis": () => renderToStaticMarkup(createElement(TelaSucesso, { prazoDiasUteis: 8 })),
  "enviado, prazo de 5 dias úteis": () => renderToStaticMarkup(createElement(TelaSucesso, { prazoDiasUteis: 5 })),
};
if (process.env.GRAVAR_SNAPSHOT === "1") {
  writeFileSync(ARQUIVO_SNAPSHOT, JSON.stringify(Object.fromEntries(Object.entries(CASOS_SNAPSHOT).map(([k, f]) => [k, f()])), null, 1) + "\n");
  console.log(`snapshot regravado: ${Object.keys(CASOS_SNAPSHOT).length} casos`);
}
const SNAPSHOT_ANTES = JSON.parse(readFileSync(ARQUIVO_SNAPSHOT, "utf8")) as Record<string, string>;
for (const [nome, gerar] of Object.entries(CASOS_SNAPSHOT)) {
  caso(`HTML idêntico ao de antes da extração: ${nome}`, () => {
    assert.ok(nome in SNAPSHOT_ANTES, "caso sem snapshot");
    assert.strictEqual(gerar(), SNAPSHOT_ANTES[nome]);
  });
}

caso("componentes extraídos: o resumo funciona só com as seções (sem formulário, contratante, condições nem aceite) e o conteúdo do enviado sem o invólucro do site", () => {
  const secoes = [{ titulo: "A vaga", linhas: [{ rotulo: "Cargo", valor: "Motorista" }] }];
  const resumo = renderToStaticMarkup(createElement(ResumoSolicitacao, { secoes }));
  assert.ok(resumo.includes("Confira a sua solicitação") && resumo.includes("Motorista") && resumo.includes(">A vaga<"));
  assert.ok(!resumo.includes("Algo errado?") && !resumo.includes("Condições") && !resumo.includes("campo-aceite"), "sem nota, condições nem aceite");
  assert.ok(renderToStaticMarkup(createElement(ResumoSolicitacao, { secoes, nota: "Revise." })).includes("Revise."));
  const conteudo = renderToStaticMarkup(createElement(ConteudoEnviado, { prazoDiasUteis: 7, textoFinal: "Voltar ao painel." }));
  assert.ok(conteudo.includes("Recebemos sua solicitação!") && conteudo.includes("Currículos em até 7 dias úteis") && conteudo.includes("Voltar ao painel."));
  for (const so_do_site of ["bg-black\"><main", "min-h-screen", "<picture", "Obrigado por escolher"]) assert.ok(!conteudo.includes(so_do_site), `sem ${so_do_site}`);
  assert.ok(renderToStaticMarkup(createElement(TelaSucesso, { prazoDiasUteis: 8 })).includes("min-h-screen"), "o invólucro continua na TelaSucesso");
});

// ── Portal: tela de enviado no mesmo padrão do link (Fase 3) ──
// Cópia congelada do literal que morava em FormularioSolicitacaoPublica.tsx: o link continua com exatamente estes estilos.
const ESTILOS_DO_LINK_ANTES = `
@keyframes sp-pop{0%{transform:scale(.6);opacity:0}60%{transform:scale(1.08);opacity:1}100%{transform:scale(1)}}
@keyframes sp-draw{to{stroke-dashoffset:0}}
@keyframes sp-subir{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
.sp-pop{animation:sp-pop .5s ease-out both}
.sp-draw{stroke-dasharray:48;stroke-dashoffset:48;animation:sp-draw .5s .35s ease-out forwards}
.sp-subir{animation:sp-subir .5s ease-out both}
@media (prefers-reduced-motion:reduce){.sp-pop,.sp-subir{animation:none!important}.sp-draw{animation:none!important;stroke-dashoffset:0}}
`;
// Percorre a árvore de elementos devolvida pelo componente (o <Link> do Next vira stub no harness e não renderiza).
type No = { type?: unknown; props?: { children?: unknown; href?: string } } | string | number | null | undefined | boolean | No[];
function nos(n: No, acc: { type?: unknown; props?: { children?: unknown; href?: string } }[] = []) {
  if (Array.isArray(n)) n.forEach((x) => nos(x, acc));
  else if (n && typeof n === "object") {
    acc.push(n);
    nos(n.props?.children as No, acc);
  }
  return acc;
}
const textoDe = (n: No): string => (Array.isArray(n) ? n.map(textoDe).join("") : typeof n === "string" || typeof n === "number" ? String(n) : n && typeof n === "object" ? textoDe(n.props?.children as No) : "");
caso("estilos da tela de enviado: o texto extraído é idêntico ao que o link tinha antes", () => {
  assert.strictEqual(ESTILOS_ENVIADO, ESTILOS_DO_LINK_ANTES);
});
caso("portal, tela de enviado: mesmo conteúdo do link (3 passos, prazo da proposta), frase final do portal, botão 'Voltar ao painel' para /portal, sem o invólucro do site", () => {
  const arvore = PortalSolicitacaoEnviada() as unknown as No;
  const todos = nos(arvore);
  const conteudo = todos.find((n) => n.type === ConteudoEnviado);
  assert.ok(conteudo, "usa ConteudoEnviado");
  assert.equal((conteudo!.props as { prazoDiasUteis?: number }).prazoDiasUteis, PADROES_RS.prazo_envio_curriculos_dias_uteis, "prazo vem da constante compartilhada");
  assert.equal((conteudo!.props as { textoFinal?: string }).textoFinal, "Você pode acompanhar o andamento no painel.");
  const botao = todos.find((n) => n.props?.href === "/portal");
  assert.ok(botao && textoDe(botao.props!.children as No).trim() === "Voltar ao painel", "botão Voltar ao painel -> /portal");
  const html = renderToStaticMarkup(createElement(ConteudoEnviado, { prazoDiasUteis: PADROES_RS.prazo_envio_curriculos_dias_uteis, textoFinal: "Você pode acompanhar o andamento no painel." }));
  assert.ok(html.includes("Recebemos sua solicitação!") && html.includes(`Currículos em até ${PADROES_RS.prazo_envio_curriculos_dias_uteis} dias úteis`) && html.includes("Você pode acompanhar o andamento no painel."));
  const fonte = readFileSync(new URL("../src/components/PortalSolicitacaoEnviada.tsx", import.meta.url), "utf8");
  for (const proibido of ["RodapePublico", "ImagemMarca", "TelaSucesso", "bg-black\"", "MARCA"]) assert.ok(!fonte.includes(proibido), `sem ${proibido}`);
  assert.ok(fonte.includes("<style>{ESTILOS}</style>"), "inclui os estilos das animações");
});
caso("portal: o prazo e o texto não dependem do tipo de serviço (a tela não recebe nada da solicitação)", () => {
  assert.equal(PortalSolicitacaoEnviada.length, 0, "componente sem props");
  assert.equal(PADROES_RS.prazo_envio_curriculos_dias_uteis, 8);
});

// ── Taxa "com reposição" opcional (vazio/0 = não oferecemos reposição): o texto de reposição não aparece para o cliente ──
const TRECHO_REPOSICAO = /reposição dentro dos primeiros 30 dias|Vagas c\/ 01 reposição|Taxa de 55%/;
const TEXTO_11_SEM_REPOSICAO = "Taxa de 40% sobre 1º salário;";
caso("link, schema do analista: taxa com reposição em branco ou 0 vira 0; ausente continua 55; as duas em 0 são recusadas", () => {
  for (const vazio of ["", "  ", null, 0, "0"]) {
    const r = solicitacaoLinkCreateSchema.parse({ condicoes: { taxa_com_reposicao_pct: vazio } });
    assert.strictEqual(r.condicoes.taxa_com_reposicao_pct, 0, JSON.stringify(vazio));
    assert.strictEqual(r.condicoes.taxa_sem_reposicao_pct, 45);
  }
  assert.strictEqual(solicitacaoLinkCreateSchema.parse({}).condicoes.taxa_com_reposicao_pct, 55);
  assert.ok(!solicitacaoLinkCreateSchema.safeParse({ condicoes: { taxa_com_reposicao_pct: 101 } }).success);
  assert.strictEqual(solicitacaoLinkCreateSchema.parse({ condicoes: { taxa_sem_reposicao_pct: 0 } }).condicoes.taxa_sem_reposicao_pct, 0);
  assert.ok(!solicitacaoLinkCreateSchema.safeParse({ condicoes: { taxa_sem_reposicao_pct: 0, taxa_com_reposicao_pct: 0 } }).success);
});
caso("link só com reposição e condicoesParaVaga: sem=0 usa a com; sem>0 usa a sem; as duas 0 => nulo", () => {
  const so = { ...PADROES_RS, taxa_sem_reposicao_pct: 0 };
  const s = montarSnapshotCondicoes({ id: "LC", condicoes: so, clausulas_adicionais: [] });
  assert.equal(s.itens[0].texto, "Taxa de 55% sobre 1º salário – Vagas c/ 01 reposição dentro dos primeiros 30 dias;");
  assert.equal(condicoesParaVaga(s).fee_rs_percentual, 55);
  assert.equal(condicoesParaVaga(snap({ ...COND_PADRAO, taxa_com_reposicao_pct: 60 })).fee_rs_percentual, 45);
  assert.equal(condicoesParaVaga(snap({ ...COND_PADRAO, taxa_sem_reposicao_pct: 0, taxa_com_reposicao_pct: 0 })).fee_rs_percentual, null);
});
caso("link, texto que o cliente vê: com reposição 0 sai só o trecho da 1.1 e a numeração (inclusive das adicionais) não muda; com 55 é igual a hoje", () => {
  const com = itensDasCondicoes(PADROES_RS, ["Extra A"]);
  const sem = itensDasCondicoes({ ...PADROES_RS, taxa_com_reposicao_pct: 0 }, ["Extra A"]);
  assert.deepEqual(sem.map((i) => i.numero), com.map((i) => i.numero));
  assert.deepEqual(sem.slice(1), com.slice(1));
  assert.equal(com[0].texto, "Taxa de 45% sobre 1º salário – Vagas sem reposição; Taxa de 55% sobre 1º salário – Vagas c/ 01 reposição dentro dos primeiros 30 dias;");
  assert.equal(sem[0].texto, "Taxa de 45% sobre 1º salário;");
  assert.ok(!TRECHO_REPOSICAO.test(sem.map((i) => i.texto).join(" ")));
  assert.ok(!sem[0].texto.includes("Vagas sem reposição"), "com 0 o texto não contém 'Vagas sem reposição'");
  assert.equal(sem.at(-1)!.numero, "1.8");
  const semAmbas = itensDasCondicoes({ ...PADROES_RS, taxa_com_reposicao_pct: 0, taxa_cancelamento_pct: 0 }, ["Extra A"]);
  assert.equal(semAmbas.at(-1)!.numero, "1.7");
});
caso("link, snapshot condicoes_aceitas: com reposição 0 grava 0 (número, nunca NaN/null) e itens sem o trecho; link com 55 continua igual", () => {
  const link0 = { id: "L0", condicoes: { ...PADROES_RS, taxa_sem_reposicao_pct: 40, taxa_com_reposicao_pct: 0 }, clausulas_adicionais: [] };
  const s0 = montarSnapshotCondicoes(link0);
  assert.strictEqual(s0.condicoes.taxa_com_reposicao_pct, 0);
  assert.equal(s0.itens[0].texto, TEXTO_11_SEM_REPOSICAO);
  assert.ok(!s0.itens[0].texto.includes("Vagas sem reposição"));
  assert.ok(!TRECHO_REPOSICAO.test(JSON.stringify(s0.itens)));
  const link55 = { id: "L55", condicoes: { ...PADROES_RS, taxa_sem_reposicao_pct: 40, taxa_com_reposicao_pct: 55 }, clausulas_adicionais: [] };
  assert.equal(montarSnapshotCondicoes(link55).itens[0].texto, "Taxa de 40% sobre 1º salário – Vagas sem reposição; Taxa de 55% sobre 1º salário – Vagas c/ 01 reposição dentro dos primeiros 30 dias;");
  // Link gravado antes (JSON cru com 55, ou sem a chave) lê igual a hoje: 55.
  assert.strictEqual(lerCondicoesDoLink({ condicoes: { ...PADROES_RS }, clausulas_adicionais: [] }).condicoes.taxa_com_reposicao_pct, 55);
  const { taxa_com_reposicao_pct: _fora, ...semChave } = PADROES_RS;
  assert.strictEqual(lerCondicoesDoLink({ condicoes: semChave, clausulas_adicionais: [] }).condicoes.taxa_com_reposicao_pct, 55);
  assert.equal(condicoesPersonalizadas({ condicoes: link0.condicoes, clausulas_adicionais: [] }), true, "0 é diferente do padrão: condições personalizadas");
});
caso("condicoesParaVaga com reposição 0: a taxa sem reposição segue sendo o fee da vaga e nada vira NaN", () => {
  const v = condicoesParaVaga(snap({ ...COND_PADRAO, taxa_sem_reposicao_pct: 40, taxa_com_reposicao_pct: 0 }));
  assert.deepEqual(v, condicoesParaVaga(snap({ ...COND_PADRAO, taxa_sem_reposicao_pct: 40, taxa_com_reposicao_pct: 55 })), "idêntico ao de 55: a reposição nunca entra na vaga");
  assert.deepEqual(v, { fee_rs_percentual: 40, fee_rs_prazo_cobranca: "14 dias", taxa_cancelamento: true, taxa_cancelamento_percentual: 25 });
  for (const valor of [v.fee_rs_percentual, v.taxa_cancelamento_percentual]) assert.ok(Number.isFinite(valor));
  assert.ok(!JSON.stringify(v).includes("NaN"));
});
await casoRota("rota do analista + link público: link criado com reposição em branco guarda 0; o cliente vê o texto sem o trecho e a solicitação grava o snapshot com 0", async () => {
  const db = novoBanco([]);
  const criado = await chamarRota(db, rotaLinks.POST, { metodo: "POST", usuario: "user-1", corpo: { validade_dias: 7, condicoes: { taxa_com_reposicao_pct: "" } } });
  assert.equal(criado.status, 201);
  const link = db.tabelas.solicitacao_vaga_links[0];
  assert.strictEqual(link.condicoes.taxa_com_reposicao_pct, 0);
  const get = await chamarRota(db, rotaPublica.GET, { token: link.token });
  assert.equal(get.status, 200);
  const textos = JSON.stringify(get.body);
  assert.ok(!TRECHO_REPOSICAO.test(textos), "a página pública não mostra o trecho");
  assert.ok(textos.includes("Taxa de 45% sobre 1º salário;"));
  assert.ok(!textos.includes("Vagas sem reposição"), "a página pública com 0 não mostra 'Vagas sem reposição'");
  const envio = await postPublico(db, corpoValido(), { token: link.token });
  assert.equal(envio.status, 201);
  const aceitas = db.tabelas.solicitacoes_vagas[0].condicoes_aceitas;
  assert.strictEqual(aceitas.condicoes.taxa_com_reposicao_pct, 0);
  assert.ok(!TRECHO_REPOSICAO.test(JSON.stringify(aceitas.itens)));
  assert.equal(aceitas.itens[0].texto, "Taxa de 45% sobre 1º salário;");
  assert.ok(!JSON.stringify(aceitas.itens).includes("Vagas sem reposição"), "o snapshot aceito com 0 também não");
  const vaga = condicoesParaVaga(aceitas);
  assert.equal(vaga.fee_rs_percentual, 45);
});
await casoRota("link já existente (gravado com 55) continua igual: o cliente vê o trecho da reposição como sempre", async () => {
  const db = novoBanco([linhaLink({ condicoes: { ...PADROES_RS, taxa_sem_reposicao_pct: 40, taxa_com_reposicao_pct: 55, taxa_cancelamento_pct: 0 } })]);
  const get = await chamarRota(db, rotaPublica.GET);
  assert.equal(get.status, 200);
  assert.ok(JSON.stringify(get.body).includes("Taxa de 40% sobre 1º salário – Vagas sem reposição; Taxa de 55% sobre 1º salário – Vagas c/ 01 reposição dentro dos primeiros 30 dias;"));
});

// ── Mais de uma vaga no mesmo link (só front-end: cada envio segue sendo 1 solicitação e 1 uso do link) ──
function formCompletoDeUmaVaga(): FormPublico {
  return baseForm({
    tipo_pessoa: "pf", nome: "João da Silva", documento: CPF_OK, contato_nome: "", telefone: "(19) 98888-7777", endereco: "Av. Brasil, 10 - Campinas/SP",
    email: "joao@exemplo.com.br", mesmo_email: false, email_nf: "nf@exemplo.com.br", cidade: "Campinas", estado: "SP", local_trabalho: "Matriz, Rua A, 10",
    horario: { ...HORARIO_VAZIO, tipo: "seg_sex", entrada: "08:00", saida: "17:00" },
    beneficios: { chips: { "Vale Transporte": true, "Vale Refeição": true }, custom: ["Auxílio creche"] },
    aceite: true,
    cargo: "Motorista", num_posicoes: "3", previsao_inicio: "2026-11-20", salario: "9.5", salario_modo: "fixo", salario_periodo: "hora", adicionais_salariais: "comissão",
    sexo: "masc", idade: "até 40", pcd: "sim", habilitacao: "sim", habilitacao_categoria: "D", veiculo_proprio: "sim",
    requisitos: { chips: { "Ensino Médio": true }, cursos: {}, condicoes: { "Ensino Médio": "Completo" }, custom: ["Boa comunicação"] },
    principais_atividades: "Dirigir e entregar", observacoes: "Obs interna", website: "preenchido-por-robo",
  });
}
caso("formularioProximaVaga: MANTÉM os dados da empresa, local, horário, benefícios e aceite", () => {
  const antes = formCompletoDeUmaVaga();
  const prox = formularioProximaVaga(antes);
  for (const k of ["tipo_pessoa", "nome", "documento", "contato_nome", "telefone", "endereco", "email", "mesmo_email", "email_nf", "cidade", "estado", "local_trabalho", "aceite"] as const) {
    assert.equal(prox[k], antes[k], k);
  }
  assert.deepEqual(prox.horario, antes.horario);
  assert.deepEqual(prox.beneficios, antes.beneficios);
  assert.equal(prox.aceite, true);
});
caso("formularioProximaVaga: ZERA tudo que descreve a vaga (valores de formularioInicial)", () => {
  const prox = formularioProximaVaga(formCompletoDeUmaVaga());
  const fabrica = formularioInicial(null);
  for (const k of [
    "cargo", "num_posicoes", "previsao_inicio", "salario", "salario_modo", "salario_periodo", "adicionais_salariais", "sexo", "idade", "pcd", "habilitacao",
    "habilitacao_categoria", "veiculo_proprio", "requisitos", "principais_atividades", "observacoes", "website", "experiencia_opcao", "experiencia_outro",
  ] as const) assert.deepEqual(prox[k], fabrica[k], k);
  assert.equal(prox.num_posicoes, "1");
  assert.equal(prox.salario_modo, "fixo");
});
caso("formularioProximaVaga: não altera o formulário anterior e as cópias são independentes (horário, benefícios e cláusulas)", () => {
  const antes = formCompletoDeUmaVaga();
  const foto = JSON.stringify(antes);
  const prox = formularioProximaVaga(antes);
  assert.equal(JSON.stringify(antes), foto, "o anterior não muda");
  prox.horario.entrada = "10:00";
  prox.beneficios.chips["Plano de Saúde"] = true;
  prox.beneficios.custom.push("Outro");
  assert.equal(antes.horario.entrada, "08:00");
  assert.equal("Plano de Saúde" in antes.beneficios.chips, false);
  assert.deepEqual(antes.beneficios.custom, ["Auxílio creche"]);
  assert.notStrictEqual(prox.horario, antes.horario);
  assert.notStrictEqual(prox.beneficios, antes.beneficios);
});
caso("formularioProximaVaga: o que vem preenchido da vaga anterior já passa nas etapas 1 e 4; a etapa da vaga exige o cargo de novo; um segundo envio sai com o corpo novo", () => {
  const prox = formularioProximaVaga(formCompletoDeUmaVaga());
  assert.deepEqual(validarEtapa(1, prox), {}, "contratante já completo");
  assert.deepEqual(validarEtapa(4, prox), {}, "aceite mantido");
  assert.ok("cargo" in validarEtapa(2, prox), "cargo vazio de novo");
  assert.ok("principais_atividades" in validarEtapa(3, prox), "atividades vazias de novo (campo obrigatório)");
  const pronta = { ...prox, cargo: "Auxiliar de logística", principais_atividades: "Separar pedidos" };
  assert.equal(validarTudo(pronta), null);
  const corpo = montarCorpoEnvio(pronta) as any;
  assert.equal(corpo.cargo, "Auxiliar de logística");
  assert.equal(corpo.nome, "João da Silva");
  assert.equal(corpo.cidade, "Campinas");
  assert.equal(corpo.website, "", "honeypot volta vazio (a vaga anterior tinha lixo de robô)");
  assert.ok(publicoSolicitarVagaSchema.safeParse(corpo).success, "o servidor aceita o corpo da segunda vaga");
});
caso("aviso ao sair (beforeunload): no modo 'próxima vaga' o formulário continua contando como preenchido; o de fábrica não", () => {
  const prox = formularioProximaVaga(formCompletoDeUmaVaga());
  assert.equal(formularioPreenchido(prox, "Acme Indústria"), true, "dados da empresa mantidos valem como preenchidos");
  assert.equal(formularioPreenchido(formularioInicial("Acme Indústria"), "Acme Indústria"), false, "só o que veio de fábrica não conta");
  // Empresa do link + nada digitado: continua sem aviso (comportamento de sempre).
  assert.equal(formularioPreenchido({ ...formularioProximaVaga(formularioInicial("Acme Indústria")) }, "Acme Indústria"), false);
});
caso("confirmação: sem as props novas o HTML é o de sempre; com elas aparecem a lista do que foi enviado, o texto de apoio e o botão, e a frase final continua", () => {
  const sem = renderToStaticMarkup(createElement(ConteudoEnviado, { prazoDiasUteis: 8 }));
  assert.ok(!sem.includes("Adicionar outra vaga") && !sem.includes("Você já enviou"), "outro uso (portal/ConteudoEnviado puro) intacto");
  const semBotao = renderToStaticMarkup(createElement(ConteudoEnviado, { prazoDiasUteis: 8, enviadas: ["Motorista"] }));
  assert.equal(semBotao, sem, "só 'enviadas' sem o botão não muda nada");
  const com = renderToStaticMarkup(createElement(ConteudoEnviado, { prazoDiasUteis: 8, enviadas: ["Motorista", "<b>Auxiliar</b> & Cia"], onAdicionarOutra: () => undefined }));
  assert.ok(com.includes("Você já enviou:") && com.includes("<li>Motorista</li>"));
  assert.ok(com.includes("&lt;b&gt;Auxiliar&lt;/b&gt; &amp; Cia"), "cargo digitado pelo cliente é escapado");
  assert.ok(com.includes("Os dados da empresa e os benefícios já vêm preenchidos."));
  assert.ok(/<button type="button"[^>]*>Adicionar outra vaga<\/button>/.test(com), "botão acessível, type=button");
  assert.ok(com.includes("Você já pode fechar esta página. Obrigado por escolher a"), "frase final mantida");
  const semLista = renderToStaticMarkup(createElement(ConteudoEnviado, { prazoDiasUteis: 8, enviadas: [], onAdicionarOutra: () => undefined }));
  assert.ok(!semLista.includes("Você já enviou") && semLista.includes("Adicionar outra vaga"));
});
caso("TelaSucesso repassa as props novas; sem elas é a de sempre (os snapshots de HTML acima continuam byte a byte)", () => {
  const sem = renderToStaticMarkup(createElement(TelaSucesso, { prazoDiasUteis: 8 }));
  assert.ok(!sem.includes("Adicionar outra vaga"));
  const com = renderToStaticMarkup(createElement(TelaSucesso, { prazoDiasUteis: 8, enviadas: ["Motorista"], onAdicionarOutra: () => undefined }));
  assert.ok(com.includes("Adicionar outra vaga") && com.includes("<li>Motorista</li>") && com.includes("min-h-screen"));
});
caso("formulário público: o botão leva de volta à etapa da vaga, limpa erros, guarda o cargo enviado e o backend não foi tocado", () => {
  const fonte = readFileSync(new URL("../src/components/solicitacao-publica/FormularioSolicitacaoPublica.tsx", import.meta.url), "utf8");
  const bloco = fonte.slice(fonte.indexOf("function adicionarOutraVaga()"), fonte.indexOf("async function enviar()"));
  for (const trecho of ["setForm(formularioProximaVaga(form))", "setErros({})", 'setErroEnvio("")', "setEtapa(2)", 'setFase("formulario")', "window.scrollTo({ top: 0 })"]) assert.ok(bloco.includes(trecho), trecho);
  assert.ok(fonte.includes("setEnviadas((lista) => [...lista, form.cargo.trim()])"), "cargo entra na lista só depois do 201");
  assert.ok(fonte.includes("onAdicionarOutra={adicionarOutraVaga}"));
  // 404/410 e 429 seguem como estavam.
  assert.ok(fonte.includes('res.status === 404 || res.status === 410') && fonte.includes('setFase("indisponivel")') && fonte.includes("res.status === 429"));
});

// ── Tempo de experiência (perfil_extra.experiencia_minima): uso interno, só R&S no link, sem coluna nova e sem cópia para a vaga ──
caso("link, tempo de experiência no formulário: lista grava o rótulo; 'Outro' grava o texto aparado; 'Sem exigência', vazio e 'Outro' vazio vão como null", () => {
  const corpo = (opcao: string, outro = "") => montarCorpoEnvio(baseForm({ experiencia_opcao: opcao, experiencia_outro: outro }));
  for (const o of campos.OPCOES_EXPERIENCIA_MINIMA.filter((x) => x !== "Sem exigência" && x !== "Outro")) assert.equal(corpo(o).experiencia_minima, o, o);
  assert.equal(corpo("Outro", "  mínimo 6 meses na função ").experiencia_minima, "mínimo 6 meses na função");
  for (const [o, t] of [["Sem exigência", "x"], ["", ""], ["Outro", ""], ["Outro", "   "]] as const) assert.equal(corpo(o, t).experiencia_minima, null, `${o}/${t}`);
  assert.equal(formularioInicial(null).experiencia_opcao, "");
  assert.equal(formularioInicial(null).experiencia_outro, "");
});
caso("link, validação da etapa 3: 'Outro' vazio pede o texto; 80 caracteres passam; 81 não; 'Sem exigência' e a lista passam", () => {
  const erros = (opcao: string, outro = "") => validarEtapa(3, baseForm({ experiencia_opcao: opcao, experiencia_outro: outro, principais_atividades: "Atender clientes" }));
  assert.deepEqual(erros("Outro"), { experiencia_minima: "Escreva o tempo de experiência ou escolha outra opção." });
  assert.deepEqual(erros("Outro", "x".repeat(80)), {});
  assert.ok("experiencia_minima" in erros("Outro", "x".repeat(81)));
  for (const o of campos.OPCOES_EXPERIENCIA_MINIMA.filter((x) => x !== "Outro")) assert.deepEqual(erros(o), {}, o);
});
caso("link, resumo e aviso de saída: linha 'Tempo de experiência' só com exigência; escolher uma opção conta como formulário preenchido; a vaga seguinte volta ao vazio", () => {
  const linhas = (f: FormPublico) => resumoDaSolicitacao(f).flatMap((s) => s.linhas);
  assert.equal(linhas(baseForm({ experiencia_opcao: "1 ano" })).find((l) => l.rotulo === "Tempo de experiência")?.valor, "1 ano");
  assert.equal(linhas(baseForm({ experiencia_opcao: "Outro", experiencia_outro: " 18 meses " })).find((l) => l.rotulo === "Tempo de experiência")?.valor, "18 meses");
  for (const f of [baseForm(), baseForm({ experiencia_opcao: "Sem exigência" }), baseForm({ experiencia_opcao: "Outro", experiencia_outro: " " })]) {
    assert.equal(linhas(f).some((l) => l.rotulo === "Tempo de experiência"), false);
  }
  assert.equal(formularioPreenchido({ ...formularioInicial(null), experiencia_opcao: "6 meses" }, null), true);
  assert.equal(formularioPreenchido({ ...formularioInicial(null), experiencia_outro: "x" }, null), true);
  const prox = formularioProximaVaga(baseForm({ experiencia_opcao: "Outro", experiencia_outro: "x" }));
  assert.equal(prox.experiencia_opcao, "");
  assert.equal(prox.experiencia_outro, "");
});
caso("link, tela da etapa de perfil: select com as 7 opções e a ajuda; campo do 'Outro' só com 'Outro' (máx. 80); erro no campo certo", () => {
  const tela = (form: FormPublico, erros: Record<string, string> = {}) => renderToStaticMarkup(createElement(EtapaPerfil, { form, atualizar: () => undefined, erros }));
  const base = tela(formularioInicial(null));
  assert.ok(base.includes("Tempo de experiência") && base.includes(campos.TEXTO_AJUDA_EXPERIENCIA_MINIMA));
  for (const o of campos.OPCOES_EXPERIENCIA_MINIMA) assert.ok(base.includes(`>${o}</option>`), o);
  assert.ok(base.includes('id="campo-experiencia_minima"') && !base.includes('id="campo-experiencia_outro"'));
  const outro = tela({ ...formularioInicial(null), experiencia_opcao: "Outro" }, { experiencia_minima: "Escreva o tempo de experiência ou escolha outra opção." });
  assert.ok(outro.includes('id="campo-experiencia_outro"') && /maxLength="80"|maxlength="80"/.test(outro));
  assert.ok(outro.includes("Escreva o tempo de experiência ou escolha outra opção."));
  const naLista = tela({ ...formularioInicial(null), experiencia_opcao: "6 meses" }, { experiencia_minima: "erro qualquer" });
  assert.ok(naLista.includes("erro qualquer"), "sem 'Outro', o erro aparece no select");
});
await casoRota("POST público com experiência: a chave entra em perfil_extra só quando há exigência ('Sem exigência'/vazio/espaços não gravam); 81 caracteres → 400 e nada grava", async () => {
  for (const [enviado, esperado] of [["3 anos ou mais", "3 anos ou mais"], ["  mínimo 6 meses  ", "mínimo 6 meses"], ["Sem exigência", undefined], ["", undefined], ["   ", undefined], [null, undefined]] as const) {
    const db = novoBanco();
    const r = await postPublico(db, corpoValido({ experiencia_minima: enviado }));
    assert.equal(r.status, 201, JSON.stringify(enviado));
    const perfil = db.tabelas.solicitacoes_vagas[0].perfil_extra;
    if (esperado === undefined) assert.equal("experiencia_minima" in perfil, false, JSON.stringify(enviado));
    else assert.equal(perfil.experiencia_minima, esperado);
  }
  const semCampo = novoBanco();
  assert.equal((await postPublico(semCampo, corpoValido())).status, 201);
  assert.deepEqual(Object.keys(semCampo.tabelas.solicitacoes_vagas[0].perfil_extra).sort(), ["habilitacao_categoria", "idade", "local_trabalho", "pcd", "sexo", "veiculo_proprio"], "sem o campo: as mesmas chaves de antes");
  const longo = novoBanco();
  const r = await postPublico(longo, corpoValido({ experiencia_minima: "x".repeat(81) }));
  assert.equal(r.status, 400);
  assert.equal(longo.tabelas.solicitacoes_vagas.length, 0);
});
await casoRota("Criar Vaga: perfil_extra.experiencia_minima NÃO vai para a vaga (link e portal): nenhuma coluna nova, requisitos e demais campos iguais aos de antes", async () => {
  for (const origem of ["link_publico", "portal"]) {
    const perfil = { sexo: "fem", veiculo_proprio: "nao", experiencia_minima: "6 meses" };
    const comExp = bancoDeAprovacao(solicitacaoLinha({ origem, cliente_id: origem === "portal" ? "cliente-1" : null, requisitos: "• Ensino Médio", perfil_extra: perfil }));
    const semExp = bancoDeAprovacao(solicitacaoLinha({ origem, cliente_id: origem === "portal" ? "cliente-1" : null, requisitos: "• Ensino Médio", perfil_extra: { sexo: "fem", veiculo_proprio: "nao" } }));
    const rc = await aprovar(comExp);
    assert.equal(rc.status, 201, `${origem}: ${JSON.stringify(rc.body)}`);
    assert.equal((await aprovar(semExp)).status, 201);
    const vaga = comExp.tabelas.vagas[0];
    assert.equal(JSON.stringify(vaga).includes("6 meses"), false, `${origem}: a vaga não leva o texto`);
    assert.equal(Object.keys(vaga).some((k) => /experi/i.test(k)), false, `${origem}: nenhuma coluna de experiência na vaga`);
    assert.equal(vaga.requisitos, "• Ensino Médio", `${origem}: requisitos iguais aos de antes`);
    const base = semExp.tabelas.vagas[0];
    for (const k of Object.keys(base)) if (!/^(id|slug)$|(_em|_at)$|^data_/.test(k)) assert.deepEqual(vaga[k], base[k], `${origem}: ${k}`);
  }
  const rota = readFileSync(new URL("../src/app/api/vagas/from-solicitacao/route.ts", import.meta.url), "utf8");
  assert.ok(!/experiencia_minima|experienciaMinima/.test(rota));
});
caso("e-mail do link: linha 'Tempo de experiência' só quando preenchida e com o texto escapado; sem o campo o e-mail é exatamente o de antes", () => {
  const base = { solicitacaoId: "s1", unidadeId: U1, nome: "Cliente SA", cargo: "Auxiliar", numPosicoes: 1, cidade: "Hortolândia", estado: "SP", previsaoInicio: null, salario: "2500", adicionaisSalariais: null, horario: "08h às 17h", requisitos: null, beneficios: null, principaisAtividades: "Atender", observacoes: null };
  const sem = montarHtmlSolicitacaoPublica(base);
  assert.ok(!sem.includes("Tempo de experiência"));
  assert.equal(montarHtmlSolicitacaoPublica({ ...base, experienciaMinima: null }), sem);
  const com = montarHtmlSolicitacaoPublica({ ...base, experienciaMinima: "6 meses" });
  assert.ok(com.includes("Tempo de experiência") && com.includes("6 meses"));
  const perigoso = montarHtmlSolicitacaoPublica({ ...base, experienciaMinima: "<script>alert(1)</script>" });
  assert.ok(!perigoso.includes("<script>") && perigoso.includes("&lt;script&gt;"));
});

// ── Horário incompleto: regra única (erroHorarioSolicitacao), link, portal e servidor ────────────────────────────────────────────────
// Bug de produção: "Segunda a Sexta" sem entrada/saída seguia até o e-mail e o painel como "Segunda a Sexta, — às —".
const SEM_TRAVESSAO_NA_HORA = /—h|às —|— às/;
const tiposDoLink = campos.HORARIO_TIPOS.map((t) => t.id);
const hor = (parcial: Partial<typeof HORARIO_VAZIO>) => ({ ...HORARIO_VAZIO, ...parcial });
const erroEtapa2 = (horario: typeof HORARIO_VAZIO) => validarEtapa(2, baseForm({ horario })).horario ?? null;

caso("horário no link: modelo que depende de horas, sem horas, BLOQUEIA a etapa 2 com mensagem no campo do horário", () => {
  for (const tipo of ["seg_sex", "6x1", "6x2", "turno_fixo"] as const) {
    assert.equal(erroEtapa2(hor({ tipo })), campos.MSG_HORARIO_ENTRADA_SAIDA, `${tipo} vazio`);
    assert.equal(erroEtapa2(hor({ tipo, entrada: "08:00" })), campos.MSG_HORARIO_ENTRADA_SAIDA, `${tipo} só entrada`);
    assert.equal(erroEtapa2(hor({ tipo, saida: "17:00" })), campos.MSG_HORARIO_ENTRADA_SAIDA, `${tipo} só saída`);
  }
  assert.equal(campos.MSG_HORARIO_ENTRADA_SAIDA, "Informe a entrada e a saída do horário.");
  assert.equal(erroEtapa2(hor({ tipo: "turno_fixo", turnoNome: "Turno A" })), campos.MSG_HORARIO_ENTRADA_SAIDA, "o nome do turno sozinho não basta");
});

caso("horário no link: modelo completo passa (intervalo é opcional) e o texto não tem travessão", () => {
  for (const tipo of ["seg_sex", "6x1", "6x2", "turno_fixo"] as const) {
    for (const intervalo of ["", "1h", "sem intervalo"]) {
      const h = hor({ tipo, entrada: "08:00", saida: "17:00", intervalo, turnoNome: "Turno A" });
      assert.equal(erroEtapa2(h), null, `${tipo} / ${intervalo}`);
      assert.ok(!SEM_TRAVESSAO_NA_HORA.test(gerarHorarioTexto(h)) && gerarHorarioTexto(h).includes("08h00 às 17h00"));
    }
  }
  assert.equal(gerarHorarioTexto(hor({ tipo: "seg_sex", entrada: "08:00", saida: "17:00" })), "Segunda a Sexta, 08h00 às 17h00");
});

caso("horário no link: a_combinar passa; 12x36 passa sem horas, mas não com só uma delas; personalizado vazio bloqueia", () => {
  assert.equal(erroEtapa2(hor({ tipo: "a_combinar" })), null);
  assert.equal(erroEtapa2(hor({ tipo: "" })), null, "sem modelo escolhido continua sendo campo opcional");
  assert.equal(erroEtapa2(hor({ tipo: "12x36" })), null);
  assert.equal(gerarHorarioTexto(hor({ tipo: "12x36", diurnoNoturno: "noturno" })), "Escala 12x36 — Turno Noturno");
  assert.equal(erroEtapa2(hor({ tipo: "12x36", entrada: "19:00", saida: "07:00" })), null);
  assert.equal(erroEtapa2(hor({ tipo: "12x36", entrada: "19:00" })), campos.MSG_HORARIO_12X36);
  assert.equal(erroEtapa2(hor({ tipo: "12x36", saida: "07:00" })), campos.MSG_HORARIO_12X36);
  assert.ok(!SEM_TRAVESSAO_NA_HORA.test(gerarHorarioTexto(hor({ tipo: "12x36", entrada: "19:00" }))), "uma hora só não vira '19h00 às —'");
  assert.equal(erroEtapa2(hor({ tipo: "personalizado" })), campos.MSG_HORARIO_PERSONALIZADO);
  assert.equal(erroEtapa2(hor({ tipo: "personalizado", custom: "   " })), campos.MSG_HORARIO_PERSONALIZADO);
  assert.equal(erroEtapa2(hor({ tipo: "personalizado", custom: "Plantão aos sábados" })), null);
});

caso("horário no link: reduzidos exigem a hora de sexta (sexta reduzida) ou de sábado (sábado reduzido), além de entrada e saída", () => {
  const sexta = { tipo: "seg_qui_sex_reduzida" as const, entrada: "08:00", saida: "17:00" };
  assert.equal(erroEtapa2(hor({ ...sexta })), campos.MSG_HORARIO_SEXTA);
  assert.equal(erroEtapa2(hor({ tipo: sexta.tipo })), campos.MSG_HORARIO_ENTRADA_SAIDA);
  assert.equal(erroEtapa2(hor({ ...sexta, sextaSaida: "16:00" })), null);
  const sab = { tipo: "seg_sex_sab_reduzido" as const, entrada: "08:00", saida: "17:00" };
  assert.equal(erroEtapa2(hor({ ...sab })), campos.MSG_HORARIO_SABADO);
  assert.equal(erroEtapa2(hor({ ...sab, sabadoEntrada: "08:00" })), campos.MSG_HORARIO_SABADO);
  assert.equal(erroEtapa2(hor({ ...sab, sabadoSaida: "12:00" })), campos.MSG_HORARIO_SABADO);
  assert.equal(erroEtapa2(hor({ ...sab, sabadoEntrada: "08:00", sabadoSaida: "12:00" })), null);
  assert.equal(gerarHorarioTexto(hor({ ...sexta })), "", "sem a sexta não há texto (nunca meio texto)");
});

caso("horário: nenhuma combinação de campos vazios/parciais gera travessão no lugar de hora (link)", () => {
  const horas = ["", "08:00"], extras = ["", "16:00"], intervalos = ["", "1h", "sem intervalo", "personalizado"];
  let n = 0;
  for (const tipo of tiposDoLink) for (const entrada of horas) for (const saida of horas) for (const sextaSaida of extras) for (const sabadoEntrada of extras) for (const intervalo of intervalos) for (const custom of ["", "Livre"]) {
    const h = hor({ tipo, entrada, saida, sextaSaida, sabadoEntrada, sabadoSaida: sabadoEntrada, intervalo, custom, turnoNome: "", intervaloInicio: "", intervaloFim: "12:00" });
    const texto = gerarHorarioTexto(h);
    assert.ok(!SEM_TRAVESSAO_NA_HORA.test(texto), `${JSON.stringify(h)} → ${texto}`);
    if (erroHorarioSolicitacao(h) && tipo !== "personalizado") assert.equal(texto, "", "sem as horas não há texto");
    n++;
  }
  assert.ok(n > 1000);
});

const portalHorario = (() => {
  const codigo = trecho(FONTE_PORTAL, "const fmtTime = ", '\n    return "";\n  };\n');
  const js = ts.transpileModule(
    `const executar = (gerarTextoJornada, erroHorarioSolicitacao, horarioTipo, horEntrada, horSaida, horIntervalo, horIntervaloInicio, horIntervaloFim, hor1236, horTurnoNome, horCustom, horSextaSaida, horSabadoEntrada, horSabadoSaida) => { ${codigo}; return { texto: gerarHorarioTexto(), fmtVazio: fmtTime("") }; }; module.exports = executar;`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } },
  ).outputText;
  const m: any = { exports: {} };
  new Function("module", "exports", js)(m, m.exports);
  return (h: typeof HORARIO_VAZIO) => m.exports(gerarTextoJornada, erroHorarioSolicitacao, h.tipo, h.entrada, h.saida, h.intervalo, h.intervaloInicio, h.intervaloFim, h.diurnoNoturno, h.turnoNome, h.custom, h.sextaSaida, h.sabadoEntrada, h.sabadoSaida) as { texto: string; fmtVazio: string };
})();

caso("horário no portal: o gerador EXTRAÍDO da página dá o mesmo texto do link em todas as combinações, e fmtTime nunca devolve travessão", () => {
  const horas = ["", "08:00"], extras = ["", "16:00"];
  let n = 0;
  for (const tipo of tiposDoLink) for (const entrada of horas) for (const saida of horas) for (const sextaSaida of extras) for (const sabadoEntrada of extras) for (const intervalo of ["", "1h", "sem intervalo"]) for (const custom of ["", "Livre"]) {
    const h = hor({ tipo, entrada, saida, sextaSaida, sabadoEntrada, sabadoSaida: sabadoEntrada, intervalo, custom, turnoNome: "Turno A" });
    const r = portalHorario(h);
    assert.equal(r.texto, gerarHorarioTexto(h), JSON.stringify(h));
    assert.ok(!SEM_TRAVESSAO_NA_HORA.test(r.texto) && r.fmtVazio === "");
    n++;
  }
  assert.ok(n > 500);
});

caso("horário no portal: a página usa a MESMA regra (erroHorarioSolicitacao), avisa no próprio bloco e abre o bloco recolhido do template", () => {
  assert.ok(FONTE_PORTAL.includes("erroHorarioSolicitacao(horarioAtual())"), "revisar() chama a regra única");
  assert.ok(!/return "—"/.test(FONTE_PORTAL), "fmtTime não devolve mais travessão");
  const revisar = trecho(FONTE_PORTAL, "const revisar = () => {", "const errosDoPerfil");
  assert.ok(revisar.indexOf("erroHorarioSolicitacao") > revisar.indexOf('setError("")') && revisar.includes("setUsarHorarioPadrao(false)") && revisar.includes("return;"));
  assert.ok(FONTE_PORTAL.includes('id="campo-horario"') && FONTE_PORTAL.includes('{erroHorario && <p role="alert"'));
  // Template/rascunho que reabre com o tipo mas sem horas: cai no erro claro (não no texto com travessão).
  for (const tipo of ["seg_sex", "6x1", "6x2", "turno_fixo", "seg_qui_sex_reduzida", "seg_sex_sab_reduzido"] as const) {
    assert.ok(erroHorarioSolicitacao(hor({ tipo })), tipo);
  }
});

caso("horário no servidor (link): recusa 'Segunda a Sexta, — às —' e modelo com horas sem hora nenhuma; aceita o que o formulário gera", () => {
  const corpo = montarCorpoEnvio(baseForm({ principais_atividades: "Atender clientes", horario: hor({ tipo: "seg_sex", entrada: "08:00", saida: "17:00" }) })) as Record<string, unknown>;
  assert.ok(publicoSolicitarVagaSchema.safeParse(corpo).success);
  const falha = (parcial: Record<string, unknown>) => {
    const r = publicoSolicitarVagaSchema.safeParse({ ...corpo, ...parcial });
    return !r.success && r.error.issues.some((i) => i.path[0] === "horario_texto" && i.message === campos.MSG_HORARIO_ENTRADA_SAIDA);
  };
  assert.ok(falha({ horario_texto: "Segunda a Sexta, — às —" }));
  assert.ok(falha({ horario_texto: "Escala 6x1, 08h00 às —", horario_tipo: "6x1" }));
  assert.ok(falha({ horario_texto: "Escala 6x1, — às 17h00", horario_tipo: "6x1" }));
  assert.ok(falha({ horario_texto: "Turno A, —h às 17h00", horario_tipo: "turno_fixo" }));
  assert.ok(falha({ horario_tipo: "6x2", horario_texto: null }));
  assert.ok(falha({ horario_tipo: "seg_qui_sex_reduzida", horario_texto: "" }));
  assert.ok(falha({ horario_tipo: "seg_sex_sab_reduzido", horario_texto: null }));
  assert.ok(falha({ horario_tipo: "turno_fixo", horario_texto: "Turno A" }));
  const ok = (parcial: Record<string, unknown>) => publicoSolicitarVagaSchema.safeParse({ ...corpo, ...parcial }).success;
  assert.ok(ok({ horario_tipo: "a_combinar", horario_texto: "A combinar" }));
  assert.ok(ok({ horario_tipo: "12x36", horario_texto: "Escala 12x36 — Turno Diurno" }));
  assert.ok(ok({ horario_tipo: "personalizado", horario_texto: "Plantão aos sábados" }));
  assert.ok(ok({ horario_tipo: null, horario_texto: null }), "sem horário continua aceito");
  assert.ok(!ok({ horario_tipo: "personalizado", horario_texto: "" }));
  assert.ok(ok({ horario_tipo: "seg_qui_sex_reduzida", horario_texto: "Segunda a quinta-feira, das 08h00 às 17h00; sexta-feira, até as 16h00" }));
});

caso("horário no servidor (portal): mesma recusa do link; e-mail do portal mostra o RÓTULO do modelo, nunca o código cru", () => {
  const base = { cargo: "Auxiliar", tipo_servico: "recrutamento_selecao", cidade: "Campinas", estado: "SP", principais_atividades: "Atender clientes" };
  const r = (parcial: Record<string, unknown>) => portalSolicitarVagaSchema.safeParse({ ...base, ...parcial });
  assert.ok(r({}).success && r({ horario_tipo: "a_combinar", horario_texto: "A combinar" }).success && r({ horario_tipo: "12x36", horario_texto: "Escala 12x36 — Turno Noturno" }).success);
  assert.ok(r({ horario_tipo: "seg_sex", horario_texto: "Segunda a Sexta, 08h00 às 17h00 (intervalo de 1h)" }).success);
  for (const parcial of [
    { horario_tipo: "seg_sex", horario_texto: "Segunda a Sexta, — às —" }, { horario_tipo: "6x1", horario_texto: "Escala 6x1, 08h00 às —" },
    { horario_tipo: "seg_qui_sex_reduzida", horario_texto: null }, { horario_tipo: "seg_sex_sab_reduzido", horario_texto: "" }, { horario_tipo: "turno_fixo", horario_texto: "Turno A" },
  ]) {
    const x = r(parcial);
    assert.ok(!x.success && x.error.issues.some((i) => i.path[0] === "horario_texto"), JSON.stringify(parcial));
  }
  assert.equal(campos.rotuloHorarioTipo("seg_qui_sex_reduzida"), "Segunda a quinta-feira + sexta reduzida");
  assert.equal(campos.rotuloHorarioTipo("a_combinar"), "A combinar");
  assert.equal(campos.rotuloHorarioTipo(null), "");
  assert.equal(campos.rotuloHorarioTipo("modelo_novo"), "modelo_novo");
  const rota = fs.readFileSync("src/app/api/portal/solicitar-vaga/route.ts", "utf8");
  assert.ok(rota.includes('detailRow("Horário", body.horario_texto || rotuloHorarioTipo(body.horario_tipo))') && !rota.includes("body.horario_texto || body.horario_tipo)"));
});

console.error = silencio;

console.log(`\n${total} casos OK`);
