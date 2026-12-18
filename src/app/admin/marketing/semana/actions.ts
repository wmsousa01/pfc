"use server";

import { revalidatePath } from "next/cache";
import { exigir } from "@/lib/auth";
import type { ActionState } from "@/app/admin/producao/actions";
import { clearConfig, db, setConfig } from "@/lib/producao/store";
import { CORTES_AUTO_PAUSA, FB_AUTO_PAUSA, IG_AUTO_PAUSA, YT_AUTO_PAUSA } from "@/lib/social/auto-youtube";
import { cancelarNumeros, gerarNumeros, programarNumeros, salvarLegenda } from "@/lib/social/numeros-semana";
import { IG_TESTES_POR_DIA, JANELA_HORAS, contaBloqueadaChave, dentroDaJanela, isSegunda } from "@/lib/social/ritmo";

const refresh = () => {
  revalidatePath("/admin/marketing/semana");
  revalidatePath("/admin/marketing");
};

const str = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const fail = (e: unknown): ActionState => ({ ok: false, error: e instanceof Error ? e.message : String(e) });

function segundaDo(form: FormData): string {
  const s = str(form, "segunda");
  if (!isSegunda(s)) throw new Error("Semana inválida.");
  return s;
}

export async function gerarNumerosAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await exigir("marketing.editar");
  try {
    await gerarNumeros(segundaDo(form), { manterLegenda: str(form, "manter") === "1" });
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return fail(e);
  }
}

/** Salva a legenda e, conforme `modo`, publica agora ou programa. */
export async function programarNumerosAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await exigir("marketing.editar");
  try {
    const segunda = segundaDo(form);
    const legenda = str(form, "legenda").slice(0, 2200);
    if (!legenda) return { ok: false, error: "Escreva a legenda." };
    const modo = str(form, "modo");
    if (modo === "salvar") {
      await salvarLegenda(segunda, legenda);
    } else if (modo === "agora") {
      await programarNumeros(segunda, legenda, null);
    } else {
      const quando = new Date(`${str(form, "quando")}:00-03:00`);
      if (Number.isNaN(quando.getTime())) return { ok: false, error: "Data inválida." };
      if (quando.getTime() < Date.now() + 5 * 60_000) return { ok: false, error: "Escolha um horário no futuro." };
      await programarNumeros(segunda, legenda, quando);
    }
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    refresh();
    return fail(e);
  }
}

export async function cancelarNumerosAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await exigir("marketing.editar");
  try {
    await cancelarNumeros(segundaDo(form));
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Devolve à fila os Reels de teste que a Meta recusou pelo limite. A fila
 * espalha no ritmo de ritmo.ts (até 4 testes por dia, das 10h às 22h).
 */
export async function devolverTestesAction(_prev: ActionState): Promise<ActionState> {
  await exigir("marketing.editar");
  try {
    const { data, error } = await db()
      .from("social_posts")
      .select("id")
      .eq("platform", "instagram")
      .eq("trial", true)
      .eq("status", "erro")
      .ilike("error", "%maximum number of trial reels%")
      .order("scheduled_at", { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);
    // Já espalhados: um a cada (janela / testes por dia), só das 10h às 22h.
    const passo = (JANELA_HORAS / IG_TESTES_POR_DIA) * 3_600_000;
    let t = dentroDaJanela(Date.now() + 10 * 60_000);
    for (const row of data ?? []) {
      const now = new Date().toISOString();
      await db()
        .from("social_posts")
        .update({ status: "agendado", attempts: 0, error: null, container_id: null, scheduled_at: new Date(t).toISOString(), updated_at: now })
        .eq("id", row.id)
        .eq("status", "erro");
      t = dentroDaJanela(t + passo);
    }
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return fail(e);
  }
}

/** Liga ou pausa o agendamento automático no YouTube, no Instagram (rede=instagram) ou no Facebook (rede=facebook). */
export async function youtubeAutoAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await exigir("marketing.editar");
  try {
    const rede = str(form, "rede");
    const chave =
      rede === "instagram"
        ? IG_AUTO_PAUSA
        : rede === "facebook"
          ? FB_AUTO_PAUSA
          : rede === "youtube-cortes"
            ? CORTES_AUTO_PAUSA
            : YT_AUTO_PAUSA;
    if (str(form, "pausar") === "1") await setConfig(chave, "1");
    else await clearConfig(chave);
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return fail(e);
  }
}

/**
 * "Já confirmei": a conta da Meta foi liberada no app. Tira a trava da rede e
 * põe de volta, para já, os posts que a trava tinha empurrado.
 */
export async function liberarContaAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await exigir("marketing.editar");
  try {
    const rede = str(form, "rede") === "instagram" ? "instagram" : "facebook";
    await clearConfig(contaBloqueadaChave(rede));
    const { error } = await db()
      .from("social_posts")
      .update({ scheduled_at: new Date(Date.now() + 60_000).toISOString(), updated_at: new Date().toISOString() })
      .eq("platform", rede)
      .eq("status", "agendado")
      .like("error", "Conta travada pela Meta:%");
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Arquiva (cancelado) os vídeos do Facebook que ficaram em erro. São cortes
 * antigos: não vale republicar, e o número parado no aviso escondia o erro novo.
 */
export async function arquivarErrosFbAction(_prev: ActionState): Promise<ActionState> {
  await exigir("marketing.editar");
  try {
    const { error } = await db()
      .from("social_posts")
      .update({ status: "cancelado", updated_at: new Date().toISOString() })
      .eq("platform", "facebook")
      .eq("status", "erro");
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true, error: null };
  } catch (e) {
    return fail(e);
  }
}
