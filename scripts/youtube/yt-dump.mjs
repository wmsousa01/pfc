// Leitura completa do canal (somente leitura). Uso: node yt-dump.mjs <caminho .env.local> <saida.json>
import fs from "node:fs";
const [envPath, outPath] = process.argv.slice(2);
const env = Object.fromEntries(
  fs.readFileSync(envPath, "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")]; })
);
const sb = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/producao_config?key=eq.yt_refresh_token&select=value`, {
  headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
}).then((r) => r.json());
const refresh = sb[0]?.value;
if (!refresh) throw new Error("sem refresh token");
const tok = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: refresh, grant_type: "refresh_token" }),
}).then((r) => r.json());
const H = { Authorization: `Bearer ${tok.access_token}` };
async function get(url) {
  const r = await fetch(url, { headers: H });
  const j = await r.json();
  if (!r.ok) { console.error("ERRO", url, JSON.stringify(j).slice(0, 300)); return null; }
  return j;
}
const Y = "https://www.googleapis.com/youtube/v3";
const out = {};
const ch = await get(`${Y}/channels?part=snippet,statistics,contentDetails,brandingSettings,status&mine=true`);
out.channel = ch.items[0];
const uploads = out.channel.contentDetails.relatedPlaylists.uploads;
const channelId = out.channel.id;
// todos os uploads (inclui privados/não listados, já que é o dono)
let ids = [], pt = "";
do {
  const p = await get(`${Y}/playlistItems?part=contentDetails,status&maxResults=50&playlistId=${uploads}${pt ? `&pageToken=${pt}` : ""}`);
  ids.push(...p.items.map((i) => i.contentDetails.videoId));
  pt = p.nextPageToken;
} while (pt);
out.videos = [];
for (let i = 0; i < ids.length; i += 50) {
  const v = await get(`${Y}/videos?part=snippet,statistics,contentDetails,status,liveStreamingDetails&id=${ids.slice(i, i + 50).join(",")}`);
  out.videos.push(...v.items.map((x) => ({
    id: x.id, title: x.snippet.title, publishedAt: x.snippet.publishedAt, desc: (x.snippet.description || "").slice(0, 300),
    tags: x.snippet.tags || [], duration: x.contentDetails.duration, privacy: x.status.privacyStatus,
    live: !!x.liveStreamingDetails, liveBroadcast: x.snippet.liveBroadcastContent,
    views: +x.statistics.viewCount || 0, likes: +x.statistics.likeCount || 0, comments: +x.statistics.commentCount || 0,
  })));
}
// playlists
let pls = []; pt = "";
do {
  const p = await get(`${Y}/playlists?part=snippet,contentDetails,status&mine=true&maxResults=50${pt ? `&pageToken=${pt}` : ""}`);
  pls.push(...p.items.map((x) => ({ id: x.id, title: x.snippet.title, count: x.contentDetails.itemCount, privacy: x.status.privacyStatus })));
  pt = p.nextPageToken;
} while (pt);
out.playlists = pls;
// Analytics
const A = "https://youtubeanalytics.googleapis.com/v2/reports";
const start = out.channel.snippet.publishedAt.slice(0, 10);
const today = new Date().toISOString().slice(0, 10);
const d90 = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
const d365 = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
const q = (o) => get(`${A}?${new URLSearchParams({ ids: "channel==MINE", ...o })}`);
out.an = {};
out.an.perVideoLifetime = await q({ startDate: start, endDate: today, dimensions: "video", metrics: "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,likes,shares", sort: "-views", maxResults: "200" });
out.an.monthly = await q({ startDate: "2023-01-01", endDate: today.slice(0, 8) + "01", dimensions: "month", metrics: "views,estimatedMinutesWatched,subscribersGained,subscribersLost" });
out.an.cities365 = await q({ startDate: d365, endDate: today, dimensions: "city", metrics: "views,estimatedMinutesWatched", sort: "-views", maxResults: "50" });
out.an.cities90 = await q({ startDate: d90, endDate: today, dimensions: "city", metrics: "views,estimatedMinutesWatched", sort: "-views", maxResults: "50" });
out.an.province365 = await q({ startDate: d365, endDate: today, dimensions: "province", metrics: "views,estimatedMinutesWatched", filters: "country==BR", sort: "-views", maxResults: "30" });
out.an.country365 = await q({ startDate: d365, endDate: today, dimensions: "country", metrics: "views", sort: "-views", maxResults: "10" });
out.an.traffic90 = await q({ startDate: d90, endDate: today, dimensions: "insightTrafficSourceType", metrics: "views,estimatedMinutesWatched", sort: "-views" });
out.an.creator90 = await q({ startDate: d90, endDate: today, dimensions: "creatorContentType", metrics: "views,estimatedMinutesWatched,subscribersGained" });
out.an.ageGender365 = await q({ startDate: d365, endDate: today, dimensions: "ageGroup,gender", metrics: "viewerPercentage" });
out.an.subStatus90 = await q({ startDate: d90, endDate: today, dimensions: "subscribedStatus", metrics: "views,estimatedMinutesWatched" });
// top vídeos assistidos em Mogi Guaçu/Mirim (por cidade, filtrando)
const cityIds = (out.an.cities365?.rows || []).filter((r) => /Mogi|Itapira|Estiva|Conchal|Campinas|Aguaí|Engenheiro/i.test(String(r[0]))).map((r) => r[0]);
out.an.cityIdsLocal = cityIds;
out.an.localVideos = {};
for (const c of cityIds) {
  out.an.localVideos[c] = await q({ startDate: d365, endDate: today, dimensions: "video", filters: `city==${c}`, metrics: "views,estimatedMinutesWatched", sort: "-views", maxResults: "25" });
}
fs.writeFileSync(outPath, JSON.stringify(out, null, 1));
console.log("ok", out.videos.length, "videos", pls.length, "playlists", channelId);
