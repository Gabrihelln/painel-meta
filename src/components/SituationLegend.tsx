import { money } from "@/lib/format";
import type { Situation } from "@/lib/metrics";
import type { Settings } from "@/lib/types";
import { SCALE_LABEL, type ScaleStatus } from "@/lib/scale";

const SCALE_ORDER: ScaleStatus[] = ["pode_subir", "aguarde", "segure", "volte"];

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
  windowDays,
}: {
  rows: { situation: Situation; scale_status?: ScaleStatus | null }[];
  settings: Settings;
  windowDays?: number;
}) {
  const count = new Map<Situation, number>();
  for (const r of rows) count.set(r.situation, (count.get(r.situation) ?? 0) + 1);
  const scaleCount = new Map<ScaleStatus, number>();
  for (const r of rows) if (r.scale_status) scaleCount.set(r.scale_status, (scaleCount.get(r.scale_status) ?? 0) + 1);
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
      {windowDays ? <p className="faint">Calculada com os últimos {windowDays} dias (inclui hoje), seja qual for o período escolhido.</p> : null}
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
      <p className="legend-title" style={{ marginTop: 12 }}>Ciclo de escala (orçamento)</p>
      <p className="faint">
        Quando o orçamento do conjunto ou da campanha sobe, o painel compara o resultado depois do aumento com o de antes.
      </p>
      <ul>
        {SCALE_ORDER.map((k) => {
          const n = scaleCount.get(k) ?? 0;
          const info = SCALE_LABEL[k];
          const what: Record<ScaleStatus, string> = {
            aguarde: `Orçamento subiu há menos de ${settings.scale_wait_hours} h.`,
            pode_subir: `Depois do aumento: ROI a partir de ${settings.roi_scale}% e CPA ${max ? `até ${money(max, true)}` : "dentro do máximo"}.`,
            segure: `Ainda lucra, mas o ROI caiu abaixo de ${settings.roi_scale}% ou o CPA subiu mais de ${settings.scale_cpa_rise_percent}%.`,
            volte: `Depois do aumento: CPA acima do máximo ou prejuízo.`,
          };
          const action: Record<ScaleStatus, string> = {
            aguarde: info.action,
            pode_subir: `Suba mais ~${settings.scale_step_percent}% (o valor sugerido aparece no criativo).`,
            segure: info.action,
            volte: info.action,
          };
          return (
            <li key={k} className={n ? "" : "empty"}>
              <div className="legend-head">
                <span className={`pill ${info.cls}`}>{info.label}</span>
                <span className="legend-count">{n}</span>
              </div>
              <p className="legend-what">{what[k]}</p>
              <p className="legend-action">→ {action[k]}</p>
            </li>
          );
        })}
      </ul>
      <p className="faint">Regras e limites ajustáveis em Configurações.</p>
    </aside>
  );
}
