import "server-only";
import { getConfig, setConfig } from "./store";

/**
 * YouTube Data API v3 com a conta do canal (OAuth, não API key): é o único
 * jeito de enxergar vídeos PRIVADOS, baixar a legenda automática, trocar a
 * thumb e agendar a publicação.
 *
 * youtube.force-ssl cobre leitura, captions.download, thumbnails.set,
 * videos.update e as lives (liveBroadcasts/liveStreams).
 *
 * yt-analytics.readonly: views/horas/likes dos últimos 12 meses para os
 * números do site (lib/channel-stats, que faz as próprias chamadas: aqui é
 * tudo no-store, o que não pode rodar dentro de página estática).
 */
const SCOPE = [
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
].join(" ");
const API = "https://www.googleapis.com/youtube/v3";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";

export function isYouTubeOAuthConfigured(): boolean {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function authUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    // offline + consent: o Google só manda refresh_token no primeiro consentimento.
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

/** Também usado pela conexão do Google Calendar (mesmo client OAuth). */
export async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      ...body,
    }),
    cache: "no-store",
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Google OAuth ${res.status}: ${json.error_description ?? json.error}`);
  return json as { access_token: string; refresh_token?: string; expires_in: number };
}

/**
 * Canais conectados (21/11/2026). O "principal" (@papoforadacaixa) é o canal
 * local: lives, episódios, agenda, números do site e shorts de assunto da
 * região. O de "cortes" recebe só os Shorts de alcance nacional (auto-youtube.ts).
 * Tudo que não recebe `canal` continua no principal.
 */
export type Canal = "principal" | "cortes";
export const CANAIS: Canal[] = ["principal", "cortes"];

export function isCanal(v: unknown): v is Canal {
  return v === "principal" || v === "cortes";
}

/** O principal mantém as chaves de antes, para não desconectar nada. */
export function canalKeys(canal: Canal): { token: string; channel: string } {
  return canal === "principal"
    ? { token: "yt_refresh_token", channel: "yt_channel" }
    : { token: `yt_refresh_token_${canal}`, channel: `yt_channel_${canal}` };
}

/** Troca o code do callback e grava o refresh token + o canal conectado. */
export async function connectChannel(code: string, redirectUri: string, canal: Canal = "principal"): Promise<string> {
  const t = await tokenRequest({ code, redirect_uri: redirectUri, grant_type: "authorization_code" });
  if (!t.refresh_token) throw new Error("O Google não devolveu refresh_token. Remova o acesso e conecte de novo.");
  const ch = await ytFetch<{ items?: { id: string; snippet: { title: string } }[] }>(
    "/channels?part=snippet&mine=true",
    {},
    t.access_token
  );
  const channel = ch.items?.[0];
  if (!channel) throw new Error("Essa conta Google não tem canal do YouTube.");
  // Escolher o mesmo canal nos dois blocos mandaria os cortes nacionais para o canal local.
  for (const outro of CANAIS.filter((c) => c !== canal)) {
    if ((await connectedChannel(outro))?.id === channel.id) {
      throw new Error(`"${channel.snippet.title}" já está conectado como canal ${outro}. Escolha o outro canal na tela do Google.`);
    }
  }
  const keys = canalKeys(canal);
  await setConfig(keys.token, t.refresh_token);
  await setConfig(keys.channel, `${channel.id}|${channel.snippet.title}`);
  cached.delete(canal);
  return channel.snippet.title;
}

/** Canal conectado (id e nome), ou null. */
export async function connectedChannel(canal: Canal = "principal"): Promise<{ id: string; title: string } | null> {
  const v = await getConfig(canalKeys(canal).channel);
  if (!v) return null;
  const [id, ...rest] = v.split("|");
  return { id, title: rest.join("|") };
}

const cached = new Map<Canal, { token: string; exp: number }>();

async function accessToken(canal: Canal = "principal"): Promise<string> {
  const c = cached.get(canal);
  if (c && c.exp > Date.now() + 60_000) return c.token;
  const refresh = await getConfig(canalKeys(canal).token);
  if (!refresh) throw new Error(`Canal do YouTube (${canal}) não conectado (/admin/producao/config).`);
  const t = await tokenRequest({ refresh_token: refresh, grant_type: "refresh_token" });
  cached.set(canal, { token: t.access_token, exp: Date.now() + t.expires_in * 1000 });
  return t.access_token;
}

async function ytFetch<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token ?? (await accessToken())}`, ...init.headers },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`YouTube ${res.status}: ${text.slice(0, 300)}`);
  }
  const type = res.headers.get("content-type") ?? "";
  return (type.includes("json") ? res.json() : res.text()) as Promise<T>;
}

export type ChannelVideo = {
  id: string;
  title: string;
  description: string;
  privacy: string;
  durationSec: number;
  thumbUrl: string | null;
  uploadedAt: string;
  /** "live" | "upcoming" enquanto a transmissão não acabou; "none" depois. */
  liveState: string;
  /** Fim da transmissão, só para vídeo que foi live. */
  liveEndedAt: string | null;
};

/** "PT4M13S" → 253 */
function isoDuration(v: string): number {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(v);
  if (!m) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/** Os uploads mais recentes do canal, privados inclusive. */
export async function listRecentUploads(max = 50): Promise<ChannelVideo[]> {
  const ch = await ytFetch<{ items?: { contentDetails: { relatedPlaylists: { uploads: string } } }[] }>(
    "/channels?part=contentDetails&mine=true"
  );
  const uploads = ch.items?.[0]?.contentDetails.relatedPlaylists.uploads;
  if (!uploads) return [];

  const pl = await ytFetch<{ items?: { contentDetails: { videoId: string } }[] }>(
    `/playlistItems?part=contentDetails&maxResults=${max}&playlistId=${uploads}`
  );
  const ids = (pl.items ?? []).map((i) => i.contentDetails.videoId);
  if (ids.length === 0) return [];

  const vids = await ytFetch<{ items?: any[] }>(
    `/videos?part=snippet,status,contentDetails,liveStreamingDetails&id=${ids.join(",")}`
  );
  return (vids.items ?? []).map((v) => {
    const t = v.snippet.thumbnails ?? {};
    return {
      id: v.id,
      title: v.snippet.title,
      description: v.snippet.description ?? "",
      privacy: v.status.privacyStatus,
      durationSec: isoDuration(v.contentDetails.duration ?? ""),
      thumbUrl: (t.maxres ?? t.standard ?? t.high ?? t.medium)?.url ?? null,
      uploadedAt: v.snippet.publishedAt,
      liveState: v.snippet.liveBroadcastContent ?? "none",
      liveEndedAt: v.liveStreamingDetails?.actualEndTime ?? null,
    };
  });
}

/**
 * Texto da legenda (automática ou enviada) do vídeo, sem marcação de tempo.
 * null quando o YouTube ainda não gerou a legenda — acontece nos primeiros
 * minutos depois do upload.
 */
export async function fetchTranscript(videoId: string): Promise<string | null> {
  const list = await ytFetch<{ items?: { id: string; snippet: { language: string; trackKind: string } }[] }>(
    `/captions?part=snippet&videoId=${videoId}`
  );
  const tracks = list.items ?? [];
  const pick =
    tracks.find((t) => t.snippet.language.startsWith("pt") && t.snippet.trackKind !== "asr") ??
    tracks.find((t) => t.snippet.language.startsWith("pt")) ??
    tracks[0];
  if (!pick) return null;
  const srt = await ytFetch<string>(`/captions/${pick.id}?tfmt=srt`);
  return srt
    .split(/\r?\n/)
    .filter((l) => l && !/^\d+$/.test(l) && !l.includes("-->"))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Sobe a thumb (JPEG até 2 MB). Exige canal verificado no YouTube. */
export async function setThumbnail(videoId: string, jpeg: Buffer): Promise<void> {
  await ytFetch(
    `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${videoId}&uploadType=media`,
    { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: new Uint8Array(jpeg) }
  );
}

/**
 * Sobe um vídeo novo, já público (Shorts do Contenta). Upload resumable em uma
 * requisição só: o corte cabe na memória da função. Custa 1.600 de cota —
 * com a cota padrão (10.000/dia) são ~6 uploads por dia no projeto, somando
 * os dois canais (a cota é do projeto do Google Cloud, não do canal).
 */
export async function uploadVideo(
  video: Buffer,
  meta: { title: string; description: string; tags?: string[] },
  canal: Canal = "principal"
): Promise<string> {
  const token = await accessToken(canal);
  const init = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/mp4",
        "X-Upload-Content-Length": String(video.length),
      },
      body: JSON.stringify({
        snippet: {
          title: meta.title.slice(0, 100),
          description: meta.description.slice(0, 5000),
          tags: meta.tags,
          categoryId: "22",
        },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
      }),
      cache: "no-store",
    }
  );
  const session = init.headers.get("location");
  if (!init.ok || !session) {
    throw new Error(`YouTube ${init.status}: ${(await init.text().catch(() => "")).slice(0, 300)}`);
  }
  const res = await fetch(session, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "video/mp4" },
    body: new Uint8Array(video),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`YouTube upload ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  const json = (await res.json()) as { id?: string };
  if (!json.id) throw new Error("O YouTube não devolveu o id do vídeo.");
  return json.id;
}

// ---- Upload retomável de vídeo grande (episódio gravado, vários GB) ----

export type UploadMeta = { title: string; description: string; publishAt: Date | null; tags?: string[] };

/**
 * Abre a sessão de upload retomável. Sai privado; com `publishAt`, o YouTube
 * publica sozinho na hora. A sessão vale uma semana e aceita os bytes em
 * pedaços, em quantas requisições for preciso.
 */
export async function startResumableUpload(meta: UploadMeta, total: number): Promise<string> {
  const token = await accessToken();
  const res = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(total),
    },
    body: JSON.stringify({
      snippet: { title: meta.title.slice(0, 100), description: meta.description.slice(0, 5000), tags: meta.tags, categoryId: "22" },
      status: {
        privacyStatus: "private",
        ...(meta.publishAt && meta.publishAt.getTime() > Date.now() ? { publishAt: meta.publishAt.toISOString() } : {}),
        selfDeclaredMadeForKids: false,
      },
    }),
    cache: "no-store",
  });
  const session = res.headers.get("location");
  if (!res.ok || !session) throw new Error(`YouTube ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  return session;
}

export type ChunkResult = { done: true; videoId: string } | { done: false; next: number };

/** "bytes=0-1048575" → 1048576 (o próximo byte que o YouTube espera). */
function nextFromRange(range: string | null): number {
  const m = /bytes=\d+-(\d+)/.exec(range ?? "");
  return m ? Number(m[1]) + 1 : 0;
}

/** Manda um pedaço (múltiplo de 256 KiB, menos o último). */
export async function putChunk(session: string, chunk: Uint8Array<ArrayBuffer>, start: number, total: number): Promise<ChunkResult> {
  const end = start + chunk.length - 1;
  const res = await fetch(session, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      "Content-Type": "video/mp4",
      "Content-Range": `bytes ${start}-${end}/${total}`,
    },
    body: chunk,
    cache: "no-store",
  });
  if (res.status === 308) return { done: false, next: nextFromRange(res.headers.get("range")) };
  if (res.ok) {
    const json = (await res.json()) as { id?: string };
    if (!json.id) throw new Error("O YouTube não devolveu o id do vídeo.");
    return { done: true, videoId: json.id };
  }
  throw new Error(`YouTube upload ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
}

/** Onde a sessão parou (depois de uma rodada interrompida no meio de um pedaço). */
export async function queryUpload(session: string, total: number): Promise<ChunkResult> {
  const res = await fetch(session, {
    method: "PUT",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Range": `bytes */${total}` },
    cache: "no-store",
  });
  if (res.status === 308) return { done: false, next: nextFromRange(res.headers.get("range")) };
  if (res.ok) {
    const json = (await res.json()) as { id?: string };
    if (json.id) return { done: true, videoId: json.id };
  }
  throw new Error(`YouTube upload ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
}

export type VideoState = { privacy: string; publishAt: string | null; uploadStatus: string; processed: boolean };

export async function videoState(videoId: string): Promise<VideoState | null> {
  const r = await ytFetch<{ items?: { status: { privacyStatus: string; publishAt?: string; uploadStatus: string } }[] }>(
    `/videos?part=status&id=${videoId}`
  );
  const s = r.items?.[0]?.status;
  if (!s) return null;
  return { privacy: s.privacyStatus, publishAt: s.publishAt ?? null, uploadStatus: s.uploadStatus, processed: s.uploadStatus === "processed" };
}

/** Atualiza título e descrição (o resto do snippet vem do estado atual). */
export async function updateVideoSnippet(videoId: string, title: string, description: string): Promise<void> {
  const cur = await ytFetch<{ items?: { snippet: Record<string, unknown> }[] }>(`/videos?part=snippet&id=${videoId}`);
  const snippet = cur.items?.[0]?.snippet;
  if (!snippet) throw new Error("Vídeo não encontrado no canal.");
  await ytFetch(`/videos?part=snippet`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: videoId,
      snippet: { title: title.slice(0, 100), description: description.slice(0, 5000), categoryId: snippet.categoryId ?? "22", tags: snippet.tags },
    }),
  });
}

/** Tira o agendamento e deixa privado (episódio cancelado não pode estrear sozinho). */
export async function unscheduleVideo(videoId: string): Promise<void> {
  const cur = await ytFetch<{ items?: { status: Record<string, unknown> }[] }>(`/videos?part=status&id=${videoId}`);
  const status = cur.items?.[0]?.status;
  if (!status) return;
  const { uploadStatus, failureReason, rejectionReason, publishAt, ...rest } = status;
  void uploadStatus; void failureReason; void rejectionReason; void publishAt;
  await ytFetch(`/videos?part=status`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: videoId, status: { ...rest, privacyStatus: "private" } }),
  });
}

/**
 * Publica agora (publishAt null) ou agenda. O videos.update troca o objeto
 * `status` inteiro, então os demais campos vêm do estado atual — sem isso o
 * vídeo perderia, por exemplo, a marcação de "não é para crianças".
 */
export async function publishVideo(videoId: string, publishAt: Date | null): Promise<void> {
  const cur = await ytFetch<{ items?: { status: Record<string, unknown> }[] }>(
    `/videos?part=status&id=${videoId}`
  );
  const status = cur.items?.[0]?.status;
  if (!status) throw new Error("Vídeo não encontrado no canal.");
  const { uploadStatus, failureReason, rejectionReason, ...rest } = status;
  void uploadStatus; void failureReason; void rejectionReason;
  const next = publishAt
    ? { ...rest, privacyStatus: "private", publishAt: publishAt.toISOString() }
    : { ...rest, privacyStatus: "public", publishAt: undefined };
  await ytFetch(`/videos?part=status`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: videoId, status: next }),
  });
}

// ---- Números do canal (site): cada chamada custa 1 de cota ----

/** Inscritos (null se o canal esconde), views e vídeos totais. null sem canal conectado. */
export async function channelStatisticsMine(): Promise<{ subscribers: number | null; views: number; videos: number } | null> {
  if (!(await getConfig("yt_refresh_token"))) return null;
  const r = await ytFetch<{
    items?: { statistics: { subscriberCount?: string; hiddenSubscriberCount?: boolean; viewCount: string; videoCount: string } }[];
  }>("/channels?part=statistics&mine=true");
  const s = r.items?.[0]?.statistics;
  if (!s) return null;
  return {
    subscribers: s.hiddenSubscriberCount || s.subscriberCount == null ? null : Number(s.subscriberCount),
    views: Number(s.viewCount),
    videos: Number(s.videoCount),
  };
}

/** YouTube Analytics (reports.query) do próprio canal. Devolve as linhas cruas. */
export async function analyticsReport(q: {
  startDate: string;
  endDate: string;
  metrics: string;
  dimensions?: string;
  sort?: string;
  maxResults?: string;
}): Promise<unknown[][]> {
  if (!(await getConfig("yt_refresh_token"))) return [];
  const params = new URLSearchParams({ ids: "channel==MINE", ...q });
  const r = await ytFetch<{ rows?: unknown[][] }>(`https://youtubeanalytics.googleapis.com/v2/reports?${params}`);
  return r.rows ?? [];
}

/** Quantos uploads públicos saíram desde `since` (para a média por semana). */
export async function uploadsSince(since: Date): Promise<number> {
  if (!(await getConfig("yt_refresh_token"))) return 0;
  const ch = await ytFetch<{ items?: { contentDetails: { relatedPlaylists: { uploads: string } } }[] }>(
    "/channels?part=contentDetails&mine=true"
  );
  const uploads = ch.items?.[0]?.contentDetails.relatedPlaylists.uploads;
  if (!uploads) return 0;
  let count = 0;
  let page = "";
  // A playlist de uploads vem do mais novo para o mais velho: para no primeiro
  // vídeo anterior a `since`. Teto de 6 páginas (300 vídeos) por segurança.
  for (let i = 0; i < 6; i++) {
    const r = await ytFetch<{ items?: { contentDetails: { videoPublishedAt?: string } }[]; nextPageToken?: string }>(
      `/playlistItems?part=contentDetails&maxResults=50&playlistId=${uploads}${page ? `&pageToken=${page}` : ""}`
    );
    for (const it of r.items ?? []) {
      const at = it.contentDetails.videoPublishedAt;
      if (!at) continue; // privado/agendado: ainda não conta
      if (new Date(at) < since) return count;
      count++;
    }
    if (!r.nextPageToken) break;
    page = r.nextPageToken;
  }
  return count;
}

// ---- Playlists: playlistItems.insert custa 50 de cota; listar custa 1 ----

export type ChannelPlaylist = { id: string; title: string };

export async function listPlaylists(): Promise<ChannelPlaylist[]> {
  const out: ChannelPlaylist[] = [];
  let page = "";
  do {
    const r = await ytFetch<{ items?: { id: string; snippet: { title: string } }[]; nextPageToken?: string }>(
      `/playlists?part=snippet&mine=true&maxResults=50${page ? `&pageToken=${page}` : ""}`
    );
    for (const p of r.items ?? []) out.push({ id: p.id, title: p.snippet.title });
    page = r.nextPageToken ?? "";
  } while (page);
  return out;
}

/** Ids dos vídeos de uma playlist, todas as páginas. */
export async function listPlaylistVideoIds(playlistId: string): Promise<string[]> {
  const out: string[] = [];
  let page = "";
  do {
    const r = await ytFetch<{ items?: { contentDetails: { videoId: string } }[]; nextPageToken?: string }>(
      `/playlistItems?part=contentDetails&maxResults=50&playlistId=${playlistId}${page ? `&pageToken=${page}` : ""}`
    );
    for (const i of r.items ?? []) out.push(i.contentDetails.videoId);
    page = r.nextPageToken ?? "";
  } while (page);
  return out;
}

export async function createPlaylist(title: string): Promise<string> {
  const r = await ytFetch<{ id: string }>(`/playlists?part=snippet,status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { title }, status: { privacyStatus: "public" } }),
  });
  return r.id;
}

export async function addToPlaylist(playlistId: string, videoId: string): Promise<void> {
  await ytFetch(`/playlistItems?part=snippet`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } } }),
  });
}

// ---- Lives agendadas: liveBroadcasts.insert custa 50 de cota; bind, 50 ----

export type LiveStream = { id: string; title: string; status: string; reusable: boolean };

/** Streams do canal (a "chave" que o OBS/vMix usa). */
export async function listLiveStreams(): Promise<LiveStream[]> {
  const r = await ytFetch<{ items?: any[] }>(`/liveStreams?part=snippet,status,contentDetails&mine=true&maxResults=50`);
  return (r.items ?? []).map((s) => ({
    id: s.id,
    title: s.snippet?.title ?? s.id,
    status: s.status?.streamStatus ?? "",
    reusable: s.contentDetails?.isReusable !== false,
  }));
}

export type BroadcastInput = { title: string; description: string; start: Date; end: Date };

function broadcastSnippet(b: BroadcastInput) {
  return {
    title: b.title.slice(0, 100),
    description: b.description.slice(0, 5000),
    scheduledStartTime: b.start.toISOString(),
    scheduledEndTime: b.end.toISOString(),
  };
}

/**
 * Cria a live agendada, pública, e liga no stream fixo do estúdio: a equipe
 * só abre o OBS na hora. Sem auto start: quem decide quando entra no ar é a
 * equipe, no Studio.
 */
export async function createBroadcast(b: BroadcastInput, streamId: string | null): Promise<string> {
  const r = await ytFetch<{ id: string }>(`/liveBroadcasts?part=snippet,status,contentDetails`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      snippet: broadcastSnippet(b),
      status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
      contentDetails: { enableAutoStart: false, enableAutoStop: true, enableDvr: true, recordFromStart: true },
    }),
  });
  if (streamId) {
    await ytFetch(`/liveBroadcasts/bind?id=${r.id}&part=id&streamId=${streamId}`, { method: "POST" });
  }
  return r.id;
}

/** Atualiza título, descrição e horário (remarcação). */
export async function updateBroadcast(id: string, b: BroadcastInput): Promise<void> {
  await ytFetch(`/liveBroadcasts?part=snippet`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, snippet: broadcastSnippet(b) }),
  });
}

export async function deleteBroadcast(id: string): Promise<void> {
  await ytFetch(`/liveBroadcasts?id=${id}`, { method: "DELETE" });
}

/** Títulos dos vídeos pelo id (até 50 por chamada). */
export async function videoTitles(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const r = await ytFetch<{ items?: { id: string; snippet: { title: string } }[] }>(
    `/videos?part=snippet&id=${ids.slice(0, 50).join(",")}`
  );
  return new Map((r.items ?? []).map((i) => [i.id, i.snippet.title]));
}
