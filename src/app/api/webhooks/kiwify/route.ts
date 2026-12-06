import { isDemo, upsertSale } from "@/lib/db";
import { checkKiwifyAuth, parseKiwifyPayload } from "@/lib/kiwify";

// Recebe os avisos de venda da Kiwify.
// URL para cadastrar na Kiwify (Apps > Webhooks): https://SEU-PROJETO.vercel.app/api/webhooks/kiwify
export async function POST(request: Request) {
  const raw = await request.text();
  const url = new URL(request.url);
  if (!checkKiwifyAuth(raw, url, request.headers.get("authorization"))) {
    console.warn("webhook kiwify: token/assinatura não conferem", {
      temSignature: url.searchParams.has("signature"),
      temToken: url.searchParams.has("token"),
      temAuthorization: Boolean(request.headers.get("authorization")),
      tokenConfigurado: Boolean(process.env.KIWIFY_WEBHOOK_TOKEN),
    });
    return Response.json({ ok: false, error: "token inválido" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }

  const parsed = parseKiwifyPayload(body);
  if (parsed.kind === "ignored") return Response.json({ ok: true, ignored: parsed.reason });
  if (isDemo()) return Response.json({ ok: true, demo: true, sale: parsed.sale.id });

  try {
    const result = await upsertSale(parsed.sale, body);
    return Response.json({ ok: true, id: parsed.sale.id, result });
  } catch (e) {
    console.error("webhook kiwify:", e);
    return Response.json({ ok: false, error: "erro ao salvar" }, { status: 500 });
  }
}

export function GET() {
  return Response.json({ ok: true, info: "Webhook da Kiwify ativo. A Kiwify envia POST para esta URL." });
}
