import type { z } from "zod";
import type { createServiceClient } from "@/lib/supabase/server";
import type { readmissaoSchema } from "@/lib/schemas";
import { registrarAuditoria } from "@/lib/audit";
import { criarAdmissaoSemEnvio, removerAdmissaoCriada } from "@/lib/admissaoCriacao";
import { DOCUMENTOS_ADMISSAO } from "@/lib/admissaoDocumentos";
import { criarVagaCasada, efetivarVagaCasada, type ClienteVagaCasada } from "@/lib/vagaCasada";
import { enviarLinkAdmissao, type CandidatoDoLink } from "@/lib/admissaoEnvio";

// Readmissão: NOVA admissão do mesmo candidato, reaproveitando parte da anterior. Nunca escreve no funcionário,
// na rescisão, no ASO, no contrato nem na admissão antiga. O funcionário novo nasce depois, em "Gerar pacote".

type Service = ReturnType<typeof createServiceClient>;
const BUCKET = "admissao-docs";

// Lista do que COPIA (nunca do que exclui): um tipo de documento novo nasce "não copiar" até alguém decidir.
// Ficam de fora os datados ou que vencem (endereço, CTPS digital, CNH, caderneta, frequência escolar).
export const DOCUMENTOS_PERMANENTES = [
  "cpf", "rg", "rg_verso", "titulo_eleitor", "cartao_sus", "pis_pasep", "reservista", "certidao_civil",
  "certidao_civil_verso", "comprovante_escolaridade", "foto_3x4", "certidao_nascimento_filho", "cpf_dependentes",
];

// Dados pessoais que NÃO passam para a nova admissão (decisão do Olver): exame admissional, situação trabalhista
// (muda com o tempo) e dados bancários/portabilidade (a candidata informa de novo).
export const CAMPOS_NAO_COPIADOS = [
  "id", "admissao_id", "created_at", "updated_at",
  "data_exame_admissional",
  "recebendo_seguro_desemprego", "primeiro_emprego", "trabalhou_empresa_antes", "aposentado",
  "dependente_ir", "dependente_salario_familia", "tera_adiantamento",
  "banco", "agencia", "conta", "tipo_conta", "pix",
  "deseja_portabilidade_salario", "banco_portabilidade", "agencia_portabilidade", "conta_portabilidade", "tipo_conta_portabilidade",
];

const semCampos = (linha: Record<string, unknown>, campos: string[]) =>
  Object.fromEntries(Object.entries(linha).filter(([k]) => !campos.includes(k)));

export type DadosReadmissao = z.infer<typeof readmissaoSchema>;

export type ResultadoReadmissao =
  | { ok: true; admissaoId: string; url: string; whatsappUrl: string | null; emailEnviado: boolean; documentosCopiados: number }
  | { ok: false; status: number; error: string };

const erro = (status: number, error: string): ResultadoReadmissao => ({ ok: false, status, error });

interface Origem {
  funcionarioId: string;
  admissaoId: string;
  candidato: CandidatoDoLink;
}

// Travas de duplicidade. Qualquer consulta que falhe recusa: sem saber, não readmite.
async function validarOrigem(svc: Service, funcionarioId: string): Promise<{ ok: true; origem: Origem } | { ok: false; status: number; error: string }> {
  const falha = (status: number, error: string) => ({ ok: false as const, status, error });
  const FALHA_LEITURA = "Não foi possível conferir o cadastro agora. Tente novamente.";

  const { data: funcionario, error: fErr } = await svc.from("funcionarios").select("id, status, admissao_id").eq("id", funcionarioId).maybeSingle();
  if (fErr) return falha(500, FALHA_LEITURA);
  if (!funcionario) return falha(404, "Funcionário não encontrado.");
  if (funcionario.status !== "desligado") return falha(409, "Só é possível readmitir um funcionário desligado.");
  if (!funcionario.admissao_id) return falha(400, "Este funcionário foi cadastrado manualmente, sem admissão digital: não há o que reaproveitar.");

  const { data: antiga, error: aErr } = await svc.from("admissoes").select("id, candidato_id").eq("id", funcionario.admissao_id).maybeSingle();
  if (aErr || !antiga) return falha(500, FALHA_LEITURA);

  const { data: candidato, error: cErr } = await svc
    .from("candidatos")
    .select("id, nome_completo, telefone, email, cargo_pretendido")
    .eq("id", antiga.candidato_id)
    .maybeSingle();
  if (cErr || !candidato) return falha(500, FALHA_LEITURA);

  const { data: admissoes, error: lErr } = await svc.from("admissoes").select("id, status, vaga_id, criado_em").eq("candidato_id", antiga.candidato_id);
  if (lErr || !admissoes) return falha(500, FALHA_LEITURA);
  const lista = admissoes as { id: string; status: string; vaga_id: string | null; criado_em: string }[];

  const { data: funcs, error: gErr } = await svc.from("funcionarios").select("id, status, admissao_id").in("admissao_id", lista.map((a) => a.id));
  if (gErr || !funcs) return falha(500, FALHA_LEITURA);
  const vinculos = funcs as { id: string; status: string; admissao_id: string }[];
  if (vinculos.some((f) => f.status === "ativo")) return falha(409, "Esta pessoa já tem um cadastro de funcionário ativo.");

  const comFuncionario = new Set(vinculos.map((f) => f.admissao_id));
  const vagaIds = lista.map((a) => a.vaga_id).filter((v): v is string => !!v);
  const { data: vagas, error: vErr } = vagaIds.length ? await svc.from("vagas").select("id, tipo_servico").in("id", vagaIds) : { data: [], error: null };
  if (vErr) return falha(500, FALHA_LEITURA);
  // R&S nunca vira funcionário nosso: uma admissão dessas sem funcionário não está "em andamento".
  const ehRS = new Set(((vagas ?? []) as { id: string; tipo_servico: string }[]).filter((v) => v.tipo_servico === "recrutamento_selecao").map((v) => v.id));
  const emAndamento = lista.find((a) => a.status !== "cancelada" && !comFuncionario.has(a.id) && !(a.vaga_id && ehRS.has(a.vaga_id)));
  if (emAndamento) {
    return falha(409, "Já existe uma admissão em andamento para esta pessoa. Conclua ou cancele essa admissão (em Admissões) antes de readmitir.");
  }

  // Readmitir a partir de um vínculo velho copiaria dados desatualizados.
  const maisRecente = lista.filter((a) => comFuncionario.has(a.id)).sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))[0];
  if (maisRecente && maisRecente.id !== antiga.id) {
    return falha(409, "Há um vínculo mais recente desta pessoa. Use o botão Readmitir no cadastro mais novo.");
  }

  return { ok: true, origem: { funcionarioId, admissaoId: antiga.id, candidato: candidato as CandidatoDoLink } };
}

// Copia dados pessoais, dependentes e documentos permanentes. Lança em qualquer falha (o chamador desfaz).
// `copiados` é preenchido a cada arquivo, para o desfazer saber o que apagar do Storage.
async function copiarDaAnterior(svc: Service, de: string, para: string, copiados: string[]): Promise<number> {
  const { data: dp, error: dpErr } = await svc.from("admissao_dados_pessoais").select("*").eq("admissao_id", de).maybeSingle();
  if (dpErr) throw new Error(`leitura dos dados pessoais: ${dpErr.message}`);
  if (dp) {
    const { error } = await svc.from("admissao_dados_pessoais").insert({ ...semCampos(dp, CAMPOS_NAO_COPIADOS), admissao_id: para });
    if (error) throw new Error(`cópia dos dados pessoais: ${error.message}`);
  }

  const { data: deps, error: depErr } = await svc.from("admissao_dependentes").select("*").eq("admissao_id", de);
  if (depErr) throw new Error(`leitura dos dependentes: ${depErr.message}`);
  if (deps?.length) {
    const linhas = (deps as Record<string, unknown>[]).map((d) => ({ ...semCampos(d, ["id", "admissao_id", "created_at"]), admissao_id: para }));
    const { error } = await svc.from("admissao_dependentes").insert(linhas);
    if (error) throw new Error(`cópia dos dependentes: ${error.message}`);
  }

  // Reservista nasce opcional e só vira obrigatória quando se sabe o sexo (mesma regra do formulário público).
  if (dp?.sexo === "M") {
    const tipos = DOCUMENTOS_ADMISSAO.filter((d) => d.condicional === "masculino").map((d) => d.tipo_documento);
    const { error } = await svc.from("admissao_documentos").update({ obrigatorio: true }).eq("admissao_id", para).in("tipo_documento", tipos);
    if (error) throw new Error(`documentos condicionais: ${error.message}`);
  }

  const { data: docs, error: docErr } = await svc.from("admissao_documentos").select("tipo_documento, status, storage_path").eq("admissao_id", de);
  if (docErr) throw new Error(`leitura dos documentos: ${docErr.message}`);
  const origem = ((docs ?? []) as { tipo_documento: string; status: string; storage_path: string | null }[]).filter(
    (d) => d.storage_path && DOCUMENTOS_PERMANENTES.includes(d.tipo_documento) && (d.status === "enviado" || d.status === "aprovado")
  );

  for (const [i, doc] of origem.entries()) {
    const def = DOCUMENTOS_ADMISSAO.find((d) => d.tipo_documento === doc.tipo_documento)!;
    const nome = doc.storage_path!.split("/").pop();
    const destino = `${para}/${doc.tipo_documento}/${Date.now()}-${i}-${nome}`;
    const { error: copyErr } = await svc.storage.from(BUCKET).copy(doc.storage_path!, destino);
    if (copyErr) throw new Error(`cópia do arquivo "${def.label}": ${copyErr.message}`);
    copiados.push(destino);

    const campos = { storage_path: destino, status: doc.status, copiado_de_admissao_id: de };
    const { data: vazia, error: slotErr } = await svc
      .from("admissao_documentos")
      .select("id")
      .eq("admissao_id", para)
      .eq("tipo_documento", doc.tipo_documento)
      .is("storage_path", null)
      .limit(1)
      .maybeSingle();
    if (slotErr) throw new Error(`documento "${def.label}": ${slotErr.message}`);
    const { error } = vazia
      ? await svc.from("admissao_documentos").update(campos).eq("id", vazia.id)
      : await svc.from("admissao_documentos").insert({ admissao_id: para, tipo_documento: doc.tipo_documento, obrigatorio: def.obrigatorio, condicional: def.condicional, ...campos });
    if (error) throw new Error(`documento "${def.label}": ${error.message}`);
  }
  return copiados.length;
}

// Desfaz só o que ESTA requisição criou. Devolve o que não conseguiu apagar.
async function desfazer(svc: Service, criados: { arquivos: string[]; admissaoId?: string; cvId?: string; vagaId?: string }): Promise<string[]> {
  const sobras: string[] = [];
  if (criados.arquivos.length) {
    const { error } = await svc.storage.from(BUCKET).remove(criados.arquivos);
    if (error) sobras.push(`arquivos da admissão ${criados.admissaoId}`);
  }
  if (criados.admissaoId && (await removerAdmissaoCriada(svc, criados.admissaoId))) sobras.push(`admissão ${criados.admissaoId}`);
  if (criados.cvId) {
    const { error } = await svc.from("candidatos_vagas").delete().eq("id", criados.cvId);
    if (error) sobras.push(`candidatura ${criados.cvId}`);
  }
  if (criados.vagaId) {
    const { error } = await svc.from("vagas").delete().eq("id", criados.vagaId);
    if (error) sobras.push(`vaga ${criados.vagaId}`);
  }
  return sobras;
}

export async function readmitirFuncionario(
  svc: Service,
  o: { funcionarioId: string; dados: DadosReadmissao; cliente: ClienteVagaCasada; usuario: { id: string; nome: string | null } }
): Promise<ResultadoReadmissao> {
  const validacao = await validarOrigem(svc, o.funcionarioId);
  if (!validacao.ok) return erro(validacao.status, validacao.error);
  const { origem } = validacao;
  const { dados, cliente, usuario } = o;

  const criados: { arquivos: string[]; admissaoId?: string; cvId?: string; vagaId?: string } = { arquivos: [] };
  const falhar = async (motivo: string): Promise<ResultadoReadmissao> => {
    console.error(`[readmissao] funcionario_id=${o.funcionarioId}: ${motivo}`);
    const sobras = await desfazer(svc, criados);
    if (sobras.length) {
      console.error(`[readmissao] não foi possível desfazer: ${sobras.join("; ")}`);
      return erro(500, `A readmissão falhou (${motivo}) e sobrou registro para apagar à mão: ${sobras.join("; ")}.`);
    }
    // Índice único admissoes_readmissao_unica: duas requisições passaram juntas pelas travas.
    if (motivo.includes("admissoes_readmissao_unica")) return erro(409, "Esta readmissão já foi criada. Confira em Admissões.");
    return erro(500, `A readmissão não foi criada: ${motivo}. Nada foi alterado; pode tentar de novo.`);
  };

  try {
    const vagaCasada = await criarVagaCasada(svc, {
      cliente,
      tipoServico: dados.tipo_servico,
      funcao: dados.funcao,
      candidatoId: origem.candidato.id,
      responsavel: usuario.nome,
      responsavelVaga: usuario.nome ?? "Readmissão",
      observacoes: `Vaga casada — criada na Readmissão de ${origem.candidato.nome_completo} para o cliente ${cliente.nome}.`,
      origem: "readmissao",
      userId: usuario.id,
    });
    if (!vagaCasada.ok) {
      criados.vagaId = vagaCasada.vagaId;
      return await falhar(vagaCasada.error);
    }
    criados.vagaId = vagaCasada.vaga.id;
    criados.cvId = vagaCasada.cvId;

    const criada = await criarAdmissaoSemEnvio(svc, {
      dados: {
        candidato_id: origem.candidato.id,
        vaga_id: vagaCasada.vaga.id,
        modalidade: dados.tipo_servico === "mao_obra_temporaria" ? "MOT" : "terceirizacao",
        funcao: dados.funcao,
        salario: dados.salario,
        tipo_salario: dados.tipo_salario,
        horario_trabalho: dados.horario_trabalho,
        data_admissao: dados.data_admissao,
        entidade_contratante: dados.entidade_contratante,
      },
      unidadeId: cliente.unidade_id as string,
      usuario,
      turno: dados.turno,
      readmissaoDeAdmissaoId: origem.admissaoId,
    });
    if (!criada.ok) {
      criados.admissaoId = criada.admissaoId;
      return await falhar(criada.error);
    }
    criados.admissaoId = criada.admissao.id;

    const documentosCopiados = await copiarDaAnterior(svc, origem.admissaoId, criada.admissao.id, criados.arquivos);

    // Daqui pra frente a readmissão existe: falha em efeito colateral ou envio só vai pro log, nunca desfaz.
    try {
      await efetivarVagaCasada(svc, {
        cliente,
        tipoServico: dados.tipo_servico,
        candidatoId: origem.candidato.id,
        vaga: vagaCasada.vaga,
        cvId: vagaCasada.cvId,
        dataInicio: vagaCasada.dataInicio,
        descricaoHistorico: `Readmissão iniciada para ${cliente.nome} — ${dados.funcao}.`,
        origem: "readmissao",
      });
    } catch (err) {
      console.error(`[readmissao] falha ao atualizar o candidato ${origem.candidato.id}`, err);
    }

    registrarAuditoria({
      usuario_id: usuario.id,
      usuario_nome: usuario.nome,
      acao: "funcionario_readmitido",
      entidade: "funcionarios",
      entidade_id: origem.funcionarioId,
      detalhes: {
        funcionario_antigo_id: origem.funcionarioId,
        admissao_antiga_id: origem.admissaoId,
        admissao_nova_id: criada.admissao.id,
        candidato_id: origem.candidato.id,
        cliente_id: cliente.id,
        documentos_copiados: documentosCopiados,
        link_enviado_na_criacao: dados.enviar_link,
      },
    });

    const envio = await enviarLinkAdmissao({
      candidato: origem.candidato,
      token: criada.admissao.token,
      funcao: dados.funcao,
      vagaTitulo: vagaCasada.vaga.titulo,
      vagaId: vagaCasada.vaga.id,
      enviarEmail: dados.enviar_link,
    });

    return { ok: true, admissaoId: criada.admissao.id, documentosCopiados, ...envio };
  } catch (err) {
    return await falhar(err instanceof Error ? err.message : String(err));
  }
}

// Campos de readmissão de uma admissão, em consulta separada para o formulário público não depender da
// migração (coluna inexistente = 42703 = não é readmissão). Outro erro é devolvido: na dúvida, não segue.
export async function lerReadmissao(svc: Service, admissaoId: string): Promise<{ readmissao: boolean; conferido: boolean; erro: string | null }> {
  const { data, error } = await svc.from("admissoes").select("readmissao_de_admissao_id, readmissao_conferido_em").eq("id", admissaoId).maybeSingle();
  if (error) return { readmissao: false, conferido: false, erro: error.code === "42703" ? null : error.message };
  return { readmissao: !!data?.readmissao_de_admissao_id, conferido: !!data?.readmissao_conferido_em, erro: null };
}
