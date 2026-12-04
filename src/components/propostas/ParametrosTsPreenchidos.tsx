"use client";

import React from "react";
import { DIAS_NO_MES_PADRAO_TS, TEXTO_INTRODUTORIO_PADRAO_TS, TIPOS_ADICIONAL_TS, TIPOS_BENEFICIO_TS, rotuloEscalaTs, type ConteudoTs } from "@/lib/propostaTs";
import { CHAVES_CLAUSULAS_TS, CLAUSULAS_PADRAO_TS, ROTULO_CLAUSULA_TS } from "@/lib/propostaTexto";
import { BlocoRecolhivel, CampoLido, GradeParametros, SecaoParametros, TextoDaProposta } from "@/components/propostas/ParametrosPreenchidos";
import { fmtMoeda } from "@/components/propostas/propostasUi";

// Leitura dos parâmetros da Terceirização, na ordem do formulário. Não calcula nada: mostra o conteúdo gravado que a API entregou a este perfil.
// Preço manual vem para todos os perfis (o vendedor precisa devolvê-lo ao salvar), então o corte aqui é pelo `gestor`; o mesmo vale para o custo do
// serviço fechado, que ao lado do preço permitiria calcular o ganho.

type Cru = Record<string, any>;
const dinheiro = (centavos: unknown): string => (typeof centavos === "number" && centavos > 0 ? fmtMoeda(centavos / 100) : "—");
const percentual = (bp: unknown): string => (typeof bp === "number" ? `${String(bp / 100).replace(".", ",")}%` : "—");
const quemPaga = (v: unknown): string => (v === "cliente" ? "Quem paga: Cliente" : "Quem paga: Salmazos");
const tipoDe = (lista: readonly { codigo: string; rotulo: string }[], item: Cru): string => {
  const rotulo = lista.find((x) => x.codigo === item.tipo)?.rotulo ?? String(item.tipo ?? "");
  return item.tipo === "outro" && item.rotulo ? `${rotulo}: ${item.rotulo}` : rotulo;
};

const lista = (titulo: string, linhas: string[]) => (
  <CampoLido rotulo={titulo}>
    {linhas.length > 0 ? <ul style={{ margin: 0, paddingLeft: 18 }}>{linhas.map((l, i) => <li key={i}>{l}</li>)}</ul> : null}
  </CampoLido>
);

function Posto({ p, chave, numero, aberto }: { p: Cru; chave: string; numero: number; aberto: boolean }) {
  const adicionais = ((p.adicionais ?? []) as Cru[]).map((a) => `${tipoDe(TIPOS_ADICIONAL_TS, a)} — ${a.modo === "percentual" ? `${percentual(a.percentual_bp)} do salário` : dinheiro(a.valor_centavos)}`);
  const beneficios = ((p.beneficios ?? []) as Cru[]).map((b) => {
    const valor = typeof b.valor_dia_centavos === "number"
      ? `Valor por dia ${dinheiro(b.valor_dia_centavos)} · ${b.dias_no_mes ?? DIAS_NO_MES_PADRAO_TS} dias no mês · ${dinheiro(b.valor_centavos)} por mês`
      : b.tipo === "refeicao" ? `Valor por mês ${dinheiro(b.valor_centavos)}` : dinheiro(b.valor_centavos);
    return `${tipoDe(TIPOS_BENEFICIO_TS, b)} — ${valor} · ${quemPaga(b.quem_paga)}`;
  });
  return (
    <BlocoRecolhivel data-param-posto={chave} aberto={aberto} titulo={`Posto ${numero} · ${p.funcao || "—"} · ${p.efetivos ?? "—"} efetivo(s)`}>
      <GradeParametros>
        <CampoLido rotulo="Escala">{rotuloEscalaTs(p.escala)}</CampoLido>
        <CampoLido rotulo={p.escala === "outra" ? "Descrição da escala" : "Detalhe da escala"}>{p.escala_texto}</CampoLido>
        <CampoLido rotulo="Horas semanais">{p.horas_semanais}</CampoLido>
        <CampoLido rotulo="Horas mensais">{p.horas_mensais}</CampoLido>
        <CampoLido rotulo="Salário">{dinheiro(p.salario_centavos)}</CampoLido>
      </GradeParametros>
      {lista("Adicionais e horas extras", adicionais)}
      {lista("Benefícios", beneficios)}
      <GradeParametros>
        <CampoLido rotulo="Uniforme / EPI">{`${dinheiro(p.uniforme_epi_centavos)} · ${quemPaga(p.uniforme_epi_quem_paga)}`}</CampoLido>
        <CampoLido rotulo="Insumos">{`${dinheiro(p.insumos_centavos)} · ${quemPaga(p.insumos_quem_paga)}`}</CampoLido>
        <CampoLido rotulo="Operação">{dinheiro(p.operacao_centavos)}</CampoLido>
      </GradeParametros>
    </BlocoRecolhivel>
  );
}

export default function ParametrosTsPreenchidos({ conteudo, gestor, aberto, validadeDias }: { conteudo: Partial<ConteudoTs> | null; gestor: boolean; aberto: boolean; validadeDias: number | null }) {
  const c = (conteudo ?? {}) as Cru;
  return (
    <SecaoParametros>
      {validadeDias != null && <CampoLido rotulo="Validade preenchida">{`${validadeDias} dias`}</CampoLido>}
      {((c.servicos ?? []) as Cru[]).map((s, i) => (
        <BlocoRecolhivel key={i} data-param-servico={i} aberto={aberto} titulo={`Serviço ${i + 1} · ${s.nome || "—"}${s.modo === "fechado" ? " (serviço fechado)" : ""}`}>
          {s.modo === "fechado" ? (
            <GradeParametros>
              <CampoLido rotulo="Descrição do custo">{s.fechado?.descricao}</CampoLido>
              {gestor && <CampoLido rotulo="Custo do serviço">{dinheiro(s.fechado?.custo_centavos)}</CampoLido>}
            </GradeParametros>
          ) : (
            ((s.postos ?? []) as Cru[]).map((p, k) => <Posto key={k} p={p} chave={`${i}-${k}`} numero={k + 1} aberto={aberto} />)
          )}
          <GradeParametros>
            <CampoLido rotulo="Equipamentos / produtos">{s.equipamentos}</CampoLido>
            <CampoLido rotulo="Observação do serviço">{s.observacao}</CampoLido>
          </GradeParametros>
          {gestor && (
            <div data-param-diretoria>
              <GradeParametros>
                <CampoLido rotulo="Preço manual do serviço (só a diretoria)">{dinheiro(s.preco_manual_centavos)}</CampoLido>
                <CampoLido rotulo="Justificativa do preço manual">{s.justificativa_preco_manual}</CampoLido>
              </GradeParametros>
            </div>
          )}
        </BlocoRecolhivel>
      ))}
      {gestor && (
        <div data-param-diretoria>
          <GradeParametros>
            <CampoLido rotulo="Ganho sobre o custo (só a diretoria)">{typeof c.ganho_bp === "number" ? percentual(c.ganho_bp) : "Ganho padrão vigente"}</CampoLido>
            <CampoLido rotulo="Justificativa do ganho abaixo do mínimo">{c.justificativa_ganho_minimo}</CampoLido>
          </GradeParametros>
        </div>
      )}
      <BlocoRecolhivel data-param-textos aberto={aberto} titulo="Texto introdutório e cláusulas da proposta">
        <TextoDaProposta chave="introducao" rotulo="Texto introdutório" texto={c.texto_introdutorio} padrao={TEXTO_INTRODUTORIO_PADRAO_TS} />
        {CHAVES_CLAUSULAS_TS.map((k) => k === "cobertura" && c.clausula_cobertura === false ? (
          <div key={k} data-param-texto={k}><CampoLido rotulo={`Cláusula: ${ROTULO_CLAUSULA_TS[k]}`}>não entra nesta proposta</CampoLido></div>
        ) : (
          <TextoDaProposta key={k} chave={k} rotulo={`Cláusula: ${ROTULO_CLAUSULA_TS[k]}`} texto={c.clausulas_padrao?.[k]} padrao={CLAUSULAS_PADRAO_TS[k]} />
        ))}
      </BlocoRecolhivel>
    </SecaoParametros>
  );
}
