"use client";

import { useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import NotificacoesBell from "@/components/NotificacoesBell";
import {
  User,
  Users,
  LayoutDashboard,
  Briefcase,
  Building2,
  Calendar,
  BarChart2,
  TrendingUp,
  FolderOpen,
  Settings,
  LogOut,
  Menu,
  ChevronDown,
  Mail,
  Clock,
  Receipt,
  ShieldCheck,
  MapPin,
  Car,
  FileCheck,
  AlertTriangle,
  Cake,
  Landmark,
  IdCard,
  UserMinus,
  Megaphone,
  Stethoscope,
  DollarSign,
  Banknote,
  Handshake,
  Search,
  Wallet,
  KeyRound,
  FileSpreadsheet,
  FileText,
  PieChart,
  TreePalm,
  ClipboardList,
} from "lucide-react";
import { fundoSoLeitura } from "@/lib/fundoDaJanela";

interface Props {
  userEmail: string;
  userName: string | null;
  userCargo: string | null;
  userAvatar: string | null;
  role: string;
  isFullAccess: boolean;
  isSupervisorOrAbove: boolean;
  canAccessFuncionarios: boolean;
  canAccessPonto: boolean;
  canAccessAdmissoes: boolean;
  canAccessAniversarios: boolean;
  canAccessCobrancasRS: boolean;
  // Acesso restrito: usuário sem canAccessCobrancasRS (acesso amplo) mas que já gerou
  // pelo menos uma cobrança própria (cobrancas_rs.gerado_por_user_id) — ainda precisa do
  // link no menu pra voltar à tela filtrada dele mesmo depois de dispensar o popup de
  // aviso (ver painel/layout.tsx). Rótulo do item muda pra deixar claro que é uma visão
  // limitada, não a tela cheia do módulo.
  temCobrancasGeradas: boolean;
  canAccessSupervisao: boolean;
  canAccessFinanceiroRs: boolean;
  canAccessMinhasComissoes: boolean;
  canAccessComissoes: boolean;
  canAccessFaturamentoRs: boolean;
  canAccessFaturamentoHortolandia: boolean;
  canAccessRelatorios: boolean;
  canAccessDashboard: boolean;
  canAccessClientes: boolean;
  canAccessCarteiraClientes: boolean;
  canAccessGestaoClientes: boolean;
  canAccessFunilComercial: boolean;
  canAccessPropostas: boolean;
  canAccessDocumentos: boolean;
}

const STORAGE_KEY = "sidebar-collapsed";

function getInitials(name: string) {
  return name
    .split(" ")
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

interface MenuLeafDef {
  label: string;
  href: string;
  icon: React.ElementType;
  requireFullAccess?: boolean;
  requireSuperuser?: boolean;
  requireSupervisor?: boolean;
  requireFuncionarios?: boolean;
  requirePonto?: boolean;
  requireAdmissoes?: boolean;
  requireCobrancasRS?: boolean;
  requireSupervisao?: boolean;
  requireAniversarios?: boolean;
  requireFinanceiroRs?: boolean;
  requireMinhasComissoes?: boolean;
  requireComissoes?: boolean;
  requireFaturamentoRs?: boolean;
  requireFaturamentoHortolandia?: boolean;
  requireRelatorios?: boolean;
  requireDashboard?: boolean;
  requireClientes?: boolean;
  requireCarteiraClientes?: boolean;
  requireGestaoClientes?: boolean;
  requireFunilComercial?: boolean;
  requirePropostas?: boolean;
  requireDocumentos?: boolean;
}

interface MenuItemDef extends MenuLeafDef {
  separator?: boolean;
  submenu?: (MenuLeafDef & { submenu?: MenuLeafDef[] })[];
}

const menuItems: MenuItemDef[] = [
  { label: "Meu Perfil", href: "/painel/meu-perfil", icon: User },
  {
    label: "Recrutamento",
    href: "/painel/grupo-recrutamento",
    icon: Search,
    separator: true,
    submenu: [
      { label: "Banco de Candidatos", href: "/painel/banco-candidatos", icon: Users },
      { label: "Painel", href: "/painel", icon: LayoutDashboard },
      { label: "Vagas", href: "/painel/vagas", icon: Briefcase },
      { label: "Agenda", href: "/painel/agenda", icon: Calendar },
    ],
  },
  {
    label: "Comercial",
    href: "/painel/grupo-comercial",
    icon: Handshake,
    separator: true,
    submenu: [
      { label: "Clientes", href: "/painel/clientes", icon: Building2, requireClientes: true },
      { label: "Carteira de Clientes", href: "/painel/empresas-visitadas", icon: MapPin, requireCarteiraClientes: true },
      { label: "Gestão de Clientes", href: "/painel/gestao-clientes", icon: AlertTriangle, requireGestaoClientes: true },
      { label: "Funil Comercial", href: "/painel/comercial", icon: TrendingUp, requireFunilComercial: true },
      { label: "Propostas", href: "/painel/comercial/propostas", icon: FileText, requirePropostas: true },
    ],
  },
  {
    label: "RH",
    href: "/painel/grupo-rh",
    icon: Users,
    separator: true,
    submenu: [
      { label: "Admissões", href: "/painel/admissoes", icon: FileCheck, requireAdmissoes: true },
      { label: "Funcionários", href: "/painel/funcionarios", icon: IdCard, requireFuncionarios: true },
      { label: "Gestão de Pessoas", href: "/painel/gestao-pessoas", icon: PieChart, requireFuncionarios: true },
      { label: "Espelho de Ponto", href: "/painel/ponto", icon: FileSpreadsheet, requirePonto: true },
      { label: "Vencimento de Contrato", href: "/painel/vencimento-contrato", icon: Clock, requireFuncionarios: true },
      { label: "Férias", href: "/painel/ferias", icon: TreePalm, requireFuncionarios: true },
      { label: "Rescisões", href: "/painel/rescisoes", icon: UserMinus, requireFuncionarios: true },
      { label: "Aniversários", href: "/painel/aniversarios", icon: Cake, requireAniversarios: true },
    ],
  },
  {
    label: "Financeiro",
    href: "/painel/grupo-financeiro",
    icon: Wallet,
    separator: true,
    submenu: [
      { label: "Financeiro R&S", href: "/painel/financeiro-rs", icon: DollarSign, requireFinanceiroRs: true },
      { label: "Faturamento R&S", href: "/painel/faturamento-rs", icon: Landmark, requireFaturamentoRs: true },
      {
        label: "Faturamento Unidades",
        href: "/painel/faturamento-hortolandia",
        icon: FileSpreadsheet,
        requireFaturamentoHortolandia: true,
      },
      { label: "Cobranças R&S", href: "/painel/cobrancas-rs", icon: Banknote, requireCobrancasRS: true },
      { label: "Minhas Comissões", href: "/painel/minhas-comissoes", icon: Wallet, requireMinhasComissoes: true },
      { label: "Comissões", href: "/painel/comissoes", icon: Handshake, requireComissoes: true },
    ],
  },
  {
    label: "Configurações",
    href: "/painel/configuracoes",
    icon: Settings,
    // Restrito a superuser (não mais PAPEIS_FULL_ACCESS/diretoria) — decisão explícita: só
    // esconde o grupo no menu. Cada item do submenu carrega o mesmo requireSuperuser, não só
    // o grupo, porque um item isolado que algum dia saia daqui pra ser linkado em outro lugar
    // não pode herdar visibilidade por acidente. Isso NÃO substitui checar a rota de API por
    // trás de cada tela — algumas ainda aceitam diretoria (ver checarPapelFullAccess nelas).
    requireSuperuser: true,
    separator: true,
    submenu: [
      { label: "Config. SLA", href: "/painel/sla-config", icon: Clock, requireSuperuser: true },
      { label: "Log de E-mails", href: "/painel/email-logs", icon: Mail, requireSuperuser: true },
      {
        label: "Avisos",
        href: "/painel/avisos",
        icon: Megaphone,
        requireSuperuser: true,
        submenu: [
          { label: "Avisos", href: "/painel/avisos-config", icon: Megaphone, requireSuperuser: true },
          { label: "E-mail da contabilidade (Admissões)", href: "/painel/admissao-contabilidade-config", icon: Mail, requireSuperuser: true },
        ],
      },
      { label: "Acesso à Cobrança R&S", href: "/painel/cobranca-rs-acesso-config", icon: Banknote, requireSuperuser: true },
      { label: "Notificações de Cobrança R&S", href: "/painel/configuracoes/cobranca-rs-notificacao-enviada", icon: Megaphone, requireSuperuser: true },
      { label: "Configuração de Supervisão", href: "/painel/supervisao-config", icon: ShieldCheck, requireSuperuser: true },
      { label: "Usuários", href: "/painel/usuarios", icon: Users, requireSuperuser: true },
      { label: "Audit Logs", href: "/painel/audit-logs", icon: ShieldCheck, requireSuperuser: true },
      { label: "Carta de Abertura de Conta", href: "/painel/carta-conta-salario-config", icon: Landmark, requireSuperuser: true },
      { label: "Acesso Customizado", href: "/painel/configuracoes/acesso-customizado", icon: KeyRound, requireSuperuser: true },
    ],
  },
  { label: "Relatórios", href: "/painel/relatorios", icon: BarChart2, requireRelatorios: true },
  { label: "Dashboard", href: "/painel/dashboard", icon: TrendingUp, requireDashboard: true },
  { label: "Reembolsos", href: "/painel/reembolsos", icon: Receipt, requireFullAccess: true },
  { label: "Roteiro da Entrevista", href: "/painel/entrevista-roteiro-config", icon: ClipboardList, requireFullAccess: true },
  { label: "Quilometragem", href: "/painel/quilometragem", icon: Car },
  { label: "Supervisão de Postos", href: "/painel/supervisao", icon: ShieldCheck, requireSupervisao: true },
  { label: "Documentos", href: "/painel/documentos", icon: FolderOpen, requireDocumentos: true },
];

export default function SidebarMenu({
  userName,
  userCargo,
  userAvatar,
  role,
  isFullAccess,
  isSupervisorOrAbove,
  canAccessFuncionarios,
  canAccessPonto,
  canAccessAdmissoes,
  canAccessAniversarios,
  canAccessCobrancasRS,
  temCobrancasGeradas,
  canAccessSupervisao,
  canAccessFinanceiroRs,
  canAccessMinhasComissoes,
  canAccessComissoes,
  canAccessFaturamentoRs,
  canAccessFaturamentoHortolandia,
  canAccessRelatorios,
  canAccessDashboard,
  canAccessClientes,
  canAccessCarteiraClientes,
  canAccessGestaoClientes,
  canAccessFunilComercial,
  canAccessPropostas,
  canAccessDocumentos,
  userEmail,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  // Comportamento de sanfona: só um grupo aberto por vez (href do grupo, ou null se nenhum).
  // Não persiste em localStorage de propósito: reseta fechado a cada reload.
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  // Subgrupos podem estar abertos sem limite (rastreamento por href do subgrupo).
  const [openSubgroups, setOpenSubgroups] = useState<Set<string>>(new Set());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) setCollapsed(saved === "true");
    const mobileMatch = window.matchMedia("(max-width: 768px)");
    if (mobileMatch.matches) setCollapsed(true);
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted) localStorage.setItem(STORAGE_KEY, String(collapsed));
  }, [collapsed, mounted]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    // Auto-expandir grupos e subgrupos quando a rota atual está dentro deles
    let newOpenGroup: string | null = null;
    const newOpenSubgroups = new Set<string>();

    menuItems.forEach((item) => {
      if (item.submenu) {
        const hasActiveSubmenuItem = item.submenu.some((sub) => {
          if (sub.submenu) {
            const hasActiveSubsubmenuItem = sub.submenu.some((ss) => hrefMatches(ss.href));
            if (hasActiveSubsubmenuItem) {
              newOpenSubgroups.add(sub.href);
              return true;
            }
            return false;
          }
          return hrefMatches(sub.href);
        });

        if (hasActiveSubmenuItem) {
          newOpenGroup = item.href;
        }
      }
    });

    setOpenGroup(newOpenGroup);
    setOpenSubgroups(newOpenSubgroups);
  }, [pathname]);

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
  };

  const toggleCollapse = () => setCollapsed((c) => !c);

  const displayName = userName ?? userEmail;

  // "/painel" precisa de comparação exata (não prefixo) tanto no nível raiz quanto dentro de
  // qualquer submenu — senão, como toda rota do painel começa com "/painel", o item/grupo que
  // contém o link "Painel" ficaria destacado em qualquer página do sistema.
  function hrefMatches(href: string) {
    if (href === "/painel") return pathname === "/painel";
    // "/painel/comercial/propostas" também começa com "/painel/comercial": o Funil não pode ficar destacado junto com Propostas.
    if (href === "/painel/comercial") return pathname.startsWith(href) && !pathname.startsWith("/painel/comercial/propostas");
    return pathname.startsWith(href);
  }

  function isActive(href: string, submenu?: MenuItemDef["submenu"]) {
    if (submenu) {
      return submenu.some((s) => {
        if (s.submenu) {
          return s.submenu.some((ss) => hrefMatches(ss.href));
        }
        return hrefMatches(s.href);
      });
    }
    return hrefMatches(href);
  }

  function isSubgroupActive(subgroupItem: MenuLeafDef & { submenu?: MenuLeafDef[] }) {
    if (!subgroupItem.submenu) return false;
    return subgroupItem.submenu.some((s) => hrefMatches(s.href));
  }

  const isSuperuser = role === "superuser";

  function passaRequisitos(def: MenuLeafDef): boolean {
    if (def.requireFullAccess && !isFullAccess) return false;
    if (def.requireSuperuser && !isSuperuser) return false;
    if (def.requireSupervisor && !isSupervisorOrAbove) return false;
    if (def.requireFuncionarios && !canAccessFuncionarios) return false;
    if (def.requirePonto && !canAccessPonto) return false;
    if (def.requireAdmissoes && !canAccessAdmissoes) return false;
    if (def.requireAniversarios && !canAccessAniversarios) return false;
    if (def.requireCobrancasRS && !canAccessCobrancasRS && !temCobrancasGeradas) return false;
    if (def.requireSupervisao && !canAccessSupervisao) return false;
    if (def.requireFinanceiroRs && !canAccessFinanceiroRs) return false;
    if (def.requireMinhasComissoes && !canAccessMinhasComissoes) return false;
    if (def.requireComissoes && !canAccessComissoes) return false;
    if (def.requireFaturamentoRs && !canAccessFaturamentoRs) return false;
    if (def.requireFaturamentoHortolandia && !canAccessFaturamentoHortolandia) return false;
    if (def.requireRelatorios && !canAccessRelatorios) return false;
    if (def.requireDashboard && !canAccessDashboard) return false;
    if (def.requireClientes && !canAccessClientes) return false;
    if (def.requireCarteiraClientes && !canAccessCarteiraClientes) return false;
    if (def.requireGestaoClientes && !canAccessGestaoClientes) return false;
    if (def.requireFunilComercial && !canAccessFunilComercial) return false;
    if (def.requirePropostas && !canAccessPropostas) return false;
    if (def.requireDocumentos && !canAccessDocumentos) return false;
    return true;
  }

  // "Cobranças R&S" muda de rótulo quando o acesso vem só de temCobrancasGeradas (sem
  // canAccessCobrancasRS) — deixa visualmente claro que é a visão filtrada (só o que o
  // próprio usuário gerou), não a tela cheia do módulo.
  function rotulo(def: MenuLeafDef): string {
    if (def.requireCobrancasRS && !canAccessCobrancasRS && temCobrancasGeradas) {
      return "Minhas Cobranças R&S";
    }
    return def.label;
  }

  // Grupos (item.submenu) filtram cada item do submenu individualmente pela própria
  // condição — se nenhum item do grupo sobrar visível, o grupo inteiro é removido a seguir.
  const filteredItems = menuItems
    .filter((item) => passaRequisitos(item))
    .map((item) => (item.submenu ? { ...item, submenu: item.submenu.filter((sub) => passaRequisitos(sub)) } : item))
    .filter((item) => !item.submenu || item.submenu.length > 0)
    .map((item) => ({
      ...item,
      label: rotulo(item),
      submenu: item.submenu?.map((sub) => ({ ...sub, label: rotulo(sub) })),
    }));

  const sidebarWidth = collapsed ? 64 : 240;

  const sidebarContent = (
    <div
      className="flex flex-col h-full"
      style={{
        width: collapsed && !mobileOpen ? 64 : 240,
        background: "#000",
        transition: "width 0.2s ease",
      }}
    >
      {/* Toggle button */}
      <div
        className="flex items-center px-4 h-[62px] shrink-0"
        style={{ justifyContent: collapsed && !mobileOpen ? "center" : "space-between" }}
      >
        {(!collapsed || mobileOpen) && (
          <Link href="/painel" className="flex items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/Salmazos_logo_Amarelo.png"
              alt="Salmazos"
              style={{ height: 50, width: "auto", objectFit: "contain" }}
            />
          </Link>
        )}
        <div className="flex items-center" style={{ gap: 4 }}>
          <NotificacoesBell />
          <button
            onClick={() => {
              if (mobileOpen) {
                setMobileOpen(false);
              } else {
                toggleCollapse();
              }
            }}
            className="flex items-center justify-center rounded-lg transition-colors hover:bg-[#1a1a1a]"
            style={{ width: 36, height: 36, color: "#fff", background: "transparent", border: "none", cursor: "pointer" }}
            title={collapsed ? "Expandir menu" : "Recolher menu"}
          >
            <Menu size={20} />
          </button>
        </div>
      </div>

      {/* Profile section */}
      <div
        className="flex items-center px-4 py-3 shrink-0"
        style={{
          borderBottom: "1px solid rgba(255,255,255,0.08)",
          gap: collapsed && !mobileOpen ? 0 : 10,
          justifyContent: collapsed && !mobileOpen ? "center" : "flex-start",
        }}
      >
        {userAvatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={userAvatar}
            alt={displayName}
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              objectFit: "cover",
              border: "2px solid #FFD700",
              flexShrink: 0,
            }}
          />
        ) : (
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "#FFD700",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 14,
              fontWeight: 700,
              color: "#000",
              flexShrink: 0,
            }}
          >
            {getInitials(displayName)}
          </div>
        )}
        {(!collapsed || mobileOpen) && (
          <div style={{ overflow: "hidden", minWidth: 0 }}>
            <div
              style={{
                color: "#fff",
                fontSize: 13,
                fontWeight: 600,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {displayName}
            </div>
            {userCargo && (
              <div
                style={{
                  color: "rgba(255,255,255,0.45)",
                  fontSize: 11,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {userCargo}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Menu items */}
      <nav className="flex-1 overflow-y-auto py-2 px-2" style={{ scrollbarWidth: "thin" }}>
        {filteredItems.map((item, i) => {
          const Icon = item.icon;
          const active = isActive(item.href, item.submenu);
          const showSeparator = item.separator;
          const isCollapsedView = collapsed && !mobileOpen;

          if (showSeparator) {
            return (
              <div key={item.href}>
                <div style={{ height: 1, background: "rgba(255,255,255,0.08)", margin: "8px 0" }} />
                {item.submenu ? (
                  <div>
                    <button
                      onClick={() => {
                        if (isCollapsedView) {
                          router.push(item.submenu![0].href);
                        } else {
                          setOpenGroup((prev) => (prev === item.href ? null : item.href));
                        }
                      }}
                      className="group relative flex items-center w-full rounded-lg transition-colors"
                      style={{
                        padding: isCollapsedView ? "8px 0" : "8px 10px",
                        justifyContent: isCollapsedView ? "center" : "flex-start",
                        gap: isCollapsedView ? 0 : 10,
                        background: active ? "#FFD700" : "transparent",
                        color: active ? "#000" : "#fff",
                        border: "none",
                        cursor: "pointer",
                        fontSize: 13,
                        fontWeight: 500,
                      }}
                    >
                      <Icon size={18} style={{ flexShrink: 0 }} />
                      {!isCollapsedView && (
                        <>
                          <span className="flex-1 text-left">{item.label}</span>
                          <ChevronDown
                            size={14}
                            style={{
                              transition: "transform 0.2s",
                              transform: openGroup === item.href ? "rotate(180deg)" : "rotate(0)",
                            }}
                          />
                        </>
                      )}
                      {isCollapsedView && (
                        <span className="pointer-events-none absolute left-full ml-2 rounded-md bg-gray-900 px-2 py-1 text-xs text-white opacity-0 group-hover:opacity-100 whitespace-nowrap z-50 transition-opacity">
                          {item.label}
                        </span>
                      )}
                    </button>
                    {openGroup === item.href && !isCollapsedView && (
                      <div className="ml-4 mt-1 flex flex-col gap-0.5">
                        {item.submenu!.map((sub) => {
                          const SubIcon = sub.icon;
                          const subActive = sub.submenu ? isSubgroupActive(sub) : hrefMatches(sub.href);
                          const isSubgroup = !!sub.submenu;
                          const subgroupOpen = isSubgroup && openSubgroups.has(sub.href);

                          if (isSubgroup) {
                            // Renderizar subgrupo recolhível
                            return (
                              <div key={sub.href}>
                                <button
                                  onClick={() => {
                                    setOpenSubgroups((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(sub.href)) {
                                        next.delete(sub.href);
                                      } else {
                                        next.add(sub.href);
                                      }
                                      return next;
                                    });
                                  }}
                                  className="group relative flex items-center w-full rounded-lg transition-colors"
                                  style={{
                                    padding: "6px 10px",
                                    fontSize: 12,
                                    fontWeight: subActive ? 600 : 500,
                                    background: "transparent",
                                    color: subActive ? "#fff" : "rgba(255,255,255,0.7)",
                                    border: subActive ? "1.5px solid #FFD700" : "1.5px solid transparent",
                                    cursor: "pointer",
                                    justifyContent: "space-between",
                                    gap: 6,
                                  }}
                                  onMouseEnter={(e) => {
                                    if (!subActive) e.currentTarget.style.background = "#1a1a1a";
                                  }}
                                  onMouseLeave={(e) => {
                                    if (!subActive) e.currentTarget.style.background = "transparent";
                                  }}
                                >
                                  <div className="flex items-center gap-2">
                                    <SubIcon size={14} />
                                    {sub.label}
                                  </div>
                                  <ChevronDown
                                    size={12}
                                    style={{
                                      transition: "transform 0.2s",
                                      transform: subgroupOpen ? "rotate(180deg)" : "rotate(0)",
                                      flexShrink: 0,
                                    }}
                                  />
                                </button>
                                {subgroupOpen && (
                                  <div className="ml-3 mt-0.5 flex flex-col gap-0.5 border-l border-gray-600 pl-2">
                                    {sub.submenu!.map((item) => {
                                      const ItemIcon = item.icon;
                                      const itemActive = hrefMatches(item.href);
                                      return (
                                        <Link
                                          key={item.href}
                                          href={item.href}
                                          className="flex items-center gap-2 rounded-lg transition-colors"
                                          style={{
                                            padding: "4px 8px",
                                            fontSize: 11,
                                            fontWeight: itemActive ? 600 : 500,
                                            background: "transparent",
                                            color: itemActive ? "#fff" : "rgba(255,255,255,0.6)",
                                            border: itemActive ? "1.5px solid #FFD700" : "1.5px solid transparent",
                                            textDecoration: "none",
                                          }}
                                          onMouseEnter={(e) => {
                                            if (!itemActive) e.currentTarget.style.background = "#1a1a1a";
                                          }}
                                          onMouseLeave={(e) => {
                                            if (!itemActive) e.currentTarget.style.background = "transparent";
                                          }}
                                        >
                                          <ItemIcon size={12} />
                                          {item.label}
                                        </Link>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          // Renderizar item normal do submenu
                          return (
                            <Link
                              key={sub.href}
                              href={sub.href}
                              className="flex items-center gap-2 rounded-lg transition-colors"
                              style={{
                                padding: "6px 10px",
                                fontSize: 12,
                                fontWeight: subActive ? 600 : 500,
                                background: "transparent",
                                color: subActive ? "#fff" : "rgba(255,255,255,0.7)",
                                border: subActive ? "1.5px solid #FFD700" : "1.5px solid transparent",
                                textDecoration: "none",
                              }}
                              onMouseEnter={(e) => {
                                if (!subActive) e.currentTarget.style.background = "#1a1a1a";
                              }}
                              onMouseLeave={(e) => {
                                if (!subActive) e.currentTarget.style.background = "transparent";
                              }}
                            >
                              <SubIcon size={14} />
                              {sub.label}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <SidebarLink item={item} active={active} isCollapsedView={isCollapsedView} />
                )}
              </div>
            );
          }

          return (
            <SidebarLink key={item.href} item={item} active={active} isCollapsedView={isCollapsedView} />
          );
        })}
      </nav>

      {/* Logout */}
      <div className="shrink-0 px-2 pb-3">
        <div style={{ height: 1, background: "rgba(255,255,255,0.08)", margin: "0 0 8px" }} />
        <button
          onClick={handleLogout}
          className="group relative flex items-center w-full rounded-lg transition-colors hover:bg-[#1a1a1a]"
          style={{
            padding: collapsed && !mobileOpen ? "8px 0" : "8px 10px",
            justifyContent: collapsed && !mobileOpen ? "center" : "flex-start",
            gap: collapsed && !mobileOpen ? 0 : 10,
            background: "transparent",
            color: "#fff",
            border: "none",
            cursor: "pointer",
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          <LogOut size={18} style={{ flexShrink: 0 }} />
          {(!collapsed || mobileOpen) && <span>Sair</span>}
          {collapsed && !mobileOpen && (
            <span className="pointer-events-none absolute left-full ml-2 rounded-md bg-gray-900 px-2 py-1 text-xs text-white opacity-0 group-hover:opacity-100 whitespace-nowrap z-50 transition-opacity">
              Sair
            </span>
          )}
        </button>
      </div>
    </div>
  );

  if (!mounted) {
    return (
      <div
        style={{
          width: 240,
          background: "#000",
          height: "100vh",
          position: "fixed",
          top: 0,
          left: 0,
          zIndex: 40,
        }}
      />
    );
  }

  return (
    <>
      {/* Mobile toggle button */}
      <button
        onClick={() => setMobileOpen(true)}
        className="md:hidden fixed top-3 left-3 z-50 flex items-center justify-center rounded-lg bg-black"
        style={{ width: 40, height: 40, border: "none", cursor: "pointer", color: "#fff" }}
      >
        <Menu size={22} />
      </button>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/60"
          {...fundoSoLeitura(() => setMobileOpen(false))}
        />
      )}

      {/* Sidebar - desktop */}
      <aside
        className="hidden md:flex fixed top-0 left-0 h-screen z-40 flex-col"
        style={{
          width: sidebarWidth,
          transition: "width 0.2s ease",
        }}
      >
        {sidebarContent}
      </aside>

      {/* Sidebar - mobile */}
      <aside
        className="md:hidden fixed top-0 left-0 h-screen z-50 flex flex-col"
        style={{
          width: 240,
          transform: mobileOpen ? "translateX(0)" : "translateX(-100%)",
          transition: "transform 0.2s ease",
        }}
      >
        {sidebarContent}
      </aside>

      {/* Spacer for desktop layout */}
      <div
        className="hidden md:block shrink-0"
        style={{
          width: sidebarWidth,
          transition: "width 0.2s ease",
        }}
      />
    </>
  );
}

function SidebarLink({
  item,
  active,
  isCollapsedView,
}: {
  item: MenuItemDef;
  active: boolean;
  isCollapsedView: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className="group relative flex items-center rounded-lg transition-colors"
      style={{
        padding: isCollapsedView ? "8px 0" : "8px 10px",
        justifyContent: isCollapsedView ? "center" : "flex-start",
        gap: isCollapsedView ? 0 : 10,
        background: active ? "#FFD700" : "transparent",
        color: active ? "#000" : "#fff",
        textDecoration: "none",
        fontSize: 13,
        fontWeight: 500,
        marginBottom: 2,
      }}
      onMouseEnter={(e) => {
        if (!active) e.currentTarget.style.background = "#1a1a1a";
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.background = "transparent";
      }}
    >
      <Icon size={18} style={{ flexShrink: 0 }} />
      {!isCollapsedView && <span>{item.label}</span>}
      {isCollapsedView && (
        <span className="pointer-events-none absolute left-full ml-2 rounded-md bg-gray-900 px-2 py-1 text-xs text-white opacity-0 group-hover:opacity-100 whitespace-nowrap z-50 transition-opacity">
          {item.label}
        </span>
      )}
    </Link>
  );
}
