import { describe, expect, it } from "vitest";
import { extractAdId, parseWiapyPayload } from "./wiapy";
import { cleanToken, parseAccountIds, parseInsightRow, tokenHint } from "./meta";
import { groupBy, summarize } from "./metrics";
import { localDate, parsePeriod, startOfLocalDayUtc } from "./period";
import { normalizeSupabaseUrl } from "./db";
import { adStatusKey } from "./adStatus";
import { checkHeaderToken, checkPassword, cleanSecret } from "./auth";
import { DEFAULT_SETTINGS, type AdInsight, type Sale } from "./types";

// Exemplo da documentação da Wiapy (corrigido para JSON válido).
const sample = {
  payment: {
    id: "680bb49dcc58d1620569cb2e", status: "paid", amount: 1770, payment_method: "pix", type: "payment",
    installments: 0, pix_boleto: { code: "x", url: "y" }, fee: 190,
    dt_create: "2025-04-25T16:13:17.284Z", dt_update: "2025-04-25T16:13:17.284Z",
  },
  subscription: {},
  customer: { id: "c1", name: "Thay", email: "thay@wiapy.com", mobile_phone: "(11) 99999-9999", document: "1" },
  checkout: { id: "chk", title: "Produto teste", amount: 990, orderbump: [{ id: "ob", title: "Orderbump teste", amount: 780 }] },
  products: [{ id: "p1", title: "Nome do meu produto 1", type: "Curso Online", itens: [] }],
  tracking: { ip: null, useragent: null, fbc: null, fbp: null, utm_source: "meta", utm_medium: "paid", utm_campaign: "Camp", utm_content: "120212345678900123", utm_term: null },
};

describe("wiapy", () => {
  it("lê uma venda", () => {
    const r = parseWiapyPayload(sample);
    expect(r.kind).toBe("sale");
    if (r.kind !== "sale") return;
    expect(r.sale.id).toBe("680bb49dcc58d1620569cb2e");
    expect(r.sale.amount_cents).toBe(1770);
    expect(r.sale.fee_cents).toBe(190);
    expect(r.sale.orderbump_cents).toBe(780);
    expect(r.sale.ad_id).toBe("120212345678900123");
    expect(r.sale.customer_name).toBe("Thay");
  });

  it("ignora carrinho abandonado", () => {
    const r = parseWiapyPayload({ payment: null, customer: { name: "Thay" }, checkout: { id: "x" } });
    expect(r.kind).toBe("ignored");
  });

  it("extrai id do anúncio de vários formatos", () => {
    expect(extractAdId("120212345678900123")).toBe("120212345678900123");
    expect(extractAdId("Vídeo 03|120212345678900123")).toBe("120212345678900123");
    expect(extractAdId("criativo-azul")).toBeNull();
    expect(extractAdId(null)).toBeNull();
  });
});

describe("meta", () => {
  it("limpa o token colado com aspas, espaços ou prefixo", () => {
    expect(cleanToken('  "EAAabc123"  ')).toBe("EAAabc123");
    expect(cleanToken("META_ACCESS_TOKEN=EAAabc\n123")).toBe("EAAabc123");
    expect(cleanToken("Bearer EAAabc123")).toBe("EAAabc123");
  });

  it("aceita o id da conta em vários formatos", () => {
    expect(parseAccountIds("act=1079553007768101")).toEqual(["act_1079553007768101"]);
    expect(parseAccountIds("act_111111111, 222222222")).toEqual(["act_111111111", "act_222222222"]);
    expect(parseAccountIds("https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=333333333&nav=x")).toEqual(["act_333333333"]);
    expect(parseAccountIds("")).toEqual([]);
    expect(tokenHint("EAAabc123")).toContain('"EAA", 9 caracteres');
  });

  it("converte uma linha de insights", () => {
    const row = parseInsightRow({
      date_start: "2026-11-27", ad_id: "9", campaign_id: "1", adset_id: "2", ad_name: "A",
      spend: "12.345", impressions: "1000", reach: "800", inline_link_clicks: "25",
      actions: [{ action_type: "landing_page_view", value: "20" }, { action_type: "video_view", value: "300" }, { action_type: "initiate_checkout", value: "4" }],
      video_thruplay_watched_actions: [{ action_type: "video_view", value: "120" }],
    });
    expect(row.spend).toBe(12.35);
    expect(row.landing_page_views).toBe(20);
    expect(row.video_3s_views).toBe(300);
    expect(row.thruplays).toBe(120);
    expect(row.initiate_checkouts).toBe(4);
  });
});

describe("métricas", () => {
  const ins: AdInsight[] = [
    { date: "2026-11-27", ad_id: "a1", account_id: null, campaign_id: "c1", campaign_name: "C1", adset_id: "s1", adset_name: "S1", ad_name: "Ad 1", spend: 100, impressions: 10000, reach: 0, link_clicks: 200, landing_page_views: 150, initiate_checkouts: 20, video_3s_views: 3000, thruplays: 0 },
    { date: "2026-11-27", ad_id: "a2", account_id: null, campaign_id: "c1", campaign_name: "C1", adset_id: "s1", adset_name: "S1", ad_name: "Ad 2", spend: 200, impressions: 10000, reach: 0, link_clicks: 50, landing_page_views: 30, initiate_checkouts: 2, video_3s_views: 0, thruplays: 0 },
  ];
  const sale = (id: string, ad: string | null, status = "paid"): Sale => ({
    id, status, payment_method: "pix", payment_type: "payment", amount_cents: 10000, fee_cents: 500, orderbump_cents: 0,
    created_at: "2026-11-27T15:00:00Z", updated_at: "2026-11-27T15:00:00Z", customer_name: null, customer_email: null,
    checkout_id: null, checkout_title: null, product_titles: null, utm_source: null, utm_medium: null, utm_campaign: null,
    utm_content: ad, utm_term: null, ad_id: ad, fbc: null, fbp: null,
  });
  const sales = [sale("1", "a1"), sale("2", "a1"), sale("3", "a1"), sale("4", null), sale("5", "a2", "unpaid")];
  const settings = { ...DEFAULT_SETTINGS, tax_percent: 10 };

  it("resume o período", () => {
    const t = summarize(ins, sales, settings);
    expect(t.sales).toBe(4);
    expect(t.revenue).toBe(400);
    // 400 - 20 taxa - 40 imposto - 300 gasto
    expect(t.profit).toBeCloseTo(40);
    expect(t.roas).toBeCloseTo(400 / 300);
  });

  it("agrupa por anúncio com situação", () => {
    const rows = groupBy("anuncio", ins, sales, [], settings);
    const a1 = rows.find((r) => r.id === "a1")!;
    const a2 = rows.find((r) => r.id === "a2")!;
    expect(a1.sales).toBe(3);
    expect(a1.profit).toBeCloseTo(300 - 15 - 30 - 100);
    expect(a1.situation).toBe("escalar"); // ROI 155%
    expect(a1.hook).toBeCloseTo(30);
    expect(a2.situation).toBe("pausar");
    const camp = groupBy("campanha", ins, sales, [], settings);
    expect(camp).toHaveLength(1);
    expect(camp[0].spend).toBe(300);
  });
});

describe("datas", () => {
  it("usa o fuso de São Paulo", () => {
    expect(localDate("2026-11-28T02:30:00Z")).toBe("2026-11-27");
    expect(startOfLocalDayUtc("2026-11-27")).toBe("2026-11-27T03:00:00.000Z");
    const r = parsePeriod({ periodo: "7d" }, new Date("2026-11-27T12:00:00Z"));
    expect(r.since).toBe("2026-11-21");
    expect(r.until).toBe("2026-11-27");
    const now = new Date("2026-11-27T12:00:00Z");
    const all = parsePeriod({ periodo: "todos" }, now);
    expect(all.since).toBe("2000-01-01");
    expect(all.until).toBe("2026-11-27");
    const c = parsePeriod({ periodo: "personalizado", de: "2026-11-20", ate: "2026-11-05" }, now);
    expect([c.since, c.until]).toEqual(["2026-11-05", "2026-11-20"]);
    expect(c.label).toBe("05/11/2026 a 20/11/2026");
    expect(c.query).toBe("periodo=personalizado&de=2026-11-05&ate=2026-11-20");
    expect(parsePeriod({ periodo: "personalizado", de: "lixo" }, now).key).toBe("hoje");
  });
});

describe("supabase", () => {
  it("normaliza o endereço do projeto", () => {
    expect(normalizeSupabaseUrl("https://abcd.supabase.co/rest/v1/")).toBe("https://abcd.supabase.co");
    expect(normalizeSupabaseUrl(" https://abcd.supabase.co/ ")).toBe("https://abcd.supabase.co");
    expect(normalizeSupabaseUrl("https://supabase.com/dashboard/project/abcd/settings/api")).toBe("https://abcd.supabase.co");
    expect(normalizeSupabaseUrl("abcd.supabase.co")).toBe("https://abcd.supabase.co");
  });
});

describe("login", () => {
  it("ignora aspas e espaços em volta da senha", () => {
    process.env.PAINEL_SENHA = ' "Minha Senha#1" ';
    expect(cleanSecret(process.env.PAINEL_SENHA)).toBe("Minha Senha#1");
    expect(checkPassword("Minha Senha#1")).toBe(true);
    expect(checkPassword("Minha Senha#1 ")).toBe(true);
    expect(checkPassword("minha senha#1")).toBe(false);
    delete process.env.PAINEL_SENHA;
    expect(checkPassword("qualquer")).toBe(false);
  });

  it("confere tokens de header", () => {
    expect(checkHeaderToken("Bearer abc", '"abc"')).toBe(true);
    expect(checkHeaderToken("abc", "abc")).toBe(true);
    expect(checkHeaderToken("abd", "abc")).toBe(false);
    expect(checkHeaderToken(null, "abc")).toBe(false);
  });
});

describe("status do anúncio", () => {
  it("traduz o effective_status do Meta", () => {
    expect(adStatusKey("ACTIVE")).toBe("ativo");
    expect(adStatusKey("CAMPAIGN_PAUSED")).toBe("pausado");
    expect(adStatusKey("ADSET_PAUSED")).toBe("pausado");
    expect(adStatusKey("DISAPPROVED")).toBe("reprovado");
    expect(adStatusKey("PENDING_REVIEW")).toBe("analise");
    expect(adStatusKey(null)).toBe("desconhecido");
  });
});

describe("imposto sobre o gasto em anúncios", () => {
  it("entra no lucro e no ROI", () => {
    const ins: AdInsight[] = [{ date: "2026-11-27", ad_id: "a", account_id: null, campaign_id: "c", campaign_name: "C", adset_id: "s", adset_name: "S", ad_name: "A", spend: 100, impressions: 1000, reach: 0, link_clicks: 10, landing_page_views: 5, initiate_checkouts: 1, video_3s_views: 0, thruplays: 0 }];
    const s: Sale = { id: "1", status: "paid", payment_method: "pix", payment_type: "payment", amount_cents: 20000, fee_cents: 0, orderbump_cents: 0, created_at: "2026-11-27T15:00:00Z", updated_at: "2026-11-27T15:00:00Z", customer_name: null, customer_email: null, checkout_id: null, checkout_title: null, product_titles: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_content: "a", utm_term: null, ad_id: "a", fbc: null, fbp: null };
    const t = summarize(ins, [s], { ...DEFAULT_SETTINGS, ad_tax_percent: 10 });
    expect(t.ad_taxes).toBeCloseTo(10);
    expect(t.profit).toBeCloseTo(200 - 100 - 10);
    expect(t.roi).toBeCloseTo((90 / 110) * 100);
    expect(t.roas).toBeCloseTo(2); // ROAS continua igual ao do Meta (faturamento ÷ gasto)
  });
});

describe("páginas de venda", () => {
  it("normaliza o endereço da página", async () => {
    const { normalizePageUrl } = await import("./pages");
    expect(normalizePageUrl("https://www.MeuSite.com/decisoes/?utm_source=x")).toBe("meusite.com/decisoes");
    expect(normalizePageUrl("meusite.com")).toBe("meusite.com");
    expect(normalizePageUrl("")).toBeNull();
  });

  it("acha o link de destino no criativo", async () => {
    const { extractCreativeLink } = await import("./pages");
    expect(extractCreativeLink({ object_story_spec: { link_data: { link: "https://a.com/x" } } })).toBe("https://a.com/x");
    expect(extractCreativeLink({ object_story_spec: { video_data: { call_to_action: { value: { link: "https://a.com/v" } } } } })).toBe("https://a.com/v");
    expect(extractCreativeLink({ asset_feed_spec: { link_urls: [{ website_url: "https://a.com/d" }] } })).toBe("https://a.com/d");
    expect(extractCreativeLink({ object_story_spec: { link_data: { link: "https://facebook.com/page" } } })).toBeNull();
  });

  it("agrupa gasto e vendas por página, com junção e produto", async () => {
    const { buildResolver, groupByPage, NO_PAGE } = await import("./pages");
    const ads = [
      { ad_id: "a1", ad_name: "A1", adset_id: "s", campaign_id: "c1", status: "ACTIVE", creative_type: "video", thumbnail_url: null, link_url: "https://x.com/p1?utm=1" },
      { ad_id: "a2", ad_name: "A2", adset_id: "s", campaign_id: "c2", status: "PAUSED", creative_type: "image", thumbnail_url: null, link_url: "https://x.com/p1-b" },
    ];
    const pages = [{ key: "x.com/p1-b", name: null, merge_into: "x.com/p1" }, { key: "x.com/p1", name: "Oferta 1", merge_into: null }];
    const r = buildResolver(ads, pages, [{ product: "Kit", page_key: "x.com/p1" }]);
    expect(r.ofAd("a2")).toBe("x.com/p1");
    const ins = ["a1", "a2"].map((ad_id) => ({ date: "2026-11-27", ad_id, account_id: null, campaign_id: ad_id === "a1" ? "c1" : "c2", campaign_name: null, adset_id: "s", adset_name: null, ad_name: null, spend: 50, impressions: 100, reach: 0, link_clicks: 1, landing_page_views: 1, initiate_checkouts: 0, video_3s_views: 0, thruplays: 0 }));
    const base = { status: "paid", payment_method: "pix", payment_type: "payment", amount_cents: 10000, fee_cents: 0, orderbump_cents: 0, created_at: "2026-11-27T15:00:00Z", updated_at: "2026-11-27T15:00:00Z", customer_name: null, customer_email: null, checkout_id: null, product_titles: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null, utm_term: null, fbc: null, fbp: null };
    const sales = [
      { ...base, id: "1", ad_id: "a1", checkout_title: "Kit" },
      { ...base, id: "2", ad_id: null, checkout_title: "Kit" },
      { ...base, id: "3", ad_id: null, checkout_title: "Outro" },
    ];
    const rows = groupByPage(ins, sales, ads, r, DEFAULT_SETTINGS);
    const p1 = rows.find((x) => x.id === "x.com/p1")!;
    expect(p1.name).toBe("Oferta 1");
    expect(p1.spend).toBe(100);
    expect(p1.sales).toBe(2);
    expect(p1.campaigns).toBe(2);
    expect(p1.active_ads).toBe(1);
    expect(rows.find((x) => x.id === NO_PAGE)!.sales).toBe(1);
  });
});

describe("regras da Situação e CPA máximo", () => {
  const base = (over: Partial<Sale>): Sale => ({ id: Math.random().toString(), status: "paid", payment_method: "pix", payment_type: "payment", amount_cents: 3990, fee_cents: 230, orderbump_cents: 0, created_at: "2026-11-27T15:00:00Z", updated_at: "2026-11-27T15:00:00Z", customer_name: null, customer_email: null, checkout_id: null, checkout_title: null, product_titles: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_content: null, utm_term: null, ad_id: null, fbc: null, fbp: null, ...over });

  it("calcula CPA máximo, aprovação do Pix e aceite do bump", async () => {
    const { unitEconomics } = await import("./metrics");
    const sales = [base({ amount_cents: 3990 }), base({ amount_cents: 5280, orderbump_cents: 1290 }), base({ status: "unpaid" })];
    const e = unitEconomics(sales, { ...DEFAULT_SETTINGS, tax_percent: 0, ad_tax_percent: 13.83 });
    expect(e.aov).toBeCloseTo(46.35);
    // margem = 46,35 − 2,30 = 44,05 → ÷ 1,1383
    expect(e.max_cpa).toBeCloseTo(38.7, 1);
    expect(e.pix_approval).toBeCloseTo((2 / 3) * 100);
    expect(e.bump_rate).toBeCloseTo(50);
  });

  it("aplica as etiquetas na ordem certa", async () => {
    const { situation, emptyTotals, derive, finish } = await import("./metrics");
    const s = { ...DEFAULT_SETTINGS, max_cpa: 30, min_spend_to_judge: 80 };
    const t = (spend: number, sales: number, revenue: number) => {
      const x = { ...emptyTotals(), spend, sales, revenue };
      finish(x);
      return [x, derive(x)] as const;
    };
    expect(situation(...t(50, 0, 0), s)).toBe("aprendendo"); // sem venda, abaixo de 3× CPA máx (90)
    expect(situation(...t(95, 0, 0), s)).toBe("pausar"); // gastou 3× sem vender
    expect(situation(...t(100, 2, 80), s)).toBe("pausar"); // CPA 50 > 1,5 × 30
    expect(situation(...t(40, 2, 120), s)).toBe("pouca_amostra"); // ROI alto, só 2 vendas
    expect(situation(...t(60, 4, 200), s)).toBe("escalar"); // ROI 233%, 4 vendas, CPA 15
    expect(situation(...t(60, 4, 200), s, 3.5)).toBe("saturando"); // frequência alta
    expect(situation(...t(100, 4, 115), s)).toBe("atencao"); // ROI 15%
  });
});

describe("ciclo de escala e janela da Situação", () => {
  const now = new Date("2026-12-05T15:00:00Z"); // 12h em São Paulo
  const ad = { ad_id: "a1", ad_name: "A1", adset_id: "s1", campaign_id: "c1", status: "ACTIVE", creative_type: "video", thumbnail_url: null };
  const ins = (date: string, spend: number) => ({ date, ad_id: "a1", account_id: null, campaign_id: "c1", campaign_name: "C", adset_id: "s1", adset_name: "S", ad_name: "A1", spend, impressions: 1000, reach: 0, link_clicks: 10, landing_page_views: 8, initiate_checkouts: 2, video_3s_views: 0, thruplays: 0 });
  const sale = (iso: string, cents = 3990): Sale => ({ id: iso, status: "paid", payment_method: "pix", payment_type: "payment", amount_cents: cents, fee_cents: 230, orderbump_cents: 0, created_at: iso, updated_at: iso, customer_name: null, customer_email: null, checkout_id: null, checkout_title: null, product_titles: null, utm_source: null, utm_medium: null, utm_campaign: null, utm_content: "a1", utm_term: null, ad_id: "a1", fbc: null, fbp: null });
  const settings = { ...DEFAULT_SETTINGS, max_cpa: 30, roi_scale: 100, roi_attention: 30 };
  const budgets = new Map([["c1", { object_id: "c1", level: "campaign" as const, name: "Camp", budget: 36 }]]);
  const change = (iso: string) => [{ object_id: "c1", level: "campaign", name: "Camp", changed_at: iso, old_budget: 30, new_budget: 36 }];
  // antes do aumento (02 a 04/12): R$ 30/dia, 3 vendas por dia
  const before = ["2026-12-02", "2026-12-03", "2026-12-04"].flatMap((d) => [ins(d, 30)]);
  const beforeSales = ["2026-12-02", "2026-12-03", "2026-12-04"].flatMap((d) => [sale(`${d}T15:00:00Z`), sale(`${d}T16:00:00Z`), sale(`${d}T17:00:00Z`)]);

  it("aguarde nas primeiras horas depois do aumento", async () => {
    const { computeScale } = await import("./scale");
    const r = computeScale([ad], budgets, change("2026-12-05T10:00:00Z"), before, beforeSales, settings, now);
    expect(r.get("a1")!.status).toBe("aguarde");
  });

  it("pode subir quando segue bem depois do aumento", async () => {
    const { computeScale } = await import("./scale");
    const later = new Date("2026-12-07T15:00:00Z");
    const after = [ins("2026-12-05", 36), ins("2026-12-06", 36), ins("2026-12-07", 36)];
    const afterSales = ["2026-12-05", "2026-12-06", "2026-12-07"].flatMap((d) => [sale(`${d}T15:00:00Z`), sale(`${d}T16:00:00Z`), sale(`${d}T17:00:00Z`)]);
    const r = computeScale([ad], budgets, change("2026-12-05T10:00:00Z"), [...before, ...after], [...beforeSales, ...afterSales], settings, later).get("a1")!;
    expect(r.status).toBe("pode_subir");
    expect(r.suggested_budget).toBe(43); // 36 + 20%
  });

  it("segure quando o CPA sobe demais e volte quando passa do máximo", async () => {
    const { computeScale } = await import("./scale");
    const later = new Date("2026-12-07T15:00:00Z");
    const after = [ins("2026-12-05", 36), ins("2026-12-06", 36), ins("2026-12-07", 36)];
    // 2 vendas por dia: CPA 18 (antes 10) → +80%, ainda abaixo do máximo → segure
    const s2 = ["2026-12-05", "2026-12-06", "2026-12-07"].flatMap((d) => [sale(`${d}T15:00:00Z`), sale(`${d}T16:00:00Z`)]);
    expect(computeScale([ad], budgets, change("2026-12-05T10:00:00Z"), [...before, ...after], [...beforeSales, ...s2], settings, later).get("a1")!.status).toBe("segure");
    // 1 venda em 3 dias: CPA 108 > máximo 30 → volte (para R$ 30)
    const s1 = [sale("2026-12-06T15:00:00Z")];
    const r = computeScale([ad], budgets, change("2026-12-05T10:00:00Z"), [...before, ...after], [...beforeSales, ...s1], settings, later).get("a1")!;
    expect(r.status).toBe("volte");
    expect(r.suggested_budget).toBe(30);
  });

  it("Situação usa a janela fixa, não o filtro de Hoje", async () => {
    const { buildDecision } = await import("./decision");
    // ontem: 3 vendas; hoje: gastou sem vender
    const d = buildDecision([ad], [ins("2026-12-04", 30), ins("2026-12-05", 15)], beforeSales.filter((x) => x.created_at.startsWith("2026-12-04")), [], [], settings, now);
    expect(d.situations.anuncio.get("a1")).toBe("escalar");
  });
});

describe("Kiwify", () => {
  const exemplo = {
    order_id: "abc-123", order_status: "paid", payment_method: "credit_card", created_at: "2026-12-06 14:30",
    approved_date: "2026-12-06 14:31", webhook_event_type: "order_approved",
    Product: { product_id: "p1", product_name: "Decisões em Perspectiva" },
    Customer: { full_name: "Fulano", email: "f@x.com" },
    Commissions: { charge_amount: 3990, kiwify_fee: 390, my_commission: 3600 },
    TrackingParameters: { utm_source: "meta", utm_content: "120248290006960658", utm_term: null },
  };

  it("lê uma venda aprovada", async () => {
    const { parseKiwifyPayload } = await import("./kiwify");
    const r = parseKiwifyPayload(exemplo);
    expect(r.kind).toBe("sale");
    if (r.kind !== "sale") return;
    expect(r.sale.id).toBe("kw_abc-123");
    expect(r.sale.platform).toBe("kiwify");
    expect(r.sale.status).toBe("paid");
    expect(r.sale.amount_cents).toBe(3990);
    expect(r.sale.fee_cents).toBe(390); // 3990 − 3600 que cai para você
    expect(r.sale.ad_id).toBe("120248290006960658");
    expect(r.sale.created_at).toBe("2026-12-06T14:30:00.000Z"); // a Kiwify manda em UTC, sem fuso
  });

  it("aceita pedido dentro de 'order', Pix pendente e valores em reais", async () => {
    const { parseKiwifyPayload } = await import("./kiwify");
    const r = parseKiwifyPayload({ order: { ...exemplo, order_status: "waiting_payment", payment_method: "pix", Commissions: { charge_amount: "39,90", kiwify_fee: "2,50" } } });
    if (r.kind !== "sale") throw new Error("esperava venda");
    expect(r.sale.status).toBe("unpaid");
    expect(r.sale.payment_method).toBe("pix");
    expect(r.sale.amount_cents).toBe(3990);
    expect(r.sale.fee_cents).toBe(250);
  });

  it("confere assinatura HMAC-SHA1 ou token", async () => {
    const { checkKiwifyAuth } = await import("./kiwify");
    const { createHmac } = await import("node:crypto");
    process.env.KIWIFY_WEBHOOK_TOKEN = "segredo";
    const body = JSON.stringify(exemplo);
    const sig = createHmac("sha1", "segredo").update(body).digest("hex");
    expect(checkKiwifyAuth(body, new URL(`https://x.com/api/webhooks/kiwify?signature=${sig}`), null)).toBe(true);
    expect(checkKiwifyAuth(body, new URL("https://x.com/api/webhooks/kiwify?signature=errada"), null)).toBe(false);
    expect(checkKiwifyAuth(body, new URL("https://x.com/api/webhooks/kiwify?token=segredo"), null)).toBe(true);
    delete process.env.KIWIFY_WEBHOOK_TOKEN;
    expect(checkKiwifyAuth(body, new URL(`https://x.com/api/webhooks/kiwify?signature=${sig}`), null)).toBe(false);
  });
});
