// Kiwify: converte o aviso de venda (webhook) para a tabela `sales`.
// O formato da Kiwify não está documentado publicamente em detalhe: a leitura aceita as variações
// mais comuns e o aviso completo fica guardado em `raw` para conferência.
import { createHmac } from "node:crypto";
import type { Sale } from "./types";
import { extractAdId, type ParseResult } from "./wiapy";
import { safeEqual, cleanSecret } from "./auth";

/* eslint-disable @typescript-eslint/no-explicit-any */

const str = (v: unknown): string | null => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
};

/** Valores em centavos. Aceita número (centavos) ou texto com vírgula/ponto ("39,90" ou "39.90" = reais). */
function cents(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "number") return Math.round(v);
  const s = String(v).trim();
  if (/^\d+$/.test(s)) return Number(s);
  const n = Number(s.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/**
 * Datas da Kiwify vêm sem fuso ("2026-12-06 14:03"), mas em UTC: conferido num aviso real
 * (criado "14:03" e recebido às 11h03 de Brasília). Sem fuso → UTC.
 */
function iso(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) return new Date(s).toISOString();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2})?/);
  if (m) return new Date(`${m[1]}T${m[2]}${m[3] ?? ":00"}Z`).toISOString();
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const STATUS: Record<string, string> = {
  paid: "paid", approved: "paid", order_approved: "paid", completed: "paid",
  waiting_payment: "unpaid", pending: "unpaid", pix_created: "unpaid", billet_created: "unpaid",
  refused: "credit_card_declined", order_rejected: "credit_card_declined", rejected: "credit_card_declined",
  refunded: "refunded", order_refunded: "refunded",
  chargedback: "chargedback", chargeback: "chargedback",
};

const METHOD: Record<string, string> = { credit_card: "credit_card", card: "credit_card", pix: "pix", boleto: "boleto", billet: "boleto" };

export function parseKiwifyPayload(body: any): ParseResult {
  if (!body || typeof body !== "object") return { kind: "ignored", reason: "corpo vazio" };
  const o = body.order && typeof body.order === "object" ? body.order : body;
  const id = str(o.order_id ?? o.id ?? o.order_ref);
  if (!id) return { kind: "ignored", reason: "aviso sem id de pedido" };

  const event = str(o.webhook_event_type ?? body.webhook_event_type)?.toLowerCase() ?? "";
  if (event.includes("abandon") || event.includes("cart")) return { kind: "ignored", reason: "carrinho abandonado" };
  const rawStatus = (str(o.order_status ?? o.status) ?? event).toLowerCase();
  const status = STATUS[rawStatus] ?? STATUS[event] ?? rawStatus;

  const c = o.Commissions ?? o.commissions ?? {};
  const amount = cents(c.charge_amount ?? c.product_base_price ?? o.charge_amount ?? o.amount) ?? 0;
  const mine = cents(c.my_commission ?? c.settlement_amount);
  const kwFee = cents(c.kiwify_fee);
  // taxa = o que não cai para você (taxa da Kiwify e, se houver, comissões de coprodutor/afiliado)
  const fee = mine != null && amount ? Math.max(0, amount - mine) : kwFee ?? 0;

  const t = o.TrackingParameters ?? o.tracking_parameters ?? o.tracking ?? {};
  const cust = o.Customer ?? o.customer ?? {};
  const prod = o.Product ?? o.product ?? {};
  const created = iso(o.created_at) ?? iso(o.approved_date) ?? new Date().toISOString();
  const updated = iso(o.updated_at) ?? iso(o.approved_date) ?? created;
  const productName = str(prod.product_name ?? prod.name ?? o.product_name);

  const sale: Sale = {
    id: `kw_${id}`,
    platform: "kiwify",
    status,
    payment_method: METHOD[(str(o.payment_method) ?? "").toLowerCase()] ?? str(o.payment_method),
    payment_type: str(o.Subscription ?? o.subscription_id) ? "subscription" : "payment",
    amount_cents: amount,
    fee_cents: fee,
    orderbump_cents: 0,
    created_at: created,
    updated_at: updated,
    customer_name: str(cust.full_name ?? cust.name ?? [cust.first_name, cust.last_name].filter(Boolean).join(" ")),
    customer_email: str(cust.email),
    checkout_id: str(prod.product_id ?? prod.id),
    checkout_title: productName,
    product_titles: productName,
    utm_source: str(t.utm_source),
    utm_medium: str(t.utm_medium),
    utm_campaign: str(t.utm_campaign),
    utm_content: str(t.utm_content),
    utm_term: str(t.utm_term),
    ad_id: extractAdId(str(t.utm_content)) ?? extractAdId(str(t.utm_term)) ?? extractAdId(str(t.sck)),
    fbc: str(t.fbc ?? o.fbc),
    fbp: str(t.fbp ?? o.fbp),
  };
  return { kind: "sale", sale };
}

/**
 * Confere se o aviso veio da Kiwify. Aceita:
 * - `?signature=` com HMAC-SHA1 do corpo usando o token (formato usado pela Kiwify);
 * - `?token=` ou cabeçalho Authorization igual ao token.
 */
export function checkKiwifyAuth(rawBody: string, url: URL, authHeader: string | null): boolean {
  const token = cleanSecret(process.env.KIWIFY_WEBHOOK_TOKEN);
  if (!token) return false;
  const sig = url.searchParams.get("signature");
  if (sig) {
    const expected = createHmac("sha1", token).update(rawBody).digest("hex");
    if (safeEqual(sig.toLowerCase(), expected)) return true;
  }
  const q = url.searchParams.get("token");
  if (q && safeEqual(cleanSecret(q), token)) return true;
  if (authHeader && safeEqual(cleanSecret(authHeader.replace(/^\s*Bearer\s+/i, "")), token)) return true;
  return false;
}
