// Seletor "Todas as unidades / <unidade>" das telas gerenciais (Dashboard, Relatórios) — só
// pra quem vê todas as unidades. A unidade vai na URL (?unidade=<id>) e a página filtra no
// servidor; sem parâmetro = Todas.
export default function SeletorUnidade({
  unidades,
  unidadeSel,
  basePath,
  semTodas = false,
  extras = [],
}: {
  unidades: { id: string; nome: string }[];
  unidadeSel: string | null;
  basePath: string;
  // Telas que sempre operam numa unidade só (Faturamento Unidades) não têm a opção "Todas".
  semTodas?: boolean;
  // Opções que não são unidade (ex.: a empresa Serviços Especializados no Faturamento Unidades), com link próprio.
  extras?: { href: string; nome: string; ativo?: boolean }[];
}) {
  if (unidades.length + extras.length < 2) return null;
  const todas = semTodas ? unidades : [{ id: null as string | null, nome: "Todas as unidades" }, ...unidades];
  const opcoes = [
    ...todas.map((u) => ({
      key: u.id ?? "todas",
      href: u.id ? `${basePath}?unidade=${u.id}` : basePath,
      nome: u.nome,
      ativo: u.id === unidadeSel,
    })),
    ...extras.map((e) => ({ key: e.href, href: e.href, nome: e.nome, ativo: e.ativo === true })),
  ];
  return (
    <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
      {opcoes.map((u) => {
        const ativo = u.ativo;
        return (
          <a
            key={u.key}
            href={u.href}
            style={{
              padding: "6px 14px",
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 600,
              textDecoration: "none",
              background: ativo ? "#000" : "#FFF",
              color: ativo ? "#FFD700" : "#374151",
              border: ativo ? "1px solid #000" : "1px solid #D1D5DB",
            }}
          >
            {u.nome}
          </a>
        );
      })}
    </div>
  );
}
