import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { checarPapelAdmissoes } from "@/lib/admissaoAuth";
import { checarAcessoAdmissaoRH } from "@/lib/rhUnidadeAuth";
import { registrarAuditoria, resolverNomeUsuario } from "@/lib/audit";
import { enviarLinkAdmissao, type CandidatoDoLink } from "@/lib/admissaoEnvio";

interface Params {
  params: Promise<{ id: string }>;
}

// Envio (ou reenvio) do link por e-mail a partir da tela da admissão — usado quando a readmissão foi criada sem enviar.
export async function POST(_request: NextRequest, { params }: Params) {
  const { id } = await params;
  const authClient = await createClient();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const acessoNegado = await checarPapelAdmissoes(user);
  if (acessoNegado) return acessoNegado;
  const bloqueioUnidade = await checarAcessoAdmissaoRH(user, id);
  if (bloqueioUnidade) return bloqueioUnidade;

  const svc = createServiceClient();
  const { data: admissao, error } = await svc
    .from("admissoes")
    .select("token, token_expira_em, status, funcao, vaga_id, candidato_id")
    .eq("id", id)
    .maybeSingle();
  if (error || !admissao) return NextResponse.json({ error: "Admissão não encontrada." }, { status: 404 });
  if (!["aguardando_candidato", "em_preenchimento"].includes(admissao.status)) {
    return NextResponse.json({ error: "Esta admissão não está mais aguardando o candidato." }, { status: 409 });
  }
  if (new Date(admissao.token_expira_em) < new Date()) {
    return NextResponse.json({ error: "O link expirou. Renove o link antes de enviar." }, { status: 409 });
  }

  const [{ data: candidato }, { data: vaga }] = await Promise.all([
    svc.from("candidatos").select("id, nome_completo, telefone, email, cargo_pretendido").eq("id", admissao.candidato_id).maybeSingle(),
    svc.from("vagas").select("titulo").eq("id", admissao.vaga_id).maybeSingle(),
  ]);
  if (!candidato?.email) return NextResponse.json({ error: "Candidato sem e-mail cadastrado. Envie o link por WhatsApp." }, { status: 400 });

  const envio = await enviarLinkAdmissao({
    candidato: candidato as CandidatoDoLink,
    token: admissao.token,
    funcao: admissao.funcao,
    vagaTitulo: vaga?.titulo ?? null,
    vagaId: admissao.vaga_id,
    enviarEmail: true,
  });
  if (!envio.emailEnviado) return NextResponse.json({ error: "O e-mail não foi enviado. Tente de novo ou envie por WhatsApp." }, { status: 502 });

  registrarAuditoria({
    usuario_id: user.id,
    usuario_nome: await resolverNomeUsuario(user.id, user.email ?? null, svc),
    acao: "admissao_link_enviado",
    entidade: "admissoes",
    entidade_id: id,
    detalhes: { candidato_id: admissao.candidato_id },
  });
  return NextResponse.json({ success: true });
}
