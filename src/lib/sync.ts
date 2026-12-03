import { fetchAds, fetchBudgets, fetchInsights, fetchStats7d, metaConfigFromEnv, type AdStats7d } from "./meta";
import { recordBudgets, saveSettings, upsertAds, upsertInsights } from "./db";
import { addDays, localDate } from "./period";

export interface SyncResult {
  ok: boolean;
  since?: string;
  until?: string;
  insights?: number;
  ads?: number;
  error?: string;
}

/** Busca no Meta os últimos `days` dias (por anúncio, por dia) e grava no banco. */
export async function syncMeta(days = 3): Promise<SyncResult> {
  const cfg = metaConfigFromEnv();
  if (!cfg) return { ok: false, error: "META_ACCESS_TOKEN ou META_AD_ACCOUNT_IDS não configurados" };
  const until = localDate(new Date());
  const since = addDays(until, -(Math.min(Math.max(days, 1), 90) - 1));
  try {
    const [insights, ads, stats] = await Promise.all([
      fetchInsights(cfg, since, until),
      fetchAds(cfg),
      // frequência e rankings: se o Meta recusar, segue sem eles
      fetchStats7d(cfg).catch((e) => {
        console.warn("Meta 7 dias:", e instanceof Error ? e.message : e);
        return new Map<string, AdStats7d>();
      }),
    ]);
    await upsertInsights(insights);
    const empty: AdStats7d = { reach_7d: null, frequency_7d: null, quality_ranking: null, engagement_ranking: null, conversion_ranking: null };
    await upsertAds(stats.size ? ads.map((a) => ({ ...a, ...(stats.get(a.ad_id) ?? empty) })) : ads);
    // orçamento diário: guarda o histórico para o ciclo de escala (se falhar, não derruba a sincronização)
    try {
      await recordBudgets(await fetchBudgets(cfg));
    } catch (e) {
      console.warn("orçamentos:", e instanceof Error ? e.message : e);
    }
    await saveSettings({ last_meta_sync_at: new Date().toISOString(), last_meta_sync_error: null });
    return { ok: true, since, until, insights: insights.length, ads: ads.length };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await saveSettings({ last_meta_sync_error: error }).catch(() => {});
    return { ok: false, since, until, error };
  }
}
