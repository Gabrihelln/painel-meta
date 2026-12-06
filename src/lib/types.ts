export type SaleStatus =
  | "paid"
  | "unpaid"
  | "credit_card_declined"
  | "refunded"
  | "chargedback";

export interface Sale {
  id: string;
  /** Plataforma da venda: wiapy (padrão) ou kiwify. */
  platform?: string | null;
  status: SaleStatus | string;
  payment_method: string | null;
  payment_type: string | null;
  amount_cents: number;
  fee_cents: number;
  orderbump_cents: number;
  created_at: string;
  updated_at: string;
  customer_name: string | null;
  customer_email: string | null;
  checkout_id: string | null;
  checkout_title: string | null;
  product_titles: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  ad_id: string | null;
  fbc: string | null;
  fbp: string | null;
  received_at?: string;
}

export interface AdInsight {
  date: string; // YYYY-MM-DD
  ad_id: string;
  account_id: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  adset_id: string | null;
  adset_name: string | null;
  ad_name: string | null;
  spend: number; // reais
  impressions: number;
  reach: number;
  link_clicks: number;
  landing_page_views: number;
  initiate_checkouts: number;
  video_3s_views: number;
  thruplays: number;
  /** Retenção do vídeo: quantos chegaram a 25/50/75/100% (opcionais: bancos antigos não têm). */
  video_p25?: number;
  video_p50?: number;
  video_p75?: number;
  video_p100?: number;
  /** Reproduções do vídeo e tempo médio assistido (segundos), para média ponderada. */
  video_plays?: number;
  video_avg_time?: number;
  /** Compras que o Meta (pixel/API) atribuiu ao anúncio. */
  meta_purchases?: number;
}

export interface AdInfo {
  ad_id: string;
  ad_name: string | null;
  adset_id: string | null;
  campaign_id: string | null;
  status: string | null;
  creative_type: string | null;
  thumbnail_url: string | null;
  /** Link de destino do anúncio (página de vendas). */
  link_url?: string | null;
  /** Últimos 7 dias, segundo o Meta. */
  reach_7d?: number | null;
  frequency_7d?: number | null;
  quality_ranking?: string | null;
  engagement_ranking?: string | null;
  conversion_ranking?: string | null;
}

export interface Settings {
  tax_percent: number;
  /** Imposto/IOF cobrado sobre o gasto em anúncios (% somado ao gasto do Meta). */
  ad_tax_percent: number;
  fixed_cost_per_sale_cents: number;
  min_spend_to_judge: number;
  roi_pause: number;
  roi_attention: number;
  roi_scale: number;
  /** Vendas mínimas no período para um criativo poder ser "Escalar". */
  min_sales_to_scale: number;
  /** Frequência (7 dias) a partir da qual o criativo aparece como "Saturando". */
  frequency_alert: number;
  /** Dias usados para calcular a Situação (janela fixa, independente do filtro de período). */
  decision_window_days: number;
  /** Horas de espera depois de aumentar o orçamento antes de julgar. */
  scale_wait_hours: number;
  /** Aumento sugerido de orçamento (%). */
  scale_step_percent: number;
  /** Quanto o CPA pode subir (%) depois do aumento antes de "Segure o orçamento". */
  scale_cpa_rise_percent: number;
  last_meta_sync_at: string | null;
  last_meta_sync_error: string | null;
  /** CPA máximo (calculado, não é salvo): acima disso cada venda dá prejuízo. */
  max_cpa?: number | null;
}

export const DEFAULT_SETTINGS: Settings = {
  tax_percent: 0,
  ad_tax_percent: 0,
  fixed_cost_per_sale_cents: 0,
  min_spend_to_judge: 100,
  roi_pause: 0,
  roi_attention: 30,
  roi_scale: 100,
  min_sales_to_scale: 3,
  frequency_alert: 3,
  decision_window_days: 3,
  scale_wait_hours: 48,
  scale_step_percent: 20,
  scale_cpa_rise_percent: 20,
  last_meta_sync_at: null,
  last_meta_sync_error: null,
};
