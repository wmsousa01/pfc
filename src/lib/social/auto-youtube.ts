import "server-only";
import { listJobCuts, isContentaConfigured, type ContentaCut } from "@/lib/producao/contenta";
import { TEXT_MODEL, generate, isGeminiConfigured } from "@/lib/producao/gemini";
import { refreshCuttingLives, type ProducaoLive } from "@/lib/producao/lives";
import { db, getConfig, setConfig } from "@/lib/producao/store";
import { connectedChannel } from "@/lib/producao/youtube-api";
import { defaultCaption, instagramCaption, nacionalCaption } from "./caption";
import { CRIADO_DESTAQUE, IG_MAX_SEGUNDOS, IG_TESTES_POR_DIA, RITMO, YT_POR_DIA } from "./ritmo";
import { activeConnection, type Platform } from "./store";

/**
 * Publicação automática dos Shorts no YouTube (16/11/2026).
 *
 * Quando o job de shorts de uma live termina no Contenta, o Gemini ranqueia os
 * cortes pelo que performa no canal e os AUTO_POR_LIVE melhores entram na fila
 * do YouTube, nos próximos horários livres (HORARIOS, em Brasília). O resto
 * fica no Contenta para quem quiser programar à mão em /admin/marketing.
 *
 * Live que já tem qualquer post de YouTube do job de shorts é pulada: a equipe
 * programou à mão, ou a automação já passou por ela.
 *
 * Instagram automático (17/11/2026): os mesmos cortes, na mesma ordem da IA,
 * saem como Reel de teste (a Meta promove sozinha os que forem bem, meta.ts)
 * nos HORARIOS_IG. Só cortes verticais de até IG_MAX_SEGUNDOS. O Reel do
 * perfil continua à mão. Pausa e marco inicial próprios (ig_auto_*).
 *
 * Destaque do episódio (30/11/2026): o 1º do ranking sai PÚBLICO logo depois
 * da live, como Reel do perfil no Instagram e vídeo na Página do Facebook
 * (CRIADO_DESTAQUE em ritmo.ts). Os demais seguem como teste no Instagram e
 * passam na frente dos testes de episódios mais antigos que ainda estão na
 * fila (priorizarNovos): conteúdo novo primeiro, o atrasado vem depois.
 */

/** Chave em producao_config: "1" pausa a automação. */
export const YT_AUTO_PAUSA = "yt_auto_pausado";
/** Primeira rodada: lives encerradas antes disso não entram (não posta o arquivo). */
const YT_AUTO_DESDE = "yt_auto_desde";
/** Última rodada, para rodar no máximo a cada INTERVALO_MS (a fila roda a cada 5 min). */
const YT_AUTO_ULTIMA = "yt_auto_ultima";
const INTERVALO_MS = 30 * 60_000;

/** Quantos shorts de cada live vão para o YouTube. 5 lives × 5 ≈ 25 por semana, dentro de 4/dia. */
export const AUTO_POR_LIVE = 5;
/**
 * Horários de Brasília, um por vaga do dia (RITMO.youtube.porDia). Três horas
 * entre eles, todos dentro da janela 10h–22h, com até 40 min de folga aleatória.
 */
export const HORARIOS = [10, 13, 16, 19].slice(0, RITMO.youtube.porDia);
const FOLGA_MS = 40 * 60_000;

/**
 * Canal de cortes (21/11/2026). Conectado em /admin/producao/config, ele recebe
 * os Shorts de alcance nacional e o principal fica com os da região (ranquear
 * marca quais são). Pausa e marco inicial próprios: lives anteriores à conexão
 * não vão para o canal novo.
 */
export const CORTES_AUTO_PAUSA = "yt_cortes_auto_pausado";
const CORTES_AUTO_DESDE = "yt_cortes_auto_desde";
// Mesmas vagas dos cortes magnéticos (PROD-130): um nacional não cai perto de um magnético.
export const HORARIOS_CORTES = [10, 13, 16, 19].slice(0, YT_POR_DIA.cortes);
export const HORARIOS_PRINCIPAL_COM_CORTES = [12, 19].slice(0, YT_POR_DIA.principalComCortes);
/** Cortes da região por live no principal. Live sem assunto local não manda nenhum. */
export const AUTO_POR_LIVE_LOCAL = 3;

export async function isCortesAutoPaused(): Promise<boolean> {
  return (await getConfig(CORTES_AUTO_PAUSA)) === "1";
}

const BRT_MS = 3 * 3_600_000;
const DIA = 86_400_000;
const meiaNoiteBrt = (t: number) => Math.floor((t - BRT_MS) / DIA) * DIA + BRT_MS;

/** Shorts de verdade: o YouTube só trata como Short até 3 min. */
const isShort = (c: ContentaCut) => c.durationSec == null || (c.durationSec >= 8 && c.durationSec <= 180);

export async function isYoutubeAutoPaused(): Promise<boolean> {
  return (await getConfig(YT_AUTO_PAUSA)) === "1";
}

/** Chave em producao_config: "1" pausa o Instagram automático. */
export const IG_AUTO_PAUSA = "ig_auto_pausado";
/** Lives disparadas antes disso não vão para o Instagram automático. */
const IG_AUTO_DESDE = "ig_auto_desde";
/** Horários dos Reels de teste: uma hora depois de cada Short, um por vaga de teste do dia. */
export const HORARIOS_IG = [11, 14, 17, 20].slice(0, IG_TESTES_POR_DIA);

export async function isInstagramAutoPaused(): Promise<boolean> {
  return (await getConfig(IG_AUTO_PAUSA)) === "1";
}

/** Chave em producao_config: "1" pausa o destaque automático no Facebook. */
export const FB_AUTO_PAUSA = "fb_auto_pausado";
const FB_AUTO_DESDE = "fb_auto_desde";

export async function isFacebookAutoPaused(): Promise<boolean> {
  return (await getConfig(FB_AUTO_PAUSA)) === "1";
}

/** Reel do Instagram: só vertical e até IG_MAX_SEGUNDOS (16:9 deu 0 views). */
const serveInstagram = (c: ContentaCut, outputFormat: string | null) =>
  outputFormat !== "landscape" && isShort(c) && (c.durationSec == null || c.durationSec <= IG_MAX_SEGUNDOS);

type Ranking = {
  /** Do mais para o menos promissor. */
  ordem: ContentaCut[];
  /**
   * Cortes de interesse da região (canal principal). Só é preenchido quando o
   * canal de cortes está conectado; vazio, tudo segue para o principal como antes.
   */
  locais: Set<ContentaCut>;
};

/**
 * Ordena os cortes do melhor para o pior, pelo que a auditoria do canal
 * mostrou que performa. Com `separar`, também marca quais são da região.
 * Sem Gemini, ou se ele falhar, fica a ordem do Contenta e nenhum corte local
 * (o principal não recebe nada dessa live, em vez de receber corte nacional).
 */
async function ranquear(cuts: ContentaCut[], liveTitle: string, separar: boolean): Promise<Ranking> {
  const vazio: Ranking = { ordem: cuts, locais: new Set() };
  if (!isGeminiConfigured() || (cuts.length <= 1 && !separar)) return vazio;
  const lista = cuts
    .map((c, i) => `${i}. [${c.durationSec ?? "?"}s] ${c.title ?? "(sem título)"} — ${(c.description ?? "").slice(0, 300)}`)
    .join("\n");
  const local = separar
    ? `

Além da ordem, liste em "locais" os índices dos cortes de interesse da REGIÃO (Mogi Guaçu, Mogi Mirim e cidades vizinhas): falam de time, campeonato, empresa, evento, lugar, pessoa conhecida ou problema da cidade, ou o convidado conta a própria história na região.
Esses vão para o canal principal, que é local (lá o público da região assiste às lives e aos shorts de gente que ele conhece). Os outros vão para um canal de cortes nacional.
Corte de assunto geral (comportamento, saúde, humor, futebol profissional) NÃO é local, mesmo que o convidado seja da região.`
    : "";
  const prompt = `Você escolhe quais cortes do podcast "Papo Fora da Caixa" (Mogi Guaçu, SP) vão para o YouTube Shorts.
Episódio: ${liveTitle}

O que o Analytics do canal mostra (90 dias até 14/11/2026):
- viralizam: futebol, nostalgia dos anos 80/90, humor e memes, situações locais com humor, frase forte ou polêmica de quem fala, comportamento e emoção (filhos, medo, dinheiro)
- performam mal: explicação técnica, assunto institucional de empresa, conselho genérico, corte que só faz sentido com o contexto do episódio
- o público dos Shorts é nacional, 25–44 anos, maioria homens: o corte precisa se sustentar sozinho para quem nunca viu o programa
- na auditoria de 21/11/2026, as lives mais vistas foram de futebol amador da região (Trem FC, LA12, Brais FC, Paulista)

Cortes:
${lista}

Ordene TODOS os cortes do mais para o menos promissor como Short. Responda só com os índices.${local}`;
  try {
    const json = await generate(TEXT_MODEL, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            ordem: { type: "ARRAY", items: { type: "INTEGER" } },
            ...(separar ? { locais: { type: "ARRAY", items: { type: "INTEGER" } } } : {}),
          },
          required: separar ? ["ordem", "locais"] : ["ordem"],
        },
      },
    });
    const r = JSON.parse(json.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}") as {
      ordem?: number[];
      locais?: number[];
    };
    const vistos = new Set<number>();
    const ordem: ContentaCut[] = [];
    for (const i of r.ordem ?? []) {
      if (Number.isInteger(i) && cuts[i] && !vistos.has(i)) {
        vistos.add(i);
        ordem.push(cuts[i]);
      }
    }
    // O que o modelo esqueceu vai para o fim, na ordem do Contenta.
    cuts.forEach((c, i) => !vistos.has(i) && ordem.push(c));
    const locais = new Set((r.locais ?? []).filter((i) => Number.isInteger(i) && cuts[i]).map((i) => cuts[i]));
    return { ordem, locais };
  } catch (e) {
    console.warn("[yt-auto] ranking:", e);
    return vazio;
  }
}

/**
 * Os próximos `n` horários livres da rede (e do canal, no YouTube) a partir de
 * agora. Posts em `ignorar` não ocupam vaga (são os que vão ser reagendados junto).
 */
async function proximosHorarios(
  platform: Platform,
  horarios: number[],
  n: number,
  ignorar = new Set<string>(),
  canal: "cortes" | null = null
): Promise<Date[]> {
  const agora = Date.now();
  let q = db()
    .from("social_posts")
    .select("id, scheduled_at")
    .eq("platform", platform)
    .is("perfil_id", null)
    .in("status", ["agendado", "publicando", "processando", "publicado"])
    .gte("scheduled_at", new Date(agora - DIA).toISOString());
  if (platform === "youtube") q = canal ? q.eq("canal", canal) : q.is("canal", null);
  const { data } = await q.limit(2000);
  const ocupados = (data ?? []).filter((r) => !ignorar.has(r.id as string)).map((r) => Date.parse(r.scheduled_at as string));
  const out: Date[] = [];
  const minimo = agora + 15 * 60_000;
  for (let d = 0; d < 120 && out.length < n; d++) {
    const dia = meiaNoiteBrt(agora) + d * DIA;
    for (const h of horarios) {
      const t = dia + h * 3_600_000;
      if (t < minimo) continue;
      // Vaga tomada por post já agendado perto dela (à mão ou rodada anterior).
      if (ocupados.some((o) => Math.abs(o - t) < 90 * 60_000)) continue;
      out.push(new Date(t + Math.floor(Math.random() * FOLGA_MS)));
      if (out.length >= n) break;
    }
  }
  return out;
}

type Rede = {
  /** Chave do resultado: a rede, ou "youtube-cortes" para o canal de cortes. */
  id: "youtube" | "youtube-cortes" | "instagram" | "facebook";
  platform: "youtube" | "instagram" | "facebook";
  /** YouTube: canal de destino (null = principal). */
  canal: "cortes" | null;
  /** Marco inicial (ISO): lives disparadas antes dele não entram. */
  desde: string;
  horarios: number[];
  serve: (c: ContentaCut, outputFormat: string | null, rk: Ranking) => boolean;
  caption: (c: ContentaCut) => string;
  trial: boolean;
  /** O 1º do ranking sai público logo depois da live (destaque do episódio). */
  destaque: boolean;
  /** Quantos cortes da live vão para a rede, contando o destaque. */
  quantos: number;
};

/**
 * Os testes do Instagram de conteúdo mais antigo que `antesDe` (ainda na
 * fila, perfil principal) cedem a vez: os `n` cortes novos pegam as próximas
 * vagas e os antigos vão para as seguintes, na ordem em que estavam.
 */
async function priorizarNovos(n: number, antesDe: string): Promise<Date[]> {
  const { data } = await db()
    .from("social_posts")
    .select("id")
    .eq("platform", "instagram")
    .eq("trial", true)
    .eq("status", "agendado")
    .is("perfil_id", null)
    .lt("created_at", antesDe)
    .order("scheduled_at", { ascending: true })
    .limit(500);
  const antigos = (data ?? []).map((r) => r.id as string);
  const vagas = await proximosHorarios("instagram", HORARIOS_IG, n + antigos.length, new Set(antigos));
  const agora = new Date().toISOString();
  for (let i = 0; i < antigos.length; i++) {
    const at = vagas[n + i];
    if (!at) break;
    await db()
      .from("social_posts")
      .update({ scheduled_at: at.toISOString(), updated_at: agora })
      .eq("id", antigos[i])
      .eq("status", "agendado");
  }
  return vagas.slice(0, n);
}

export type AutoYoutubeResult =
  | { live: string; agendados: Partial<Record<Rede["id"], number>>; ranking: string[] }
  | string;

/** Marco inicial da rede, gravado na primeira rodada para não postar o arquivo. */
async function desdeDe(chave: string, agora: number): Promise<string> {
  const v = await getConfig(chave);
  if (v) return v;
  const novo = new Date(agora).toISOString();
  await setConfig(chave, novo);
  return novo;
}

/**
 * Uma rodada: agenda no máximo uma live (o ranking custa uma chamada ao
 * Gemini), no YouTube e no Instagram, cada rede com a sua pausa.
 */
export async function runYoutubeAuto(): Promise<AutoYoutubeResult> {
  if (!isContentaConfigured()) return "sem Contenta";
  const [ytPausado, igPausado, fbPausado, cortesPausado, canalCortes] = await Promise.all([
    isYoutubeAutoPaused(),
    isInstagramAutoPaused(),
    isFacebookAutoPaused(),
    isCortesAutoPaused(),
    connectedChannel("cortes").catch(() => null),
  ]);
  const cortesAtivo = !!canalCortes && !cortesPausado;
  if (ytPausado && igPausado && fbPausado && !cortesAtivo) return "pausado";

  const agora = Date.now();
  const ultima = await getConfig(YT_AUTO_ULTIMA);
  if (ultima && agora - Date.parse(ultima) < INTERVALO_MS) return "aguardando";
  await setConfig(YT_AUTO_ULTIMA, new Date(agora).toISOString());

  // Com o canal de cortes conectado (mesmo pausado), o principal fica só com os
  // cortes da região: o nacional não volta para o principal durante a pausa.
  const separar = !!canalCortes;
  const redes: Rede[] = [];
  if (!ytPausado) {
    redes.push({
      id: "youtube",
      platform: "youtube",
      canal: null,
      desde: await desdeDe(YT_AUTO_DESDE, agora),
      horarios: separar ? HORARIOS_PRINCIPAL_COM_CORTES : HORARIOS,
      serve: separar ? (c, _f, rk) => isShort(c) && rk.locais.has(c) : (c) => isShort(c),
      caption: defaultCaption,
      trial: false,
      destaque: false,
      quantos: separar ? AUTO_POR_LIVE_LOCAL : AUTO_POR_LIVE,
    });
  }
  if (cortesAtivo) {
    redes.push({
      id: "youtube-cortes",
      platform: "youtube",
      canal: "cortes",
      desde: await desdeDe(CORTES_AUTO_DESDE, agora),
      horarios: HORARIOS_CORTES,
      serve: (c, _f, rk) => isShort(c) && !rk.locais.has(c),
      caption: nacionalCaption,
      trial: false,
      destaque: false,
      quantos: AUTO_POR_LIVE,
    });
  }
  if (!igPausado) {
    redes.push({
      id: "instagram",
      platform: "instagram",
      canal: null,
      desde: await desdeDe(IG_AUTO_DESDE, agora),
      horarios: HORARIOS_IG,
      serve: serveInstagram,
      caption: instagramCaption,
      trial: true,
      destaque: true,
      quantos: AUTO_POR_LIVE,
    });
  }
  // Facebook: só o destaque, o mesmo corte do Instagram, e só com a Página conectada.
  if (!fbPausado && (await activeConnection("facebook").catch(() => null))) {
    redes.push({
      id: "facebook",
      platform: "facebook",
      canal: null,
      desde: await desdeDe(FB_AUTO_DESDE, agora),
      horarios: [],
      serve: serveInstagram,
      caption: defaultCaption,
      trial: false,
      destaque: true,
      quantos: 1,
    });
  }
  if (redes.length === 0) return "pausado";
  const desde = redes.map((r) => r.desde).sort()[0];

  // Sem isso, um job pronto no Contenta só vira "done" quando alguém abre o painel.
  await refreshCuttingLives().catch((e) => console.warn("[auto] refresh:", e));

  const { data } = await db()
    .from("producao_lives")
    .select("*")
    .neq("status", "ignorada")
    .gte("triggered_at", desde)
    .order("triggered_at", { ascending: true })
    .limit(20);
  const lives = (data ?? []) as ProducaoLive[];

  for (const live of lives) {
    const job = live.jobs.find((j) => j.mode === "shorts" && j.status === "done");
    if (!job) continue;
    const disparada = Date.parse(live.triggered_at ?? live.created_at);

    // Redes sem nenhum post desse job: quem já tem foi programado à mão ou por rodada anterior.
    const pendentes: Rede[] = [];
    for (const r of redes) {
      if (disparada < Date.parse(r.desde)) continue;
      let q = db()
        .from("social_posts")
        .select("id", { count: "exact", head: true })
        .eq("platform", r.platform)
        .eq("contenta_job_id", job.jobId);
      if (r.platform === "youtube") q = r.canal ? q.eq("canal", r.canal) : q.is("canal", null);
      const { count } = await q;
      if ((count ?? 0) === 0) pendentes.push(r);
    }
    if (pendentes.length === 0) continue;

    const { items, outputFormat } = await listJobCuts(job.jobId);
    // Antes do ranking, só a forma do corte decide (serveInstagram já exige isShort).
    const cuts = items.filter(isShort);
    if (cuts.length === 0) continue;
    const rk = await ranquear(cuts, live.title, separar);

    // Corte que já saiu (ou está agendado) num canal do YouTube não vai para o outro.
    const { data: jaNoYoutube } = await db()
      .from("social_posts")
      .select("cut_file")
      .eq("platform", "youtube")
      .eq("contenta_job_id", job.jobId)
      .neq("status", "cancelado");
    const usados = new Set((jaNoYoutube ?? []).map((x) => x.cut_file as string));

    const agendados: Partial<Record<Rede["id"], number>> = {};
    for (const r of pendentes) {
      const escolhidos = rk.ordem
        .filter((c) => r.serve(c, outputFormat, rk))
        .filter((c) => r.platform !== "youtube" || !usados.has(c.file))
        .slice(0, r.quantos);
      if (escolhidos.length === 0) continue;
      // Destaque: já; a fila segura até a janela dele (DESTAQUE_ATE em ritmo.ts).
      const resto = r.destaque ? escolhidos.length - 1 : escolhidos.length;
      const fila =
        resto === 0
          ? []
          : r.platform === "instagram"
            ? await priorizarNovos(resto, live.triggered_at ?? live.created_at)
            : await proximosHorarios(r.platform, r.horarios, resto, undefined, r.canal);
      const horarios = r.destaque ? [new Date(Date.now() + 60_000), ...fila] : fila;
      let n = 0;
      for (let i = 0; i < escolhidos.length; i++) {
        const cut = escolhidos[i];
        const at = horarios[i];
        if (!at) break;
        const destaque = r.destaque && i === 0;
        if (r.platform === "youtube") usados.add(cut.file);
        const { error } = await db().from("social_posts").insert({
          platform: r.platform,
          canal: r.canal,
          contenta_job_id: job.jobId,
          cut_file: cut.file,
          video_url: cut.url,
          thumb_url: cut.thumbUrl,
          // O publicador reescreve o título do YouTube se vier na fórmula "Tema: o X" (youtube-meta.ts).
          title: (cut.title || cut.file).slice(0, 100),
          caption: r.caption(cut),
          scheduled_at: at.toISOString(),
          created_by: destaque ? CRIADO_DESTAQUE : "automático",
          trial: destaque ? false : r.trial,
          collaborators: [],
        });
        if (!error) n++;
        else if (error.code !== "23505") throw new Error(error.message);
      }
      agendados[r.id] = n;
    }
    return {
      live: live.title,
      agendados,
      ranking: rk.ordem.slice(0, AUTO_POR_LIVE).map((c) => `${rk.locais.has(c) ? "[local] " : ""}${c.title ?? c.file}`),
    };
  }
  return "nada novo";
}
