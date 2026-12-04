"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { calcularValidadeAte } from "@/lib/propostas";
import type { PlanilhaTsTela } from "@/lib/propostaTs";
import { formatarCentavosBRL } from "@/lib/propostaMotCalculo";
import { Aviso, btnPrimario, btnSecundario, fmtData, Modal } from "@/components/propostas/propostasUi";

interface Props {
  numero: string;
  clienteNome: string;
  validadeDias: number;
  hoje: string;
  // Planilha calculada pelo servidor (percentuais vigentes hoje). null = não foi possível calcular (a mensagem vem em `erroCalculo`).
  planilha: PlanilhaTsTela | null;
  erroCalculo: string | null;
  vendedorTemTelefone: boolean;
  // Nome do vendedor quando quem envia é a diretoria: o telefone que falta é o dele, não o de quem está na tela.
  outroVendedor?: string | null;
  temFunil: boolean;
  teste: boolean;
  onClose: () => void;
  onConfirmar: () => Promise<string | null>;
}

// "Marcar como enviada" da Terceirização (como no MOT): NÃO se digita valor. Aqui só entram preços, nunca custo nem ganho.
export default function ModalMarcarEnviadaTs({ numero, clienteNome, validadeDias, hoje, planilha, erroCalculo, vendedorTemTelefone, outroVendedor, temFunil, teste, onClose, onConfirmar }: Props) {
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  // O ref fecha a janela entre o clique e a nova renderização: dois cliques seguidos enviam uma vez só.
  const emAndamento = useRef(false);

  async function confirmar() {
    if (emAndamento.current || !planilha) return;
    emAndamento.current = true;
    setEnviando(true);
    setErro("");
    const msg = await onConfirmar();
    if (msg) { setErro(msg); setEnviando(false); emAndamento.current = false; }
  }

  const linha = (rotulo: string, texto: string) => (
    <div style={{ display: "flex", gap: 8, fontSize: 14, padding: "3px 0" }}><span style={{ color: "#6B7280", minWidth: 150 }}>{rotulo}</span><strong>{texto}</strong></div>
  );

  return (
    <Modal titulo="Marcar como enviada" onClose={onClose} bloqueado={enviando}>
      {erroCalculo && <Aviso tipo="erro">{erroCalculo}</Aviso>}
      {planilha && (
        <div style={{ background: "#FFFBEB", border: "1px solid #FCD34D", borderRadius: 10, padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#92400E", marginBottom: 6 }}>VALOR DA PROPOSTA (CALCULADO PELO SISTEMA)</div>
          {planilha.servicos.map((s, i) => (
            <div key={i} data-valor-servico={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 14, padding: "2px 0" }}>
              <span>{s.nome}</span>
              <strong>{formatarCentavosBRL(s.preco_centavos)}</strong>
            </div>
          ))}
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 15, padding: "6px 0 0", marginTop: 4, borderTop: "1px solid #FCD34D" }}>
            <strong>Valor mensal total</strong>
            <strong data-total-envio>{formatarCentavosBRL(planilha.total_mensal_centavos)}</strong>
          </div>
          <div style={{ fontSize: 12, color: "#6B7280", marginTop: 6 }}>
            Ninguém digita este valor: ele é calculado pelo sistema no momento do envio.
            {teste ? " Como é uma proposta de teste, ele fica registrado só na proposta." : temFunil ? " Este valor vai para a oportunidade do Funil." : " Este valor fica registrado na proposta."}
          </div>
        </div>
      )}

      <div style={{ background: "#F9FAFB", border: "1px solid #E5E7EB", borderRadius: 10, padding: 12, marginBottom: 12 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "#6B7280", marginBottom: 4 }}>RESUMO DA PROPOSTA QUE SERÁ REGISTRADA COMO ENVIADA</div>
        {linha("Número", numero)}
        {linha("Cliente", clienteNome)}
        {planilha && linha("Serviços", String(planilha.servicos.length))}
        {linha("Validade", `${validadeDias} dias, até ${fmtData(calcularValidadeAte(hoje, validadeDias))}`)}
      </div>

      <Aviso tipo="info">Confira o valor acima e que o PDF enviado foi gerado a partir desta versão.</Aviso>
      {!vendedorTemTelefone && outroVendedor && <Aviso tipo="alerta">O telefone de {outroVendedor} não está no perfil e não aparecerá no PDF.</Aviso>}
      {!vendedorTemTelefone && !outroVendedor && (
        <Aviso tipo="alerta">Seu telefone não está no perfil e não aparecerá no PDF. <Link href="/painel/meu-perfil" style={{ fontWeight: 700, color: "inherit", textDecoration: "underline" }}>Abrir Meu Perfil</Link></Aviso>
      )}
      <Aviso tipo="info">
        {teste
          ? <>Proposta de TESTE: ao confirmar, ela passa para Enviada e a validade começa a contar. Nada vai para o Funil.</>
          : temFunil
            ? <>Ao confirmar, o Funil recebe a oportunidade em &quot;Proposta enviada&quot; e um lembrete de follow-up para 3 dias úteis.</>
            : <>Ao confirmar, a proposta passa para Enviada e a validade começa a contar.</>}
      </Aviso>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <button style={btnSecundario} onClick={onClose} disabled={enviando}>Voltar</button>
        <button style={{ ...btnPrimario, opacity: enviando || !planilha ? 0.6 : 1 }} onClick={confirmar} disabled={enviando || !planilha}>{enviando ? "Registrando…" : "Confirmar envio"}</button>
      </div>
    </Modal>
  );
}
