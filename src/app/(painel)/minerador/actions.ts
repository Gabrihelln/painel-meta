"use server";

import { refresh } from "next/cache";
import { saveBloqueio, saveMarcacao, type Marcacao } from "@/lib/minerador";
import { requireSession } from "@/lib/session";

const VALID: (Marcacao | null)[] = ["potencial", "modelada", "descartada", null];

export async function marcarOfertaAction(id: string, status: Marcacao | null): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!id || !VALID.includes(status)) return { ok: false, error: "Marcação inválida" };
  try {
    await saveMarcacao(id, status);
    refresh();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function bloquearAnuncianteAction(pageId: string, anunciante: string | null, bloquear: boolean): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!pageId) return { ok: false, error: "Anunciante sem identificação" };
  try {
    await saveBloqueio(pageId, anunciante, bloquear);
    refresh();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
