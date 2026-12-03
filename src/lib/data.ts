import * as store from "./db";
import { demoAds, demoBudgets, demoInsights, demoSales } from "./demo";
import type { AdInfo, AdInsight, Sale, Settings } from "./types";
import type { PageInfo, ProductPage } from "./pages";
import { DEFAULT_SETTINGS } from "./types";
import { unitEconomics } from "./metrics";
import { addDays, localDate } from "./period";
import { buildDecision } from "./decision";
import type { BudgetChange, BudgetObject } from "./scale";

// Escolhe entre banco real e dados de exemplo.
export const isDemo = store.isDemo;

let demoSettings: Settings = { ...DEFAULT_SETTINGS, tax_percent: 6 };

export async function loadSales(since: string, until: string): Promise<Sale[]> {
  return isDemo() ? demoSales(since, until) : store.getSales(since, until);
}

export async function loadInsights(since: string, until: string): Promise<AdInsight[]> {
  return isDemo() ? demoInsights(since, until) : store.getInsights(since, until);
}

export async function loadAds(): Promise<AdInfo[]> {
  return isDemo() ? demoAds() : store.getAds();
}

export async function loadSettings(): Promise<Settings> {
  return isDemo() ? demoSettings : store.getSettings();
}

export async function storeSettings(s: Partial<Settings>) {
  if (isDemo()) {
    demoSettings = { ...demoSettings, ...s };
    return;
  }
  await store.saveSettings(s);
}

let demoPages: PageInfo[] = [
  { key: "meusite.com/oferta-principal", name: "Oferta principal", merge_into: null },
  { key: "meusite.com/oferta-2", name: "Oferta 2", merge_into: null },
];
let demoProductPages: ProductPage[] = [];

export async function loadPagesData(): Promise<store.PagesData> {
  if (isDemo()) return { pages: demoPages, productPages: demoProductPages, needsMigration: false };
  return store.getPagesData();
}

export async function storePagesData(pages: PageInfo[], productPages: ProductPage[], cleared: string[]) {
  if (isDemo()) {
    const byKey = new Map(demoPages.map((p) => [p.key, p]));
    for (const p of pages) byKey.set(p.key, p);
    demoPages = [...byKey.values()];
    const byProd = new Map(demoProductPages.map((p) => [p.product, p]));
    for (const p of productPages) byProd.set(p.product, p);
    for (const c of cleared) byProd.delete(c);
    demoProductPages = [...byProd.values()];
    return;
  }
  await store.savePagesData(pages, productPages, cleared);
}

export async function loadProductNames(): Promise<string[]> {
  if (isDemo()) return ["Método Exemplo"];
  return store.getProductNames();
}

/** Orçamentos atuais e mudanças recentes (ciclo de escala). */
export async function loadBudgets(): Promise<{ budgets: BudgetObject[]; changes: BudgetChange[] }> {
  return isDemo() ? demoBudgets() : store.getBudgets();
}

export async function loadAll(since: string, until: string) {
  const today = localDate(new Date());
  const econSince = addDays(today, -29);
  // dados recentes (35 dias) para CPA máximo, Situação na janela fixa e ciclo de escala
  const recentSince = addDays(today, -34);
  const covers = since <= recentSince && until >= today;
  const [sales, insights, ads, rawSettings, recentSalesQ, recentInsQ, budgetData] = await Promise.all([
    loadSales(since, until),
    loadInsights(since, until),
    loadAds(),
    loadSettings(),
    covers ? Promise.resolve(null) : loadSales(recentSince, today),
    covers ? Promise.resolve(null) : loadInsights(recentSince, today),
    loadBudgets().catch(() => ({ budgets: [], changes: [] })),
  ]);
  const recentSales = recentSalesQ ?? sales.filter((s) => localDate(s.created_at) >= recentSince);
  const recentIns = recentInsQ ?? insights.filter((i) => i.date >= recentSince);
  const economics = unitEconomics(recentSales.filter((s) => localDate(s.created_at) >= econSince), rawSettings);
  const settings = { ...rawSettings, max_cpa: economics.max_cpa };
  const decision = buildDecision(ads, recentIns, recentSales, budgetData.budgets, budgetData.changes, settings);
  return { sales, insights, ads, settings, economics, decision };
}
