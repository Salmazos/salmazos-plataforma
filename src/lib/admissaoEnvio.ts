import { sendEmail } from "@/lib/sendEmail";
import { getEmailTemplate } from "@/lib/emailTemplates";
import { linkAdmissaoWhatsapp } from "@/lib/waLinks";
import { funcaoParaExibirNaAdmissao } from "@/lib/admissaoFuncao";
import { urlAdmissao } from "@/lib/admissaoCriacao";

export interface CandidatoDoLink {
  id: string;
  nome_completo: string;
  telefone: string | null;
  email: string | null;
  cargo_pretendido: string | null;
}

// Envio do link de admissão já criada (mesmo template e mesmo link de WhatsApp de POST /api/admissoes).
// O WhatsApp é só o link pronto: quem dispara é a pessoa do RH.
export async function enviarLinkAdmissao(o: {
  candidato: CandidatoDoLink;
  token: string;
  funcao: string | null;
  vagaTitulo: string | null;
  vagaId: string | null;
  enviarEmail: boolean;
}): Promise<{ url: string; whatsappUrl: string | null; emailEnviado: boolean }> {
  const { candidato } = o;
  const url = urlAdmissao(o.token);
  const funcaoExibida = funcaoParaExibirNaAdmissao({ funcao: o.funcao, vagaTitulo: o.vagaTitulo, cargoPretendido: candidato.cargo_pretendido });
  const whatsappUrl = candidato.telefone ? linkAdmissaoWhatsapp(candidato.nome_completo, candidato.telefone, funcaoExibida, url) : null;

  let emailEnviado = false;
  if (o.enviarEmail && candidato.email) {
    const { subject, html } = getEmailTemplate("admissao_link", { nome: candidato.nome_completo, cargo: funcaoExibida, admissaoUrl: url });
    try {
      const r = await sendEmail({ to: candidato.email, subject, html, tipo: "admissao_link", candidato_id: candidato.id, vaga_id: o.vagaId ?? undefined });
      emailEnviado = r.success;
    } catch (err) {
      console.error(`[admissaoEnvio] Erro ao enviar e-mail de link de admissão (candidato_id=${candidato.id}):`, err);
    }
  }
  return { url, whatsappUrl, emailEnviado };
}
