import { money } from "@/lib/format";
import type { Situation } from "@/lib/metrics";
import type { Settings } from "@/lib/types";

const ORDER: { key: Situation; label: string; cls: string }[] = [
  { key: "escalar", label: "Escalar", cls: "green" },
  { key: "bom", label: "Bom", cls: "green" },
  { key: "pouca_amostra", label: "Bom · pouca amostra", cls: "gray" },
  { key: "saturando", label: "Saturando", cls: "amber" },
  { key: "atencao", label: "Atenção", cls: "amber" },
  { key: "aprendendo", label: "Aprendendo", cls: "gray" },
  { key: "pausar", label: "Pausar", cls: "red" },
];

/** Legenda da coluna Situação, com quantos criativos estão em cada etiqueta e o que fazer. */
export default function SituationLegend({
  rows,
  settings,
}: {
  rows: { situation: Situation }[];
  settings: Settings;
}) {
  const count = new Map<Situation, number>();
  for (const r of rows) count.set(r.situation, (count.get(r.situation) ?? 0) + 1);
  const max = settings.max_cpa && settings.max_cpa > 0 ? settings.max_cpa : null;

  const meaning: Record<Situation, { what: string; action: string }> = {
    escalar: {
      what: `ROI a partir de ${settings.roi_scale}%, ${settings.min_sales_to_scale}+ vendas${max ? ` e CPA até ${money(max, true)}` : ""}.`,
      action: "Aumente o orçamento aos poucos (~20% a cada 2–3 dias).",
    },
    bom: {
      what: `ROI entre ${settings.roi_attention}% e ${settings.roi_scale}%, com volume.`,
      action: "Mantenha rodando e acompanhe.",
    },
    pouca_amostra: {
      what: `Dá lucro, mas tem menos de ${settings.min_sales_to_scale} vendas.`,
      action: "Espere mais vendas antes de escalar.",
    },
    saturando: {
      what: `Frequência de ${settings.frequency_alert} ou mais nos últimos 7 dias.`,
      action: "Troque o criativo ou amplie o público.",
    },
    atencao: {
      what: `Dá lucro, mas pouco (ROI abaixo de ${settings.roi_attention}%).`,
      action: "Teste outro gancho, criativo ou público.",
    },
    aprendendo: {
      what: `Ainda sem dados: gastou menos que ${money(Math.max(settings.min_spend_to_judge, max ? 3 * max : 0))} sem vender, ou menos que ${money(settings.min_spend_to_judge)} no prejuízo.`,
      action: "Deixe rodar antes de julgar.",
    },
    pausar: {
      what: `Prejuízo: ROI abaixo de ${settings.roi_pause}%${max ? `, CPA acima de ${money(1.5 * max, true)}` : ""} ou gastou o limite sem vender.`,
      action: "Pause e troque o criativo.",
    },
  };

  return (
    <aside className="legend">
      <p className="legend-title">Legenda da Situação</p>
      {max ? <p className="faint">CPA máximo: {money(max, true)} (acima disso, cada venda dá prejuízo)</p> : null}
      <ul>
        {ORDER.map((o) => {
          const n = count.get(o.key) ?? 0;
          return (
            <li key={o.key} className={n ? "" : "empty"}>
              <div className="legend-head">
                <span className={`pill ${o.cls}`}>{o.label}</span>
                <span className="legend-count">{n}</span>
              </div>
              <p className="legend-what">{meaning[o.key].what}</p>
              <p className="legend-action">→ {meaning[o.key].action}</p>
            </li>
          );
        })}
      </ul>
      <p className="faint">Regras e limites ajustáveis em Configurações.</p>
    </aside>
  );
}
