import type { AdInfo, AdInsight } from "./types";
import { extractCreativeLink } from "./pages";

/* eslint-disable @typescript-eslint/no-explicit-any */

const INSIGHT_FIELDS = [
  "account_id", "campaign_id", "campaign_name", "adset_id", "adset_name", "ad_id", "ad_name",
  "spend", "impressions", "reach", "inline_link_clicks", "actions", "video_thruplay_watched_actions",
  "video_p25_watched_actions", "video_p50_watched_actions", "video_p75_watched_actions", "video_p100_watched_actions",
  "video_play_actions", "video_avg_time_watched_actions",
].join(",");

/** Campos dos últimos 7 dias por anúncio (frequência e rankings não podem ser somados por dia). */
const STATS_7D_FIELDS = "ad_id,reach,frequency,quality_ranking,engagement_rate_ranking,conversion_rate_ranking";

function actionValue(list: any[] | undefined, types: string[]): number {
  if (!Array.isArray(list)) return 0;
  for (const type of types) {
    const hit = list.find((a) => a?.action_type === type);
    if (hit) return Math.round(Number(hit.value) || 0);
  }
  return 0;
}

/** Converte uma linha da API de Insights do Meta para a tabela `ad_insights`. */
export function parseInsightRow(r: any): AdInsight {
  return {
    date: String(r.date_start),
    ad_id: String(r.ad_id),
    account_id: r.account_id ? String(r.account_id) : null,
    campaign_id: r.campaign_id ? String(r.campaign_id) : null,
    campaign_name: r.campaign_name ?? null,
    adset_id: r.adset_id ? String(r.adset_id) : null,
    adset_name: r.adset_name ?? null,
    ad_name: r.ad_name ?? null,
    spend: Math.round((Number(r.spend) || 0) * 100) / 100,
    impressions: Number(r.impressions) || 0,
    reach: Number(r.reach) || 0,
    link_clicks: Number(r.inline_link_clicks) || 0,
    landing_page_views: actionValue(r.actions, ["landing_page_view", "omni_landing_page_view"]),
    initiate_checkouts: actionValue(r.actions, [
      "initiate_checkout", "omni_initiated_checkout", "offsite_conversion.fb_pixel_initiate_checkout",
    ]),
    video_3s_views: actionValue(r.actions, ["video_view"]),
    thruplays: actionValue(r.video_thruplay_watched_actions, ["video_view"]),
    video_p25: actionValue(r.video_p25_watched_actions, ["video_view"]),
    video_p50: actionValue(r.video_p50_watched_actions, ["video_view"]),
    video_p75: actionValue(r.video_p75_watched_actions, ["video_view"]),
    video_p100: actionValue(r.video_p100_watched_actions, ["video_view"]),
    video_plays: actionValue(r.video_play_actions, ["video_view"]),
    video_avg_time: Number((r.video_avg_time_watched_actions ?? []).find((a: any) => a?.action_type === "video_view")?.value) || 0,
    meta_purchases: actionValue(r.actions, ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"]),
  };
}

export function parseAdRow(r: any): AdInfo {
  const c = r.creative ?? {};
  const objectType = String(c.object_type ?? "").toUpperCase();
  const type: string | null =
    c.video_id || objectType === "VIDEO" ? "video" : objectType ? "image" : null;
  return {
    ad_id: String(r.id),
    ad_name: r.name ?? null,
    adset_id: r.adset_id ? String(r.adset_id) : null,
    campaign_id: r.campaign_id ? String(r.campaign_id) : null,
    status: r.effective_status ?? null,
    creative_type: type,
    thumbnail_url: c.thumbnail_url ?? c.image_url ?? null,
    link_url: extractCreativeLink(c),
  };
}

export interface MetaConfig {
  token: string;
  accounts: string[];
  version: string;
}

/** Remove aspas, espaços, quebras de linha e prefixos colados por engano junto com o token. */
export function cleanToken(raw: string | undefined): string {
  let v = (raw ?? "").trim();
  v = v.replace(/^META_ACCESS_TOKEN\s*=\s*/i, "").replace(/^Bearer\s+/i, "");
  v = v.replace(/^["'`]+|["'`]+$/g, "");
  return v.replace(/\s+/g, "");
}

/** Descreve o token sem expô-lo (para mensagens de erro). */
export function tokenHint(token: string): string {
  return `token recebido pelo painel: começa com "${token.slice(0, 3)}", ${token.length} caracteres`;
}

/**
 * Aceita "act_123", "123", "act=123" (copiado da URL do Gerenciador) ou uma URL inteira.
 * Várias contas separadas por vírgula, ponto e vírgula ou espaço.
 */
export function parseAccountIds(raw: string | undefined): string[] {
  const ids = (raw ?? "")
    .split(/[,;\s]+/)
    .map((s) => s.match(/(\d{6,})/)?.[1])
    .filter((s): s is string => Boolean(s));
  return [...new Set(ids)].map((id) => `act_${id}`);
}

export function metaConfigFromEnv(): MetaConfig | null {
  const token = cleanToken(process.env.META_ACCESS_TOKEN);
  const accounts = parseAccountIds(process.env.META_AD_ACCOUNT_IDS);
  if (!token || accounts.length === 0) return null;
  return { token, accounts, version: process.env.META_API_VERSION?.trim() || "v24.0" };
}

async function getAllPages(url: string, token: string): Promise<any[]> {
  const out: any[] = [];
  let next: string | null = url;
  let guard = 0;
  while (next && guard++ < 50) {
    const res: Response = await fetch(next, { cache: "no-store" });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || json.error) {
      const msg = json?.error?.message ?? `HTTP ${res.status}`;
      const hint = /token/i.test(msg) ? ` (${tokenHint(token)})` : "";
      throw new Error(`Meta API: ${msg}${hint}`);
    }
    out.push(...(json.data ?? []));
    next = json.paging?.next ?? null;
  }
  return out;
}

export async function fetchInsights(cfg: MetaConfig, since: string, until: string): Promise<AdInsight[]> {
  const rows: AdInsight[] = [];
  for (const acc of cfg.accounts) {
    const params = new URLSearchParams({
      level: "ad",
      fields: INSIGHT_FIELDS,
      time_range: JSON.stringify({ since, until }),
      time_increment: "1",
      limit: "500",
      access_token: cfg.token,
    });
    const data = await getAllPages(`https://graph.facebook.com/${cfg.version}/${acc}/insights?${params}`, cfg.token);
    rows.push(...data.map(parseInsightRow));
  }
  return rows;
}

export async function fetchAds(cfg: MetaConfig): Promise<AdInfo[]> {
  const out: AdInfo[] = [];
  const FULL = "id,name,effective_status,adset_id,campaign_id,creative{thumbnail_url,image_url,object_type,video_id,link_url,object_story_spec,asset_feed_spec{link_urls}}";
  const BASIC = "id,name,effective_status,adset_id,campaign_id,creative{thumbnail_url,image_url,object_type,video_id}";
  for (const acc of cfg.accounts) {
    const url = (fields: string) =>
      `https://graph.facebook.com/${cfg.version}/${acc}/ads?${new URLSearchParams({ fields, limit: "200", access_token: cfg.token })}`;
    let data: any[];
    try {
      data = await getAllPages(url(FULL), cfg.token);
    } catch (e) {
      // se o Meta recusar os campos do link de destino, segue sem eles (sem quebrar a sincronização)
      console.warn("Meta ads: buscando sem link de destino:", e instanceof Error ? e.message : e);
      data = await getAllPages(url(BASIC), cfg.token);
    }
    out.push(...data.map(parseAdRow));
  }
  return out;
}

export interface AdStats7d {
  reach_7d: number | null;
  frequency_7d: number | null;
  quality_ranking: string | null;
  engagement_ranking: string | null;
  conversion_ranking: string | null;
}

/** Alcance, frequência e rankings dos últimos 7 dias, por anúncio. */
export async function fetchStats7d(cfg: MetaConfig): Promise<Map<string, AdStats7d>> {
  const out = new Map<string, AdStats7d>();
  for (const acc of cfg.accounts) {
    const params = new URLSearchParams({
      level: "ad", fields: STATS_7D_FIELDS, date_preset: "last_7d", limit: "500", access_token: cfg.token,
    });
    const data = await getAllPages(`https://graph.facebook.com/${cfg.version}/${acc}/insights?${params}`, cfg.token);
    for (const r of data) {
      out.set(String(r.ad_id), {
        reach_7d: r.reach != null ? Number(r.reach) : null,
        frequency_7d: r.frequency != null ? Math.round(Number(r.frequency) * 100) / 100 : null,
        quality_ranking: r.quality_ranking ?? null,
        engagement_ranking: r.engagement_rate_ranking ?? null,
        conversion_ranking: r.conversion_rate_ranking ?? null,
      });
    }
  }
  return out;
}

/** Orçamento diário atual de conjuntos (ABO) e campanhas (CBO). Valores do Meta vêm em centavos. */
export async function fetchBudgets(cfg: MetaConfig): Promise<import("./scale").BudgetObject[]> {
  const out: import("./scale").BudgetObject[] = [];
  const toReais = (v: unknown) => (v != null && v !== "" ? Math.round(Number(v)) / 100 : null);
  for (const acc of cfg.accounts) {
    const q = (fields: string) => new URLSearchParams({ fields, limit: "500", access_token: cfg.token });
    const [sets, camps] = await Promise.all([
      getAllPages(`https://graph.facebook.com/${cfg.version}/${acc}/adsets?${q("id,name,daily_budget")}`, cfg.token),
      getAllPages(`https://graph.facebook.com/${cfg.version}/${acc}/campaigns?${q("id,name,daily_budget")}`, cfg.token),
    ]);
    for (const x of sets) out.push({ object_id: String(x.id), level: "adset", name: x.name ?? null, budget: toReais(x.daily_budget) });
    for (const x of camps) out.push({ object_id: String(x.id), level: "campaign", name: x.name ?? null, budget: toReais(x.daily_budget) });
  }
  return out;
}
