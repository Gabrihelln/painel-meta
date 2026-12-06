import { headers } from "next/headers";
import { isDemo, loadAds, loadPagesData, loadProductNames, loadSales, loadSettings } from "@/lib/data";
import { normalizePageUrl } from "@/lib/pages";
import { unitEconomics } from "@/lib/metrics";
import { dateTimeBR, money, pct } from "@/lib/format";
import { metaConfigFromEnv } from "@/lib/meta";
import { addDays, localDate } from "@/lib/period";
import { requireSession } from "@/lib/session";
import { savePagesAction, saveSettingsAction, syncNowAction } from "./actions";

function Status({ ok, warn, children }: { ok: boolean; warn?: boolean; children: React.ReactNode }) {
  return <p className={`small ${ok ? (warn ? "warn" : "pos") : "neg"}`} style={{ marginTop: 4 }}>{children}</p>;
}

export default async function ConfigPage({ searchParams }: PageProps<"/configuracoes">) {
  await requireSession();
  const sp = await searchParams;
  const settings = await loadSettings();
  const economics = unitEconomics(await loadSales(addDays(localDate(new Date()), -29), localDate(new Date())), settings);
  const today = localDate(new Date());
  const sales = await loadSales(addDays(today, -6), today);
  const paid = sales.filter((s) => s.status === "paid");
  const coverage = paid.length ? (paid.filter((s) => s.ad_id).length / paid.length) * 100 : null;
  const lastSale = sales.find((s) => (s.platform || "wiapy") === "wiapy");

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "seu-projeto.vercel.app";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = `${proto}://${host}`;

  // exemplo da legenda: 1 venda de R$ 100 (taxa Wiapy R$ 6) com R$ 40 de anúncio
  const ex = { venda: 100, taxa: 6, anuncio: 40 };
  const exImposto = (ex.venda * settings.tax_percent) / 100;
  const exAdTax = (ex.anuncio * settings.ad_tax_percent) / 100;
  const exFixo = settings.fixed_cost_per_sale_cents / 100;
  const exLucro = ex.venda - ex.taxa - exImposto - exFixo - ex.anuncio - exAdTax;
  const exRoi = (exLucro / (ex.anuncio + exAdTax)) * 100;
  const example =
    `venda de ${money(ex.venda)} − taxa Wiapy ${money(ex.taxa)} − imposto ${money(exImposto)} − custo fixo ${money(exFixo)}` +
    ` − anúncio ${money(ex.anuncio)} − imposto/IOF do anúncio ${money(exAdTax)} = lucro ${money(exLucro)} (ROI ${pct(exRoi, 0)}).`;

  // páginas de venda: endereços detectados nos anúncios + os já salvos
  const [ads, pagesData, productNames] = await Promise.all([loadAds(), loadPagesData(), loadProductNames()]);
  const pageInfo = new Map(pagesData.pages.map((p) => [p.key, p]));
  const adsPerPage = new Map<string, number>();
  for (const a of ads) {
    const k = normalizePageUrl(a.link_url);
    if (k) adsPerPage.set(k, (adsPerPage.get(k) ?? 0) + 1);
  }
  const pageKeys = [...new Set([...adsPerPage.keys(), ...pagesData.pages.map((p) => p.key)])].sort();
  const pageLabel = (k: string) => pageInfo.get(k)?.name || k;
  const productPage = new Map(pagesData.productPages.map((p) => [p.product, p.page_key]));

  const meta = metaConfigFromEnv();
  const demo = isDemo();
  const webhookTokenSet = Boolean(process.env.WIAPY_WEBHOOK_TOKEN);
  const kiwifyTokenSet = Boolean(process.env.KIWIFY_WEBHOOK_TOKEN);
  const lastKiwify = sales.find((s) => s.platform === "kiwify");

  return (
    <div className="stack">
      {sp.salvo ? <p className="ok-msg">Configurações salvas.</p> : null}
      {sp.erro === "migracao" ? (
        <div className="err-msg">
          Falta atualizar o banco para o campo novo. No Supabase, abra <b>SQL Editor → New query</b>, cole a linha abaixo e
          clique em <b>Run</b>. Depois salve de novo.
          <code className="code" style={{ marginTop: 6 }}>alter table settings add column if not exists ad_tax_percent numeric(5,2) not null default 0;</code>
        </div>
      ) : null}
      {sp.paginas ? <p className="ok-msg">Páginas salvas.</p> : null}
      {sp.erro === "paginas" ? <p className="err-msg">Não deu para salvar as páginas. Confira se o banco foi atualizado (trecho &quot;páginas de venda&quot; do supabase/schema.sql).</p> : null}
      {sp.erro === "salvar" ? <p className="err-msg">Não deu para salvar as configurações. Tente de novo.</p> : null}
      {sp.sync === "ok" ? <p className="ok-msg">Meta sincronizado: {sp.n} linhas de anúncio por dia atualizadas.</p> : null}
      {sp.sync === "erro" ? <p className="err-msg">Não deu para sincronizar o Meta: {settings.last_meta_sync_error ?? "erro desconhecido"}</p> : null}
      {sp.sync === "demo" ? <p className="err-msg">No modo demonstração não há Meta conectado. Configure o Supabase e o token do Meta.</p> : null}

      <div className="card">
        <h2>Conexões</h2>
        <div className="grid-2">
          <div>
            <p className="muted small">Webhook Wiapy</p>
            {demo ? <Status ok={false}>Banco não configurado (modo demonstração)</Status>
              : !webhookTokenSet ? <Status ok={false}>Falta a variável WIAPY_WEBHOOK_TOKEN</Status>
              : lastSale ? <Status ok>Recebendo · última venda {dateTimeBR(lastSale.received_at ?? lastSale.created_at)}</Status>
              : <Status ok warn>Pronto, aguardando a primeira venda</Status>}
          </div>
          <div>
            <p className="muted small">Webhook Kiwify</p>
            {demo ? <Status ok={false}>Banco não configurado (modo demonstração)</Status>
              : !kiwifyTokenSet ? <Status ok={false} warn>Falta a variável KIWIFY_WEBHOOK_TOKEN (só se você vende pela Kiwify)</Status>
              : lastKiwify ? <Status ok>Recebendo · última venda {dateTimeBR(lastKiwify.received_at ?? lastKiwify.created_at)}</Status>
              : <Status ok warn>Pronto, aguardando a primeira venda</Status>}
          </div>
          <div>
            <p className="muted small">Meta Ads</p>
            {!meta ? <Status ok={false}>Falta META_ACCESS_TOKEN ou META_AD_ACCOUNT_IDS</Status>
              : settings.last_meta_sync_error ? <Status ok={false}>Erro: {settings.last_meta_sync_error}</Status>
              : settings.last_meta_sync_at ? <Status ok>{meta.accounts.length} conta(s) · atualizado {dateTimeBR(settings.last_meta_sync_at)}</Status>
              : <Status ok warn>{meta.accounts.length} conta(s) · ainda não sincronizado</Status>}
          </div>
          <div>
            <p className="muted small">Vendas com UTM de anúncio (7 dias)</p>
            {coverage === null ? <Status ok warn>Sem vendas pagas ainda</Status>
              : <Status ok={coverage >= 50} warn={coverage < 85}>{pct(coverage, 0)} das vendas pagas</Status>}
          </div>
        </div>
        <form action={syncNowAction} style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14, flexWrap: "wrap" }}>
          <select name="dias" defaultValue="7">
            <option value="3">Últimos 3 dias</option>
            <option value="7">Últimos 7 dias</option>
            <option value="30">Últimos 30 dias</option>
            <option value="90">Últimos 90 dias</option>
          </select>
          <button className="btn" type="submit">Atualizar Meta agora</button>
          <span className="faint">Automático a cada 15 minutos (GitHub Actions) e uma vez por dia (Vercel).</span>
        </form>
      </div>

      <form action={saveSettingsAction} className="card">
        <h2>Custos para calcular o lucro</h2>
        <div className="help-box">
          <p><strong>Como o painel calcula o lucro</strong></p>
          <p className="formula">
            Lucro = faturamento − taxa da Wiapy − imposto sobre o faturamento − custo fixo × vendas − gasto no Meta − imposto/IOF sobre o gasto
          </p>
          <ul>
            <li><strong>Faturamento</strong>: soma das vendas <em>pagas</em> na Wiapy (com order bump). Pendentes, recusadas e reembolsos não entram.</li>
            <li><strong>Taxa da Wiapy</strong>: vem sozinha em cada venda (campo &quot;Taxa&quot; da Wiapy). Não precisa cadastrar.</li>
            <li><strong>Gasto no Meta</strong>: vem sozinho do Gerenciador de Anúncios (valor sem impostos).</li>
            <li>Os campos abaixo cobrem o que nenhuma das duas plataformas informa.</li>
          </ul>
          <p className="faint">Exemplo com os valores salvos hoje: {example}</p>
        </div>
        <div className="grid-2">
          <label className="field">Imposto sobre o faturamento (%)
            <input type="number" step="0.01" min="0" max="100" name="tax_percent" defaultValue={settings.tax_percent} />
            <span className="hint">
              O imposto que você paga sobre o que vende. <b>Simples Nacional</b>: use a alíquota efetiva da sua guia do Simples
              (infoproduto costuma começar em 6%). <b>MEI</b>: o DAS é fixo por mês, deixe 0. Na dúvida, pergunte ao contador
              &quot;qual minha alíquota efetiva sobre o faturamento&quot;.
            </span>
          </label>
          <label className="field">Imposto/IOF sobre o gasto em anúncios (%)
            <input type="number" step="0.01" min="0" max="100" name="ad_tax_percent" defaultValue={settings.ad_tax_percent} />
            <span className="hint">
              O Meta mostra o gasto <b>sem impostos</b>, mas a cobrança no cartão pode vir maior (impostos na fatura do Meta e/ou IOF
              do cartão). Para descobrir: em Meta &gt; <b>Faturamento e pagamentos</b>, compare o valor cobrado com o valor dos
              anúncios no mesmo período. Ex.: gastou R$ 1.000 e foram cobrados R$ 1.121 → coloque 12,1. Se for igual, deixe 0.
            </span>
          </label>
          <label className="field">Custo fixo por venda (R$)
            <input type="number" step="0.01" min="0" name="fixed_cost" defaultValue={settings.fixed_cost_per_sale_cents / 100} />
            <span className="hint">
              Quanto custa entregar <b>cada venda</b> e que a Wiapy não desconta: comissão de coprodutor/afiliado paga por fora,
              área de membros que cobra por aluno, impressão/frete de produto físico. Produto 100% digital entregue pela Wiapy: 0.
            </span>
          </label>
        </div>

        <h2 style={{ marginTop: 22 }}>Regras da coluna Situação</h2>
        <div className="help-box">
          <p>
            Cada campanha, conjunto e criativo recebe uma etiqueta. A base é o <strong>ROI</strong> = lucro ÷ custo dos anúncios
            (ROI 0% = ponto de equilíbrio; 100% = cada R$ 1 investido volta R$ 1 de lucro) e o <strong>CPA máximo</strong>: quanto
            você pode pagar por venda sem prejuízo, calculado sozinho com a receita média por comprador e os custos acima.
          </p>
          <p>
            <strong>CPA máximo hoje (últimos 30 dias):</strong>{" "}
            {economics.max_cpa ? `${money(economics.max_cpa, true)} (receita média por comprador ${money(economics.aov, true)})` : "ainda sem vendas pagas para calcular"}
          </p>
          <p className="faint">As regras são aplicadas nesta ordem:</p>
          <ol className="rules">
            <li><span className="pill gray">Aprendendo</span> sem venda e gastou menos que {money(settings.min_spend_to_judge)}{economics.max_cpa ? ` ou 3× o CPA máximo (${money(3 * economics.max_cpa)}), o que for maior` : ""}. Passou disso sem vender → <span className="pill red">Pausar</span>.</li>
            <li><span className="pill red">Pausar</span> CPA acima de 1,5× o CPA máximo{economics.max_cpa ? ` (${money(1.5 * economics.max_cpa, true)})` : ""}, ou ROI abaixo de {settings.roi_pause}%.</li>
            <li><span className="pill amber">Saturando</span> frequência dos últimos 7 dias a partir de {settings.frequency_alert}: o mesmo público já viu muitas vezes.</li>
            <li><span className="pill amber">Atenção</span> ROI abaixo de {settings.roi_attention}%: dá lucro, mas pouco.</li>
            <li><span className="pill gray">Bom · pouca amostra</span> lucro bom, mas menos de {settings.min_sales_to_scale} vendas: ainda pode ser sorte.</li>
            <li><span className="pill green">Escalar</span> ROI a partir de {settings.roi_scale}%, pelo menos {settings.min_sales_to_scale} vendas e CPA dentro do máximo. Senão, <span className="pill green">Bom</span>.</li>
          </ol>
          <p className="faint">
            A Situação usa sempre os últimos {settings.decision_window_days} dias (inclui hoje), seja qual for o período escolhido na tela.
          </p>
          <p><strong>Ciclo de escala (coluna Escala)</strong>: quando o orçamento da campanha ou do conjunto sobe, o painel compara o resultado depois do aumento com o de antes.</p>
          <ol className="rules">
            <li><span className="pill blue">Escalando · aguarde</span> orçamento subiu há menos de {settings.scale_wait_hours} h → não mexa.</li>
            <li><span className="pill green">Escalando · pode subir</span> depois do aumento, ROI a partir de {settings.roi_scale}% e CPA dentro do máximo → suba ~{settings.scale_step_percent}% (o valor sugerido aparece no criativo).</li>
            <li><span className="pill amber">Segure o orçamento</span> ainda lucra, mas o ROI caiu abaixo de {settings.roi_scale}% ou o CPA subiu mais de {settings.scale_cpa_rise_percent}% → mantenha o orçamento.</li>
            <li><span className="pill red">Volte o orçamento</span> CPA acima do máximo ou prejuízo depois do aumento → volte ao orçamento anterior.</li>
          </ol>
          <p className="faint">
            Base: práticas comuns de gestores de tráfego (cortar com ~1,5–2× o CPA máximo, ou ~3× sem nenhuma venda; escalar só
            com volume e CPA estável; frequência acima de ~3 como sinal de saturação). São pontos de partida: ajuste aos seus números.
          </p>
        </div>
        <div className="grid-2">
          <label className="field">Pausar: ROI abaixo de (%)
            <input type="number" step="1" name="roi_pause" defaultValue={settings.roi_pause} />
            <span className="hint">Abaixo disso o anúncio dá prejuízo. Recomendado: <b>0</b> (ponto de equilíbrio).</span>
          </label>
          <label className="field">Atenção: ROI abaixo de (%)
            <input type="number" step="1" name="roi_attention" defaultValue={settings.roi_attention} />
            <span className="hint">Dá lucro, mas pouco: vale testar outro criativo ou público. Sugestão: <b>30</b>.</span>
          </label>
          <label className="field">Escalar: ROI a partir de (%)
            <input type="number" step="1" name="roi_scale" defaultValue={settings.roi_scale} />
            <span className="hint">Lucro alto e consistente: candidato a aumentar o orçamento. Sugestão: <b>100</b>.</span>
          </label>
          <label className="field">Vendas mínimas para escalar
            <input type="number" step="1" min="0" name="min_sales_to_scale" defaultValue={settings.min_sales_to_scale} />
            <span className="hint">Abaixo disso o criativo aparece como &quot;Bom · pouca amostra&quot;, mesmo com ROI alto. Sugestão: <b>3 a 5</b>.</span>
          </label>
          <label className="field">Alerta de saturação: frequência a partir de
            <input type="number" step="0.1" min="0" name="frequency_alert" defaultValue={settings.frequency_alert} />
            <span className="hint">Frequência = quantas vezes, em média, cada pessoa viu o anúncio nos últimos 7 dias. Sugestão: <b>3</b>. Use 0 para desligar.</span>
          </label>
          <label className="field">Situação: janela de dias
            <input type="number" step="1" min="1" max="14" name="decision_window_days" defaultValue={settings.decision_window_days} />
            <span className="hint">
              A etiqueta usa sempre os últimos N dias (inclui hoje), seja qual for o período escolhido na tela. Evita que um criativo
              bom vire &quot;Aprendendo&quot; só porque o dia começou. Sugestão: <b>3</b>.
            </span>
          </label>
          <label className="field">Escala: esperar depois de aumentar (horas)
            <input type="number" step="1" min="0" name="scale_wait_hours" defaultValue={settings.scale_wait_hours} />
            <span className="hint">Depois de subir o orçamento, o criativo fica como &quot;Escalando · aguarde&quot; por esse tempo. Sugestão: <b>48</b>.</span>
          </label>
          <label className="field">Escala: aumento sugerido (%)
            <input type="number" step="1" min="1" name="scale_step_percent" defaultValue={settings.scale_step_percent} />
            <span className="hint">Quanto subir quando aparecer &quot;Escalando · pode subir&quot;. Sugestão: <b>20</b>.</span>
          </label>
          <label className="field">Escala: alta de CPA tolerada (%)
            <input type="number" step="1" min="0" name="scale_cpa_rise_percent" defaultValue={settings.scale_cpa_rise_percent} />
            <span className="hint">Se depois do aumento o CPA subir mais que isso em relação a antes, aparece &quot;Segure o orçamento&quot;. Sugestão: <b>20</b>.</span>
          </label>
          <label className="field">Só julgar depois de gastar (R$)
            <input type="number" step="1" min="0" name="min_spend_to_judge" defaultValue={settings.min_spend_to_judge} />
            <span className="hint">
              Evita marcar &quot;Pausar&quot; num anúncio que mal começou: até gastar esse valor sem dar lucro, ele fica como
              &quot;Aprendendo&quot;. Regra prática: <b>2 a 3 vezes o preço do produto</b> (ex.: produto de R$ 39,90 → R$ 80 a R$ 120).
            </span>
          </label>
        </div>
        <div style={{ marginTop: 14 }}>
          <button className="btn btn-primary" type="submit">Salvar</button>
        </div>
      </form>

      <form action={savePagesAction} className="card" id="paginas">
        <h2>Páginas de venda</h2>
        <div className="help-box">
          <p>
            O painel descobre a página de cada anúncio pelo <strong>link de destino</strong> no Meta (sem as UTMs). Aqui você dá um
            nome a cada página, junta endereços que são a mesma oferta e liga cada <strong>produto da Wiapy</strong> a uma página,
            para que vendas sem UTM (ex.: importadas da planilha) também entrem nela.
          </p>
        </div>
        {pagesData.needsMigration ? (
          <div className="err-msg">
            Falta atualizar o banco: no Supabase, abra <b>SQL Editor → New query</b>, cole o trecho &quot;páginas de venda&quot; do
            arquivo <code>supabase/schema.sql</code> e clique em <b>Run</b>. Depois clique no ↻ do Resumo.
          </div>
        ) : pageKeys.length === 0 ? (
          <p className="faint">
            Nenhuma página detectada ainda. Clique no ↻ do Resumo para buscar o link de destino dos anúncios no Meta.
          </p>
        ) : (
          <>
            <div className="table-wrap">
              <table className="t">
                <thead>
                  <tr><th className="left">Endereço</th><th>Anúncios</th><th className="left">Nome da página</th><th className="left">Juntar com</th></tr>
                </thead>
                <tbody>
                  {pageKeys.map((k, i) => (
                    <tr key={k}>
                      <td className="left name">
                        <input type="hidden" name={`page_key_${i}`} value={k} />
                        {k}
                      </td>
                      <td>{adsPerPage.get(k) ?? 0}</td>
                      <td className="left">
                        <input type="text" name={`page_name_${i}`} defaultValue={pageInfo.get(k)?.name ?? ""} placeholder="Ex.: Decisões em Perspectiva" style={{ width: 230 }} />
                      </td>
                      <td className="left">
                        <select name={`page_merge_${i}`} defaultValue={pageInfo.get(k)?.merge_into ?? ""}>
                          <option value="">— página própria —</option>
                          {pageKeys.filter((o) => o !== k).map((o) => <option key={o} value={o}>{pageLabel(o)}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h2 style={{ marginTop: 18 }}>Produtos da Wiapy → página</h2>
            {productNames.length === 0 ? (
              <p className="faint">Nenhum produto vendido ainda.</p>
            ) : (
              <div className="grid-2">
                {productNames.map((prod, i) => (
                  <label className="field" key={prod}>
                    <input type="hidden" name={`prod_${i}`} value={prod} />
                    {prod}
                    <select name={`prod_page_${i}`} defaultValue={productPage.get(prod) ?? ""}>
                      <option value="">— sem página (vendas sem UTM ficam em &quot;Sem página&quot;) —</option>
                      {pageKeys.map((o) => <option key={o} value={o}>{pageLabel(o)}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            )}
            <div style={{ marginTop: 14 }}>
              <button className="btn btn-primary" type="submit">Salvar páginas</button>
            </div>
          </>
        )}
      </form>

      <div className="card">
        <h2>Para colar nas plataformas</h2>
        <div className="stack">
          <div>
            <p className="muted small">URL do webhook (cole na Wiapy, em Integrações &gt; Webhook do checkout)</p>
            <code className="code">{origin}/api/webhooks/wiapy</code>
            <p className="faint" style={{ marginTop: 4 }}>No campo de token da Wiapy, use o mesmo valor da variável WIAPY_WEBHOOK_TOKEN.</p>
          </div>
          <div>
            <p className="muted small">URL do webhook da Kiwify (Kiwify &gt; Apps &gt; Webhooks &gt; Criar webhook)</p>
            <code className="code">{origin}/api/webhooks/kiwify</code>
            <p className="faint" style={{ marginTop: 4 }}>
              Copie o token que a Kiwify mostrar e cadastre na Vercel como KIWIFY_WEBHOOK_TOKEN (depois, Redeploy). Marque os
              eventos: compra aprovada, Pix gerado, boleto gerado, compra recusada, reembolso e chargeback.
            </p>
          </div>
          <div>
            <p className="muted small">Parâmetros de URL dos anúncios (Meta &gt; anúncio &gt; Rastreamento &gt; Parâmetros de URL)</p>
            <code className="code">utm_source=meta&amp;utm_medium=paid&amp;utm_campaign={"{{campaign.name}}"}&amp;utm_term={"{{adset.name}}"}&amp;utm_content={"{{ad.id}}"}</code>
          </div>
          <div>
            <p className="muted small">Script da página de vendas (cole antes de &lt;/body&gt;) — repassa as UTMs para os links do checkout (Wiapy e Kiwify)</p>
            <code className="code">{`<script src="${origin}/utm.js" defer></script>`}</code>
          </div>
        </div>
      </div>
    </div>
  );
}
