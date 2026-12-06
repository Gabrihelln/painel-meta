import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AdInfo, AdInsight, Sale, Settings } from "./types";
import { DEFAULT_SETTINGS } from "./types";
import type { PageInfo, ProductPage } from "./pages";
import type { BudgetChange, BudgetObject } from "./scale";
import { addDays, startOfLocalDayUtc } from "./period";

let client: SupabaseClient | null = null;

export function isDemo(): boolean {
  return process.env.DEMO_MODE === "1" || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY;
}

/**
 * Aceita "https://xxx.supabase.co", com "/rest/v1" ou barra no final,
 * ou o link do painel "https://supabase.com/dashboard/project/xxx".
 */
export function normalizeSupabaseUrl(raw: string | undefined): string {
  const v = (raw ?? "").trim().replace(/^["'`]+|["'`]+$/g, "");
  if (!v) return "";
  const dash = v.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dash) return `https://${dash[1]}.supabase.co`;
  try {
    return new URL(v.includes("://") ? v : `https://${v}`).origin;
  } catch {
    return v;
  }
}

export function db(): SupabaseClient {
  if (!client) {
    const url = normalizeSupabaseUrl(process.env.SUPABASE_URL);
    const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim().replace(/^["'`]+|["'`]+$/g, "");
    if (!url || !key) throw new Error("SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY não configurados");
    client = createClient(url, key, { auth: { persistSession: false } });
  }
  return client;
}

const PAGE = 1000;
const SALE_COLUMNS =
  "id,status,payment_method,payment_type,amount_cents,fee_cents,orderbump_cents,created_at,updated_at,customer_name,customer_email,checkout_id,checkout_title,product_titles,utm_source,utm_medium,utm_campaign,utm_content,utm_term,ad_id,fbc,fbp,received_at";

/* eslint-disable @typescript-eslint/no-explicit-any */
async function selectAll<T>(build: (from: number, to: number) => PromiseLike<{ data: any; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(`Supabase: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

let salesHavePlatform: boolean | null = null;

export async function getSales(since: string, until: string): Promise<Sale[]> {
  const start = startOfLocalDayUtc(since);
  const end = startOfLocalDayUtc(addDays(until, 1));
  if (salesHavePlatform !== false) {
    try {
      const rows = await selectAll<Sale>((a, b) =>
        db().from("sales").select(SALE_COLUMNS + ",platform").gte("created_at", start).lt("created_at", end)
          .order("created_at", { ascending: false }).range(a, b),
      );
      salesHavePlatform = true;
      return rows;
    } catch (e) {
      // banco ainda sem a coluna "platform" (falta rodar o supabase/schema.sql)
      if (!(e instanceof Error && /platform/.test(e.message))) throw e;
      salesHavePlatform = false;
    }
  }
  return selectAll<Sale>((a, b) =>
    db().from("sales").select(SALE_COLUMNS).gte("created_at", start).lt("created_at", end)
      .order("created_at", { ascending: false }).range(a, b),
  );
}

export async function getInsights(since: string, until: string): Promise<AdInsight[]> {
  const rows = await selectAll<AdInsight>((a, b) =>
    db().from("ad_insights").select("*").gte("date", since).lte("date", until)
      .order("date").order("ad_id").range(a, b),
  );
  return rows.map((r) => ({ ...r, spend: Number(r.spend) }));
}

export async function getAds(): Promise<AdInfo[]> {
  return selectAll<AdInfo>((a, b) => db().from("ads").select("*").order("ad_id").range(a, b));
}

export async function getSettings(): Promise<Settings> {
  const { data, error } = await db().from("settings").select("*").eq("id", 1).maybeSingle();
  if (error) throw new Error(`Supabase: ${error.message}`);
  if (!data) return DEFAULT_SETTINGS;
  return {
    tax_percent: Number(data.tax_percent),
    ad_tax_percent: Number(data.ad_tax_percent ?? 0),
    fixed_cost_per_sale_cents: Number(data.fixed_cost_per_sale_cents),
    min_spend_to_judge: Number(data.min_spend_to_judge),
    roi_pause: Number(data.roi_pause),
    roi_attention: Number(data.roi_attention),
    roi_scale: Number(data.roi_scale),
    min_sales_to_scale: data.min_sales_to_scale != null ? Number(data.min_sales_to_scale) : DEFAULT_SETTINGS.min_sales_to_scale,
    frequency_alert: data.frequency_alert != null ? Number(data.frequency_alert) : DEFAULT_SETTINGS.frequency_alert,
    decision_window_days: data.decision_window_days != null ? Number(data.decision_window_days) : DEFAULT_SETTINGS.decision_window_days,
    scale_wait_hours: data.scale_wait_hours != null ? Number(data.scale_wait_hours) : DEFAULT_SETTINGS.scale_wait_hours,
    scale_step_percent: data.scale_step_percent != null ? Number(data.scale_step_percent) : DEFAULT_SETTINGS.scale_step_percent,
    scale_cpa_rise_percent: data.scale_cpa_rise_percent != null ? Number(data.scale_cpa_rise_percent) : DEFAULT_SETTINGS.scale_cpa_rise_percent,
    last_meta_sync_at: data.last_meta_sync_at,
    last_meta_sync_error: data.last_meta_sync_error,
  };
}

export async function saveSettings(s: Partial<Settings>) {
  const { error } = await db().from("settings").upsert({ id: 1, ...s });
  if (error) throw new Error(`Supabase: ${error.message}`);
}

/** Grava a venda, sem deixar um aviso antigo sobrescrever um mais novo. */
export async function upsertSale(sale: Sale, raw: unknown): Promise<"inserted" | "updated" | "stale"> {
  const { data: existing, error: e1 } = await db().from("sales").select("updated_at").eq("id", sale.id).maybeSingle();
  if (e1) throw new Error(`Supabase: ${e1.message}`);
  if (existing && Date.parse(existing.updated_at) > Date.parse(sale.updated_at)) return "stale";
  const row: Record<string, unknown> = { ...sale, raw, received_at: new Date().toISOString() };
  let { error } = await db().from("sales").upsert(row);
  if (error && /platform/.test(error.message)) {
    delete row.platform; // banco ainda sem a coluna: grava sem ela
    ({ error } = await db().from("sales").upsert(row));
  }
  if (error) throw new Error(`Supabase: ${error.message}`);
  return existing ? "updated" : "inserted";
}

/** Colunas acrescentadas depois da instalação: se o banco ainda não tiver, grava sem elas. */
const OPTIONAL_INSIGHT_COLS = ["video_p25", "video_p50", "video_p75", "video_p100", "video_plays", "video_avg_time", "meta_purchases"];
const OPTIONAL_AD_COLS = ["link_url", "reach_7d", "frequency_7d", "quality_ranking", "engagement_ranking", "conversion_ranking"];
const isMissingColumn = (msg: string, cols: string[]) => cols.some((c) => msg.includes(c));

async function upsertTolerant(table: string, rows: Record<string, unknown>[], onConflict: string, optional: string[]) {
  let strip = false;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((r) => {
      const row = { ...r, updated_at: new Date().toISOString() };
      if (strip) for (const c of optional) delete (row as Record<string, unknown>)[c];
      return row;
    });
    let { error } = await db().from(table).upsert(chunk, { onConflict });
    if (error && !strip && isMissingColumn(error.message, optional)) {
      // banco ainda sem as colunas novas (falta rodar o supabase/schema.sql): grava sem elas
      strip = true;
      for (const r of chunk) for (const c of optional) delete (r as Record<string, unknown>)[c];
      ({ error } = await db().from(table).upsert(chunk, { onConflict }));
    }
    if (error) throw new Error(`Supabase: ${error.message}`);
  }
}

export async function upsertInsights(rows: AdInsight[]) {
  await upsertTolerant("ad_insights", rows as unknown as Record<string, unknown>[], "date,ad_id", OPTIONAL_INSIGHT_COLS);
}

export async function upsertAds(rows: AdInfo[]) {
  await upsertTolerant("ads", rows as unknown as Record<string, unknown>[], "ad_id", OPTIONAL_AD_COLS);
}

// ---------- páginas de venda ----------

export interface PagesData {
  pages: PageInfo[];
  productPages: ProductPage[];
  /** true quando as tabelas novas ainda não existem no banco. */
  needsMigration: boolean;
}

export async function getPagesData(): Promise<PagesData> {
  const [p, pp] = await Promise.all([
    db().from("pages").select("key,name,merge_into"),
    db().from("product_pages").select("product,page_key"),
  ]);
  const missing = (e: { message: string } | null) => Boolean(e && /pages|relation|schema cache|does not exist/i.test(e.message));
  if (missing(p.error) || missing(pp.error)) return { pages: [], productPages: [], needsMigration: true };
  if (p.error) throw new Error(`Supabase: ${p.error.message}`);
  if (pp.error) throw new Error(`Supabase: ${pp.error.message}`);
  return { pages: p.data ?? [], productPages: pp.data ?? [], needsMigration: false };
}

export async function savePagesData(pages: PageInfo[], productPages: ProductPage[], clearedProducts: string[]) {
  if (pages.length) {
    const { error } = await db().from("pages").upsert(pages, { onConflict: "key" });
    if (error) throw new Error(`Supabase: ${error.message}`);
  }
  if (productPages.length) {
    const { error } = await db().from("product_pages").upsert(productPages, { onConflict: "product" });
    if (error) throw new Error(`Supabase: ${error.message}`);
  }
  if (clearedProducts.length) {
    const { error } = await db().from("product_pages").delete().in("product", clearedProducts);
    if (error) throw new Error(`Supabase: ${error.message}`);
  }
}

/** Nomes de produtos que já apareceram nas vendas (para ligar produto → página). */
export async function getProductNames(): Promise<string[]> {
  const names = new Set<string>();
  const rows = await selectAll<{ checkout_title: string | null; product_titles: string | null }>((a, b) =>
    db().from("sales").select("checkout_title,product_titles").range(a, b),
  );
  for (const r of rows) {
    const n = r.checkout_title ?? r.product_titles;
    if (n) names.add(n);
  }
  return [...names].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

export async function utmCoverage(since: string, until: string): Promise<{ total: number; tracked: number; lastSaleAt: string | null }> {
  const sales = await getSales(since, until);
  const paid = sales.filter((s) => s.status === "paid");
  return {
    total: paid.length,
    tracked: paid.filter((s) => s.ad_id).length,
    lastSaleAt: sales[0]?.received_at ?? sales[0]?.created_at ?? null,
  };
}

// ---------- orçamento (ciclo de escala) ----------

const budgetTablesMissing = (e: { message: string } | null) => Boolean(e && /budget_|relation|schema cache|does not exist/i.test(e.message));

/** Grava o orçamento atual e registra uma mudança quando ele for diferente do último conhecido. */
export async function recordBudgets(current: BudgetObject[]): Promise<number> {
  const { data: state, error } = await db().from("budget_state").select("object_id,budget");
  if (budgetTablesMissing(error)) return 0; // falta rodar o supabase/schema.sql
  if (error) throw new Error(`Supabase: ${error.message}`);
  const known = new Map((state ?? []).map((r: { object_id: string; budget: number | null }) => [r.object_id, r.budget == null ? null : Number(r.budget)]));
  const now = new Date().toISOString();
  const changes = current
    .filter((c) => known.has(c.object_id) && known.get(c.object_id) !== c.budget)
    .map((c) => ({ object_id: c.object_id, level: c.level, name: c.name, changed_at: now, old_budget: known.get(c.object_id), new_budget: c.budget }));
  if (changes.length) {
    const { error: e1 } = await db().from("budget_changes").insert(changes);
    if (e1) throw new Error(`Supabase: ${e1.message}`);
  }
  for (let i = 0; i < current.length; i += 500) {
    const { error: e2 } = await db().from("budget_state").upsert(
      current.slice(i, i + 500).map((c) => ({ ...c, updated_at: now })), { onConflict: "object_id" });
    if (e2) throw new Error(`Supabase: ${e2.message}`);
  }
  return changes.length;
}

export async function getBudgets(): Promise<{ budgets: BudgetObject[]; changes: BudgetChange[] }> {
  const since = new Date(Date.now() - 60 * 86400_000).toISOString();
  const [st, ch] = await Promise.all([
    db().from("budget_state").select("object_id,level,name,budget"),
    db().from("budget_changes").select("object_id,level,name,changed_at,old_budget,new_budget").gte("changed_at", since).order("changed_at"),
  ]);
  if (budgetTablesMissing(st.error) || budgetTablesMissing(ch.error)) return { budgets: [], changes: [] };
  if (st.error) throw new Error(`Supabase: ${st.error.message}`);
  if (ch.error) throw new Error(`Supabase: ${ch.error.message}`);
  const num = (v: unknown) => (v == null ? null : Number(v));
  return {
    budgets: (st.data ?? []).map((r) => ({ ...r, budget: num(r.budget) })) as BudgetObject[],
    changes: (ch.data ?? []).map((r) => ({ ...r, old_budget: num(r.old_budget), new_budget: num(r.new_budget) })) as BudgetChange[],
  };
}
