import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PAPEIS_FULL_ACCESS } from "@/lib/fullAccessAuth";
import EntrevistaRoteiroConfigClient from "@/components/EntrevistaRoteiroConfigClient";

export const dynamic = "force-dynamic";

export default async function EntrevistaRoteiroConfigPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Mesmo gate da API (checarPapelFullAccess): diretoria e superuser.
  const role = user.app_metadata?.role ?? "analista";
  if (!PAPEIS_FULL_ACCESS.includes(role)) redirect("/painel");

  return (
    <div>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "#111827", margin: 0 }}>Roteiro da Entrevista</h1>
        <p style={{ fontSize: 13, color: "#9CA3AF", marginTop: 4 }}>
          Perguntas que o analista vê ao iniciar a entrevista estruturada. Inclua, reordene, desative ou marque como interna.
        </p>
      </div>
      <EntrevistaRoteiroConfigClient />
    </div>
  );
}
