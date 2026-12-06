import { money } from "@/lib/format";
import { profitByDay } from "@/lib/metrics";
import { addDays, listDays, localDate, shortDayLabel, type Range } from "@/lib/period";
import type { AdInsight, Sale, Settings } from "@/lib/types";

/** Valor curto para caber em cima da barra: R$ 312 · R$ 1,2 mil · −R$ 52. */
function compact(v: number): string {
  if (!Number.isFinite(v) || Math.round(v) === 0) return "R$ 0";
  const abs = Math.abs(v);
  const txt = abs >= 1000 ? `R$ ${(abs / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : `R$ ${Math.round(abs).toLocaleString("pt-BR")}`;
  return (v < 0 ? "−" : "") + txt;
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

type Day = { date: string; profit: number; revenue: number; spend: number; sales: number; fees: number; taxes: number; fixed_costs: number; ad_taxes: number; impressions: number; link_clicks: number };

type Bar = Omit<Day, "date"> & { key: string; label: string };
const NUM_KEYS = ["profit", "revenue", "spend", "sales", "fees", "taxes", "fixed_costs", "ad_taxes", "impressions", "link_clicks"] as const;

function byMonth(days: Day[]): Bar[] {
  const map = new Map<string, Bar>();
  for (const d of days) {
    const key = d.date.slice(0, 7);
    let m = map.get(key);
    if (!m) {
      m = { key, label: `${MONTHS[Number(key.slice(5, 7)) - 1]}/${key.slice(2, 4)}`, profit: 0, revenue: 0, spend: 0, sales: 0, fees: 0, taxes: 0, fixed_costs: 0, ad_taxes: 0, impressions: 0, link_clicks: 0 };
      map.set(key, m);
    }
    for (const k of NUM_KEYS) m[k] += d[k];
  }
  return [...map.values()];
}

const WEEK = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
function rowLabel(key: string, monthly: boolean): string {
  if (monthly) return key;
  const d = new Date(key + "T12:00:00Z");
  return `${WEEK[d.getUTCDay()]} ${key.slice(8, 10)}/${key.slice(5, 7)}`;
}

/** Tabela com os dados de cada dia (ou mês), do mais recente para o mais antigo. */
function DayTable({ bars, monthly }: { bars: Bar[]; monthly: boolean }) {
  const tot = bars.reduce(
    (a, b) => { for (const k of NUM_KEYS) a[k] += b[k]; return a; },
    { profit: 0, revenue: 0, spend: 0, sales: 0, fees: 0, taxes: 0, fixed_costs: 0, ad_taxes: 0, impressions: 0, link_clicks: 0 } as Record<(typeof NUM_KEYS)[number], number>,
  );
  const cells = (b: Record<(typeof NUM_KEYS)[number], number>) => {
    const custo = b.spend + b.ad_taxes;
    const roas = b.spend > 0 ? b.revenue / b.spend : null;
    const roi = custo > 0 ? (b.profit / custo) * 100 : null;
    const cpa = b.sales > 0 && b.spend > 0 ? b.spend / b.sales : null;
    return (
      <>
        <td>{money(b.spend)}</td>
        <td>{money(b.ad_taxes)}</td>
        <td>{b.sales.toLocaleString("pt-BR")}</td>
        <td>{money(b.revenue)}</td>
        <td>{money(b.fees)}</td>
        <td>{money(b.revenue - b.fees)}</td>
        <td className={b.profit >= 0 ? "pos" : "neg"}>{money(b.profit)}</td>
        <td>{roas != null ? roas.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"}</td>
        <td>{roi != null ? `${Math.round(roi).toLocaleString("pt-BR")}%` : "—"}</td>
        <td>{cpa != null ? money(cpa, true) : "—"}</td>
        <td>{b.link_clicks.toLocaleString("pt-BR")}</td>
      </>
    );
  };
  return (
    <div className="table-wrap" style={{ marginTop: 16 }}>
      <table className="t day-table">
        <thead>
          <tr>
            <th className="left">{monthly ? "Mês" : "Dia"}</th>
            <th>Gasto</th>
            <th>Imposto anúncio</th>
            <th>Vendas</th>
            <th>Faturamento</th>
            <th>Taxas</th>
            <th>Recebido</th>
            <th>Lucro</th>
            <th>ROAS</th>
            <th>ROI</th>
            <th>CPA</th>
            <th>Cliques</th>
          </tr>
        </thead>
        <tbody>
          {[...bars].reverse().map((b) => (
            <tr key={b.key}>
              <td className="left">{rowLabel(b.key, monthly)}</td>
              {cells(b)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="left">Total</td>
            {cells(tot)}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/**
 * Gráfico de lucro por dia (ou por mês acima de 62 dias).
 * Mostra no mínimo 7 dias; em "Todos" começa no primeiro dado existente.
 * Recebe insights/vendas cobrindo pelo menos os 7 dias até `range.until`.
 */
export default function ProfitChart({
  range,
  insights,
  sales,
  settings,
}: {
  range: Range;
  insights: AdInsight[];
  sales: Sale[];
  settings: Settings;
}) {
  const today = localDate(new Date());
  const minStart = addDays(range.until, -6);
  const firstData = [...sales.map((s) => localDate(s.created_at)), ...insights.map((i) => i.date)].reduce(
    (a, b) => (b < a ? b : a),
    range.until,
  );
  const start = [range.key === "todos" ? firstData : range.since, minStart].sort()[0];
  const daily = profitByDay(listDays(start, range.until), insights, sales, settings);
  const monthly = daily.length > 62;
  const bars = monthly ? byMonth(daily) : daily.map((d) => ({ ...d, key: d.date, label: shortDayLabel(d.date, today) }));
  const maxAbs = Math.max(1, ...bars.map((d) => Math.abs(d.profit)));
  const hasNeg = bars.some((d) => d.profit < 0);
  // valor escrito em cada barra: na horizontal até 16 barras; com mais barras, na vertical
  const vertical = bars.length > 16;
  const LABEL = vertical ? 58 : 16;
  const posH = (hasNeg ? 110 : 150) + LABEL;
  const negH = hasNeg ? 40 + LABEL : 0;
  const barPos = posH - LABEL; // altura máxima da barra positiva
  const labelEvery = bars.length > 14 ? Math.ceil(bars.length / 10) : 1;

  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>{monthly ? "Lucro por mês" : "Lucro por dia"}</h2>
        <span className="faint">Verde: lucro · Vermelho: prejuízo</span>
      </div>
      <div className={`bars ${vertical ? "bars-dense" : ""}`} style={{ height: posH + negH + 1 }}>
        {bars.map((d) => {
          const valor = <span className={`bar-val ${d.profit < 0 ? "neg" : d.profit > 0 ? "pos" : ""}`}>{compact(d.profit)}</span>;
          return (
            <div className="bar-col" key={d.key} title={`${d.label}: lucro ${money(d.profit)} · faturamento ${money(d.revenue)} · gasto ${money(d.spend)} · ${d.sales} vendas`}>
              <div className="bar-pos-zone" style={{ height: posH }}>
                {d.profit >= 0 ? (
                  <>
                    {valor}
                    <div className="bar" style={{ height: Math.max(2, (d.profit / maxAbs) * barPos) }} />
                  </>
                ) : null}
              </div>
              <div className="bar-axis" />
              {hasNeg ? (
                <div className="bar-neg-zone" style={{ height: negH }}>
                  {d.profit < 0 ? (
                    <>
                      <div className="bar neg" style={{ height: Math.max(2, Math.min(negH - LABEL, (-d.profit / maxAbs) * barPos)) }} />
                      {valor}
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <div className="bar-labels">
        {bars.map((d, i) => (
          <span key={d.key} className={d.profit < 0 ? "neg" : ""}>
            {i % labelEvery === 0 || i === bars.length - 1 ? d.label : ""}
          </span>
        ))}
      </div>
      <DayTable bars={bars} monthly={monthly} />
    </div>
  );
}
