"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import CampoMoeda from "@/components/ui/CampoMoeda";
import SeletorHorarioIniciarAdmissao from "@/components/admissao/SeletorHorarioIniciarAdmissao";
import { useJanelaComFormulario } from "@/components/useJanelaComFormulario";
import { fundoDeFormulario } from "@/lib/fundoDaJanela";
import { ENTIDADES_CONTRATANTES, TURNOS_FUNCIONARIO } from "@/lib/constants";

export interface ClienteReadmissao {
  id: string;
  nome: string;
  entidade_contratante?: string | null;
}

interface Props {
  funcionario: { id: string; nome_completo: string };
  clientes: ClienteReadmissao[];
  onClose: () => void;
}

interface Resultado {
  admissaoId: string;
  url: string;
  whatsappUrl: string | null;
  emailEnviado: boolean;
  documentosCopiados: number;
}

const ROTULO = "block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1";

// Montado só enquanto aberto (o pai desmonta ao fechar), então não precisa zerar campo nenhum.
export default function ModalReadmitir({ funcionario, clientes, onClose }: Props) {
  const router = useRouter();
  const [clienteId, setClienteId] = useState("");
  const [tipoServico, setTipoServico] = useState<"" | "mao_obra_temporaria" | "terceirizacao">("");
  const [funcao, setFuncao] = useState("");
  const [salario, setSalario] = useState("");
  const [tipoSalario, setTipoSalario] = useState<"mensal" | "hora">("mensal");
  const [horario, setHorario] = useState("");
  const [turno, setTurno] = useState("");
  const [dataAdmissao, setDataAdmissao] = useState("");
  const [entidade, setEntidade] = useState("");
  const [enviarLink, setEnviarLink] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [copiado, setCopiado] = useState(false);
  // Depois de criada, fechar precisa recarregar a tela (o cadastro mudou de situação).
  const fechar = () => { onClose(); if (resultado) router.refresh(); };
  const j = useJanelaComFormulario({ aberta: true, onClose: fechar, ocupado: enviando });

  const salarioNumero = Number(salario) || 0;
  const valido = Boolean(clienteId && tipoServico && funcao.trim().length >= 2 && salarioNumero > 0 && horario.trim() && turno && dataAdmissao && entidade);

  const escolherCliente = (id: string) => {
    setClienteId(id);
    setEntidade(clientes.find((c) => c.id === id)?.entidade_contratante ?? "");
  };

  const confirmar = async () => {
    if (!valido) return;
    setEnviando(true);
    setErro("");
    try {
      const res = await fetch(`/api/funcionarios/${funcionario.id}/readmitir`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cliente_id: clienteId,
          tipo_servico: tipoServico,
          funcao: funcao.trim(),
          salario: salarioNumero,
          tipo_salario: tipoSalario,
          horario_trabalho: horario.trim(),
          turno,
          data_admissao: dataAdmissao,
          entidade_contratante: entidade,
          enviar_link: enviarLink,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setErro(json.error || "Erro ao readmitir."); return; }
      j.limpar();
      setResultado(json.data);
    } catch {
      setErro("Erro de conexão. Antes de tentar de novo, confira em Admissões se a readmissão foi criada.");
    } finally {
      setEnviando(false);
    }
  };

  const copiar = () => {
    if (!resultado) return;
    navigator.clipboard.writeText(resultado.url).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 2000); });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.6)" }}
      {...fundoDeFormulario()}
      {...j.propsDoContainer}
    >
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg p-6 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-lg font-bold text-gray-900">Readmitir</h2>
          <button onClick={j.fechar} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
        </div>
        <p className="text-sm text-gray-500 mb-4">{funcionario.nome_completo}</p>

        {resultado ? (
          <div>
            <div className="rounded-lg p-4 mb-4 text-sm" style={{ background: "#F0FDF4", border: "1px solid #BBF7D0", color: "#166534" }}>
              ✅ Nova admissão criada ({resultado.documentosCopiados} arquivo(s) reaproveitado(s)). O cadastro antigo não foi alterado.
            </div>
            <p className="text-sm mb-3" style={{ color: resultado.emailEnviado ? "#166534" : "#92400E" }}>
              {resultado.emailEnviado
                ? "O link foi enviado por e-mail."
                : enviarLink
                  ? "⚠️ O e-mail NÃO foi enviado (sem e-mail cadastrado ou falha no envio). Envie o link pelo WhatsApp ou copie."
                  : "O link ainda não foi enviado. Você pode enviar depois pela tela da admissão."}
            </p>
            <label className={ROTULO}>Link de admissão</label>
            <div className="flex gap-2 mb-4">
              <input readOnly value={resultado.url} className="input-field flex-1 text-xs" />
              <button onClick={copiar} className="btn-outline whitespace-nowrap">{copiado ? "Copiado!" : "Copiar"}</button>
            </div>
            {enviarLink && resultado.whatsappUrl && (
              <a
                href={resultado.whatsappUrl} target="_blank" rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg font-semibold text-white mb-4"
                style={{ background: "#25D366", textDecoration: "none" }}
              >
                📱 Enviar via WhatsApp
              </a>
            )}
            <div className="flex gap-3">
              <button onClick={fechar} className="btn-outline flex-1">Fechar</button>
              <a href={`/painel/admissoes/${resultado.admissaoId}`} className="btn-primary flex-1 text-center">Abrir admissão</a>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-3">
              <label className={ROTULO}>Cliente novo *</label>
              <select value={clienteId} onChange={(e) => escolherCliente(e.target.value)} className="input-field">
                <option value="">Selecione</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </div>
            <div className="mb-3">
              <label className={ROTULO}>Tipo de serviço *</label>
              <select value={tipoServico} onChange={(e) => setTipoServico(e.target.value as typeof tipoServico)} className="input-field">
                <option value="">Selecione</option>
                <option value="mao_obra_temporaria">Mão de Obra Temporária (MOT)</option>
                <option value="terceirizacao">Terceirização</option>
              </select>
            </div>
            <div className="mb-3">
              <label className={ROTULO}>Função *</label>
              <input type="text" value={funcao} onChange={(e) => setFuncao(e.target.value)} placeholder="Ex: Auxiliar de Produção" className="input-field" />
            </div>
            <div className="mb-3">
              <label className={ROTULO}>Salário *</label>
              <div className="flex gap-2">
                <CampoMoeda value={salario} onChange={(v) => setSalario(v > 0 ? String(v) : "")} placeholder="Ex: 2.500,00" className="input-field" />
                <select value={tipoSalario} onChange={(e) => setTipoSalario(e.target.value as "mensal" | "hora")} className="input-field" style={{ width: 110 }}>
                  <option value="mensal">Mensal</option>
                  <option value="hora">Hora</option>
                </select>
              </div>
            </div>
            <div className="mb-3">
              <label className={ROTULO}>Horário de trabalho *</label>
              <SeletorHorarioIniciarAdmissao value={horario} onChange={setHorario} />
            </div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <label className={ROTULO}>Turno *</label>
                <select value={turno} onChange={(e) => setTurno(e.target.value)} className="input-field">
                  <option value="">Selecione</option>
                  {TURNOS_FUNCIONARIO.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className={ROTULO}>Data de admissão *</label>
                <input type="date" value={dataAdmissao} onChange={(e) => setDataAdmissao(e.target.value)} className="input-field" />
              </div>
            </div>
            <div className="mb-4">
              <label className={ROTULO}>Entidade Contratante (CNPJ) *</label>
              <select value={entidade} onChange={(e) => setEntidade(e.target.value)} className="input-field">
                <option value="">Selecione</option>
                {ENTIDADES_CONTRATANTES.map((ent) => <option key={ent.value} value={ent.value}>{ent.razaoSocial} — {ent.cnpj}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 mb-3 text-sm text-gray-700 cursor-pointer">
              <input type="checkbox" checked={enviarLink} onChange={(e) => setEnviarLink(e.target.checked)} />
              Enviar o link agora por e-mail e WhatsApp
            </label>
            <p className="text-xs text-gray-400 mb-4">
              Adicionais e autorização sindical são preenchidos depois, na tela da nova admissão.
            </p>

            {erro && <p className="text-red-600 text-sm mb-3">{erro}</p>}

            <div className="flex gap-3">
              <button onClick={j.fechar} className="btn-outline flex-1" disabled={enviando}>Cancelar</button>
              <button onClick={confirmar} disabled={!valido || enviando} className="btn-primary flex-1 disabled:opacity-50">
                {enviando ? "Readmitindo..." : "Confirmar readmissão"}
              </button>
            </div>
          </>
        )}
      </div>
      {j.dialogo}
    </div>
  );
}
