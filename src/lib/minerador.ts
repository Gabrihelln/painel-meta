// Aba Minerador: ofertas enviadas pelo minerador (no PC) e suas marcações no painel.
import { db, isDemo } from "./db";

/* eslint-disable @typescript-eslint/no-explicit-any */

export type Marcacao = "potencial" | "modelada" | "descartada";

export interface OfertaMinerador {
  id: string;
  nota: number;
  faixa: string | null;
  anunciante: string | null;
  page_id: string | null;
  dias: number | null;
  anuncios: number | null;
  /** Oferta completa enviada pelo minerador (com a análise em `analise`). */
  dados: any;
  primeira_vez: string | null;
  atualizado_em: string | null;
}

export interface MineradorData {
  ofertas: OfertaMinerador[];
  marcacoes: Record<string, Marcacao>;
  bloqueios: Record<string, string>; // page_id → anunciante
  enviadoEm: string | null;
  ultimaRodada: any;
  needsMigration: boolean;
}

const missing = (e: { message: string } | null) =>
  Boolean(e && /minerador_|relation|schema cache|does not exist/i.test(e.message));

let demoMarcacoes: Record<string, Marcacao> = {};
let demoBloqueios: Record<string, string> = {};

export async function loadMinerador(): Promise<MineradorData> {
  if (isDemo()) {
    return {
      ofertas: DEMO_OFERTAS,
      marcacoes: demoMarcacoes,
      bloqueios: demoBloqueios,
      enviadoEm: new Date().toISOString(),
      ultimaRodada: { fim: new Date().toISOString(), novas: 2, atualizadas: 3, erros: 0 },
      needsMigration: false,
    };
  }
  const ofertas: OfertaMinerador[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db().from("minerador_ofertas").select("*").order("nota", { ascending: false }).range(from, from + 999);
    if (missing(error)) return { ofertas: [], marcacoes: {}, bloqueios: {}, enviadoEm: null, ultimaRodada: null, needsMigration: true };
    if (error) throw new Error(`Supabase: ${error.message}`);
    ofertas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const [m, b, meta] = await Promise.all([
    db().from("minerador_marcacoes").select("oferta_id,status"),
    db().from("minerador_bloqueios").select("page_id,anunciante"),
    db().from("minerador_meta").select("ultima_rodada,enviado_em").eq("id", 1).maybeSingle(),
  ]);
  for (const r of [m, b, meta]) if (r.error) throw new Error(`Supabase: ${r.error.message}`);
  return {
    ofertas,
    marcacoes: Object.fromEntries((m.data ?? []).map((r: any) => [r.oferta_id, r.status])),
    bloqueios: Object.fromEntries((b.data ?? []).map((r: any) => [r.page_id, r.anunciante ?? ""])),
    enviadoEm: meta.data?.enviado_em ?? null,
    ultimaRodada: meta.data?.ultima_rodada ?? null,
    needsMigration: false,
  };
}

/** Grava a marcação da oferta. `null` volta para "Nova". */
export async function saveMarcacao(id: string, status: Marcacao | null) {
  if (isDemo()) {
    const next = { ...demoMarcacoes };
    if (status) next[id] = status;
    else delete next[id];
    demoMarcacoes = next;
    return;
  }
  const q = status
    ? db().from("minerador_marcacoes").upsert({ oferta_id: id, status, atualizado_em: new Date().toISOString() })
    : db().from("minerador_marcacoes").delete().eq("oferta_id", id);
  const { error } = await q;
  if (error) throw new Error(`Supabase: ${error.message}`);
}

export async function saveBloqueio(pageId: string, anunciante: string | null, bloquear: boolean) {
  if (isDemo()) {
    const next = { ...demoBloqueios };
    if (bloquear) next[pageId] = anunciante ?? "";
    else delete next[pageId];
    demoBloqueios = next;
    return;
  }
  const q = bloquear
    ? db().from("minerador_bloqueios").upsert({ page_id: pageId, anunciante, atualizado_em: new Date().toISOString() })
    : db().from("minerador_bloqueios").delete().eq("page_id", pageId);
  const { error } = await q;
  if (error) throw new Error(`Supabase: ${error.message}`);
}

// ---------- dados de exemplo (modo demonstração) ----------
function demo(id: string, nota: number, faixa: string, anunciante: string, dias: number, anuncios: number, a: any): OfertaMinerador {
  return {
    id, nota, faixa, anunciante, page_id: "p-" + id, dias, anuncios, primeira_vez: new Date().toISOString(), atualizado_em: null,
    dados: {
      id, nota, faixa, anunciante, dias, anuncios, nova: id === "d1", anterior: nota - 3, precoUsd: 17,
      linkAnuncio: "https://www.facebook.com/ads/library/", linkAnunciante: "https://www.facebook.com/ads/library/",
      linkVendas: "https://example.com/oferta", tituloAnuncio: "", textoAnuncio: "", analise: a,
    },
  };
}
const DEMO_OFERTAS: OfertaMinerador[] = [
  demo("d1", 94, "Campeã", "Mastering.com", 497, 385, {
    nome_produto: "Mixing & Mastering Cheat Sheet Binder", fator_uau: "fichário de colas com 385 anúncios e quase 500 dias no ar",
    nicho: "Música e produção musical", tipo: "Guia de consulta", preco_texto: "US$ 17", tem_funil: true, funil_texto: "Order bump de templates",
    como_funciona: "Fichário com folhas de consulta rápida para mixagem e masterização.", como_anuncio: "Vídeo mostrando o fichário aberto no estúdio.",
    brasil: {
      modelar_igual: "Guia de mixagem para produtores de funk e sertanejo.", modelar_com_alteracao: "Versão em PDF com checklists por estilo.",
      o_que_melhorar: "Adicionar presets prontos como bônus.",
      produto_principal: { nome: "Mixagem sem Mistério", formato: "PDF", preco_brl: "27", promessa: "Mixe como profissional em 7 dias" },
      bonus: [{ nome: "Checklist de master" }, { nome: "Tabela de frequências" }], order_bumps: [{ nome: "Pack de presets", preco_brl: "12,90" }],
    },
  }),
  demo("d2", 81, "Escalando", "Calm Parenting Co", 140, 42, {
    nome_produto: "Toddler Tantrum Script Cards", fator_uau: "cartões com frases prontas para birras", nicho: "Maternidade", tipo: "Cartões imprimíveis",
    preco_texto: "US$ 9", como_funciona: "Frases prontas para acalmar a criança.", como_anuncio: "UGC de mãe lendo um cartão.",
    brasil: { modelar_igual: "Cartões de frases para mães.", modelar_com_alteracao: "Versão por idade.", o_que_melhorar: "Áudio narrado de bônus." },
  }),
  demo("d3", 68, "Promissora", "Garden Planner", 45, 6, {
    nome_produto: "Small Space Garden Planner", fator_uau: "planner de horta para varanda", nicho: "Jardinagem", tipo: "Planner",
    preco_texto: "US$ 12", como_funciona: "Planner semanal de plantio.", como_anuncio: "Carrossel com fotos de varanda.",
    brasil: { modelar_igual: "Horta em apartamento.", modelar_com_alteracao: "Calendário por região.", o_que_melhorar: "Lista de compras pronta." },
  }),
  demo("d4", 55, "Em teste", "Random Shop", 5, 1, {
    descartar: true, motivo_descarte: "Produto físico com estoque.", nome_produto: "Gadget X", nicho: "Casa", tipo: "Físico",
  }),
];
