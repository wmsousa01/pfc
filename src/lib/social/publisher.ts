import "server-only";
import { db, getConfig, setConfig } from "@/lib/producao/store";
import { connectedChannel, uploadVideo } from "@/lib/producao/youtube-api";
import {
  MetaError,
  fbPublishVideo,
  igContainerStatus,
  igCreateReel,
  igPublish,
  igPublishingUsage,
  igReelInsights,
} from "./meta";
import {
  CONTA_BLOQUEADA_MS,
  DESTAQUE_ATE,
  IG_TESTES_BLOQUEIO,
  IG_TESTES_POR_DIA,
  METRICAS_DIAS,
  RITMO,
  contaBloqueadaChave,
  dentroDaJanela,
  isDestaque,
  lerContaBloqueada,
  ytPorDia,
} from "./ritmo";
import { activeConnection, connectionById, revokeConnection, updatePost, type Platform, type SocialPost } from "./store";
import { youtubeShortMeta } from "./youtube-meta";

/** Um "publicando" mais velho que isso morreu no meio (timeout da função). */
const STALE_MS = 15 * 60_000;
/** Container do Instagram que não termina nisso não vai terminar. */
const IG_MAX_MS = 30 * 60_000;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 10 * 60_000;
/** Depois disso a rodada não pega post novo: o upload do YouTube leva ~1 min. */
const BUDGET_MS = 150_000;

/**
 * Teto de Reels por 24h no Instagram (perfil + teste). O ritmo de todas as
 * redes, a janela de horário e o teto dos testes ficam em ritmo.ts.
 */
export const IG_DAILY_MAX = RITMO.instagram.porDia;
const JITTER_MS = 15 * 60_000;
/** Perfis com atalho de collab no formulário (sem @). */
export const IG_COLLAB_FAVORITOS = ["ladoaladob26"];
/** Uso da API (inclui outras ferramentas) a partir do qual a fila para. */
const IG_API_STOP = 25;

/**
 * Métricas de todo Reel do Instagram (teste, promovido ou do perfil) por
 * METRICAS_DIAS: de hora em hora nos 3 primeiros dias, depois a cada 12 h.
 * Antes só os testes não promovidos eram lidos, e os melhores posts paravam
 * de ser medidos justamente quando chegavam ao perfil.
 */
const METRICS_HOT_MS = 3 * 86_400_000;
const METRICS_EVERY_MS = 60 * 60_000;
const METRICS_SLOW_MS = 12 * 60 * 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Corte não abriu no R2 (HTTP ${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}

async function meta(platform: "instagram" | "facebook") {
  const c = await activeConnection(platform);
  if (!c) throw new Error(`${platform === "instagram" ? "Instagram" : "Facebook"} não conectado (/admin/marketing).`);
  return c;
}

/** Conta do Instagram do post: o perfil extra escolhido (ex.: Lado A Lado B) ou a principal. */
async function igDe(perfilId: number | null) {
  if (!perfilId) return meta("instagram");
  const c = await connectionById(perfilId);
  if (!c) throw new Error("O perfil do Instagram escolhido para este post foi desconectado (/admin/marketing, aba Contas).");
  return c;
}

/** O bloqueio dos testes vale por conta: cada perfil tem o seu limite na Meta. */
const bloqueioTestes = (perfilId: number | null) => (perfilId ? `${IG_TESTES_BLOQUEIO}:${perfilId}` : IG_TESTES_BLOQUEIO);

async function published(p: SocialPost, externalId: string, url: string | null) {
  await updatePost(p.id, {
    status: "publicado",
    external_id: externalId,
    post_url: url,
    error: null,
    published_at: new Date().toISOString(),
  });
}

/** Termina um Reel: espera o container ficar pronto e publica. false = ainda processando. */
async function finishReel(p: SocialPost, waitMs: number): Promise<boolean> {
  const c = await igDe(p.perfil_id);
  const until = Date.now() + waitMs;
  for (;;) {
    const s = await igContainerStatus(p.container_id!, c.token);
    if (s.code === "FINISHED") {
      const r = await igPublish(c.accountId, c.token, p.container_id!);
      await published(p, r.id, r.url);
      return true;
    }
    if (s.code === "ERROR" || s.code === "EXPIRED") {
      throw new Error(`Instagram recusou o vídeo: ${s.detail ?? s.code}`);
    }
    if (Date.now() + 5_000 > until) return false;
    await sleep(5_000);
  }
}

async function publishOne(p: SocialPost): Promise<void> {
  switch (p.platform) {
    case "youtube": {
      const canal = p.canal ?? "principal";
      // Canal de cortes desconectado: o post falha em vez de cair no principal.
      if (!(await connectedChannel(canal))) {
        throw new Error(`Canal do YouTube (${canal}) não conectado (/admin/producao/config).`);
      }
      const yt = await youtubeShortMeta(p);
      // Grava o título que de fato saiu, para a fila mostrar o mesmo que o canal.
      if (yt.title !== p.title) await updatePost(p.id, { title: yt.title });
      const id = await uploadVideo(await download(p.video_url), yt, canal);
      await published(p, id, `https://youtube.com/shorts/${id}`);
      return;
    }
    case "instagram": {
      const c = await igDe(p.perfil_id);
      const collab = p.collaborators ?? [];
      let containerId: string;
      try {
        containerId = await igCreateReel(c.accountId, c.token, p.video_url, p.caption, p.trial, collab);
      } catch (e) {
        // A Meta não documenta se reel de teste aceita collab. Se recusar,
        // o teste sai sem o convite e o post avisa, em vez de travar a fila.
        if (!(e instanceof MetaError) || e.tokenDead || !p.trial || collab.length === 0) throw e;
        containerId = await igCreateReel(c.accountId, c.token, p.video_url, p.caption, true);
        await updatePost(p.id, { collab_dropped: true });
      }
      await updatePost(p.id, { status: "processando", container_id: containerId, connection_id: c.id });
      await finishReel({ ...p, container_id: containerId }, 60_000);
      return;
    }
    case "facebook": {
      const c = await meta("facebook");
      const r = await fbPublishVideo(c.accountId, c.token, p.video_url, p.title, p.caption);
      await updatePost(p.id, { connection_id: c.id });
      await published(p, r.id, r.url);
      return;
    }
    case "tiktok":
      throw new Error("TikTok ainda não está ligado (fase 2).");
  }
}

/** Falhou: tenta de novo em 10 min até MAX_ATTEMPTS; token morto vai direto para erro. */
async function failed(p: SocialPost, e: unknown): Promise<void> {
  // Limite de reels de teste da Meta: não é falha do post. Para os testes por
  // 24 h e o post volta para a fila, sem gastar tentativa.
  if (p.platform === "instagram" && p.trial && TRIAL_LIMIT.test(msg(e))) {
    const ate = Date.now() + 86_400_000;
    await setConfig(bloqueioTestes(p.perfil_id), new Date(ate).toISOString());
    await updatePost(p.id, {
      status: "agendado",
      container_id: null,
      error: "Limite de reels de teste da Meta: a fila parou os testes por 24 h e tenta de novo depois.",
      scheduled_at: new Date(dentroDaJanela(ate)).toISOString(),
    });
    return;
  }
  // Conta travada pela Meta (confirmar identidade no app): não é falha do
  // post. Para a rede por CONTA_BLOQUEADA_MS e o post volta para a fila.
  if (e instanceof MetaError && e.contaBloqueada && (p.platform === "facebook" || p.platform === "instagram")) {
    const ate = Date.now() + CONTA_BLOQUEADA_MS;
    await setConfig(contaBloqueadaChave(p.platform), JSON.stringify({ ate: new Date(ate).toISOString(), erro: msg(e) }));
    await updatePost(p.id, {
      status: "agendado",
      container_id: null,
      error: `Conta travada pela Meta: ${msg(e)}`,
      scheduled_at: new Date(dentroDaJanela(ate)).toISOString(),
    });
    return;
  }
  const attempts = p.attempts + 1;
  const dead = e instanceof MetaError && e.tokenDead;
  if (dead && p.connection_id) await revokeConnection(p.connection_id);
  const retry = !dead && attempts < MAX_ATTEMPTS && p.platform !== "tiktok";
  await updatePost(p.id, {
    attempts,
    error: msg(e),
    status: retry ? "agendado" : "erro",
    // Reel com container quebrado recomeça do zero.
    container_id: null,
    ...(retry ? { scheduled_at: new Date(Date.now() + RETRY_MS).toISOString() } : {}),
  });
}

const TRIAL_LIMIT = /maximum number of trial reels/i;

/**
 * null = a rede pode receber o post agora; senão, o próximo horário permitido
 * pela janela (10h–22h), pelo teto por 24h e pelo intervalo da rede (ritmo.ts).
 * No Instagram, os testes têm teto próprio e param enquanto durar o bloqueio.
 * Cada perfil (principal ou extra) tem o seu ritmo: as contas não dividem o teto.
 * No YouTube, idem para cada canal (principal e cortes, ritmo.ts ytPorDia).
 */
async function proximoHorario(
  platform: Platform,
  trial: boolean,
  perfilId: number | null,
  destaque = false,
  yt: { canal: "cortes" | null; cortesConectado: boolean } = { canal: null, cortesConectado: false }
): Promise<Date | null> {
  const day = 86_400_000;
  const now = Date.now();
  const r =
    platform === "youtube"
      ? { ...RITMO.youtube, porDia: ytPorDia(yt.canal ?? "principal", yt.cortesConectado) }
      : RITMO[platform];
  const fimJanela = destaque ? DESTAQUE_ATE : undefined;
  let q = db()
    .from("social_posts")
    .select("published_at, updated_at, trial")
    .eq("platform", platform);
  q = perfilId ? q.eq("perfil_id", perfilId) : q.is("perfil_id", null);
  if (platform === "youtube") q = yt.canal ? q.eq("canal", yt.canal) : q.is("canal", null);
  const { data } = await q.or(`status.eq.processando,and(status.eq.publicado,published_at.gte.${new Date(now - day).toISOString()})`);
  const rows = (data ?? []).map((x) => ({ t: new Date(x.published_at ?? x.updated_at).getTime(), trial: !!x.trial }));
  const times = rows.map((x) => x.t).sort((a, b) => a - b);

  let next = dentroDaJanela(now, fimJanela);
  // O destaque do episódio não espera o teto nem o intervalo: é um por live.
  if (!destaque) {
    if (times.length >= r.porDia) next = Math.max(next, times[times.length - r.porDia] + day);
    if (times.length > 0) next = Math.max(next, times[times.length - 1] + r.intervaloMin * 60_000);
  }
  if (platform === "facebook" || (platform === "instagram" && !perfilId)) {
    const trava = lerContaBloqueada(await getConfig(contaBloqueadaChave(platform)).catch(() => null));
    if (trava && Date.parse(trava.ate) > now) next = Math.max(next, Date.parse(trava.ate));
  }

  if (platform === "instagram" && trial) {
    const testes = rows.filter((x) => x.trial).map((x) => x.t).sort((a, b) => a - b);
    if (testes.length >= IG_TESTES_POR_DIA) next = Math.max(next, testes[testes.length - IG_TESTES_POR_DIA] + day);
    const bloqueio = Date.parse((await getConfig(bloqueioTestes(perfilId)).catch(() => null)) ?? "");
    if (bloqueio > now) next = Math.max(next, bloqueio);
  }

  if (next <= now && platform === "instagram") {
    const c = await igDe(perfilId).catch(() => null);
    const usage = c ? await igPublishingUsage(c.accountId, c.token).catch(() => 0) : 0;
    if (usage >= IG_API_STOP) next = now + 3 * 3_600_000;
  }
  if (next <= now) return null;
  return new Date(dentroDaJanela(next + Math.random() * (destaque ? 60_000 : JITTER_MS), fimJanela));
}

/** Atualiza os insights dos Reels publicados nos últimos METRICAS_DIAS. */
async function refreshIgMetrics(started: number): Promise<number> {
  // Cada Reel é lido com o token da conta que publicou (principal ou perfil extra).
  const contas = new Map<number, Awaited<ReturnType<typeof igDe>> | null>();
  const contaDe = async (perfilId: number | null) => {
    const k = perfilId ?? 0;
    if (!contas.has(k)) contas.set(k, await igDe(perfilId).catch(() => null));
    return contas.get(k) ?? null;
  };
  const now = Date.now();
  const { data } = await db()
    .from("social_posts")
    .select("id, external_id, published_at, metrics, metrics_at, perfil_id")
    .eq("platform", "instagram")
    .eq("status", "publicado")
    .gte("published_at", new Date(now - METRICAS_DIAS * 86_400_000).toISOString())
    .or(`metrics_at.is.null,metrics_at.lt.${new Date(now - METRICS_EVERY_MS).toISOString()}`)
    .order("metrics_at", { ascending: true, nullsFirst: true })
    .limit(40);
  const due = (data ?? []).filter((p) => {
    if (!p.metrics_at) return true;
    const idade = now - new Date(p.published_at).getTime();
    return now - new Date(p.metrics_at).getTime() >= (idade < METRICS_HOT_MS ? METRICS_EVERY_MS : METRICS_SLOW_MS);
  });
  let n = 0;
  for (const p of due.slice(0, 10)) {
    if (!p.external_id || Date.now() - started > BUDGET_MS + 60_000) break;
    const c = await contaDe(p.perfil_id);
    if (!c) continue;
    try {
      const metrics = await igReelInsights(p.external_id, c.token);
      await updatePost(p.id, { metrics, metrics_at: new Date().toISOString() });
      n++;
    } catch (e) {
      // Guarda a última leitura boa: o erro não apaga o histórico do post.
      await updatePost(p.id, { metrics: { ...(p.metrics ?? {}), erro: msg(e) }, metrics_at: new Date().toISOString() });
    }
  }
  return n;
}

/** Marca "publicando" só se ninguém pegou antes — cron e botão não duplicam. */
async function claim(id: string): Promise<SocialPost | null> {
  const { data } = await db()
    .from("social_posts")
    .update({ status: "publicando", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "agendado")
    .select("*")
    .maybeSingle();
  return (data as SocialPost) ?? null;
}

/**
 * Rodada da fila: recupera os travados, termina os Reels em processamento e
 * publica os agendados que venceram (mais antigos primeiro).
 */
export async function runSocialQueue(limit = 4) {
  const started = Date.now();
  const now = new Date().toISOString();
  const out = { publicados: 0, processando: 0, erros: 0, travados: 0, adiados: 0, metricas: 0 };

  // Não dá para saber se o upload chegou na rede: erro, sem tentar sozinho.
  const { data: stale } = await db()
    .from("social_posts")
    .update({ status: "erro", error: "Interrompido no meio da publicação. Confira na rede antes de tentar de novo." })
    .eq("status", "publicando")
    .lt("updated_at", new Date(Date.now() - STALE_MS).toISOString())
    .select("id");
  out.travados = stale?.length ?? 0;

  const { data: proc } = await db().from("social_posts").select("*").eq("status", "processando").limit(10);
  for (const p of (proc ?? []) as SocialPost[]) {
    try {
      if (await finishReel(p, 0)) out.publicados++;
      else if (Date.now() - new Date(p.updated_at).getTime() > IG_MAX_MS) {
        throw new Error("O Instagram não terminou de processar o vídeo em 30 min.");
      } else out.processando++;
    } catch (e) {
      await failed(p, e);
      out.erros++;
    }
  }

  const { data: due } = await db()
    .from("social_posts")
    .select("id, platform, trial, perfil_id, created_by, canal")
    .eq("status", "agendado")
    .lte("scheduled_at", now)
    .order("scheduled_at", { ascending: true })
    .limit(limit);
  const cortesConectado = (due ?? []).some((r) => r.platform === "youtube")
    ? !!(await connectedChannel("cortes").catch(() => null))
    : false;
  for (const row of due ?? []) {
    if (Date.now() - started > BUDGET_MS) break;
    {
      const slot = await proximoHorario(row.platform as Platform, !!row.trial, row.perfil_id ?? null, isDestaque(row), {
        canal: row.canal ?? null,
        cortesConectado,
      });
      if (slot) {
        await db()
          .from("social_posts")
          .update({ scheduled_at: slot.toISOString(), updated_at: new Date().toISOString() })
          .eq("id", row.id)
          .eq("status", "agendado");
        out.adiados++;
        continue;
      }
    }
    const p = await claim(row.id);
    if (!p) continue;
    try {
      await publishOne(p);
      const after = await db().from("social_posts").select("status").eq("id", p.id).single();
      if (after.data?.status === "publicado") out.publicados++;
      else out.processando++;
    } catch (e) {
      await failed(p, e);
      out.erros++;
    }
  }

  out.metricas = await refreshIgMetrics(started).catch(() => 0);
  return out;
}
