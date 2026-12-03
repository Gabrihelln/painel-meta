// Dados de decisão: Situação numa janela fixa (últimos N dias) + ciclo de escala por orçamento.
// Independe do filtro de período da tela, para a etiqueta não oscilar (ex.: "Hoje" de manhã).
import { groupBy, type Level, type Row, type Situation } from "./metrics";
import { addDays, localDate } from "./period";
import { computeScale, type BudgetChange, type BudgetObject, type ScaleInfo } from "./scale";
import type { AdInfo, AdInsight, Sale, Settings } from "./types";

export interface Decision {
  windowDays: number;
  situations: Record<Level, Map<string, Situation>>;
  scale: Map<string, ScaleInfo>;
}

export function buildDecision(
  ads: AdInfo[],
  insights: AdInsight[], // últimos ~35 dias
  sales: Sale[], // últimos ~35 dias
  budgets: BudgetObject[],
  changes: BudgetChange[],
  settings: Settings,
  now = new Date(),
): Decision {
  const days = Math.max(1, settings.decision_window_days || 3);
  const today = localDate(now);
  const since = addDays(today, -(days - 1));
  const wIns = insights.filter((i) => i.date >= since);
  const wSales = sales.filter((s) => localDate(s.created_at) >= since);
  const situations = {} as Record<Level, Map<string, Situation>>;
  for (const level of ["campanha", "conjunto", "anuncio"] as Level[]) {
    situations[level] = new Map(groupBy(level, wIns, wSales, ads, settings).map((r) => [r.id, r.situation]));
  }
  const scale = computeScale(ads, new Map(budgets.map((b) => [b.object_id, b])), changes, insights, sales, settings, now);
  return { windowDays: days, situations, scale };
}

/** Aplica a Situação da janela e as informações de escala nas linhas da tabela. */
export function applyDecision<T extends Row>(rows: T[], level: Level, d: Decision) {
  return rows.map((r) => {
    const sc = level === "anuncio" ? d.scale.get(r.id) : undefined;
    return {
      ...r,
      situation_period: r.situation,
      situation: d.situations[level].get(r.id) ?? r.situation,
      scale_status: sc?.status ?? null,
      scale_budget: sc?.budget ?? null,
      scale_info: sc ?? null,
    };
  });
}
