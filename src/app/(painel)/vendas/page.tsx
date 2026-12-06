import Link from "next/link";
import PeriodTabs from "@/components/PeriodTabs";
import { loadAll } from "@/lib/data";
import { dateTimeBR, money, num, pct, timeBR } from "@/lib/format";
import { parsePeriod } from "@/lib/period";
import { requireSession } from "@/lib/session";
import { METHOD_LABEL, STATUS_LABEL } from "@/lib/wiapy";

const FILTERS = [
  { key: "todas", label: "Todas", match: () => true },
  { key: "pagas", label: "Pagas", match: (s: string) => s === "paid" },
  { key: "pendentes", label: "Pix/boleto pendente", match: (s: string) => s === "unpaid" },
  { key: "recusadas", label: "Recusadas", match: (s: string) => s === "credit_card_declined" },
  { key: "reembolsos", label: "Reembolsos", match: (s: string) => s === "refunded" || s === "chargedback" },
];

const METODOS = [
  { key: "todos", label: "Todas as formas" },
  { key: "pix", label: "Pix" },
  { key: "credit_card", label: "Cartão" },
  { key: "boleto", label: "Boleto" },
];

const PLATAFORMAS = [
  { key: "todas", label: "Todas as plataformas" },
  { key: "wiapy", label: "Wiapy" },
  { key: "kiwify", label: "Kiwify" },
];
const plat = (s: { platform?: string | null }) => s.platform || "wiapy";

const PILL: Record<string, string> = {
  paid: "green",
  unpaid: "amber",
  credit_card_declined: "red",
  refunded: "red",
  chargedback: "red",
};

const LIMIT = 300;

export default async function VendasPage({ searchParams }: PageProps<"/vendas">) {
  await requireSession();
  const sp = await searchParams;
  const range = parsePeriod(sp);
  const fKey = (Array.isArray(sp.status) ? sp.status[0] : sp.status) ?? "todas";
  const filter = FILTERS.find((f) => f.key === fKey) ?? FILTERS[0];
  const mKey = (Array.isArray(sp.metodo) ? sp.metodo[0] : sp.metodo) ?? "todos";
  const metodo = METODOS.find((m) => m.key === mKey) ?? METODOS[0];
  const pKey = (Array.isArray(sp.plataforma) ? sp.plataforma[0] : sp.plataforma) ?? "todas";
  const plataforma = PLATAFORMAS.find((p) => p.key === pKey) ?? PLATAFORMAS[0];

  const { sales, insights, ads } = await loadAll(range.since, range.until);
  const adName = new Map<string, string>();
  for (const a of ads) if (a.ad_name) adName.set(a.ad_id, a.ad_name);
  for (const i of insights) if (i.ad_name) adName.set(i.ad_id, i.ad_name);

  const byPlatform = (s: { platform?: string | null }) => plataforma.key === "todas" || plat(s) === plataforma.key;
  const byMethod = (s: { payment_method: string | null; platform?: string | null }) =>
    (metodo.key === "todos" || s.payment_method === metodo.key) && byPlatform(s);
  const hasKiwify = sales.some((s) => plat(s) === "kiwify");
  const porPlataforma = PLATAFORMAS.slice(1).map((p) => {
    const pagas = sales.filter((s) => s.status === "paid" && plat(s) === p.key);
    return { ...p, vendas: pagas.length, valor: pagas.reduce((a, s) => a + s.amount_cents, 0) / 100, liquido: pagas.reduce((a, s) => a + s.amount_cents - s.fee_cents, 0) / 100 };
  });
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, sales.filter((s) => f.match(s.status) && byMethod(s)).length]));
  const list = sales.filter((s) => filter.match(s.status) && byMethod(s));
  // resumo das vendas pagas por forma de pagamento
  const resumo = METODOS.slice(1).map((m) => {
    const pagas = sales.filter((s) => s.status === "paid" && s.payment_method === m.key && byPlatform(s));
    const geradas = sales.filter((s) => s.payment_method === m.key && byPlatform(s) && (s.status === "paid" || s.status === "unpaid" || s.status === "credit_card_declined"));
    return {
      ...m,
      vendas: pagas.length,
      valor: pagas.reduce((a, s) => a + s.amount_cents, 0) / 100,
      liquido: pagas.reduce((a, s) => a + s.amount_cents - s.fee_cents, 0) / 100,
      aprovacao: geradas.length ? (pagas.length / geradas.length) * 100 : null,
    };
  });
  const totalPagas = resumo.reduce((a, r) => a + r.vendas, 0);
  const qs = (status: string, met: string, pl: string = plataforma.key) =>
    `/vendas?${range.query}&status=${status}${met !== "todos" ? `&metodo=${met}` : ""}${pl !== "todas" ? `&plataforma=${pl}` : ""}`;
  const multiDay = range.since !== range.until;

  return (
    <div className="stack">
      <div className="row-between">
        <PeriodTabs range={range} base="/vendas" keep={{ status: fKey, metodo: metodo.key !== "todos" ? metodo.key : undefined, plataforma: plataforma.key !== "todas" ? plataforma.key : undefined }} />
      </div>
      {hasKiwify ? (
        <div className="kpis">
          {porPlataforma.map((p) => (
            <div className="kpi" key={p.key}>
              <p className="lb">Vendas pagas na {p.label}</p>
              <p className="vl">{num(p.vendas)}</p>
              <span className="sub">{money(p.valor)} bruto · {money(p.liquido)} líquido</span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="kpis">
        {resumo.filter((r) => r.key !== "boleto" || r.vendas > 0).map((r) => (
          <div className="kpi" key={r.key}>
            <p className="lb">Vendas pagas no {r.label}</p>
            <p className="vl">{num(r.vendas)}</p>
            <span className="sub">{money(r.valor)} bruto · {money(r.liquido)} líquido</span>
            <span className="sub">
              {totalPagas ? `${pct((r.vendas / totalPagas) * 100, 0)} das vendas` : "—"}
              {r.aprovacao != null ? ` · aprovação ${pct(r.aprovacao, 0)}` : ""}
            </span>
          </div>
        ))}
      </div>
      <div className="card">
        <div className="tabs" style={{ marginBottom: 8 }}>
          {FILTERS.map((f) => (
            <Link key={f.key} href={qs(f.key, metodo.key)} className={f.key === filter.key ? "on" : ""}>
              {f.label} ({counts[f.key]})
            </Link>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <div className="tabs small-tabs">
            {METODOS.map((m) => (
              <Link key={m.key} href={qs(filter.key, m.key)} className={m.key === metodo.key ? "on" : ""}>
                {m.label}
              </Link>
            ))}
          </div>
          <div className="tabs small-tabs">
            {PLATAFORMAS.map((p) => (
              <Link key={p.key} href={qs(filter.key, metodo.key, p.key)} className={p.key === plataforma.key ? "on" : ""}>
                {p.label}
              </Link>
            ))}
          </div>
        </div>
        {list.length === 0 ? (
          <p className="muted small" style={{ padding: "12px 0" }}>Nenhuma venda neste filtro.</p>
        ) : (
          <div className="table-wrap">
            <table className="t">
              <thead>
                <tr>
                  <th className="left">{multiDay ? "Data" : "Hora"}</th>
                  <th className="left">Cliente</th>
                  <th className="left">Veio do anúncio</th>
                  <th className="left">Produto</th>
                  <th>Valor</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, LIMIT).map((s) => (
                  <tr key={s.id}>
                    <td className="left">{multiDay ? dateTimeBR(s.created_at) : timeBR(s.created_at)}</td>
                    <td className="left name">{s.customer_name ?? "—"}</td>
                    <td className="left name">
                      {s.ad_id ? (adName.get(s.ad_id) ?? `Anúncio ${s.ad_id}`) : <span className="muted">Sem rastreio</span>}
                      {s.utm_campaign && !s.ad_id ? <span className="sub-name">{s.utm_campaign}</span> : null}
                    </td>
                    <td className="left name">
                      {s.product_titles ?? s.checkout_title ?? "—"}
                      {s.orderbump_cents > 0 ? <span className="sub-name">com order bump</span> : null}
                    </td>
                    <td>{money(s.amount_cents / 100, true)}</td>
                    <td>
                      <span className={`pill ${PILL[s.status] ?? "gray"}`}>
                        {STATUS_LABEL[s.status] ?? s.status}
                        {s.payment_method ? ` · ${METHOD_LABEL[s.payment_method] ?? s.payment_method}` : ""}
                      </span>
                      <span className="sub-name">{plat(s) === "kiwify" ? "Kiwify" : "Wiapy"}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.length > LIMIT ? <p className="faint" style={{ marginTop: 8 }}>Mostrando as {LIMIT} mais recentes de {list.length}.</p> : null}
      </div>
      <p className="faint">&quot;Sem rastreio&quot; é venda que chegou sem UTM de anúncio (orgânico, link direto, outro dispositivo).</p>
    </div>
  );
}
