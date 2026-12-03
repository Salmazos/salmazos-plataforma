// Relatório da entrevista no padrão Salmazos. Função pura: sem banco, sem IA, sem relógio. O SISTEMA calcula os FATOS de cada bloco do relatório
// (strings finais, exatamente como digitadas) e um TEXTO FIXO para o mesmo bloco. A IA (entrevistaRelatorioIa.ts) só narra os fatos; o texto
// narrado entra no lugar do fixo, bloco a bloco, quando passa na validação. Sem narração (IA fora do ar ou bloco reprovado), vale o texto fixo.
// Recebe SÓ dados que o servidor já filtrou pela visibilidade (e filtra de novo aqui, por garantia): a pergunta interna ('bebe') nunca é lida,
// nem como "vícios". O texto é neutro quanto a gênero: nunca "o candidato", "a candidata", "desligado" ou "desligada".
import {
  filtrarVisiveisAoCliente,
  normalizarParaRegras,
  ordenarRespostas,
  respostaPreenchida,
  textoRespostaNormalizado,
  type ExperienciaParaCliente,
  type RespostaEntrevista,
} from "@/lib/entrevistaEstruturada";
import { formatarData, formatarTempo, mesesEntre, tempoCalculavel, type PeriodoData } from "@/lib/entrevistaPeriodo";

export type ExperienciaDoRelatorio = ExperienciaParaCliente & { id: string };

export interface DadosRelatorio {
  nome: string | null;
  cargoVaga: string | null;
  respostas: RespostaEntrevista[];
  experiencias: ExperienciaDoRelatorio[];
  // Texto narrado pela IA e já validado, por id de bloco (ver montarBlocos). Bloco sem entrada usa o texto fixo.
  narrados?: Record<string, string>;
}

// Um parágrafo do relatório. `fatos`: o que a IA recebe (strings finais, já filtradas). `literais`: trechos que o texto narrado TEM de repetir
// exatamente (datas, tempo, remuneração, empresa, cargo, nome). `fixo`: o texto que vale sem IA. `instrucoes`: avisos extras para a IA neste bloco
// (não são fatos: as negações delas não entram na conta da validação).
// Layout do Modelo do Tecelão: parte do bloco é FIXA e nunca passa pela IA. `antes` é um rótulo fixo que vem antes do texto narrado ("Formação | Conhecimentos: ");
// `depois` são linhas fixas logo abaixo (quebra simples) do texto narrado ("Reside em…", "Remuneração mensal: …", "Motivo da saída: …").
// `fixo` é sempre o bloco COMPLETO sem IA (rótulo, texto fixo e linhas). Bloco com `fatos` vazio nunca vai à IA: vale só o `fixo`.
export interface BlocoRelatorio {
  id: string;
  fatos: string[];
  literais: string[];
  fixo: string;
  instrucoes?: string[];
  antes?: string;
  depois?: string[];
  // Padrão da Salmazos para a experiência: o texto narrado COMEÇA com `comeca` ("Trabalhou na empresa X como Y") e CONTÉM cada trecho de `exige`
  // (", durante T, no período de A a B", NESSA ORDEM; sem tempo, ", no período de A a B"). Comparação sem acento e sem diferença de maiúsculas.
  comeca?: string;
  exige?: string[];
}

// Perguntas separadas ('saude' e 'medicacao'): o relatório só diz o que foi respondido; o que não foi respondido (ou foi "Não" em saúde) não é mencionado.
export const INSTRUCAO_SAUDE_SEPARADA =
  "Não afirme nem negue saúde ou medicação além do que os fatos dizem. Se um assunto não está nos fatos, não o mencione.";

// A pergunta de saúde junta duas coisas (problema de saúde E medicação). "Sim" não diz nada sobre cada uma separada: a IA só pode usar o detalhe.
export const INSTRUCAO_SAUDE_COMBINADA =
  "Não afirme, nem negue, separadamente se a pessoa usa medicação ou se tem problema de saúde além do que o detalhe diz. Use só o detalhe.";

// A pergunta é sobre cirurgia RECENTE: a palavra "recente" não pode se perder na narração (a validação exige "recente" no texto).
export const INSTRUCAO_CIRURGIA_RECENTE = "Mantenha a ideia de cirurgia RECENTE: use a palavra \"recente\".";

export const ID_ABERTURA = "abertura";
export const ID_FORMACAO = "formacao";
export const ROTULO_FORMACAO = "Formação | Conhecimentos: ";
export const ID_SEM_REGISTRO_E_CARTEIRA = "sem_registro_e_carteira";
export const ID_CNH_VEICULO = "cnh_veiculo";
export const idExperiencia = (posicao: number) => `exp_${posicao}`;

const limpar = (t: string) => t.replace(/\s+/g, " ").trim();
const semPontoFinal = (t: string) => limpar(t).replace(/[.\s]+$/, "");
const comPontoFinal = (t: string) => {
  const l = limpar(t);
  return /[.!?]$/.test(l) ? l : `${l}.`;
};

interface Resp {
  sim: boolean | null;
  texto: string | null;
}

function mapaDeRespostas(respostas: RespostaEntrevista[]): Map<string, Resp> {
  const mapa = new Map<string, Resp>();
  for (const r of ordenarRespostas(filtrarVisiveisAoCliente(respostas)).filter(respostaPreenchida)) {
    if (!r.chave || mapa.has(r.chave)) continue;
    mapa.set(r.chave, { sim: r.tipo_resposta === "texto" ? null : r.resposta_sim_nao, texto: textoRespostaNormalizado(r.resposta_texto) });
  }
  return mapa;
}

// Dinheiro no padrão "R$ 1.300,00". Aceita "1300", "1300 reais", "R$1300", "R$ 1.300", "1.300,50", "1300,5". Palavras de unidade depois do número ficam como
// digitadas ("13,05 por hora" -> "R$ 13,05 por hora"; "120 diária" -> "R$ 120,00 diária"). Valor que a função não entende ("a combinar", "2 mil",
// "salário mínimo", "1300 + comissão") fica EXATAMENTE como digitado: nunca se inventa número. Função pura, sem IA.
export function formatarRemuneracao(texto: string): string {
  const t = semPontoFinal(texto);
  const m = t.match(/^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?:\s*reais)?(?:\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s]*))?$/i);
  if (!m) return t;
  const resto = m[2] ? limpar(m[2]) : "";
  if (/^(mil|milhao|milhoes|k)\b/.test(normalizarParaRegras(resto))) return t;
  const bruto = m[1];
  const numero = bruto.includes(",") ? Number(bruto.replace(/\./g, "").replace(",", ".")) : /^\d{1,3}(\.\d{3})+$/.test(bruto) ? Number(bruto.replace(/\./g, "")) : Number(bruto);
  if (!Number.isFinite(numero)) return t;
  const [inteiro, decimais] = numero.toFixed(2).split(".");
  return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${decimais}${resto ? ` ${resto}` : ""}`;
}

// "Remuneração mensal:" é o padrão; se o valor digitado fala de hora, diária, dia ou semana, o rótulo é só "Remuneração:" (não é mensal).
export function linhaRemuneracao(digitado: string): string {
  const naoMensal = /\b(hora|horas|diaria|diarias|dia|dias|semanal|semana|semanas)\b/.test(normalizarParaRegras(digitado));
  return `${naoMensal ? "Remuneração" : "Remuneração mensal"}: ${formatarRemuneracao(digitado)}.`;
}

// Categorias da CNH (A, B, C, D, E) a partir do texto digitado: "B", "CNH B", "Tipo B", "A/B", "A e B", "categoria AB". Se qualquer pedaço não for categoria
// (texto livre), devolve null e o relatório usa o texto digitado.
export function categoriasCnh(texto: string): string[] | null {
  const limpo = semPontoFinal(texto).replace(/\b(cnh|categorias?|tipos?|cat)\b\.?/gi, " ");
  const palavras = limpo.match(/[A-Za-zÀ-ÿ]+/g) ?? [];
  if (palavras.length === 0 || limpo.replace(/[A-Za-zÀ-ÿ]+/g, "").replace(/[\s/,+\-.]/g, "") !== "") return null;
  const categorias: string[] = [];
  for (let i = 0; i < palavras.length; i++) {
    const p = palavras[i];
    // "e"/"ou" minúsculos NO MEIO da lista são conjunção ("A e B"); "E" maiúsculo é a categoria E.
    if ((p === "e" || p === "ou") && i > 0 && i < palavras.length - 1) continue;
    if (!/^[A-Ea-e]+$/.test(p)) return null;
    for (const letra of p.toUpperCase()) if (!categorias.includes(letra)) categorias.push(letra);
  }
  return categorias.length > 0 ? categorias : null;
}

// "Possui CNH categoria B" / "Possui CNH categorias A/B"; sem categoria reconhecível, o texto digitado (sem repetir "CNH"); sem texto, "Possui CNH".
function frasePossuiCnh(texto: string | null): string {
  if (!texto) return "Possui CNH";
  const categorias = categoriasCnh(texto);
  if (categorias) return `Possui CNH ${categorias.length > 1 ? "categorias" : "categoria"} ${categorias.join("/")}`;
  const detalhe = semPontoFinal(texto).replace(/^cnh\s*/i, "");
  return `Possui CNH${detalhe ? ` ${detalhe}` : ""}`;
}

const maiuscula = (t: string) => `${t.charAt(0).toLocaleUpperCase("pt-BR")}${t.slice(1)}`;

// Abertura: nome, idade, estado civil, filhos, vícios (só a pergunta "Fuma?"), saúde/medicação (a pergunta combinada antiga 'saude_medicacao', das
// entrevistas já feitas, OU as novas 'saude' e 'medicacao'), cirurgia e com quem mora.
// Sem resposta (ou se for interna) o fato some: nunca se afirma "sem vícios" sem a resposta.
function blocoAbertura(nome: string | null, m: Map<string, Resp>): BlocoRelatorio | null {
  const nomeLimpo = nome && limpar(nome) ? limpar(nome) : "";
  const fatos: string[] = [];
  const partes: string[] = [];
  const frases: string[] = [];
  const instrucoes: string[] = [];
  if (nomeLimpo) fatos.push(`Nome: ${nomeLimpo}`);

  const idade = m.get("idade")?.texto;
  if (idade) {
    const t = /anos?\b/i.test(idade) ? limpar(idade) : /^\d+$/.test(limpar(idade)) ? `${limpar(idade)} anos` : limpar(idade);
    fatos.push(`Idade: ${t}`);
    partes.push(t);
  }
  const civil = m.get("estado_civil")?.texto;
  if (civil) {
    const t = limpar(civil).toLocaleLowerCase("pt-BR");
    fatos.push(`Estado civil: ${t}`);
    partes.push(t);
  }
  const filhos = m.get("filhos");
  if (filhos && filhos.sim != null) {
    let t: string;
    if (filhos.sim === false) t = "sem filhos";
    else if (!filhos.texto) t = "possui filhos";
    else if (/^\d+$/.test(limpar(filhos.texto))) t = `${limpar(filhos.texto)} ${Number(limpar(filhos.texto)) === 1 ? "filho" : "filhos"}`;
    else t = semPontoFinal(filhos.texto);
    fatos.push(`Filhos: ${t}`);
    partes.push(t);
  }
  const fuma = m.get("fuma");
  if (fuma && fuma.sim != null) {
    const t = fuma.sim ? "é fumante" : "não possui vícios";
    fatos.push(`Vícios: ${t}`);
    partes.push(t);
  }
  const saude = m.get("saude_medicacao");
  if (saude && saude.sim != null) {
    // Não: as duas negações são fato (a pessoa respondeu Não à pergunta combinada). Sim: o fato NÃO traz negação nenhuma e a IA só pode usar o detalhe.
    if (saude.sim === false) {
      fatos.push("Informou que não possui problemas de saúde e não faz uso de medicação controlada.");
      frases.push("Informou que não possui problemas de saúde e não faz uso de medicação controlada.");
    } else if (saude.texto) {
      fatos.push(`Respondeu SIM à pergunta combinada sobre problema de saúde ou uso de medicação controlada. Detalhe informado: ${semPontoFinal(saude.texto)}.`);
      frases.push(`Informou problema de saúde ou uso de medicação controlada: ${semPontoFinal(saude.texto)}.`);
      instrucoes.push(INSTRUCAO_SAUDE_COMBINADA);
    } else {
      fatos.push("Respondeu SIM à pergunta combinada sobre problema de saúde ou uso de medicação controlada, sem detalhar.");
      frases.push("Informou problema de saúde ou uso de medicação controlada, sem detalhar.");
      instrucoes.push(INSTRUCAO_SAUDE_COMBINADA);
    }
  }
  // Perguntas novas, separadas. Saúde Não ou em branco: nada. Medicação Não: fato explícito (é a ÚNICA negação de medicação que a IA pode escrever).
  const saudeNova = m.get("saude");
  if (saudeNova && saudeNova.sim === true) {
    const d = saudeNova.texto ? semPontoFinal(saudeNova.texto) : "";
    fatos.push(d ? `Informou que possui ${d}.` : "Informou que possui problema de saúde.");
    frases.push(d ? `Informou que possui ${d}.` : "Informou que possui problema de saúde.");
    instrucoes.push(INSTRUCAO_SAUDE_SEPARADA);
  }
  const medicacao = m.get("medicacao");
  if (medicacao && medicacao.sim === true) {
    const d = medicacao.texto ? semPontoFinal(medicacao.texto) : "";
    fatos.push(d ? `Faz uso de medicação controlada: ${d}.` : "Faz uso de medicação controlada.");
    frases.push(d ? `Informou que faz uso de medicação controlada: ${d}.` : "Informou que faz uso de medicação controlada.");
    if (!instrucoes.includes(INSTRUCAO_SAUDE_SEPARADA)) instrucoes.push(INSTRUCAO_SAUDE_SEPARADA);
  } else if (medicacao && medicacao.sim === false) {
    fatos.push("Não faz uso de medicação controlada.");
    frases.push("Informou que não faz uso de medicação controlada.");
    if (!instrucoes.includes(INSTRUCAO_SAUDE_SEPARADA)) instrucoes.push(INSTRUCAO_SAUDE_SEPARADA);
  }
  const cirurgia = m.get("cirurgia_recente");
  if (cirurgia && cirurgia.sim != null) {
    if (cirurgia.sim === false) {
      fatos.push("Cirurgia recente: não fez");
      frases.push("Informou que não fez cirurgia recente.");
    } else if (cirurgia.texto) {
      fatos.push(`Respondeu SIM à pergunta 'Fez cirurgia RECENTE?'. Detalhe: ${semPontoFinal(cirurgia.texto)}.`);
      instrucoes.push(INSTRUCAO_CIRURGIA_RECENTE);
      frases.push(`Informou que fez cirurgia recente: ${semPontoFinal(cirurgia.texto)}.`);
    } else {
      fatos.push("Respondeu SIM à pergunta 'Fez cirurgia RECENTE?', sem detalhar.");
      instrucoes.push(INSTRUCAO_CIRURGIA_RECENTE);
      frases.push("Informou que fez cirurgia recente.");
    }
  }
  const mora = m.get("mora_com")?.texto;
  if (mora) {
    const resto = semPontoFinal(mora).replace(/^mora\s+com\s+/i, "");
    if (resto) {
      fatos.push(`Mora com: ${resto}`);
      frases.push(`Mora com ${resto}.`);
    }
  }
  // "Reside em X." é linha FIXA logo abaixo da abertura (quebra simples): o endereço nunca passa pela IA.
  const reside = m.get("reside")?.texto;
  const linhaReside = reside ? `Reside em ${semPontoFinal(reside).replace(/^reside\s+em\s+/i, "")}.` : "";
  if (fatos.length === 0 && !linhaReside) return null;
  const corpo = [...(nomeLimpo ? [nomeLimpo] : []), ...partes];
  const inicio = corpo.length > 0 ? `${maiuscula(corpo.join(", "))}.` : "";
  const textoFixo = [inicio, ...frases].filter(Boolean).join(" ");
  return {
    id: ID_ABERTURA,
    fatos,
    literais: nomeLimpo ? [nomeLimpo] : [],
    fixo: [textoFixo, linhaReside].filter(Boolean).join("\n"),
    ...(linhaReside ? { depois: [linhaReside] } : {}),
    ...(instrucoes.length > 0 ? { instrucoes } : {}),
  };
}

// "Formação | Conhecimentos: " é rótulo FIXO; a IA escreve só o que vem depois (escolaridade e cursos, com a ortografia corrigida).
function blocoFormacao(m: Map<string, Resp>): BlocoRelatorio | null {
  const escolaridade = m.get("escolaridade")?.texto;
  const cursos = m.get("cursos")?.texto;
  const fatos: string[] = [];
  if (escolaridade) fatos.push(`Escolaridade: ${limpar(escolaridade)}`);
  if (cursos) fatos.push(`Cursos e conhecimentos: ${limpar(cursos)}`);
  if (fatos.length === 0) return null;
  const formacao = [escolaridade, cursos].filter((p): p is string => !!p).map(comPontoFinal);
  return { id: ID_FORMACAO, fatos, literais: [], antes: ROTULO_FORMACAO, fixo: `${ROTULO_FORMACAO}${formacao.join(" ")}` };
}

function blocoSemRegistroECarteira(m: Map<string, Resp>): BlocoRelatorio | null {
  const fatos: string[] = [];
  const paragrafos: string[] = [];
  const semRegistro = m.get("trabalho_sem_registro");
  if (semRegistro && semRegistro.sim === true) {
    if (semRegistro.texto) {
      fatos.push(`Trabalho sem registro (diária ou freelancer): sim, detalhe: ${semPontoFinal(semRegistro.texto)}`);
      paragrafos.push(`Trabalho sem registro (diária ou freelancer): ${semPontoFinal(semRegistro.texto)}.`);
    } else {
      fatos.push("Trabalho sem registro (diária ou freelancer): sim");
      paragrafos.push("Possui trabalho sem registro.");
    }
  }
  const ultimo = m.get("ultimo_registro")?.texto;
  if (ultimo) {
    fatos.push(`Último registro em carteira: ${semPontoFinal(ultimo)}`);
    paragrafos.push(`Último registro em carteira: ${semPontoFinal(ultimo)}.`);
  }
  if (fatos.length === 0) return null;
  return { id: ID_SEM_REGISTRO_E_CARTEIRA, fatos, literais: [], fixo: paragrafos.join("\n\n") };
}

// Mais recente primeiro: sem data de fim (trabalho atual) vem antes; quem tem data entra por fim e início; quem não tem NENHUMA data fica no fim, na ordem digitada.
function ordenarMaisRecentePrimeiro(lista: ExperienciaDoRelatorio[]): ExperienciaDoRelatorio[] {
  const comIndice = lista.map((e, i) => ({ e, i }));
  const chave = (e: ExperienciaDoRelatorio) => (e.fim ? e.fim : e.inicio ? "9999-12-31" : null);
  comIndice.sort((a, b) => {
    const ca = chave(a.e);
    const cb = chave(b.e);
    if (ca == null && cb == null) return a.i - b.i;
    if (ca == null) return 1;
    if (cb == null) return -1;
    if (ca !== cb) return ca < cb ? 1 : -1;
    const ia = a.e.inicio ?? "";
    const ib = b.e.inicio ?? "";
    if (ia !== ib) return ia < ib ? 1 : -1;
    return a.i - b.i;
  });
  return comIndice.map((x) => x.e);
}

interface DetalhesPeriodo {
  fixo: string;
  fatos: string[];
  literais: string[];
  exige: string[];
}

function detalhesPeriodo(e: ExperienciaDoRelatorio): DetalhesPeriodo {
  if (!e.inicio) return { fixo: "", fatos: [], literais: [], exige: [] };
  const inicio = formatarData(e.inicio, e.inicio_so_mes, e.inicio_so_ano);
  if (!e.fim) return { fixo: ` desde ${inicio}, até o momento`, fatos: [`Período: desde ${inicio}, até o momento`], literais: [inicio], exige: [] };
  const fim = formatarData(e.fim, e.fim_so_mes, e.fim_so_ano);
  const de: PeriodoData = { iso: e.inicio, soMes: e.inicio_so_mes, soAno: e.inicio_so_ano };
  const ate: PeriodoData = { iso: e.fim, soMes: e.fim_so_mes, soAno: e.fim_so_ano };
  // Só se calcula o tempo quando início e fim têm precisão de dia ou mês: com só o ano de um dos lados o número seria chute.
  if (!tempoCalculavel(de, ate)) return { fixo: `, no período de ${inicio} a ${fim}`, fatos: [`Período: de ${inicio} a ${fim}`], literais: [inicio, fim], exige: [`, no período de ${inicio} a ${fim}`] };
  const tempo = formatarTempo(mesesEntre(de, ate));
  return {
    fixo: `, durante ${tempo}, no período de ${inicio} a ${fim}`,
    fatos: [`Período: de ${inicio} a ${fim}`, `Tempo na empresa: ${tempo}`],
    literais: [inicio, fim, tempo],
    exige: [`, durante ${tempo}, no período de ${inicio} a ${fim}`],
  };
}

function blocoExperiencia(e: ExperienciaDoRelatorio, posicao: number): BlocoRelatorio {
  const empresa = e.empresa ? semPontoFinal(e.empresa) : "";
  const cargo = e.cargo ? semPontoFinal(e.cargo) : "";
  const periodo = detalhesPeriodo(e);
  const sujeito = [empresa ? `na empresa ${empresa}` : "", cargo ? `como ${cargo}` : ""].filter(Boolean).join(" ");
  const linha1 = `${sujeito ? `Trabalhou ${sujeito}` : "Trabalhou"}${periodo.fixo}.${e.atividades ? ` ${maiuscula(comPontoFinal(e.atividades))}` : ""}`;
  // Remuneração e motivo da saída são linhas FIXAS: a IA nunca os recebe. Só a linha 1 (empresa, cargo, período, atividades) é narrada.
  const depois: string[] = [];
  if (e.remuneracao) depois.push(linhaRemuneracao(e.remuneracao));
  if (e.motivo_saida) depois.push(`Motivo da saída: ${comPontoFinal(e.motivo_saida)}`);
  const fatos: string[] = [];
  const literais = [...(empresa ? [empresa] : []), ...(cargo ? [cargo] : []), ...periodo.literais];
  // Sem atividades digitadas não há o que narrar: a linha fixa já é exata e a IA não é chamada.
  if (e.atividades) {
    if (empresa) fatos.push(`Empresa: ${empresa}`);
    if (cargo) fatos.push(`Cargo: ${cargo}`);
    fatos.push(...periodo.fatos);
    fatos.push(`Atividades: ${limpar(e.atividades)}`);
  }
  return {
    id: idExperiencia(posicao),
    fatos,
    literais,
    fixo: [linha1, ...depois].join("\n"),
    ...(depois.length > 0 ? { depois } : {}),
    comeca: sujeito ? `Trabalhou ${sujeito}` : "Trabalhou",
    exige: periodo.exige,
  };
}

// CNH e veículo: texto FIXO, sem IA. "Possui CNH categoria B e veículo próprio." / "Possui CNH categorias A/B e veículo próprio."
function blocoHabilitacao(m: Map<string, Resp>): BlocoRelatorio | null {
  const cnh = m.get("cnh");
  const veiculo = m.get("veiculo_proprio");
  const temCnh = cnh && cnh.sim != null ? cnh.sim : null;
  const temVeiculo = veiculo && veiculo.sim != null ? veiculo.sim : null;
  let fixo: string;
  if (temCnh === true) {
    const base = frasePossuiCnh(cnh?.texto ?? null);
    fixo = temVeiculo === true ? `${base} e veículo próprio.` : temVeiculo === false ? `${base}, mas não possui veículo próprio.` : `${base}.`;
  } else if (temCnh === false) {
    fixo = temVeiculo === true ? "Não possui CNH, mas possui veículo próprio." : temVeiculo === false ? "Não possui CNH nem veículo próprio." : "Não possui CNH.";
  } else if (temVeiculo != null) {
    fixo = temVeiculo ? "Possui veículo próprio." : "Não possui veículo próprio.";
  } else return null;
  return { id: ID_CNH_VEICULO, fatos: [], literais: [], fixo };
}

// Blocos na ordem do relatório (o título, em maiúsculas, não passa pela IA). Bloco sem nenhum fato não existe.
export function montarBlocos(dados: Pick<DadosRelatorio, "nome" | "cargoVaga" | "respostas" | "experiencias">): { titulo: string; blocos: BlocoRelatorio[] } {
  const m = mapaDeRespostas(dados.respostas);
  const titulo = dados.cargoVaga && limpar(dados.cargoVaga) ? limpar(dados.cargoVaga).toLocaleUpperCase("pt-BR") : "";
  const blocos = [
    blocoAbertura(dados.nome, m),
    blocoFormacao(m),
    blocoSemRegistroECarteira(m),
    ...ordenarMaisRecentePrimeiro(dados.experiencias).map((e, i) => blocoExperiencia(e, i + 1)),
    blocoHabilitacao(m),
  ].filter((b): b is BlocoRelatorio => b != null && b.fixo.trim() !== "");
  return { titulo, blocos };
}

export function montarRelatorio(dados: DadosRelatorio): string {
  const { titulo, blocos } = montarBlocos(dados);
  const narrados = dados.narrados ?? {};
  const paragrafos = blocos.map((b) => (narrados[b.id] ? `${b.antes ?? ""}${limpar(narrados[b.id])}${(b.depois ?? []).map((l) => `\n${l}`).join("")}` : b.fixo));
  return [titulo, ...paragrafos].filter((b) => b.trim() !== "").join("\n\n");
}

// Há algo para mostrar? (Evita um relatório só com título e nome quando nada visível foi respondido.)
export function temConteudoParaRelatorio(respostas: RespostaEntrevista[], experiencias: ExperienciaDoRelatorio[]): boolean {
  return mapaDeRespostas(respostas).size > 0 || experiencias.length > 0;
}
