// Banco em memória que imita só o que as rotas/páginas testadas usam do supabase-js (PostgREST):
// select com embed (inclusive !inner e filtro "tabela.coluna"), insert/update/delete/upsert com .select(),
// single/maybeSingle, eq/neq/in/is/not/gt/gte/lt/lte, order, limit. Mais as regras do banco que importam
// aqui (CHECKs e imutabilidade de funcionario_mot_eventos). NÃO é um banco real — a prova final contra o
// Postgres de verdade continua sendo a migration + o uso na tela.

// ON DELETE CASCADE das chaves estrangeiras que os testes precisam respeitar sempre (os testes ainda podem somar as suas em db.cascatas).
// solicitacoes_vagas.cliente_id: apagar o cliente apaga a solicitação (scripts/verificar-cliente-da-solicitacao.mts).
const CASCATAS_FIXAS = { clientes: [{ tabela: "solicitacoes_vagas", col: "cliente_id" }] };

const RELACOES = {
  rescisoes: { funcionarios: { alvo: "funcionarios", local: "funcionario_id" } },
  funcionarios: { clientes: { alvo: "clientes", local: "cliente_id" } },
  solicitacoes_indicacao_candidato: { vagas: { alvo: "vagas", local: "vaga_id" } },
  // Local da entrevista (scripts/verificar-local-entrevista.mts): rotas de encaminhamentos e o cron "entrevista hoje".
  encaminhamentos: { clientes: { alvo: "clientes", local: "cliente_id" }, candidatos: { alvo: "candidatos", local: "candidato_id" } },
  // Desistência antes da admissão (scripts/verificar-candidato-desistiu.mts): escopo de unidade via vagas!candidatos_vagas_vaga_id_fkey.
  candidatos_vagas: { vagas: { alvo: "vagas", local: "vaga_id" }, candidatos: { alvo: "candidatos", local: "candidato_id" } },
  // Cobrança R&S de cancelamento (scripts/verificar-solicitacao-link.mts): a vaga traz o cliente cadastrado.
  vagas: { clientes: { alvo: "clientes", local: "cliente_id" }, unidades: { alvo: "unidades", local: "unidade_id" } },
  // Cobrança R&S (scripts/verificar-cobranca-rs-pf.mts): GET /api/cobrancas-rs/[id] e aprovar leem a cobrança com vaga e cliente.
  cobrancas_rs: { vagas: { alvo: "vagas", local: "vaga_id" }, clientes: { alvo: "clientes", local: "cliente_id" } },
  // E-mail do pacote para a contabilidade (scripts/verificar-email-pacote-contabilidade.mts): a admissão lê o candidato e a vaga (com o cliente).
  admissoes: { candidatos: { alvo: "candidatos", local: "candidato_id" }, vagas: { alvo: "vagas", local: "vaga_id" } },
  // Faturamento Unidades e Serviços Especializados (scripts/verificar-servicos-especializados.mts): o recebimento traz o nome do cliente.
  contas_receber_hortolandia: { clientes: { alvo: "clientes", local: "cliente_id" } },
  servicos_esp_contas_receber: { clientes: { alvo: "clientes", local: "cliente_id" } },
  servicos_esp_servicos: { clientes: { alvo: "clientes", local: "cliente_id" } },
};

export function criarDb(seed = {}) {
  const tabelas = {};
  for (const [nome, linhas] of Object.entries(seed)) tabelas[nome] = structuredClone(linhas);
  return {
    tabelas,
    consultas: [], // { tabela, op } — prova de "sem N+1"
    falhas: {}, // "tabela.op" -> mensagem (injeção de erro)
    contador: 0,
    usuario: null,
    usuarioPortal: null,
    avisosDisparados: [],
  };
}

function proximoId(db) {
  db.contador += 1;
  return `00000000-0000-4000-8000-${String(db.contador).padStart(12, "0")}`;
}

function dividirTopo(texto) {
  const partes = [];
  let profundidade = 0;
  let atual = "";
  for (const ch of texto) {
    if (ch === "(") profundidade++;
    if (ch === ")") profundidade--;
    if (ch === "," && profundidade === 0) {
      partes.push(atual.trim());
      atual = "";
    } else atual += ch;
  }
  if (atual.trim()) partes.push(atual.trim());
  return partes;
}

function interpretarSelect(cols) {
  const colunas = [];
  const embeds = [];
  for (const parte of dividirTopo(cols ?? "*")) {
    // "vagas!candidatos_vagas_vaga_id_fkey(...)": o hint de FK existe só pro PostgREST real; aqui a relação é a do mapa acima.
    const m = parte.match(/^(?:(\w+):)?(\w+)(?:!(?!inner\b)\w+)?(!inner)?\(([\s\S]*)\)$/);
    if (m) embeds.push({ alias: m[1] ?? m[2], nome: m[2], inner: !!m[3], cols: m[4] });
    else colunas.push(parte);
  }
  return { colunas, embeds };
}

function projetar(linha, colunas) {
  if (colunas.includes("*") || colunas.length === 0) return { ...linha };
  const saida = {};
  for (const c of colunas) if (c in linha) saida[c] = linha[c];
  return saida;
}

function passa(linha, f) {
  const v = linha[f.col];
  switch (f.op) {
    case "eq": return v === f.val;
    case "neq": return v !== f.val;
    case "in": return f.val.includes(v);
    case "is": return f.val === null ? v === null || v === undefined : v === f.val;
    case "notis": return f.val === null ? !(v === null || v === undefined) : v !== f.val;
    // .not("etapa", "in", "(ganho,perdido)") — a lista chega como texto no formato do PostgREST.
    case "notin": {
      const lista = Array.isArray(f.val) ? f.val : String(f.val).replace(/^\(|\)$/g, "").split(",").map((x) => x.trim());
      return !lista.includes(v);
    }
    case "gt": return v !== null && v !== undefined && v > f.val;
    // .ilike("nome", "%abc%"): % e _ são curingas; "\\" escapa o próximo caractere (como o escapeLike das rotas).
    case "ilike": {
      let re = "";
      const padrao = String(f.val);
      for (let i = 0; i < padrao.length; i++) {
        const ch = padrao[i];
        if (ch === "\\" && i + 1 < padrao.length) re += padrao[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        else if (ch === "%") re += ".*";
        else if (ch === "_") re += ".";
        else re += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }
      return v !== null && v !== undefined && new RegExp(`^${re}$`, "i").test(String(v));
    }
    case "or": return f.val.some((sub) => passa(linha, sub));
    case "gte": return v !== null && v !== undefined && v >= f.val;
    case "lt": return v !== null && v !== undefined && v < f.val;
    case "lte": return v !== null && v !== undefined && v <= f.val;
    default: throw new Error(`operador não suportado no memdb: ${f.op}`);
  }
}

// Regras do banco real que a migration cria (ver supabase/migration_funcionario_mot_eventos.sql).
function validarMotEvento(l) {
  if (!["prorrogacao", "afastamento_inicio", "afastamento_fim"].includes(l.tipo)) return "check tipo";
  if (l.tipo_beneficio != null && !["auxilio_doenca", "acidentario", "outro"].includes(l.tipo_beneficio)) return "check tipo_beneficio";
  if (l.tipo_beneficio != null && l.tipo !== "afastamento_inicio") return "check beneficio_so_no_inicio";
  if (l.arquivo_path != null && l.tipo !== "prorrogacao") return "check arquivo_so_na_prorrogacao";
  if (l.corrige_evento_id != null && l.corrige_evento_id === l.id) return "check nao_corrige_a_si";
  if (!l.funcionario_id || !l.data_evento) return "not null";
  return null;
}

class Consulta {
  constructor(db, tabela) {
    this.db = db;
    this.tabela = tabela;
    this.op = "select";
    this.cols = "*";
    this.payload = null;
    this.filtros = [];
    this.ordens = [];
    this.limite = null;
    this.retorna = false;
    this.modo = null;
    this.opcoesUpsert = null;
  }
  select(cols, opcoes) {
    // select("id", { count: "exact", head: true }): devolve só a contagem (como o PostgREST).
    if (opcoes?.count) { this.contar = true; this.somenteContagem = opcoes.head === true; }
    if (this.op === "select") this.cols = cols ?? "*";
    else {
      this.retorna = true;
      this.cols = cols ?? "*";
    }
    return this;
  }
  insert(payload) { this.op = "insert"; this.payload = payload; return this; }
  update(payload) { this.op = "update"; this.payload = payload; return this; }
  delete() { this.op = "delete"; return this; }
  upsert(payload, opcoes) { this.op = "upsert"; this.payload = payload; this.opcoesUpsert = opcoes ?? {}; return this; }
  eq(col, val) { this.filtros.push({ col, op: "eq", val }); return this; }
  neq(col, val) { this.filtros.push({ col, op: "neq", val }); return this; }
  in(col, val) { this.filtros.push({ col, op: "in", val }); return this; }
  is(col, val) { this.filtros.push({ col, op: "is", val }); return this; }
  // .or("ativo.eq.true,id.eq.X") — só eq, o que as rotas de clientes usam.
  or(expr) {
    const subs = expr.split(",").map((p) => {
      const [col, op, ...resto] = p.split(".");
      const bruto = resto.join(".");
      if (op !== "eq") throw new Error(`or não suportado no memdb: ${op}`);
      return { col, op, val: bruto === "true" ? true : bruto === "false" ? false : bruto };
    });
    this.filtros.push({ col: "__or__", op: "or", val: subs });
    return this;
  }
  not(col, op, val) { this.filtros.push({ col, op: `not${op}`, val }); return this; }
  ilike(col, val) { this.filtros.push({ col, op: "ilike", val }); return this; }
  gt(col, val) { this.filtros.push({ col, op: "gt", val }); return this; }
  gte(col, val) { this.filtros.push({ col, op: "gte", val }); return this; }
  lt(col, val) { this.filtros.push({ col, op: "lt", val }); return this; }
  lte(col, val) { this.filtros.push({ col, op: "lte", val }); return this; }
  order(col, opcoes = {}) { this.ordens.push({ col, asc: opcoes.ascending !== false }); return this; }
  limit(n) { this.limite = n; return this; }
  single() { this.modo = "single"; return this; }
  maybeSingle() { this.modo = "maybe"; return this; }
  then(ok, falha) { return this.executar().then(ok, falha); }

  linhasDaTabela() {
    return (this.db.tabelas[this.tabela] ??= []);
  }

  filtrar(linhas, filtros) {
    return linhas.filter((l) => filtros.every((f) => passa(l, f)));
  }

  montarSelect() {
    const { colunas, embeds } = interpretarSelect(this.cols);
    const proprios = this.filtros.filter((f) => !f.col.includes("."));
    const deEmbed = this.filtros.filter((f) => f.col.includes("."));
    let linhas = this.filtrar(this.linhasDaTabela(), proprios);

    linhas = linhas
      .map((l) => {
        const saida = projetar(l, colunas);
        for (const e of embeds) {
          const rel = RELACOES[this.tabela]?.[e.nome];
          if (!rel) throw new Error(`relação não mapeada no memdb: ${this.tabela}.${e.nome}`);
          let alvo = (this.db.tabelas[rel.alvo] ?? []).find((x) => x.id === l[rel.local]) ?? null;
          const filtrosDoEmbed = deEmbed
            .filter((f) => f.col.startsWith(`${e.nome}.`))
            .map((f) => ({ ...f, col: f.col.slice(e.nome.length + 1) }));
          if (alvo && !filtrosDoEmbed.every((f) => passa(alvo, f))) alvo = null;
          if (e.inner && !alvo) return null;
          if (!alvo) {
            saida[e.alias] = null;
            continue;
          }
          const interno = interpretarSelect(e.cols);
          const projetado = projetar(alvo, interno.colunas);
          // Um nível de embed dentro de embed (ex.: candidatos_vagas -> vagas -> clientes), só quando a relação está mapeada; as demais seguem
          // ignoradas como antes.
          for (const e2 of interno.embeds) {
            const rel2 = RELACOES[rel.alvo]?.[e2.nome];
            if (!rel2) continue;
            const alvo2 = (this.db.tabelas[rel2.alvo] ?? []).find((x) => x.id === alvo[rel2.local]) ?? null;
            projetado[e2.alias] = alvo2 ? projetar(alvo2, interpretarSelect(e2.cols).colunas) : null;
          }
          saida[e.alias] = projetado;
        }
        return saida;
      })
      .filter(Boolean);

    for (const o of [...this.ordens].reverse()) {
      linhas.sort((a, b) => {
        const va = a[o.col];
        const vb = b[o.col];
        if (va === vb) return 0;
        return (va > vb ? 1 : -1) * (o.asc ? 1 : -1);
      });
    }
    if (this.limite !== null) linhas = linhas.slice(0, this.limite);
    return linhas;
  }

  finalizar(linhas) {
    if (this.modo === "single") {
      if (linhas.length !== 1) return { data: null, error: { message: "JSON object requested, multiple (or no) rows returned" } };
      return { data: linhas[0], error: null };
    }
    if (this.modo === "maybe") {
      if (linhas.length > 1) return { data: null, error: { message: "multiple rows returned" } };
      return { data: linhas[0] ?? null, error: null };
    }
    return { data: linhas, error: null };
  }

  // db.falhasAposGravar["tabela.op"] = mensagem (uso único): a operação GRAVA e mesmo assim devolve erro — a resposta perdida em que o
  // banco aplicou o UPDATE/INSERT e o cliente não ficou sabendo.
  async executar() {
    const resultado = await this.executarInterno();
    const chave = `${this.tabela}.${this.op}`;
    const aposGravar = this.db.falhasAposGravar?.[chave];
    if (aposGravar && !resultado.error) {
      delete this.db.falhasAposGravar[chave];
      return { data: null, error: typeof aposGravar === "object" ? aposGravar : { message: aposGravar } };
    }
    return resultado;
  }

  async executarInterno() {
    this.db.consultas.push({ tabela: this.tabela, op: this.op });
    // Gancho de uso único (db.ganchos["tabela.op"] = fn): roda ANTES da operação — simula outra pessoa mexendo
    // na linha entre a leitura e a escrita da rota (corrida entre cliente e analista).
    const gancho = this.db.ganchos?.[`${this.tabela}.${this.op}`];
    if (gancho) {
      delete this.db.ganchos[`${this.tabela}.${this.op}`];
      await gancho();
    }
    const falha = this.db.falhas[`${this.tabela}.${this.op}`];
    if (falha) return { data: null, error: typeof falha === "object" ? falha : { message: falha } };

    if (this.op === "select") {
      const linhas = this.montarSelect();
      if (this.contar) return { data: this.somenteContagem ? null : linhas, count: linhas.length, error: null };
      return this.finalizar(linhas);
    }

    const tabela = this.linhasDaTabela();
    if (this.op === "insert" || this.op === "upsert") {
      const lista = Array.isArray(this.payload) ? this.payload : [this.payload];
      const criadas = [];
      for (const bruto of lista) {
        // Postgres devolve NULL nas colunas anuláveis não informadas; o memdb imita isso nesta tabela.
        const padrao = this.tabela === "funcionario_mot_eventos"
          ? { tipo_beneficio: null, observacoes: null, arquivo_path: null, nome_arquivo_original: null, corrige_evento_id: null, criado_por: null }
          : this.db.padroes?.[this.tabela]?.(this.db) ?? {}; // db.padroes = { tabela: () => defaults do banco }
        const linha = { id: proximoId(this.db), criado_em: new Date().toISOString(), ...padrao, ...bruto };
        if (this.op === "upsert") {
          const chaves = (this.opcoesUpsert.onConflict ?? "id").split(",");
          const existente = tabela.find((l) => chaves.every((c) => l[c] === linha[c]));
          if (existente) {
            // Como o Postgres (ON CONFLICT DO UPDATE ... RETURNING): a linha atualizada volta; DO NOTHING não devolve nada.
            if (!this.opcoesUpsert.ignoreDuplicates) criadas.push(Object.assign(existente, bruto));
            continue;
          }
        }
        // Índices únicos que o teste "aplica" (db.unicos = { tabela: [colunas] }) — imita o 23505 do Postgres.
        const unico = this.db.unicos?.[this.tabela];
        if (unico && tabela.some((l) => unico.every((c) => l[c] === linha[c]))) {
          return { data: null, error: { code: "23505", message: `duplicate key value violates unique constraint "${this.tabela}_${unico.join("_")}_unico"` } };
        }
        if (this.tabela === "funcionario_mot_eventos") {
          const erro = validarMotEvento(linha);
          if (erro) return { data: null, error: { message: `violação de constraint: ${erro}` } };
        }
        tabela.push(linha);
        criadas.push(linha);
      }
      return this.retorna ? this.finalizar(criadas.map((l) => projetar(l, interpretarSelect(this.cols).colunas))) : { data: null, error: null };
    }

    const alvos = this.filtrar(tabela, this.filtros);
    if (this.tabela === "funcionario_mot_eventos") {
      return { data: null, error: { message: "funcionario_mot_eventos é append-only" } };
    }
    // db.imutaveis = ["tabela"]: imita o trigger do banco que barra update/delete (valendo também para o service role).
    if (this.db.imutaveis?.includes(this.tabela)) {
      return { data: null, error: { code: "42501", message: `registro imutável: ${this.op.toUpperCase()} em ${this.tabela} não é permitido` } };
    }
    if (this.op === "update") {
      // db.checks = { tabela: (linhaDepoisDoUpdate) => mensagem | null }: imita um CHECK do banco (ex.: clientes_documento_coerente). Recusa o UPDATE inteiro
      // (nenhuma coluna é gravada), como o Postgres faz.
      const check = this.db.checks?.[this.tabela];
      if (check) {
        for (const l of alvos) {
          const mensagem = check({ ...l, ...this.payload });
          if (mensagem) return { data: null, error: { code: "23514", message: mensagem } };
        }
      }
      for (const l of alvos) Object.assign(l, this.payload);
      return this.retorna ? this.finalizar(alvos.map((l) => projetar(l, interpretarSelect(this.cols).colunas))) : { data: null, error: null };
    }
    if (this.op === "delete") {
      this.db.tabelas[this.tabela] = tabela.filter((l) => !alvos.includes(l));
      // db.cascatas = { tabela: [{ tabela, col }] }: imita ON DELETE CASCADE das chaves estrangeiras.
      for (const c of [...(CASCATAS_FIXAS[this.tabela] ?? []), ...(this.db.cascatas?.[this.tabela] ?? [])]) {
        const ids = alvos.map((l) => l.id);
        this.db.tabelas[c.tabela] = (this.db.tabelas[c.tabela] ?? []).filter((x) => !ids.includes(x[c.col]));
      }
      return this.retorna ? this.finalizar(alvos.map((l) => projetar(l, interpretarSelect(this.cols).colunas))) : { data: null, error: null };
    }
    throw new Error(`op não suportada: ${this.op}`);
  }
}

export function criarClienteServico(db) {
  const falhaStorage = (chave) => (db.falhas[chave] ? { data: null, error: { message: db.falhas[chave] } } : null);
  return {
    from: (tabela) => new Consulta(db, tabela),
    // db.rpcs = { nome: (args, db) => ({ data, error }) }: o teste fornece o comportamento da função SQL.
    rpc: async (nome, args) => {
      const falha = db.falhas[`rpc.${nome}`];
      if (falha) return { data: null, error: typeof falha === "object" ? falha : { message: falha } };
      const h = db.rpcs?.[nome];
      if (!h) return { data: null, error: { message: `rpc não mockada no memdb: ${nome}` } };
      return h(args, db);
    },
    storage: {
      from: (balde) => ({
        createSignedUploadUrl: async (caminho) => falhaStorage("storage.upload") ?? ({ data: { signedUrl: `https://stub/${balde}/up/${caminho}`, path: caminho, token: "tk" }, error: null }),
        // Upload direto (rota do painel): guarda o que foi enviado em db.arquivos[caminho]; db.falhas["storage.upload"] injeta erro.
        upload: async (caminho, conteudo) => {
          const falha = falhaStorage("storage.upload");
          if (falha) return { data: null, error: falha.error };
          (db.arquivos ??= {})[caminho] = conteudo;
          return { data: { path: caminho }, error: null };
        },
        // Registra as opções pedidas (ex.: { download: nome }) em db.urlsAssinadas, para o teste conferir o que a rota solicitou.
        createSignedUrl: async (caminho, ttl, opcoes) => {
          (db.urlsAssinadas ??= []).push({ caminho, ttl, opcoes });
          return falhaStorage("storage.url") ?? ({ data: { signedUrl: `https://stub/${balde}/dl/${caminho}${opcoes?.download ? `?download=${encodeURIComponent(opcoes.download)}` : ""}` }, error: null });
        },
        // Registra o que foi removido em db.storageRemovidos (scripts/verificar-aso-demissional.mts); db.falhas["storage.remove"] injeta erro.
        remove: async (caminhos) => {
          const falha = falhaStorage("storage.remove");
          if (falha) return { error: falha.error };
          (db.storageRemovidos ??= []).push(...caminhos.map((c) => `${balde}/${c}`));
          for (const c of caminhos) delete db.arquivos?.[c];
          return { error: null };
        },
        // Cópia server-side (readmissão). db.falhas["storage.copy"] injeta erro.
        copy: async (de, para) => {
          const falha = falhaStorage("storage.copy");
          if (falha) return { data: null, error: falha.error };
          if (!db.arquivos?.[de]) return { data: null, error: { message: "Object not found" } };
          db.arquivos[para] = db.arquivos[de];
          return { data: { path: para }, error: null };
        },
        // Arquivos de teste ficam em db.arquivos[caminho] (Buffer/Uint8Array); sem ele, o download falha como no storage real.
        download: async (caminho) => {
          const conteudo = db.arquivos?.[caminho];
          return conteudo ? { data: new Blob([conteudo]), error: null } : { data: null, error: { message: "Object not found" } };
        },
        list: async (pasta, opcoes) => ({ data: Object.keys(db.arquivos ?? {}).filter((c) => c.startsWith(`${pasta}/`) && (!opcoes?.search || c.endsWith(opcoes.search))).map((c) => ({ name: c.slice(pasta.length + 1), metadata: { size: db.arquivos[c].length } })), error: null }),
      }),
    },
  };
}
