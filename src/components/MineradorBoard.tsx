"use client";

import { useMemo, useState, useTransition } from "react";
import { bloquearAnuncianteAction, marcarOfertaAction } from "@/app/(painel)/minerador/actions";
import type { Marcacao, OfertaMinerador } from "@/lib/minerador";

/* eslint-disable @typescript-eslint/no-explicit-any */

type Aba = "novas" | "potencial" | "modelada" | "descartada" | "todas";

const ABAS: { key: Aba; label: string }[] = [
  { key: "novas", label: "Novas" },
  { key: "potencial", label: "⭐ Bom potencial" },
  { key: "modelada", label: "✅ Modeladas" },
  { key: "descartada", label: "Descartadas" },
  { key: "todas", label: "Todas" },
];

const FAIXA_CLS: Record<string, string> = {
  "Campeã": "green", "Escalando": "green", "Validada": "blue", "Promissora": "amber", "Em teste": "gray",
};

function LinkOut({ href, children }: { href?: string | null; children: React.ReactNode }) {
  if (!href) return null;
  return <a href={href} target="_blank" rel="noreferrer noopener" className="mlink">{children} ↗</a>;
}

export default function MineradorBoard({
  ofertas,
  marcacoes: initialMarc,
  bloqueios: initialBloq,
}: {
  ofertas: OfertaMinerador[];
  marcacoes: Record<string, Marcacao>;
  bloqueios: Record<string, string>;
}) {
  const [marc, setMarc] = useState(initialMarc);
  const [bloq, setBloq] = useState(initialBloq);
  const [aba, setAba] = useState<Aba>("novas");
  const [minNota, setMinNota] = useState(0);
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const [, startTransition] = useTransition();

  const estado = (o: OfertaMinerador): Aba => {
    const m = marc[o.id];
    if (m === "potencial" || m === "modelada" || m === "descartada") return m;
    if ((o.page_id && bloq[o.page_id] !== undefined) || o.dados?.analise?.descartar) return "descartada";
    return "novas";
  };

  const contagem = useMemo(() => {
    const c: Record<Aba, number> = { novas: 0, potencial: 0, modelada: 0, descartada: 0, todas: ofertas.length };
    for (const o of ofertas) c[estado(o)]++;
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ofertas, marc, bloq]);

  const lista = ofertas.filter((o) => {
    if (aba !== "todas" && estado(o) !== aba) return false;
    if (o.nota < minNota) return false;
    if (busca) {
      const q = busca.toLowerCase();
      if (!JSON.stringify([o.anunciante, o.dados?.analise, o.dados?.tituloAnuncio]).toLowerCase().includes(q)) return false;
    }
    return true;
  });

  function marcar(id: string, status: Marcacao | null) {
    const antes = marc;
    const next = { ...marc };
    if (status) next[id] = status;
    else delete next[id];
    setMarc(next);
    setErro("");
    startTransition(async () => {
      const r = await marcarOfertaAction(id, status);
      if (!r.ok) {
        setMarc(antes);
        setErro(`Não deu para salvar: ${r.error}`);
      }
    });
  }

  function bloquear(o: OfertaMinerador, on: boolean) {
    if (!o.page_id) return;
    const antes = bloq;
    const next = { ...bloq };
    if (on) next[o.page_id] = o.anunciante ?? "";
    else delete next[o.page_id];
    setBloq(next);
    setErro("");
    startTransition(async () => {
      const r = await bloquearAnuncianteAction(o.page_id!, o.anunciante, on);
      if (!r.ok) {
        setBloq(antes);
        setErro(`Não deu para salvar: ${r.error}`);
      }
    });
  }

  return (
    <div className="stack">
      <div className="card">
        <div className="tabs" style={{ marginBottom: 10 }}>
          {ABAS.map((a) => (
            <button key={a.key} type="button" className={`tab-btn ${aba === a.key ? "on" : ""}`} onClick={() => setAba(a.key)}>
              {a.label} ({contagem[a.key]})
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select value={minNota} onChange={(e) => setMinNota(Number(e.target.value))}>
            <option value={0}>Qualquer nota</option>
            <option value={60}>Nota 60+ (Promissora)</option>
            <option value={70}>Nota 70+ (Validada)</option>
            <option value={80}>Nota 80+ (Escalando)</option>
            <option value={90}>Nota 90+ (Campeã)</option>
          </select>
          <input type="text" placeholder="Buscar por nome, nicho ou anunciante" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ flex: "1 1 220px" }} />
        </div>
        {erro ? <p className="err-msg" style={{ marginTop: 10 }}>{erro}</p> : null}
      </div>

      {lista.length === 0 ? (
        <p className="muted small">Nenhuma oferta nesta aba com esses filtros.</p>
      ) : (
        lista.map((o) => {
          const d = o.dados || {};
          const a = d.analise || null;
          const br = a?.brasil || {};
          const st = estado(o);
          const bloqueado = Boolean(o.page_id && bloq[o.page_id] !== undefined);
          const nome = a?.nome_produto || o.anunciante || o.id;
          const open = aberta === o.id;
          return (
            <article key={o.id} className={`card oferta ${st === "descartada" ? "apagada" : ""} ${st === "modelada" ? "feita" : ""}`}>
              <div className="oferta-top">
                <div className={`nota ${FAIXA_CLS[o.faixa ?? ""] ?? "gray"}`}>
                  <b>{o.nota}</b>
                  <span>{o.faixa}</span>
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <p className="oferta-nome">
                    {nome}
                    {d.nova ? <span className="pill blue" style={{ marginLeft: 6 }}>nova</span> : null}
                    {marc[o.id] === "potencial" ? <span className="pill amber" style={{ marginLeft: 6 }}>⭐ bom potencial</span> : null}
                    {marc[o.id] === "modelada" ? <span className="pill green" style={{ marginLeft: 6 }}>✅ modelada</span> : null}
                    {bloqueado ? <span className="pill red" style={{ marginLeft: 6 }}>anunciante bloqueado</span> : null}
                  </p>
                  {a?.fator_uau ? <p className="small muted">{a.fator_uau}</p> : null}
                  <p className="faint">
                    {[a?.nicho, a?.tipo, a?.preco_texto || (d.precoUsd != null ? `US$ ${d.precoUsd}` : null)].filter(Boolean).join(" · ")}
                  </p>
                  <p className="faint">
                    {o.anunciante} · {o.dias ?? 0} dias no ar · {o.anuncios ?? 0} anúncios ativos
                    {d.anterior != null && d.anterior !== o.nota ? ` · nota antes: ${d.anterior}` : ""}
                  </p>
                </div>
              </div>

              {a?.descartar ? (
                <p className="small warn" style={{ marginTop: 8 }}>Descartada pela análise: {a.motivo_descarte || "sem motivo informado"}</p>
              ) : null}

              <div className="oferta-acoes">
                {marc[o.id] === "potencial" ? (
                  <button type="button" className="btn" onClick={() => marcar(o.id, null)}>↩ Tirar bom potencial</button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => marcar(o.id, "potencial")}>⭐ Bom potencial</button>
                )}
                {marc[o.id] === "modelada" ? (
                  <button type="button" className="btn" onClick={() => marcar(o.id, null)}>↩ Desmarcar modelada</button>
                ) : (
                  <button type="button" className="btn" onClick={() => marcar(o.id, "modelada")}>✅ Modelada</button>
                )}
                {marc[o.id] === "descartada" ? (
                  <button type="button" className="btn" onClick={() => marcar(o.id, null)}>↩ Restaurar</button>
                ) : (
                  <button type="button" className="btn" onClick={() => marcar(o.id, "descartada")}>🗑 Descartar</button>
                )}
                {o.page_id ? (
                  bloqueado ? (
                    <button type="button" className="btn" onClick={() => bloquear(o, false)}>↩ Desbloquear anunciante</button>
                  ) : (
                    <button type="button" className="btn" onClick={() => bloquear(o, true)}>🚫 Bloquear anunciante</button>
                  )
                ) : null}
                <button type="button" className="btn" onClick={() => setAberta(open ? null : o.id)}>
                  {open ? "Fechar análise ▴" : "Ver análise ▾"}
                </button>
              </div>

              {open ? (
                <div className="oferta-detalhe">
                  <div className="mlinks">
                    <LinkOut href={d.linkAnuncio}>Anúncio</LinkOut>
                    <LinkOut href={d.linkAnunciante}>Todos os anúncios do anunciante</LinkOut>
                    <LinkOut href={d.linkVendas}>Página de vendas</LinkOut>
                  </div>
                  {a && !a.descartar ? (
                    <>
                      <h3>A oferta original (EUA)</h3>
                      <p><b>Como funciona:</b> {a.como_funciona || "—"}</p>
                      <p><b>Como anuncia:</b> {a.como_anuncio || "—"}</p>
                      <p><b>Funil:</b> {a.tem_funil ? a.funil_texto || "tem order bump/upsell" : "sem order bump ou upsell visível"}</p>
                      <h3>Possibilidades para o Brasil</h3>
                      <p><b>Modelar igual:</b> {br.modelar_igual || "—"}</p>
                      <p><b>Modelar com alteração:</b> {br.modelar_com_alteracao || "—"}</p>
                      <p><b>O que melhorar:</b> {br.o_que_melhorar || "—"}</p>
                      {br.produto_principal ? (
                        <>
                          <h3>Pacote proposto</h3>
                          <ul>
                            <li>
                              <b>Produto principal ({br.produto_principal.formato || "PDF"}):</b> {br.produto_principal.nome}
                              {br.produto_principal.preco_brl ? ` · R$ ${br.produto_principal.preco_brl}` : ""}
                              {br.produto_principal.promessa ? `. ${br.produto_principal.promessa}` : ""}
                            </li>
                            {(br.bonus || []).map((b: any, k: number) => (
                              <li key={`b${k}`}><b>Bônus {k + 1}:</b> {b.nome}{b.entrega ? `: ${b.entrega}` : ""}</li>
                            ))}
                            {(br.order_bumps || []).map((b: any, k: number) => (
                              <li key={`o${k}`}><b>Order bump {k + 1}:</b> {b.nome}{b.preco_brl ? ` (R$ ${b.preco_brl})` : ""}{b.entrega ? `: ${b.entrega}` : ""}</li>
                            ))}
                          </ul>
                        </>
                      ) : (
                        <p className="faint">Pacote ainda não gerado: ele é montado no modelador.</p>
                      )}
                    </>
                  ) : !a ? (
                    <p className="faint">Ainda sem análise: ela é feita na próxima rodada do minerador.</p>
                  ) : null}
                  {d.tituloAnuncio || d.textoAnuncio ? (
                    <>
                      <h3>Texto do anúncio</h3>
                      <p className="small muted" style={{ whiteSpace: "pre-wrap" }}>{[d.tituloAnuncio, d.textoAnuncio].filter(Boolean).join("\n\n")}</p>
                    </>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })
      )}
    </div>
  );
}
