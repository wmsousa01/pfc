#!/usr/bin/env node
/**
 * PROD-134 · passo 1: as lives de 2026 do canal principal (D-6). Só leitura.
 *
 *   node scripts/cortes/lives-2026.mjs
 *
 * Nenhuma fonte do YouTube sozinha devolve todas as lives de um canal grande: a playlist de uploads (UU…)
 * repete e pula vídeos entre páginas, e a de lives (UULV…) vem incompleta. Por isso a lista é a UNIÃO de:
 *   uploads (1 un./página) + lives (1 un./página) + search eventType=completed (100 un./página) + producao_lives.
 * Depois, videos.list fica com o que é de 2026, público e tem 20 min ou mais (live ou episódio gravado).
 * Saída: DATA_DIR/lives-2026.json.
 */
import { ytToken, yt, supa, writeJson } from "./lib.mjs";

const DESDE = "2026-01-01T00:00:00Z";
const MIN_S = 20 * 60;

const token = await ytToken("principal");
const ch = await yt(token, "https://www.googleapis.com/youtube/v3/channels?part=id,contentDetails&mine=true");
const channelId = ch.items[0].id;
const uploads = ch.items[0].contentDetails.relatedPlaylists.uploads;

const ids = new Set();
const fontes = {};
function soma(fonte, id) {
  if (!id) return;
  ids.add(id);
  fontes[fonte] = (fontes[fonte] || 0) + 1;
}

async function playlist(pl, fonte) {
  let page = "";
  for (;;) {
    const j = await yt(
      token,
      `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId=${pl}${page ? `&pageToken=${page}` : ""}`,
    ).catch(() => null);
    if (!j) return;
    for (const it of j.items) if ((it.contentDetails.videoPublishedAt || "") >= DESDE) soma(fonte, it.contentDetails.videoId);
    // não parar pela data: a ordem da paginação não é garantida
    if (!j.nextPageToken) return;
    page = j.nextPageToken;
  }
}
await playlist(uploads, "uploads");
await playlist(uploads.replace(/^UU/, "UULV"), "playlist de lives");

let page = "";
for (let n = 0; n < 10; n++) {
  const q = new URLSearchParams({
    part: "id", channelId, type: "video", eventType: "completed", maxResults: "50",
    publishedAfter: DESDE, order: "date", ...(page ? { pageToken: page } : {}),
  });
  const j = await yt(token, `https://www.googleapis.com/youtube/v3/search?${q}`);
  for (const it of j.items) soma("busca", it.id.videoId);
  if (!j.nextPageToken) break;
  page = j.nextPageToken;
}

for (const l of await supa("producao_lives", `ended_at=gte.${DESDE}&select=youtube_id`)) soma("hub", l.youtube_id);
console.log(`${ids.size} vídeos candidatos`, fontes);

const todos = [...ids];
const lives = [];
for (let i = 0; i < todos.length; i += 50) {
  const j = await yt(
    token,
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,liveStreamingDetails,status,statistics&id=${todos.slice(i, i + 50).join(",")}`,
  );
  for (const v of j.items) {
    // live ou episódio gravado e enviado (PFC Visita, agenda): os dois são episódios
    const ini = v.liveStreamingDetails?.actualStartTime || v.snippet.publishedAt;
    if (!ini || ini < DESDE) continue;
    if (!v.contentDetails?.duration) continue; // agendado ou processando
    const m = v.contentDetails.duration.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    const seg = (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
    if (seg < MIN_S || v.status.privacyStatus !== "public") continue;
    lives.push({ youtubeId: v.id, titulo: v.snippet.title, em: ini, duracaoS: seg, aoVivo: !!v.liveStreamingDetails, views: +(v.statistics.viewCount || 0) });
  }
}
lives.sort((a, b) => a.em.localeCompare(b.em));
const p = writeJson("lives-2026.json", lives);
console.log(`${lives.length} lives de 2026, ${(lives.reduce((s, l) => s + l.duracaoS, 0) / 3600).toFixed(0)} h → ${p}`);
