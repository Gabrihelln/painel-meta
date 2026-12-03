// Ciclo de escala: detecta aumentos de orçamento e compara o desempenho antes × depois.
import type { AdInfo, AdInsight, Sale, Settings } from "./types";
import { addInsight, addSale, derive, emptyTotals, finish } from "./metrics";
import { addDays, localDate } from "./period";

export interface BudgetObject {
  object_id: string;
  level: "adset" | "campaign";
  name: string | null;
  budget: number | null; // reais por dia
}

export interface BudgetChange {
  object_id: string;
  level: string;
  name: string | null;
  changed_at: string;
  old_budget: number | null;
  new_budget: number | null;
}

export type ScaleStatus = "aguarde" | "pode_subir" | "segure" | "volte";

export const SCALE_LABEL: Record<ScaleStatus, { label: string; cls: string; action: string }> = {
  aguarde: { label: "Escalando · aguarde", cls: "blue", action: "Não mexa: o Meta ainda está se ajustando ao novo orçamento." },
  pode_subir: { label: "Escalando · pode subir", cls: "green", action: "Suba o orçamento mais um pouco." },
  segure: { label: "Segure o orçamento", cls: "amber", action: "Não suba mais: mantenha o orçamento atual." },
  volte: { label: "Volte o orçamento", cls: "red", action: "Volte ao orçamento anterior." },
};

export interface Period {
  spend: number;
  sales: number;
  revenue: number;
  profit: number;
  roi: number | null;
  cpa: number | null;
  days: number;
  sales_per_day: number;
}

export interface ScaleInfo {
  owner_id: string;
  owner_level: "adset" | "campaign";
  owner_name: string | null;
  budget: number | null;
  status: ScaleStatus | null; // null = não está em escala
  changed_at: string | null;
  old_budget: number | null;
  new_budget: number | null;
  suggested_budget: number | null;
  hours_since: number | null;
  before: Period | null;
  after: Period | null;
  history: { at: string; old: number | null; new: number | null }[];
}

/** Dono do orçamento do anúncio: o conjunto (ABO) se tiver orçamento, senão a campanha (CBO). */
export function budgetOwner(ad: AdInfo, budgets: Map<string, BudgetObject>): BudgetObject | null {
  const set = ad.adset_id ? budgets.get(ad.adset_id) : undefined;
  if (set && set.budget != null) return set;
  const camp = ad.campaign_id ? budgets.get(ad.campaign_id) : undefined;
  if (camp && camp.budget != null) return camp;
  return null;
}

function period(ins: AdInsight[], sales: Sale[], s: Settings, days: number): Period {
  const t = emptyTotals();
  ins.forEach((i) => addInsight(t, i, s));
  sales.forEach((x) => addSale(t, x, s));
  finish(t);
  const d = derive(t);
  return {
    spend: t.spend, sales: t.sales, revenue: t.revenue, profit: t.profit, roi: d.roi, cpa: d.cpa,
    days, sales_per_day: days > 0 ? t.sales / days : 0,
  };
}

/**
 * Calcula a etiqueta de escala de cada dono de orçamento (conjunto ou campanha) e devolve por anúncio.
 * `insights` e `sales` devem cobrir os últimos ~35 dias.
 */
export function computeScale(
  ads: AdInfo[],
  budgets: Map<string, BudgetObject>,
  changes: BudgetChange[],
  insights: AdInsight[],
  sales: Sale[],
  s: Settings,
  now = new Date(),
): Map<string, ScaleInfo> {
  const today = localDate(now);
  const ownerOfAd = new Map<string, BudgetObject>();
  for (const a of ads) {
    const o = budgetOwner(a, budgets);
    if (o) ownerOfAd.set(a.ad_id, o);
  }
  const adsOf = new Map<string, Set<string>>();
  for (const [adId, o] of ownerOfAd) {
    if (!adsOf.has(o.object_id)) adsOf.set(o.object_id, new Set());
    adsOf.get(o.object_id)!.add(adId);
  }
  const byOwner = new Map<string, BudgetChange[]>();
  for (const c of changes) {
    if (!byOwner.has(c.object_id)) byOwner.set(c.object_id, []);
    byOwner.get(c.object_id)!.push(c);
  }

  const result = new Map<string, ScaleInfo>();
  const maxCpa = s.max_cpa && s.max_cpa > 0 ? s.max_cpa : null;
  const window = Math.max(1, s.decision_window_days || 3);

  for (const [ownerId, adIds] of adsOf) {
    const owner = budgets.get(ownerId)!;
    const hist = (byOwner.get(ownerId) ?? []).sort((a, b) => a.changed_at.localeCompare(b.changed_at));
    const last = hist.at(-1) ?? null;
    let info: ScaleInfo = {
      owner_id: ownerId, owner_level: owner.level, owner_name: owner.name, budget: owner.budget,
      status: null, changed_at: null, old_budget: null, new_budget: null, suggested_budget: null,
      hours_since: null, before: null, after: null,
      history: hist.map((h) => ({ at: h.changed_at, old: h.old_budget, new: h.new_budget })),
    };

    const isIncrease = last && last.old_budget != null && last.new_budget != null && last.new_budget > last.old_budget;
    const changeDay = last ? localDate(last.changed_at) : null;
    // em escala: último ajuste foi um aumento nos últimos 30 dias
    if (isIncrease && changeDay && changeDay >= addDays(today, -30)) {
      const hours = (now.getTime() - Date.parse(last!.changed_at)) / 3600_000;
      const ownIns = insights.filter((i) => adIds.has(i.ad_id));
      const ownSales = sales.filter((x) => x.ad_id && adIds.has(x.ad_id));
      const beforeSince = addDays(changeDay, -window);
      const beforeUntil = addDays(changeDay, -1);
      const before = period(
        ownIns.filter((i) => i.date >= beforeSince && i.date <= beforeUntil),
        ownSales.filter((x) => { const d = localDate(x.created_at); return d >= beforeSince && d <= beforeUntil; }),
        s, window,
      );
      const afterDays = Math.max(1, Math.round((Date.parse(today) - Date.parse(changeDay)) / 86400_000) + 1);
      const after = period(
        ownIns.filter((i) => i.date >= changeDay),
        ownSales.filter((x) => localDate(x.created_at) >= changeDay),
        s, afterDays,
      );

      let status: ScaleStatus;
      const waitH = s.scale_wait_hours ?? 48;
      const rise = (s.scale_cpa_rise_percent ?? 20) / 100;
      if (hours < waitH) status = "aguarde";
      else if (
        (after.sales === 0 && maxCpa && after.spend >= 2 * maxCpa) ||
        (after.cpa != null && maxCpa && after.cpa > maxCpa) ||
        (after.roi != null && after.roi < s.roi_pause)
      ) status = "volte";
      else if (
        after.sales === 0 ||
        (after.roi != null && after.roi < s.roi_scale) ||
        (before.cpa != null && after.cpa != null && after.cpa > before.cpa * (1 + rise))
      ) status = "segure";
      else status = "pode_subir";

      const step = (s.scale_step_percent ?? 20) / 100;
      info = {
        ...info,
        status,
        changed_at: last!.changed_at,
        old_budget: last!.old_budget,
        new_budget: last!.new_budget,
        hours_since: hours,
        before,
        after,
        suggested_budget:
          status === "pode_subir" && owner.budget ? Math.round(owner.budget * (1 + step)) :
          status === "volte" ? last!.old_budget : null,
      };
    }
    for (const adId of adIds) result.set(adId, info);
  }
  return result;
}
