#!/usr/bin/env node
/**
 * PROD-143 · Linha de base dos cortes longos (spec PROD-141, 5.4). Só leitura.
 *
 *   node scripts/cortes/linha-base-longos.mjs
 *
 * Cortes de 2 a 15 min do canal principal em 2026 (vídeo enviado, não live, sem Shorts), 7 primeiros dias de cada um:
 * views, minutos assistidos, percentual visto, inscritos e origem do tráfego. Mais os minutos acumulados até hoje.
 * Saída em DATA_DIR/longos: linha-base.json e linha-base.md.
 */
import fs from "node:fs";
import path from "node:path";
import { ytToken, yt, pool, median, isoDate, addDays, DATA_DIR } from "./lib.mjs";

const CANAL_PRINCIPAL = "UCskyIZf6RflDfhUjYZ865Jw";
const DESDE = "2026-01-01";
const DIAS = 7;
const ATRASO_ANALYTICS = 3;
const MIN_S = 120;
const MAX_S = 900;
const OUT = path.join(DATA_DIR, "longos");
fs.mkdirSync(OUT, { recursive: true });

const token = await ytToken("principal");

// 1) uploads de 2026 (a playlist de uploads pula e repete na paginação: deduplica por id)
const ids = new Set();
let pageToken = "";
const uploads = "UU" + CANAL_PRINCIPAL.slice(2);
do {
  const j = await yt(
    token,
    `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId=${uploads}${pageToken ? `&pageToken=${pageToken}` : ""}`,
  );
  let antigos = 0;
  for (const it of j.items || []) {
    const em = it.contentDetails.videoPublishedAt;
    if (em && em >= DESDE) ids.add(it.contentDetails.videoId);
    else if (em) antigos++;
  }
  pageToken = j.nextPageToken;
  if (antigos === (j.items || []).length && antigos > 0) break; // a playlist vem do mais novo para o mais velho
} while (pageToken);
console.log(`${ids.size} uploads desde ${DESDE}`);

// 2) só vídeo enviado (sem liveStreamingDetails) de 2 a 15 min
const lista = [...ids];
const cortes = [];
for (let i = 0; i < lista.length; i += 50) {
  const j = await yt(
    token,
    `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,snippet,status,liveStreamingDetails&id=${lista.slice(i, i + 50).join(",")}`,
  );
  for (const v of j.items || []) {
    if (v.liveStreamingDetails || v.status.privacyStatus !== "public") continue;
    const m = v.contentDetails.duration?.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!m) continue; // sem duração (P0D, processando)
    const s = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    if (s < MIN_S || s > MAX_S) continue;
    cortes.push({ videoId: v.id, titulo: v.snippet.title, publicadoEm: v.snippet.publishedAt, duracaoS: s, descricao: v.snippet.description || "" });
  }
}
console.log(`${cortes.length} vídeos de ${MIN_S / 60} a ${MAX_S / 60} min, públicos`);

// 2b) tira os Shorts: o YouTube aceita Short de até 3 min, então a duração sozinha não separa.
// Critério 1 (sem cota): /shorts/<id> responde 200 para Short e 303 para /watch nos demais.
// Critério 2, se a URL falhar: #shorts no título ou na descrição.
const temTagShorts = (c) => /#shorts\b/i.test(`${c.titulo}\n${c.descricao}`);
async function eShort(c) {
  try {
    const r = await fetch(`https://www.youtube.com/shorts/${c.videoId}`, { method: "HEAD", redirect: "manual" });
    if (r.status === 200) return "url";
    if (r.status >= 300 && r.status < 400) return null;
  } catch {}
  return temTagShorts(c) ? "tag" : null;
}
const excluidos = { url: 0, tag: 0 };
const marcados = await pool(cortes, 8, async (c) => ({ c, por: await eShort(c) }));
for (const { por } of marcados) if (por) excluidos[por]++;
const nShorts = excluidos.url + excluidos.tag;
cortes.splice(0, cortes.length, ...marcados.filter((x) => !x.por).map((x) => x.c));
for (const c of cortes) delete c.descricao;
console.log(`${nShorts} Shorts excluídos (${excluidos.url} pela URL /shorts, ${excluidos.tag} pelo #shorts); ${cortes.length} cortes`);

// 3) Analytics dos 7 primeiros dias + origem do tráfego + minutos até hoje
const fechado = addDays(new Date(), -ATRASO_ANALYTICS);
const hoje = isoDate(fechado);
const ORIGENS = {
  RELATED_VIDEO: "sugeridos",
  SUBSCRIBER: "navegacao",
  NO_LINK_OTHER: "externo", // direto ou sem origem
  YT_OTHER_PAGE: "navegacao",
  YT_CHANNEL: "navegacao",
  PLAYLIST: "navegacao",
  YT_SEARCH: "busca",
  SHORTS: "shorts",
  EXT_URL: "externo",
  NOTIFICATION: "navegacao",
  END_SCREEN: "sugeridos",
};
const linhas = await pool(cortes, 4, async (c) => {
  const inicio = new Date(c.publicadoEm);
  const fim = addDays(inicio, DIAS - 1);
  const l = { ...c, idadeCompleta: fim <= fechado };
  if (!l.idadeCompleta) return l;
  const base = { ids: "channel==MINE", startDate: isoDate(inicio), endDate: isoDate(fim), filters: `video==${c.videoId}` };
  try {
    const r = await yt(token, `https://youtubeanalytics.googleapis.com/v2/reports?${new URLSearchParams({
      ...base, metrics: "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained",
    })}`);
    const [views, minutos, durMedia, visto, inscritos] = r.rows?.[0] ?? [0, 0, 0, 0, 0];
    Object.assign(l, { views7d: views, minutos7d: minutos, duracaoMedia7d: durMedia, visto7d: visto, inscritos7d: inscritos });

    const t = await yt(token, `https://youtubeanalytics.googleapis.com/v2/reports?${new URLSearchParams({
      ...base, dimensions: "insightTrafficSourceType", metrics: "views",
    })}`);
    const trafego = { sugeridos: 0, navegacao: 0, busca: 0, shorts: 0, externo: 0, outros: 0 };
    for (const [tipo, v] of t.rows || []) trafego[ORIGENS[tipo] ?? "outros"] += v;
    const tot = Object.values(trafego).reduce((a, b) => a + b, 0);
    l.trafegoViews7d = trafego;
    l.trafego7d = Object.fromEntries(Object.entries(trafego).map(([k, v]) => [k, tot ? +((100 * v) / tot).toFixed(1) : 0]));

    const a = await yt(token, `https://youtubeanalytics.googleapis.com/v2/reports?${new URLSearchParams({
      ...base, endDate: hoje, metrics: "views,estimatedMinutesWatched",
    })}`);
    [l.viewsAteHoje, l.minutosAteHoje] = a.rows?.[0] ?? [0, 0];
  } catch (e) {
    l.erro = String(e.message).slice(0, 200);
  }
  return l;
});

fs.writeFileSync(path.join(OUT, "linha-base.json"), JSON.stringify(linhas, null, 2), "utf8");

const ok = linhas.filter((l) => l.idadeCompleta && l.views7d !== undefined);
const fmt = (x, d = 0, s = "") => (x === null || x === undefined ? "—" : `${(+x).toFixed(d)}${s}`);
const med = (ls, k) => median(ls.map((l) => (typeof k === "function" ? k(l) : l[k])));
function g(nome, ls) {
  const soma = (k) => ls.reduce((a, l) => a + (l.trafegoViews7d?.[k] || 0), 0);
  const tot = ["sugeridos", "navegacao", "busca", "shorts", "externo", "outros"].reduce((a, k) => a + soma(k), 0);
  const parte = tot ? (100 * (soma("sugeridos") + soma("navegacao"))) / tot : null;
  return `| ${nome} | ${ls.length} | ${fmt(med(ls, "views7d"))} | ${fmt(med(ls, "minutos7d"))} | ${fmt(med(ls, "visto7d"), 1, "%")} | ${fmt(
    parte,
    0,
    "%",
  )} | ${fmt(med(ls, "minutosAteHoje"))} |`;
}
const mes = (l) => l.publicadoEm.slice(0, 7);
const meses = [...new Set(ok.map(mes))].sort();
const top = [...ok].sort((a, b) => b.minutosAteHoje - a.minutosAteHoje).slice(0, 10);
const totMin = ok.reduce((a, l) => a + (l.minutosAteHoje || 0), 0);
const md = `# Linha de base dos cortes longos do principal (PROD-143, gerado em ${isoDate(new Date())})

Vídeos enviados (não live, sem Shorts) de ${MIN_S / 60} a ${MAX_S / 60} min, públicos, publicados desde ${DESDE}. Métricas dos **${DIAS} primeiros
dias** de cada um, medianas. "Sugeridos + navegação" = parte do total de views do grupo que o YouTube distribuiu sozinho
(sugeridos, início, inscrições, canal, playlist); o resto é busca, Shorts e externo/direto.
${nShorts} Shorts excluídos (critério: /shorts/<id> responde 200 em ${excluidos.url}; #shorts no título ou descrição em ${excluidos.tag}, quando a URL falhou).
${cortes.length} cortes; ${ok.length} com os ${DIAS} dias fechados. Somam **${fmt(totMin / 60)} h** assistidas até ${hoje}.

| Grupo | n | Views 7d | Minutos 7d | % visto | Sugeridos + navegação | Minutos até hoje |
|---|---|---|---|---|---|---|
${g("Todos", ok)}
${g("2 a 5 min", ok.filter((l) => l.duracaoS < 300))}
${g("5 a 8 min", ok.filter((l) => l.duracaoS >= 300 && l.duracaoS < 480))}
${g("8 a 15 min (faixa do piloto)", ok.filter((l) => l.duracaoS >= 480))}
${meses.map((m) => g(m, ok.filter((l) => mes(l) === m))).join("\n")}

## Os 10 com mais minutos até hoje

| Data | Duração | Views 7d | Minutos até hoje | % visto | Título |
|---|---|---|---|---|---|
${top.map((l) => `| ${l.publicadoEm.slice(0, 10)} | ${Math.round(l.duracaoS / 60)} min | ${l.views7d} | ${fmt(l.minutosAteHoje)} | ${fmt(l.visto7d, 0, "%")} | [${l.titulo.slice(0, 70)}](https://youtu.be/${l.videoId}) |`).join("\n")}
`;
fs.writeFileSync(path.join(OUT, "linha-base.md"), md, "utf8");
console.log(md);
const erros = linhas.filter((l) => l.erro);
if (erros.length) console.log(`${erros.length} erros, ex.: ${erros[0].erro}`);
