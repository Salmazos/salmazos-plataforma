"use client";

import { createContext, useContext, useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export interface Notificacao {
  id: string;
  tipo: string;
  titulo: string;
  mensagem: string;
  candidato_id: string | null;
  solicitacao_vaga_id: string | null;
  solicitacao_indicacao_id: string | null;
  rescisao_id: string | null;
  funcionario_id: string | null;
  vaga_id: string | null;
  cobranca_rs_id: string | null;
  cliente_meta_supervisao_id: string | null;
  conta_receber_hortolandia_id: string | null;
  servicos_esp_conta_receber_id?: string | null;
  lida: boolean;
  created_at: string;
}

interface NotificacoesContextValue {
  notificacoes: Notificacao[];
  naoLidas: number;
  abrirNotificacao: (n: Notificacao) => void;
  marcarTodasComoLidas: () => void;
}

const NotificacoesContext = createContext<NotificacoesContextValue | null>(null);

export function useNotificacoes() {
  const ctx = useContext(NotificacoesContext);
  if (!ctx) throw new Error("useNotificacoes precisa estar dentro de um NotificacoesProvider");
  return ctx;
}

export default function NotificacoesProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([]);
  const [toasts, setToasts] = useState<Notificacao[]>([]);

  const fetchNotificacoes = useCallback(async () => {
    try {
      const res = await fetch("/api/notificacoes");
      if (!res.ok) return;
      const json = await res.json();
      setNotificacoes(json.data ?? []);
    } catch {
      // silently ignore — notificações não são críticas pro resto da página
    }
  }, []);

  useEffect(() => {
    fetchNotificacoes();
    const id = setInterval(fetchNotificacoes, 30000);
    return () => clearInterval(id);
  }, [fetchNotificacoes]);

  // Realtime é o caminho "instantâneo"; o polling acima continua como rede de
  // segurança (reconexão de rede, aba que ficou em background, etc.) — RLS na
  // tabela já restringe o que chega aqui a notificações do próprio usuário ou
  // de broadcast (user_id nulo), então não precisamos (nem podemos, o filtro
  // do postgres_changes não suporta OR) repetir esse filtro na subscription.
  useEffect(() => {
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelado = false;

    (async () => {
      // createClient() (cliente @supabase/ssr) hidrata a sessão dos cookies de
      // forma assíncrona. Se o canal se inscrever ANTES disso, ele entra no
      // socket do Realtime sem o JWT — e o Realtime não reautoriza um canal já
      // conectado quando a sessão chega depois, então ele fica "surdo" pro
      // resto da vida da página (postgres_changes nunca dispara, silenciosamente,
      // sem nenhum erro visível). Esperar a sessão aqui evita essa corrida.
      await supabase.auth.getSession();
      if (cancelado) return;

      channel = supabase
        .channel("notificacoes-analista-realtime")
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "notificacoes_analista" },
          (payload) => {
            const nova = payload.new as Notificacao;
            setNotificacoes((prev) => (prev.some((n) => n.id === nova.id) ? prev : [nova, ...prev]));
            setToasts((prev) => [...prev, nova]);
          }
        )
        .subscribe((status, err) => {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            console.error("[NotificacoesProvider] Falha na subscription de realtime:", status, err);
          }
        });
    })();

    return () => {
      cancelado = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  const marcarComoLida = useCallback((id: string) => {
    setNotificacoes((prev) => prev.map((n) => (n.id === id ? { ...n, lida: true } : n)));
    fetch(`/api/notificacoes/${id}`, { method: "PATCH" }).catch(() => {});
  }, []);

  const marcarTodasComoLidas = useCallback(() => {
    setNotificacoes((prev) => prev.map((n) => (n.lida ? n : { ...n, lida: true })));
    fetch("/api/notificacoes/limpar-todas", { method: "POST" }).catch(() => {});
  }, []);

  const abrirNotificacao = useCallback((n: Notificacao) => {
    if (!n.lida) marcarComoLida(n.id);
    // vaga_id checado antes de candidato_id de propósito: hoje só o tipo
    // "fee_rs_nao_configurado" preenche os dois campos ao mesmo tempo, e pra esse caso
    // o destino útil é a página da vaga (onde o alerta de taxa ausente também aparece),
    // não o perfil do candidato.
    // Por tipo (não há coluna de id): o aviso diário do Comercial leva ao "Meu dia".
    if (n.tipo === "lembrete_comercial") router.push("/painel/comercial");
    // Aviso consolidado de ASO demissional pendente (cron): abre a lista de Rescisões já filtrada por "ASO pendente".
    else if (n.tipo === "rescisao_aso_pendente") router.push("/painel/rescisoes?aso=pendente");
    // Férias a vencer (cron): abre a aba Férias já filtrada pelo funcionário.
    else if (n.tipo === "ferias_vencimento") router.push(n.funcionario_id ? `/painel/ferias?funcionario=${n.funcionario_id}` : "/painel/ferias");
    // Comissão (Fase 2): avisos de contestação, retroativo, fechamento e pagamento levam a "Minhas comissões".
    // Os "comissao_diretoria_*" (marcação, contestações paradas, fechamento liberado/sem pagamento, possível esquecimento) levam a Comissões.
    else if (n.tipo.startsWith("comissao_diretoria_")) router.push("/painel/comissoes");
    else if (n.tipo.startsWith("comissao_")) router.push("/painel/minhas-comissoes");
    else if (n.vaga_id) router.push(`/painel/vagas/${n.vaga_id}`);
    else if (n.candidato_id) router.push(`/painel/candidato/${n.candidato_id}`);
    else if (n.solicitacao_vaga_id) router.push(`/painel/vagas?solicitacao=${n.solicitacao_vaga_id}`);
    else if (n.solicitacao_indicacao_id) router.push(`/painel/vagas?indicacao=${n.solicitacao_indicacao_id}`);
    else if (n.rescisao_id) router.push(`/painel/rescisoes?rescisao=${n.rescisao_id}`);
    else if (n.funcionario_id) router.push(`/painel/funcionarios/${n.funcionario_id}`);
    else if (n.cobranca_rs_id) router.push(`/painel/cobrancas-rs`);
    else if (n.cliente_meta_supervisao_id) router.push(`/painel/supervisao`);
    else if (n.conta_receber_hortolandia_id)
      router.push(`/painel/faturamento-hortolandia?abrir=${n.conta_receber_hortolandia_id}`);
    else if (n.servicos_esp_conta_receber_id)
      router.push(`/painel/faturamento-hortolandia?empresa=servicos_especializados&abrir=${n.servicos_esp_conta_receber_id}`);
  }, [marcarComoLida, router]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const abrirToast = useCallback((n: Notificacao) => {
    dismissToast(n.id);
    abrirNotificacao(n);
  }, [dismissToast, abrirNotificacao]);

  const naoLidas = notificacoes.filter((n) => !n.lida).length;

  return (
    <NotificacoesContext.Provider value={{ notificacoes, naoLidas, abrirNotificacao, marcarTodasComoLidas }}>
      {children}
      <ToastStack toasts={toasts} onDismiss={dismissToast} onOpen={abrirToast} />
    </NotificacoesContext.Provider>
  );
}

function ToastStack({
  toasts,
  onDismiss,
  onOpen,
}: {
  toasts: Notificacao[];
  onDismiss: (id: string) => void;
  onOpen: (n: Notificacao) => void;
}) {
  if (typeof document === "undefined" || toasts.length === 0) return null;

  return createPortal(
    <div
      style={{
        position: "fixed",
        top: 16,
        right: 16,
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        width: 320,
        maxWidth: "calc(100vw - 32px)",
      }}
    >
      {toasts.map((t) => (
        <ToastCard key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} onOpen={() => onOpen(t)} />
      ))}
    </div>,
    document.body
  );
}

function ToastCard({
  toast,
  onDismiss,
  onOpen,
}: {
  toast: Notificacao;
  onDismiss: () => void;
  onOpen: () => void;
}) {
  useEffect(() => {
    const id = setTimeout(onDismiss, 5500);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id]);

  return (
    <div
      onClick={onOpen}
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        padding: "12px 14px",
        background: "#fff",
        borderRadius: 10,
        borderLeft: "3px solid #FFD700",
        boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
        cursor: "pointer",
        animation: "notificacao-toast-in 0.2s ease",
      }}
    >
      <div
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: "#FFD700",
          marginTop: 5,
          flexShrink: 0,
        }}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 13, fontWeight: 700, color: "#111827", margin: 0, lineHeight: 1.4 }}>
          {toast.titulo}
        </p>
        <p
          style={{
            fontSize: 12,
            color: "#6b7280",
            margin: "3px 0 0",
            lineHeight: 1.4,
            overflow: "hidden",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
          }}
        >
          {toast.mensagem}
        </p>
      </div>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onDismiss();
        }}
        aria-label="Fechar notificação"
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "#9ca3af",
          fontSize: 16,
          lineHeight: 1,
          padding: 2,
          flexShrink: 0,
        }}
      >
        ×
      </button>
      <style>{`
        @keyframes notificacao-toast-in {
          from { opacity: 0; transform: translateY(-6px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  );
}
