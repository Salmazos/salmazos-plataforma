import type { User } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/server";
import { podeAcessarServicosEspecializados } from "@/lib/servicosEspecializadosAuth";

type ServiceClient = ReturnType<typeof createServiceClient>;

// Aviso de entrada vencida da Serviços Especializados só vai para quem PODE ver a empresa (acesso ao Faturamento Unidades +
// acesso a todas as unidades): quem não vê a empresa não recebe aviso com dado dela. Nem o grupo diretoria/superuser inteiro
// nem a lista configurável de Hortolândia servem de base. A regra de acesso é a de sempre (podeAcessarServicosEspecializados,
// que também respeita a exceção individual cadastrada); aqui só se monta o User a partir de analistas_perfil, como
// cobrancaRS.ts faz (papel = analistas_perfil.nivel_acesso), porque o cron não tem sessão.
function usuarioDoPerfil(userId: string, nivelAcesso: string | null): User {
  return { id: userId, app_metadata: { role: nivelAcesso ?? "analista" } } as unknown as User;
}

// Dos user_id informados, os que podem acessar a empresa (analista ativo). Erro de leitura = ninguém (nunca "no escuro").
export async function filtrarComAcessoServicosEsp(userIds: readonly string[], supabase?: ServiceClient): Promise<Set<string>> {
  const svc = supabase ?? createServiceClient();
  const unicos = [...new Set(userIds.filter(Boolean))];
  if (unicos.length === 0) return new Set();

  const { data, error } = await svc.from("analistas_perfil").select("user_id, nivel_acesso").eq("ativo", true).in("user_id", unicos);
  if (error) {
    console.error("[servicosEspAvisos] Erro ao ler analistas_perfil:", error.message);
    return new Set();
  }

  const liberados = new Set<string>();
  for (const a of data ?? []) {
    if (!a.user_id) continue;
    try {
      if (await podeAcessarServicosEspecializados(usuarioDoPerfil(a.user_id, a.nivel_acesso))) liberados.add(a.user_id);
    } catch (err) {
      console.error(`[servicosEspAvisos] Falha ao checar acesso (user_id=${a.user_id}):`, err);
    }
  }
  return liberados;
}

// Todos os analistas ativos que podem acessar a Serviços Especializados (os destinatários "de sempre" do sino).
export async function obterDestinatariosServicosEspAtraso(supabase?: ServiceClient): Promise<string[]> {
  const svc = supabase ?? createServiceClient();
  const { data, error } = await svc.from("analistas_perfil").select("user_id").eq("ativo", true);
  if (error) {
    console.error("[servicosEspAvisos] Erro ao listar analistas:", error.message);
    return [];
  }
  const ids = (data ?? []).map((a) => a.user_id).filter((x): x is string => !!x);
  return [...(await filtrarComAcessoServicosEsp(ids, svc))];
}
