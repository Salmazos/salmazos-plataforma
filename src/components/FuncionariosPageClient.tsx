"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { formatarDataSemFuso } from "@/lib/utils";
import { calcularStatusAso, ASO_STATUS_INFO } from "@/lib/asoStatus";
import { TURNOS_FUNCIONARIO } from "@/lib/constants";
import ModalAdicionarFuncionario from "./ModalAdicionarFuncionario";
import ModalLancarRescisao from "./ModalLancarRescisao";
import ModalReadmitir, { type ClienteReadmissao } from "./ModalReadmitir";
import BuscaNomeFuncionario from "./BuscaNomeFuncionario";
import { nomeContem, ordenarPorNome } from "@/lib/funcionariosBusca";
import { opcoesEmpresasComContagem, resumirFuncionarios } from "@/lib/funcionariosResumo";

export interface FuncionarioRow {
  id: string;
  admissao_id: string | null;
  cliente_id: string | null;
  nome_completo: string;
  cargo: string | null;
  empresa: string | null;
  data_admissao: string | null;
  status: string;
  criado_em: string;
  clientes: { nome: string } | null;
  aso_data_exame_mais_recente: string | null;
  tipo_servico: string | null;
  horario_trabalho: string | null;
  turno: string | null;
  tem_contrato: boolean;
  foto_url: string | null;
  // O que falta no cadastro de um ATIVO sem admissão (sexo, nascimento, instrução, filhos); vazio = completo ou não se aplica.
  faltas_cadastro: string[];
}

// Avatar circular — foto (própria ou reaproveitada da Foto 3x4 da admissão, resolvida no
// server, ver lib/funcionarioFoto.ts) ou iniciais como placeholder. Upload/troca de foto
// fica só na tela de detalhe (FuncionarioDetalheClient) — aqui é sempre leitura.
export function AvatarFuncionario({ fotoUrl, nome, tamanho = 44 }: { fotoUrl: string | null; nome: string; tamanho?: number }) {
  const iniciais = nome
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  if (fotoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- signed URL temporária (expira em
    // ~2h), não faz sentido pro otimizador de imagem do Next cachear/reprocessar.
    return (
      <img
        src={fotoUrl}
        alt={nome}
        width={tamanho}
        height={tamanho}
        style={{ width: tamanho, height: tamanho, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }}
      />
    );
  }
  return (
    <div
      style={{
        width: tamanho,
        height: tamanho,
        borderRadius: "50%",
        background: "#F3F4F6",
        color: "#9CA3AF",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: tamanho * 0.36,
        fontWeight: 700,
        flexShrink: 0,
      }}
    >
      {iniciais || "?"}
    </div>
  );
}

interface ClienteOption {
  id: string;
  nome: string;
}

interface Props {
  funcionariosIniciais: FuncionarioRow[];
  clientes: ClienteReadmissao[];
  clientesFiltro: ClienteOption[];
  // Quem tem acesso a Admissões (a readmissão cria uma).
  podeReadmitir?: boolean;
}

const STATUS_BADGE: Record<string, { label: string; bg: string; text: string }> = {
  ativo: { label: "Ativo", bg: "#D1FAE5", text: "#166534" },
  desligado: { label: "Desligado", bg: "#FEE2E2", text: "#991B1B" },
};

// Mesmo padrão visual de badge de modalidade já usado em Admissões (MODALIDADE_LABEL/
// AdmissoesClient) — mas com chaves próprias, porque funcionarios.tipo_servico usa os
// valores "mao_obra_temporaria"/"terceirizacao" (iguais a vagas.tipo_servico), diferente
// de admissoes.modalidade ("MOT"/"terceirizacao"). Cores distintas (azul/roxo) pra
// diferenciar MOT de Terceirização de relance na tabela.
const MODALIDADE_BADGE: Record<string, { label: string; bg: string; text: string }> = {
  mao_obra_temporaria: { label: "MOT", bg: "#EFF6FF", text: "#1D4ED8" },
  terceirizacao: { label: "Terc.", bg: "#F5F3FF", text: "#6D28D9" },
};

// Sentinela pro filtro de modalidade quando o card de aviso é clicado — não é um valor
// real de tipo_servico, só um marcador pra filtrados() saber que deve mostrar quem está
// com tipo_servico nulo (resíduo de antes da validação obrigatória existir).
const SEM_MODALIDADE = "__sem_modalidade__";

export default function FuncionariosPageClient({ funcionariosIniciais, clientes, clientesFiltro, podeReadmitir = false }: Props) {
  const router = useRouter();
  const [filtroStatus, setFiltroStatus] = useState<string>("ativo");
  const [filtroClienteId, setFiltroClienteId] = useState<string>("");
  const [filtroModalidade, setFiltroModalidade] = useState<string>("");
  const [filtroIncompleto, setFiltroIncompleto] = useState(false);
  const [busca, setBusca] = useState("");
  const [modalAberto, setModalAberto] = useState(false);
  const [funcionarioRescisao, setFuncionarioRescisao] = useState<FuncionarioRow | null>(null);
  const [funcionarioReadmissao, setFuncionarioReadmissao] = useState<FuncionarioRow | null>(null);
  const [salvandoTurnoId, setSalvandoTurnoId] = useState<string | null>(null);
  const [erroTurnoId, setErroTurnoId] = useState<string | null>(null);
  const [carregandoContratoId, setCarregandoContratoId] = useState<string | null>(null);
  const [erroContratoId, setErroContratoId] = useState<string | null>(null);

  // Edição inline do Turno direto na listagem — cobre os funcionários legados/manuais que
  // nunca passaram pela tela de Admissão e não têm esse dado ainda. router.refresh() busca
  // a lista atualizada do servidor (mesmo padrão já usado no resto do arquivo), então a
  // linha reflete o novo valor assim que a resposta chega.
  const handleTurnoChange = async (id: string, novoTurno: string) => {
    setSalvandoTurnoId(id);
    setErroTurnoId(null);
    try {
      const res = await fetch(`/api/funcionarios/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turno: novoTurno || null }),
      });
      if (!res.ok) { setErroTurnoId(id); return; }
      router.refresh();
    } catch {
      setErroTurnoId(id);
    } finally {
      setSalvandoTurnoId(null);
    }
  };

  // Mesmo padrão de handleVerArquivoContrato (tela de detalhe do funcionário): busca o
  // signed URL do contrato mais recente e abre em nova aba. Aqui na listagem só existe o
  // funcionario_id (o id da linha de funcionario_contratos não é exposto), então a rota
  // resolve o "mais recente" por conta própria (/api/funcionarios/[id]/contrato-url).
  const handleVerContrato = async (id: string) => {
    setCarregandoContratoId(id);
    setErroContratoId(null);
    try {
      const res = await fetch(`/api/funcionarios/${id}/contrato-url`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Erro ao abrir contrato.");
      window.open(json.signedUrl, "_blank");
    } catch {
      setErroContratoId(id);
    } finally {
      setCarregandoContratoId(null);
    }
  };

  // Contagem por modalidade sempre sobre ativos "atuais" (independente dos filtros da
  // tela) — mesmo raciocínio dos cards de resumo em Admissões (CARDS_RESUMO), que também
  // contam sobre a lista cheia, não sobre o resultado já filtrado.
  // Com uma empresa escolhida no filtro, os quadros mostram só os ativos dela (regra em lib/funcionariosResumo.ts).
  const resumo = useMemo(() => resumirFuncionarios(funcionariosIniciais, filtroClienteId || null), [funcionariosIniciais, filtroClienteId]);
  const totalAtivos = resumo.total;
  const totalMot = resumo.mot;
  const totalTerc = resumo.terceirizacao;
  const totalSemModalidade = resumo.semModalidade;
  const totalIncompletos = resumo.incompletos;
  const opcoesEmpresas = useMemo(() => opcoesEmpresasComContagem(clientesFiltro, funcionariosIniciais), [clientesFiltro, funcionariosIniciais]);
  const totalTodasEmpresas = useMemo(() => resumirFuncionarios(funcionariosIniciais).total, [funcionariosIniciais]);
  const nomeEmpresaSelecionada = filtroClienteId ? clientesFiltro.find((c) => c.id === filtroClienteId)?.nome ?? null : null;

  // Filtros de status/empresa/modalidade (sem o texto da busca): a janela de nomes do campo de busca mostra só quem passa por eles, para
  // nunca oferecer um nome que a lista não vai exibir (ex.: um desligado com o filtro em "Ativo").
  const passaFiltros = useMemo(() => {
    return funcionariosIniciais.filter((f) => {
      if (filtroStatus !== "todos" && f.status !== filtroStatus) return false;
      if (filtroClienteId && f.cliente_id !== filtroClienteId) return false;
      if (filtroModalidade === SEM_MODALIDADE) {
        if (f.tipo_servico) return false;
      } else if (filtroModalidade && f.tipo_servico !== filtroModalidade) return false;
      if (filtroIncompleto && f.faltas_cadastro.length === 0) return false;
      return true;
    });
  }, [funcionariosIniciais, filtroStatus, filtroClienteId, filtroModalidade, filtroIncompleto]);

  // Lista sempre em ordem alfabética (sem diferenciar maiúscula nem acento); a busca também ignora acento.
  const filtrados = useMemo(() => ordenarPorNome(passaFiltros.filter((f) => nomeContem(f.nome_completo, busca))), [passaFiltros, busca]);
  const opcoesNomes = useMemo(() => ordenarPorNome(passaFiltros).map((f) => ({ id: f.id, nome: f.nome_completo, detalhe: f.empresa ?? f.clientes?.nome ?? null })), [passaFiltros]);

  return (
    <div>
      <div className="flex items-center justify-between mb-5">
        <h1 className="text-xl font-bold text-gray-900">Funcionários</h1>
        <button onClick={() => setModalAberto(true)} className="btn-primary">
          + Adicionar funcionário manualmente
        </button>
      </div>

      {/* Cards de contagem por modalidade — sobre os ativos atuais, clicáveis como
          atalho de filtro (mesmo padrão dos cards de resumo em Admissões). */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 16 }}>
        <button
          onClick={() => setFiltroModalidade("")}
          style={{
            textAlign: "left",
            background: "#F9FAFB",
            border: filtroModalidade === "" ? "2px solid #374151" : "2px solid transparent",
            borderRadius: 12,
            padding: "14px 16px",
            cursor: "pointer",
          }}
        >
          <p style={{ fontSize: 26, fontWeight: 800, color: "#111827", margin: 0 }}>{totalAtivos}</p>
          <p style={{ fontSize: 12, fontWeight: 600, color: "#111827", margin: "2px 0 0" }}>Total de funcionários</p>
          {nomeEmpresaSelecionada && <p style={{ fontSize: 11, fontWeight: 500, color: "#6B7280", margin: "2px 0 0" }}>{nomeEmpresaSelecionada}</p>}
        </button>
        <button
          onClick={() => setFiltroModalidade(filtroModalidade === "mao_obra_temporaria" ? "" : "mao_obra_temporaria")}
          style={{
            textAlign: "left",
            background: MODALIDADE_BADGE.mao_obra_temporaria.bg,
            border: filtroModalidade === "mao_obra_temporaria" ? `2px solid ${MODALIDADE_BADGE.mao_obra_temporaria.text}` : "2px solid transparent",
            borderRadius: 12,
            padding: "14px 16px",
            cursor: "pointer",
          }}
        >
          <p style={{ fontSize: 26, fontWeight: 800, color: MODALIDADE_BADGE.mao_obra_temporaria.text, margin: 0 }}>{totalMot}</p>
          <p style={{ fontSize: 12, fontWeight: 600, color: MODALIDADE_BADGE.mao_obra_temporaria.text, margin: "2px 0 0" }}>MOT</p>
        </button>
        <button
          onClick={() => setFiltroModalidade(filtroModalidade === "terceirizacao" ? "" : "terceirizacao")}
          style={{
            textAlign: "left",
            background: MODALIDADE_BADGE.terceirizacao.bg,
            border: filtroModalidade === "terceirizacao" ? `2px solid ${MODALIDADE_BADGE.terceirizacao.text}` : "2px solid transparent",
            borderRadius: 12,
            padding: "14px 16px",
            cursor: "pointer",
          }}
        >
          <p style={{ fontSize: 26, fontWeight: 800, color: MODALIDADE_BADGE.terceirizacao.text, margin: 0 }}>{totalTerc}</p>
          <p style={{ fontSize: 12, fontWeight: 600, color: MODALIDADE_BADGE.terceirizacao.text, margin: "2px 0 0" }}>Terceirização</p>
        </button>
        {(totalIncompletos > 0 || filtroIncompleto) && (
          <button
            type="button"
            aria-pressed={filtroIncompleto}
            onClick={() => setFiltroIncompleto(!filtroIncompleto)}
            style={{ textAlign: "left", background: "#FFFBEB", border: filtroIncompleto ? "2px solid #B45309" : "2px solid transparent", borderRadius: 12, padding: "14px 16px", cursor: "pointer" }}
          >
            <p style={{ fontSize: 26, fontWeight: 800, color: "#B45309", margin: 0 }}>⚠ {totalIncompletos}</p>
            <p style={{ fontSize: 12, fontWeight: 600, color: "#B45309", margin: "2px 0 0" }}>Cadastro incompleto · {totalIncompletos}</p>
          </button>
        )}
        {(totalSemModalidade > 0 || filtroModalidade === SEM_MODALIDADE) && (
          <button
            onClick={() => setFiltroModalidade(filtroModalidade === SEM_MODALIDADE ? "" : SEM_MODALIDADE)}
            style={{
              textAlign: "left",
              background: "#FFFBEB",
              border: filtroModalidade === SEM_MODALIDADE ? "2px solid #B45309" : "2px solid transparent",
              borderRadius: 12,
              padding: "14px 16px",
              cursor: "pointer",
            }}
          >
            <p style={{ fontSize: 26, fontWeight: 800, color: "#B45309", margin: 0 }}>⚠ {totalSemModalidade}</p>
            <p style={{ fontSize: 12, fontWeight: 600, color: "#B45309", margin: "2px 0 0" }}>Sem modalidade definida</p>
          </button>
        )}
      </div>

      <div className="flex gap-3 mb-4 flex-wrap">
        <BuscaNomeFuncionario value={busca} onChange={setBusca} opcoes={opcoesNomes} />
        <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)} className="input-field" style={{ maxWidth: 200 }}>
          <option value="todos">Todos os status</option>
          <option value="ativo">Ativo</option>
          <option value="desligado">Desligado</option>
        </select>
        <select value={filtroClienteId} onChange={(e) => setFiltroClienteId(e.target.value)} className="input-field" style={{ maxWidth: 260 }}>
          <option value="">Todas as empresas ({totalTodasEmpresas})</option>
          {opcoesEmpresas.map((c) => (
            <option key={c.id} value={c.id}>{c.nome} ({c.total})</option>
          ))}
        </select>
      </div>

      <div className="card" style={{ padding: 0 }}>
        {filtrados.length === 0 ? (
          <p style={{ padding: "40px 12px", textAlign: "center", color: "#9CA3AF", margin: 0 }}>
            Nenhum funcionário encontrado.
          </p>
        ) : (
          filtrados.map((f, i) => {
            const badge = STATUS_BADGE[f.status] ?? { label: f.status, bg: "#F3F4F6", text: "#374151" };
            const badgeAso = ASO_STATUS_INFO[calcularStatusAso(f.aso_data_exame_mais_recente)];
            const badgeModalidade = f.tipo_servico ? MODALIDADE_BADGE[f.tipo_servico] : null;
            return (
              <div
                key={f.id}
                style={{
                  padding: "16px 20px",
                  borderBottom: i < filtrados.length - 1 ? "1px solid #F3F4F6" : "none",
                }}
              >
                {/* Linha 1: nome em destaque, ações à direita */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
                  <div className="flex items-center gap-3">
                    <AvatarFuncionario fotoUrl={f.foto_url} nome={f.nome_completo} />
                    <p
                      style={{
                        fontSize: 16,
                        fontWeight: 700,
                        color: "#111827",
                        textDecoration: "underline",
                        textDecorationThickness: 1,
                        margin: 0,
                      }}
                    >
                      {f.nome_completo}
                    </p>
                    {f.faltas_cadastro.length > 0 && (
                      <Link
                        href={`/painel/funcionarios/${f.id}#dados-pessoais`}
                        title={`Faltam: ${f.faltas_cadastro.join(", ")}`}
                        style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: "#FEF3C7", color: "#92400E", textDecoration: "none", whiteSpace: "nowrap" }}
                      >
                        Completar cadastro
                      </Link>
                    )}
                  </div>
                  <div className="flex gap-2" style={{ flexShrink: 0 }}>
                    <Link
                      href={`/painel/funcionarios/${f.id}`}
                      style={{ padding: "4px 10px", fontSize: 12, fontWeight: 700, color: "#FFD700", background: "#111827", borderRadius: 8, textDecoration: "none" }}
                    >
                      Ver detalhes
                    </Link>
                    {f.status === "ativo" && (
                      <button
                        onClick={() => setFuncionarioRescisao(f)}
                        style={{ padding: "4px 10px", fontSize: 12, fontWeight: 700, color: "#FFD700", background: "#111827", border: "none", borderRadius: 8, cursor: "pointer" }}
                      >
                        Lançar rescisão
                      </button>
                    )}
                    {podeReadmitir && f.status === "desligado" && f.admissao_id && (
                      <button
                        onClick={() => setFuncionarioReadmissao(f)}
                        style={{ padding: "4px 10px", fontSize: 12, fontWeight: 700, color: "#FFD700", background: "#111827", border: "none", borderRadius: 8, cursor: "pointer" }}
                      >
                        Readmitir
                      </button>
                    )}
                  </div>
                </div>

                {/* Linha 2: demais campos em grupos rótulo/valor, flex-wrap */}
                <div style={{ display: "flex", flexWrap: "wrap", columnGap: 28, rowGap: 14 }}>
                  <Campo label="Empresa">{f.clientes?.nome ?? f.empresa ?? "—"}</Campo>
                  <Campo label="Cargo">{f.cargo ?? "—"}</Campo>
                  <Campo label="Modalidade">
                    {badgeModalidade ? (
                      <Badge bg={badgeModalidade.bg} text={badgeModalidade.text} label={badgeModalidade.label} />
                    ) : (
                      <span style={{ color: "#D1D5DB" }}>—</span>
                    )}
                  </Campo>
                  <Campo label="Horário de trabalho">{f.horario_trabalho ?? "—"}</Campo>
                  <Campo label="Turno">
                    <select
                      value={f.turno ?? ""}
                      onChange={(e) => handleTurnoChange(f.id, e.target.value)}
                      disabled={salvandoTurnoId === f.id}
                      className="input-field"
                      style={{ fontSize: 12, padding: "4px 8px", minWidth: 130 }}
                    >
                      <option value="">—</option>
                      {TURNOS_FUNCIONARIO.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                    {erroTurnoId === f.id && <p style={{ color: "#DC2626", fontSize: 11, margin: "2px 0 0" }}>Erro ao salvar</p>}
                  </Campo>
                  <Campo label="Data de admissão">{f.data_admissao ? formatarDataSemFuso(f.data_admissao) : "—"}</Campo>
                  <Campo label="Status">
                    <Badge bg={badge.bg} text={badge.text} label={badge.label} />
                  </Campo>
                  <Campo label="ASO">
                    <Badge bg={badgeAso.bg} text={badgeAso.text} label={badgeAso.label} />
                  </Campo>
                  <Campo label="Contrato">
                    {f.tem_contrato ? (
                      <button
                        type="button"
                        onClick={() => handleVerContrato(f.id)}
                        disabled={carregandoContratoId === f.id}
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: "2px 8px",
                          borderRadius: 999,
                          background: "#D1FAE5",
                          color: "#166534",
                          border: "none",
                          textDecoration: "underline",
                          cursor: carregandoContratoId === f.id ? "wait" : "pointer",
                          opacity: carregandoContratoId === f.id ? 0.6 : 1,
                        }}
                      >
                        {carregandoContratoId === f.id ? "Abrindo..." : "Sim"}
                      </button>
                    ) : (
                      <Badge bg="#FEE2E2" text="#991B1B" label="Não" />
                    )}
                    {erroContratoId === f.id && <p style={{ color: "#DC2626", fontSize: 11, margin: "2px 0 0" }}>Erro ao abrir</p>}
                  </Campo>
                  <Campo label="Origem">{f.admissao_id ? "Admissão digital" : "Cadastro manual"}</Campo>
                </div>
              </div>
            );
          })
        )}
      </div>

      <ModalAdicionarFuncionario
        isOpen={modalAberto}
        clientes={clientes}
        onClose={() => setModalAberto(false)}
        onCriado={() => { setModalAberto(false); router.refresh(); }}
      />

      <ModalLancarRescisao
        isOpen={funcionarioRescisao !== null}
        funcionario={funcionarioRescisao}
        onClose={() => setFuncionarioRescisao(null)}
        onLancado={() => { setFuncionarioRescisao(null); router.refresh(); }}
      />

      {funcionarioReadmissao && (
        <ModalReadmitir funcionario={funcionarioReadmissao} clientes={clientes} onClose={() => setFuncionarioReadmissao(null)} />
      )}
    </div>
  );
}

// Grupo "rótulo em cima, valor embaixo" — bloco atômico do novo layout de linha em duas
// camadas. minWidth evita que o valor (ou o próprio rótulo) quebre uma palavra no meio; a
// quebra que acontece é sempre do grupo inteiro pra próxima linha (via flex-wrap no pai).
function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ minWidth: 90 }}>
      <p style={{ fontSize: 10, fontWeight: 700, color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 0.3, margin: "0 0 3px", whiteSpace: "nowrap" }}>
        {label}
      </p>
      <div style={{ fontSize: 13, color: "#111827", fontWeight: 500 }}>{children}</div>
    </div>
  );
}

function Badge({ label, bg, text }: { label: string; bg: string; text: string }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: bg, color: text, whiteSpace: "nowrap" }}>
      {label}
    </span>
  );
}
