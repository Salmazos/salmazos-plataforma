// Relatório da entrevista no padrão Salmazos. Função pura: sem banco, sem IA, sem relógio. O SISTEMA calcula os FATOS de cada bloco do relatório
// (strings finais, exatamente como digitadas) e um TEXTO FIXO para o mesmo bloco. A IA (entrevistaRelatorioIa.ts) só narra os fatos; o texto
// narrado entra no lugar do fixo, bloco a bloco, quando passa na validação. Sem narração (IA fora do ar ou bloco reprovado), vale o texto fixo.
// Recebe SÓ dados que o servidor já filtrou pela visibilidade (e filtra de novo aqui, por garantia): a pergunta interna ('bebe') nunca é lida,
// nem como "vícios". O texto é neutro quanto a gênero: nunca "o candidato", "a candidata", "desligado" ou "desligada".
import {
  filtrarVisiveisAoCliente,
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
export interface BlocoRelatorio {
  id: string;
  fatos: string[];
  literais: string[];
  fixo: string;
  instrucoes?: string[];
}

// A pergunta de saúde junta duas coisas (problema de saúde E medicação). "Sim" não diz nada sobre cada uma separada: a IA só pode usar o detalhe.
export const INSTRUCAO_SAUDE_COMBINADA =
  "Não afirme, nem negue, separadamente se a pessoa usa medicação ou se tem problema de saúde além do que o detalhe diz. Use só o detalhe.";

export const ID_ABERTURA = "abertura";
export const ID_RESIDENCIA_FORMACAO = "residencia_formacao";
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

// "R$ 1.300,00" quando a remuneração é só um número; qualquer outra coisa fica exatamente como foi digitada.
export function formatarRemuneracao(texto: string): string {
  const t = limpar(texto);
  let numero: number | null = null;
  if (/^\d+$/.test(t)) numero = Number(t);
  else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) numero = Number(t.replace(/\./g, "").replace(",", "."));
  else if (/^\d+,\d{1,2}$/.test(t)) numero = Number(t.replace(",", "."));
  else if (/^\d+\.\d{1,2}$/.test(t)) numero = Number(t);
  if (numero == null || !Number.isFinite(numero)) return t;
  const [inteiro, decimais] = numero.toFixed(2).split(".");
  return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${decimais}`;
}

const maiuscula = (t: string) => `${t.charAt(0).toLocaleUpperCase("pt-BR")}${t.slice(1)}`;

// Abertura: nome, idade, estado civil, filhos, vícios (só a pergunta "Fuma?"), saúde/medicação, cirurgia e com quem mora.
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
  const cirurgia = m.get("cirurgia_recente");
  if (cirurgia && cirurgia.sim != null) {
    if (cirurgia.sim === false) {
      fatos.push("Cirurgia recente: não fez");
      frases.push("Informou que não fez cirurgia recente.");
    } else if (cirurgia.texto) {
      fatos.push(`Cirurgia recente: fez, detalhe: ${semPontoFinal(cirurgia.texto)}`);
      frases.push(`Informou que fez cirurgia recente: ${semPontoFinal(cirurgia.texto)}.`);
    } else {
      fatos.push("Cirurgia recente: fez");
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
  if (fatos.length === 0) return null;
  const corpo = [...(nomeLimpo ? [nomeLimpo] : []), ...partes];
  const inicio = corpo.length > 0 ? `${maiuscula(corpo.join(", "))}.` : "";
  return { id: ID_ABERTURA, fatos, literais: nomeLimpo ? [nomeLimpo] : [], fixo: [inicio, ...frases].filter(Boolean).join(" "), ...(instrucoes.length > 0 ? { instrucoes } : {}) };
}

function blocoResidenciaFormacao(m: Map<string, Resp>): BlocoRelatorio | null {
  const reside = m.get("reside")?.texto;
  const escolaridade = m.get("escolaridade")?.texto;
  const cursos = m.get("cursos")?.texto;
  const fatos: string[] = [];
  const linhas: string[] = [];
  if (reside) {
    const resto = semPontoFinal(reside).replace(/^reside\s+em\s+/i, "");
    fatos.push(`Reside em: ${resto}`);
    linhas.push(`Reside em ${resto}.`);
  }
  if (escolaridade) fatos.push(`Escolaridade: ${limpar(escolaridade)}`);
  if (cursos) fatos.push(`Cursos e conhecimentos: ${limpar(cursos)}`);
  const formacao = [escolaridade, cursos].filter((p): p is string => !!p).map(comPontoFinal);
  if (formacao.length > 0) linhas.push(`Formação | Conhecimentos: ${formacao.join(" ")}`);
  if (fatos.length === 0) return null;
  return { id: ID_RESIDENCIA_FORMACAO, fatos, literais: [], fixo: linhas.join("\n") };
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
}

function detalhesPeriodo(e: ExperienciaDoRelatorio): DetalhesPeriodo {
  if (!e.inicio) return { fixo: "", fatos: [], literais: [] };
  const inicio = formatarData(e.inicio, e.inicio_so_mes, e.inicio_so_ano);
  if (!e.fim) return { fixo: ` desde ${inicio}, até o momento`, fatos: [`Período: desde ${inicio}, até o momento`], literais: [inicio] };
  const fim = formatarData(e.fim, e.fim_so_mes, e.fim_so_ano);
  const de: PeriodoData = { iso: e.inicio, soMes: e.inicio_so_mes, soAno: e.inicio_so_ano };
  const ate: PeriodoData = { iso: e.fim, soMes: e.fim_so_mes, soAno: e.fim_so_ano };
  // Só se calcula o tempo quando início e fim têm precisão de dia ou mês: com só o ano de um dos lados o número seria chute.
  if (!tempoCalculavel(de, ate)) return { fixo: ` no período de ${inicio} a ${fim}`, fatos: [`Período: de ${inicio} a ${fim}`], literais: [inicio, fim] };
  const tempo = formatarTempo(mesesEntre(de, ate));
  return {
    fixo: ` durante ${tempo}, no período de ${inicio} a ${fim}`,
    fatos: [`Período: de ${inicio} a ${fim}`, `Tempo na empresa: ${tempo}`],
    literais: [inicio, fim, tempo],
  };
}

function blocoExperiencia(e: ExperienciaDoRelatorio, posicao: number): BlocoRelatorio {
  const empresa = e.empresa ? semPontoFinal(e.empresa) : "";
  const cargo = e.cargo ? semPontoFinal(e.cargo) : "";
  const periodo = detalhesPeriodo(e);
  const sujeito = [empresa ? `na empresa ${empresa}` : "", cargo ? `como ${cargo}` : ""].filter(Boolean).join(" ");
  const linhas = [`${sujeito ? `Trabalhou ${sujeito}` : "Trabalhou"}${periodo.fixo}.${e.atividades ? ` ${comPontoFinal(e.atividades)}` : ""}`];
  const fatos: string[] = [];
  const literais = [...(empresa ? [empresa] : []), ...(cargo ? [cargo] : []), ...periodo.literais];
  if (empresa) fatos.push(`Empresa: ${empresa}`);
  if (cargo) fatos.push(`Cargo: ${cargo}`);
  fatos.push(...periodo.fatos);
  if (e.atividades) fatos.push(`Atividades: ${limpar(e.atividades)}`);
  if (e.remuneracao) {
    const rem = semPontoFinal(formatarRemuneracao(e.remuneracao));
    linhas.push(`Remuneração: ${rem}.`);
    fatos.push(`Remuneração: ${rem}`);
    if (/\d/.test(rem)) literais.push(rem);
  }
  if (e.motivo_saida) {
    linhas.push(`Motivo da saída: ${semPontoFinal(e.motivo_saida)}.`);
    fatos.push(`Motivo da saída: ${semPontoFinal(e.motivo_saida)}`);
  }
  return { id: idExperiencia(posicao), fatos, literais, fixo: linhas.join("\n") };
}

function blocoHabilitacao(m: Map<string, Resp>): BlocoRelatorio | null {
  const cnh = m.get("cnh");
  const veiculo = m.get("veiculo_proprio");
  const temVeiculo = veiculo && veiculo.sim != null ? veiculo.sim : null;
  const frases: string[] = [];
  const fatos: string[] = [];
  if (cnh && cnh.sim != null) {
    if (cnh.sim === false) {
      fatos.push("CNH: não possui");
      frases.push("Não possui CNH.");
    } else {
      const detalhe = cnh.texto ? semPontoFinal(cnh.texto).replace(/^cnh\s*/i, "") : "";
      fatos.push(`CNH: possui${detalhe ? `, ${detalhe}` : ""}`);
    }
  }
  if (temVeiculo != null) fatos.push(`Veículo próprio: ${temVeiculo ? "possui" : "não possui"}`);
  if (cnh && cnh.sim != null) {
    if (cnh.sim === false) {
      if (temVeiculo != null) frases.push(temVeiculo ? "Possui veículo próprio." : "Não possui veículo próprio.");
    } else {
      const detalhe = cnh.texto ? semPontoFinal(cnh.texto).replace(/^cnh\s*/i, "") : "";
      const base = `Possui CNH${detalhe ? ` ${detalhe}` : ""}`;
      if (temVeiculo === true) frases.push(`${base} e veículo próprio.`);
      else {
        frases.push(`${base}.`);
        if (temVeiculo === false) frases.push("Não possui veículo próprio.");
      }
    }
  } else if (temVeiculo != null) {
    frases.push(temVeiculo ? "Possui veículo próprio." : "Não possui veículo próprio.");
  }
  if (fatos.length === 0) return null;
  return { id: ID_CNH_VEICULO, fatos, literais: [], fixo: frases.join(" ") };
}

// Blocos na ordem do relatório (o título, em maiúsculas, não passa pela IA). Bloco sem nenhum fato não existe.
export function montarBlocos(dados: Pick<DadosRelatorio, "nome" | "cargoVaga" | "respostas" | "experiencias">): { titulo: string; blocos: BlocoRelatorio[] } {
  const m = mapaDeRespostas(dados.respostas);
  const titulo = dados.cargoVaga && limpar(dados.cargoVaga) ? limpar(dados.cargoVaga).toLocaleUpperCase("pt-BR") : "";
  const blocos = [
    blocoAbertura(dados.nome, m),
    blocoResidenciaFormacao(m),
    blocoSemRegistroECarteira(m),
    ...ordenarMaisRecentePrimeiro(dados.experiencias).map((e, i) => blocoExperiencia(e, i + 1)),
    blocoHabilitacao(m),
  ].filter((b): b is BlocoRelatorio => b != null && b.fixo.trim() !== "");
  return { titulo, blocos };
}

export function montarRelatorio(dados: DadosRelatorio): string {
  const { titulo, blocos } = montarBlocos(dados);
  const narrados = dados.narrados ?? {};
  const paragrafos = blocos.map((b) => (narrados[b.id] ? limpar(narrados[b.id]) : b.fixo));
  return [titulo, ...paragrafos].filter((b) => b.trim() !== "").join("\n\n");
}

// Há algo para mostrar? (Evita um relatório só com título e nome quando nada visível foi respondido.)
export function temConteudoParaRelatorio(respostas: RespostaEntrevista[], experiencias: ExperienciaDoRelatorio[]): boolean {
  return mapaDeRespostas(respostas).size > 0 || experiencias.length > 0;
}
