"use client";

import React, { useEffect, useRef, useState } from "react";
import { MAX_CONVENCAO_MODELO, MAX_NOME_MODELO, type ModalidadeSalva, type ModeloSalvoResumo } from "@/lib/propostaModelosSalvos";
import { Aviso, btnPrimario, btnSecundario, inputStyle, labelStyle, lerResposta, Modal } from "@/components/propostas/propostasUi";

interface Props {
  propostaId: string;
  modelo: ModalidadeSalva;
  onClose: () => void;
  onSalvo: (mensagem: string) => void;
}

// "Salvar como modelo" (só diretoria): cria um modelo novo ou substitui o conteúdo de um existente. O que entra no modelo é decidido pelo servidor.
export default function ModalSalvarModelo({ propostaId, modelo, onClose, onSalvo }: Props) {
  const [existentes, setExistentes] = useState<ModeloSalvoResumo[]>([]);
  const [alvo, setAlvo] = useState(""); // "" = modelo novo
  const [nome, setNome] = useState("");
  const [convencao, setConvencao] = useState("");
  const [dataBase, setDataBase] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const emAndamento = useRef(false);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const r = await lerResposta<{ data: ModeloSalvoResumo[] }>(await fetch(`/api/comercial/propostas/modelos?modelo=${modelo}`));
        if (!ativo) return;
        if (r.ok) setExistentes(r.json.data ?? []);
        else setErro(r.json.error ?? "Não foi possível carregar os modelos.");
      } catch {
        if (ativo) setErro("Não foi possível carregar os modelos.");
      }
    })();
    return () => { ativo = false; };
  }, [modelo]);

  function escolherAlvo(id: string) {
    setAlvo(id);
    const m = existentes.find((x) => x.id === id);
    setNome(m?.nome ?? "");
    setConvencao(m?.convencao ?? "");
    setDataBase(m?.data_base ?? "");
    setErro("");
  }

  async function salvar() {
    if (emAndamento.current) return;
    if (nome.trim() === "") { setErro("Informe o nome do modelo."); return; }
    emAndamento.current = true;
    setSalvando(true);
    setErro("");
    try {
      const corpo = { proposta_id: propostaId, nome: nome.trim(), convencao: convencao.trim() || null, data_base: dataBase || null };
      const r = await lerResposta(await fetch(alvo ? `/api/comercial/propostas/modelos/${alvo}` : "/api/comercial/propostas/modelos", {
        method: alvo ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo),
      }));
      if (!r.ok) { setErro(r.json.error ?? "Não foi possível salvar o modelo."); return; }
      onSalvo(alvo ? `Modelo "${nome.trim()}" atualizado a partir desta proposta.` : `Modelo "${nome.trim()}" salvo.`);
    } catch {
      setErro("Não foi possível salvar o modelo.");
    } finally {
      setSalvando(false);
      emAndamento.current = false;
    }
  }

  return (
    <Modal titulo="Salvar como modelo" onClose={onClose} bloqueado={salvando}>
      <Aviso tipo="info">
        O modelo guarda o que está <strong>salvo</strong> na proposta: serviços ou funções, salários, adicionais, benefícios, validade, supervisão técnica, textos e cláusulas.
        Não guarda cliente, CNPJ, endereço, cargo da assinatura, preço manual, ganho nem justificativas.
      </Aviso>
      <Aviso tipo="alerta">Os textos livres são copiados como estão: confira se a introdução, as cláusulas, o escopo e as observações não citam o cliente.</Aviso>

      <div style={{ display: "grid", gap: 10, marginBottom: 12 }}>
        {existentes.length > 0 && (
          <div>
            <label style={labelStyle}>O que fazer</label>
            <select style={inputStyle} value={alvo} data-campo="modelo_alvo" disabled={salvando} onChange={(e) => escolherAlvo(e.target.value)}>
              <option value="">Criar um modelo novo</option>
              {existentes.map((m) => <option key={m.id} value={m.id}>Atualizar: {m.nome}</option>)}
            </select>
          </div>
        )}
        <div>
          <label style={labelStyle}>Nome do modelo *</label>
          <input style={inputStyle} value={nome} maxLength={MAX_NOME_MODELO} data-campo="nome_modelo" disabled={salvando} placeholder="Ex.: Limpeza 44h Campinas" onChange={(e) => setNome(e.target.value)} />
        </div>
        <div>
          <label style={labelStyle}>Convenção coletiva (opcional)</label>
          <input style={inputStyle} value={convencao} maxLength={MAX_CONVENCAO_MODELO} data-campo="convencao" disabled={salvando} placeholder="Ex.: Sindicato dos Trabalhadores em Limpeza, Campinas" onChange={(e) => setConvencao(e.target.value)} />
        </div>
        <div>
          <label style={labelStyle}>Data-base (opcional)</label>
          <input type="date" style={{ ...inputStyle, maxWidth: 220 }} value={dataBase} data-campo="data_base" disabled={salvando} onChange={(e) => setDataBase(e.target.value)} />
        </div>
      </div>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <button style={btnSecundario} onClick={onClose} disabled={salvando}>Voltar</button>
        <button data-confirmar-modelo style={{ ...btnPrimario, opacity: salvando ? 0.6 : 1 }} onClick={salvar} disabled={salvando}>{salvando ? "Salvando…" : alvo ? "Atualizar modelo" : "Salvar modelo"}</button>
      </div>
    </Modal>
  );
}
