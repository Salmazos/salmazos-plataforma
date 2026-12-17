import { redirect, notFound } from "next/navigation";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import FuncionarioDetalheClient from "@/components/FuncionarioDetalheClient";
import { podeAcessarFuncionarios } from "@/lib/funcionariosAuth";
import { podeAcessarAdmissoes } from "@/lib/admissaoAuth";
import { PAPEIS_FULL_ACCESS } from "@/lib/fullAccessAuth";
import { contextoRH } from "@/lib/rhUnidadeAuth";
import SemAcessoPainel from "@/components/SemAcessoPainel";
import { podeVerUnidade } from "@/lib/unidadeAuth";
import { resolverFotosFuncionarios } from "@/lib/funcionarioFoto";
import { buscarDiasTestePorAdmissao, type DiasTesteDaAdmissao } from "@/lib/diasTesteAdmissao";
import { formatarDataISO, obterDataHojeBrasil } from "@/lib/dataHojeBrasil";
import type { FilhoFuncionario, PerfilFuncionario } from "@/lib/funcionarioPerfil";

export const dynamic = "force-dynamic";

interface Params {
  params: Promise<{ id: string }>;
}

export default async function FuncionarioDetalhePage({ params }: Params) {
  const supabaseAuth = await createClient();
  const {
    data: { user },
  } = await supabaseAuth.auth.getUser();
  if (!user) redirect("/login");

  const role = user.app_metadata?.role ?? "analista";
  if (!(await podeAcessarFuncionarios(user))) redirect("/painel");
  const podeExcluirDocumento = PAPEIS_FULL_ACCESS.includes(role);

  const { id } = await params;
  const svc = createServiceClient();

  const { data: funcionario } = await svc
    .from("funcionarios")
    .select("*, clientes(nome)")
    .eq("id", id)
    .maybeSingle();

  if (!funcionario) notFound();
  // RH por unidade: funcionário de outra unidade responde como inexistente pro supervisor.
  const ctxRH = await contextoRH(user);
  if (!ctxRH) return <SemAcessoPainel />;
  if (!podeVerUnidade(ctxRH, funcionario.unidade_id)) notFound();
  let clientesQuery = svc.from("clientes").select("id, nome, entidade_contratante").eq("ativo", true).order("nome");
  if (!ctxRH.todasUnidades) clientesQuery = clientesQuery.eq("unidade_id", ctxRH.unidadeId);

  const [{ data: asos }, { data: contratos }, { data: clientes }, { data: rescisaoDoFuncionario }] = await Promise.all([
    svc.from("funcionario_asos").select("*").eq("funcionario_id", id).is("excluido_em", null).order("data_exame", { ascending: false }),
    svc.from("funcionario_contratos").select("*").eq("funcionario_id", id).is("excluido_em", null).order("criado_em", { ascending: false }),
    clientesQuery,
    svc.from("rescisoes").select("data_desligamento").eq("funcionario_id", id).limit(1),
  ]);

  // Sem FK direta entre criado_por (em funcionario_asos/funcionario_contratos) e
  // analistas_perfil (mesmo caso já resolvido em rescisao_avisos_plataforma_destinatarios) —
  // resolve o nome com uma segunda consulta em vez de um embed do PostgREST, que não existe
  // pra esse relacionamento. Uma única consulta cobre os dois históricos.
  const userIds = [
    ...new Set([...(asos ?? []).map((a) => a.criado_por), ...(contratos ?? []).map((c) => c.criado_por)].filter(Boolean)),
  ];
  const { data: perfis } = userIds.length
    ? await svc.from("analistas_perfil").select("user_id, nome_completo").in("user_id", userIds)
    : { data: [] };
  const nomePorUserId = new Map((perfis ?? []).map((p) => [p.user_id, p.nome_completo]));

  const fotoUrlPorFuncionario = await resolverFotosFuncionarios([
    { id: funcionario.id, foto_path: funcionario.foto_path, admissao_id: funcionario.admissao_id },
  ]);
  const funcionarioComFoto = { ...funcionario, foto_url: fotoUrlPorFuncionario.get(funcionario.id) ?? null };

  const asosComNome = (asos ?? []).map((a) => ({
    ...a,
    criado_por_nome: a.criado_por ? nomePorUserId.get(a.criado_por) ?? "Usuário removido" : null,
  }));
  const contratosComNome = (contratos ?? []).map((c) => ({
    ...c,
    criado_por_nome: c.criado_por ? nomePorUserId.get(c.criado_por) ?? "Usuário removido" : null,
  }));

  // Dias de teste: funcionário criado por admissão digital -> admissão -> candidatura de origem (mesmo par candidato+vaga).
  // Cadastro manual (sem admissao_id) não tem origem: não mostra nada.
  let diasTeste: DiasTesteDaAdmissao | null = null;
  if (funcionario.admissao_id) {
    const { data: admissaoOrigem } = await svc.from("admissoes").select("id, candidato_id, vaga_id").eq("id", funcionario.admissao_id).maybeSingle();
    if (admissaoOrigem) diasTeste = (await buscarDiasTestePorAdmissao(svc, [admissaoOrigem])).get(admissaoOrigem.id) ?? null;
  }

  // Dados pessoais e filhos manuais (só quem NÃO tem admissão). Tabela ausente (migração pendente) ou erro = vazio: a tela abre normalmente.
  let perfilManual: PerfilFuncionario | null = null;
  let filhosManuais: FilhoFuncionario[] = [];
  if (!funcionario.admissao_id) {
    const [{ data: perfil }, { data: filhos }] = await Promise.all([
      svc.from("funcionario_perfil").select("sexo, data_nascimento, grau_instrucao, filhos_informado_em").eq("funcionario_id", id).maybeSingle(),
      svc.from("funcionario_filhos").select("id, nome, data_nascimento").eq("funcionario_id", id).order("data_nascimento", { ascending: true }),
    ]);
    perfilManual = (perfil as PerfilFuncionario | null) ?? null;
    filhosManuais = (filhos ?? []) as FilhoFuncionario[];
  }

  return (
    <FuncionarioDetalheClient
      funcionario={funcionarioComFoto}
      perfilManual={perfilManual}
      filhosManuais={filhosManuais}
      hojeISO={formatarDataISO(obterDataHojeBrasil())}
      asosIniciais={asosComNome}
      contratosIniciais={contratosComNome}
      clientes={clientes ?? []}
      podeExcluirDocumento={podeExcluirDocumento}
      podeReadmitir={await podeAcessarAdmissoes(user)}
      diasTeste={diasTeste}
      // Funcionário ainda 'ativo' com rescisão = rescisão programada (data futura, ou data chegada e cron pendente).
      desligamentoProgramadoEm={funcionario.status === "ativo" ? rescisaoDoFuncionario?.[0]?.data_desligamento ?? null : null}
    />
  );
}
