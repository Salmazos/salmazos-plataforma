import { redirect } from "next/navigation";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import SidebarMenu from "@/components/SidebarMenu";
import PopupAniversariosHoje from "@/components/PopupAniversariosHoje";
import PopupRescisoesHoje from "@/components/PopupRescisoesHoje";
import PopupAsoPeriodicoHoje from "@/components/PopupAsoPeriodicoHoje";
import PopupCobrancasRSPendentes from "@/components/PopupCobrancasRSPendentes";
import PopupCobrancaEnviada from "@/components/PopupCobrancaEnviada";
import PopupComissoesPendencias from "@/components/comissao/PopupComissoesPendencias";
import PopupCobrancaVencida from "@/components/PopupCobrancaVencida";
import PopupSupervisaoPendente from "@/components/PopupSupervisaoPendente";
import PopupLembretesComercial from "@/components/PopupLembretesComercial";
import PopupPosVendaRSHoje from "@/components/PopupPosVendaRSHoje";
import PopupContaReceberHortolandiaVencida from "@/components/PopupContaReceberHortolandiaVencida";
import PopupServicosEspVencida from "@/components/PopupServicosEspVencida";
import PopupVencimentoContratoMot from "@/components/PopupVencimentoContratoMot";
import PopupSolicitacaoVagaPendente from "@/components/PopupSolicitacaoVagaPendente";
import PopupIndicacaoDiretaPendente from "@/components/PopupIndicacaoDiretaPendente";
import PopupPedidosClientePendentes from "@/components/PopupPedidosClientePendentes";
import PopupDecisoesClienteCandidato from "@/components/PopupDecisoesClienteCandidato";
import PopupFeriasVencimento from "@/components/PopupFeriasVencimento";
import NotificacoesProvider from "@/components/NotificacoesProvider";
import UsuarioLogadoProvider from "@/components/UsuarioLogadoProvider";
import { apelidoDoNomeCompleto } from "@/lib/responsaveis";
import { podeAcessarFuncionarios } from "@/lib/funcionariosAuth";
import { podeAcessarPonto } from "@/lib/pontoAuth";
import { podeAcessarAdmissoes } from "@/lib/admissaoAuth";
import { PAPEIS_FULL_ACCESS, checarAcessoCobrancaRS } from "@/lib/fullAccessAuth";
import { checarAcessoSupervisao } from "@/lib/supervisaoAuth";
import { podeAcessarAniversarios } from "@/lib/aniversariosAuth";
import { podeAcessarFinanceiroRs } from "@/lib/financeiroRsAuth";
import { resolverAcessoComissoes } from "@/lib/comissaoAuth";
import { podeAcessarFaturamentoRs } from "@/lib/faturamentoRsAuth";
import { podeAcessarFaturamentoHortolandia } from "@/lib/faturamentoHortolandiaAuth";
import { podeAcessarRelatorios } from "@/lib/relatoriosAuth";
import { podeAcessarDashboard } from "@/lib/dashboardAuth";
import { podeAcessarClientes, podeAcessarCarteiraClientes, podeAcessarGestaoClientes } from "@/lib/comercialAuth";
import { podeAcessarFunilComercial } from "@/lib/comercial";
import { podeAcessarPropostas } from "@/lib/propostasAcesso";
import { podeAcessarDocumentos } from "@/lib/documentosAuth";

export const dynamic = "force-dynamic";

export default async function PainelLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const role = user.app_metadata?.role ?? "analista";
  const isFullAccess = PAPEIS_FULL_ACCESS.includes(role);
  const isSupervisorOrAbove = ["superuser", "diretoria", "supervisor"].includes(role);
  // 'dp' é um papel dedicado ao Departamento Pessoal — não entra em isSupervisorOrAbove
  // porque isso liberaria Relatórios e Carteira de Clientes, fora do escopo do DP. Tem
  // flags próprias só para os módulos que o DP realmente usa: Funcionários/Rescisões
  // (sempre) e Admissões (mesmo nível de acesso que supervisor — a admissão digital
  // alimenta a criação automática de funcionários). Importadas de funcionariosAuth.ts/
  // admissaoAuth.ts em vez de reescritas aqui — mesma fonte usada pelos gates reais de
  // página/API, pra nunca divergir do que o Sidebar mostra.
  const canAccessFuncionarios = await podeAcessarFuncionarios(user);
  // Espelho de Ponto (Fase 1): aparece aninhado dentro do grupo RH no Sidebar (não como
  // item separado no nível raiz) — é um módulo do RH como Admissões e Funcionários.
  const canAccessPonto = await podeAcessarPonto(user);
  const canAccessAdmissoes = await podeAcessarAdmissoes(user);
  const canAccessCobrancasRS = await checarAcessoCobrancaRS(user);
  // Acesso restrito: sem acesso amplo, mas já gerou pelo menos uma cobrança própria
  // (independente do status — continua enxergando o link mesmo depois de
  // aprovada/paga, pra acessar o histórico do que ele mesmo gerou). Só consulta o banco
  // quando falta o acesso amplo — quem já tem canAccessCobrancasRS não precisa disso.
  let temCobrancasGeradas = false;
  if (!canAccessCobrancasRS) {
    const svc = createServiceClient();
    const { data: minhas } = await svc
      .from("cobrancas_rs")
      .select("id")
      .eq("gerado_por_user_id", user.id)
      .limit(1);
    temCobrancasGeradas = !!minhas && minhas.length > 0;
  }
  const canAccessSupervisao = (await checarAcessoSupervisao(user)).acesso;
  const canAccessAniversarios = await podeAcessarAniversarios(user);
  const canAccessFinanceiroRs = await podeAcessarFinanceiroRs(user);
  const canAccessFaturamentoRs = await podeAcessarFaturamentoRs(user);
  const canAccessFaturamentoHortolandia = await podeAcessarFaturamentoHortolandia(user);
  const canAccessRelatorios = await podeAcessarRelatorios(user);
  const canAccessDashboard = await podeAcessarDashboard(user);
  const canAccessClientes = await podeAcessarClientes(user);
  const canAccessCarteiraClientes = await podeAcessarCarteiraClientes(user);
  const canAccessGestaoClientes = await podeAcessarGestaoClientes(user);
  const canAccessFunilComercial = await podeAcessarFunilComercial(user);
  const canAccessPropostas = await podeAcessarPropostas(user);
  const canAccessDocumentos = await podeAcessarDocumentos(user);

  const { data: perfil } = await supabase
    .from("analistas_perfil")
    .select("id, nome_completo, cargo, avatar_url, nivel_acesso, unidade_id, acesso_todas_unidades")
    .eq("user_id", user.id)
    .single();

  // Comissões: reaproveita o perfil já carregado acima — só 2 consultas em paralelo (beneficiário + exceções de aba), nenhuma a mais
  // para o perfil.
  const acessoComissoes = await resolverAcessoComissoes(user, perfil ? { id: perfil.id, nome_completo: perfil.nome_completo } : null);

  const { data: unidades } = await createServiceClient().from("unidades").select("id, slug");
  const unidadeSlugPorId = Object.fromEntries((unidades ?? []).map((u) => [u.id, u.slug]));
  const usuarioLogado = {
    nomeCompleto: perfil?.nome_completo ?? null,
    apelido: apelidoDoNomeCompleto(perfil?.nome_completo),
    unidadeSlug: perfil?.unidade_id ? unidadeSlugPorId[perfil.unidade_id] ?? null : null,
    todasUnidades: perfil?.acesso_todas_unidades === true,
    unidadeSlugPorId,
  };

  return (
    <UsuarioLogadoProvider valor={usuarioLogado}>
    <NotificacoesProvider>
      <div className="min-h-screen bg-gray-100 flex">
        <SidebarMenu
          userEmail={user.email ?? ""}
          userName={perfil?.nome_completo ?? null}
          userCargo={perfil?.cargo ?? null}
          userAvatar={perfil?.avatar_url ?? null}
          role={role}
          isFullAccess={isFullAccess}
          isSupervisorOrAbove={isSupervisorOrAbove}
          canAccessFuncionarios={canAccessFuncionarios}
          canAccessPonto={canAccessPonto}
          canAccessAdmissoes={canAccessAdmissoes}
          canAccessAniversarios={canAccessAniversarios}
          canAccessCobrancasRS={canAccessCobrancasRS}
          temCobrancasGeradas={temCobrancasGeradas}
          canAccessSupervisao={canAccessSupervisao}
          canAccessFinanceiroRs={canAccessFinanceiroRs}
          canAccessMinhasComissoes={acessoComissoes.minhas}
          canAccessComissoes={acessoComissoes.diretoria}
          canAccessFaturamentoRs={canAccessFaturamentoRs}
          canAccessFaturamentoHortolandia={canAccessFaturamentoHortolandia}
          canAccessRelatorios={canAccessRelatorios}
          canAccessDashboard={canAccessDashboard}
          canAccessClientes={canAccessClientes}
          canAccessCarteiraClientes={canAccessCarteiraClientes}
          canAccessGestaoClientes={canAccessGestaoClientes}
          canAccessFunilComercial={canAccessFunilComercial}
          canAccessPropostas={canAccessPropostas}
          canAccessDocumentos={canAccessDocumentos}
        />
        <main className="flex-1 min-w-0 px-6 py-6">{children}</main>
        <PopupAniversariosHoje />
        <PopupRescisoesHoje />
        <PopupAsoPeriodicoHoje />
        <PopupCobrancasRSPendentes />
        <PopupCobrancaEnviada />
        {(acessoComissoes.minhas || acessoComissoes.diretoria) && <PopupComissoesPendencias />}
        <PopupCobrancaVencida />
        <PopupSupervisaoPendente />
        <PopupLembretesComercial />
        <PopupPosVendaRSHoje />
        <PopupContaReceberHortolandiaVencida />
        <PopupServicosEspVencida />
        <PopupVencimentoContratoMot />
        <PopupSolicitacaoVagaPendente />
        <PopupIndicacaoDiretaPendente />
        <PopupPedidosClientePendentes />
        <PopupDecisoesClienteCandidato />
        <PopupFeriasVencimento />
      </div>
    </NotificacoesProvider>
    </UsuarioLogadoProvider>
  );
}
