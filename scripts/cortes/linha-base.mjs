#!/usr/bin/env node
/**
 * PROD-133 · Linha de base da PROD-130 (spec 5.4). Só leitura.
 *
 *   node scripts/cortes/linha-base.mjs
 *
 * 1) Shorts que a fila publicou no YouTube principal (social_posts, platform youtube, status publicado).
 * 2) Para cada um, o meta.json do job no Contenta diz se o corte saiu com cold open e quantos b-rolls.
 * 3) YouTube Analytics dos 7 primeiros dias de cada vídeo (mesma idade para todos): views, engagedViews,
 *    duração média, percentual visto, inscritos.
 * Saída em DATA_DIR: linha-base.json, linha-base.csv e linha-base.md (resumo por grupo).
 */
import fs from "node:fs";
import path from "node:path";
import { supa, ytToken, yt, contentaMeta, pool, median, isoDate, addDays, writeJson, DATA_DIR } from "./lib.mjs";

const DIAS = 7;
const ATRASO_ANALYTICS = 3; // o Analytics leva ~2 a 3 dias para fechar o dia

const posts = await supa(
  "social_posts",
  "platform=eq.youtube&status=eq.publicado&canal=is.null&external_id=not.is.null" +
    "&select=id,contenta_job_id,cut_file,video_url,title,external_id,published_at&order=published_at.asc",
);
console.log(`${posts.length} vídeos publicados pela fila no principal`);

// meta.json por job (uma vez por job)
const jobs = [...new Set(posts.map((p) => p.contenta_job_id))];
const metas = {};
await pool(jobs, 6, async (job) => {
  const p = posts.find((x) => x.contenta_job_id === job);
  metas[job] = p?.video_url?.includes("/cuts/") ? await contentaMeta(p.video_url, job) : null;
});
console.log(`meta.json: ${Object.values(metas).filter(Boolean).length}/${jobs.length} jobs`);

const token = await ytToken("principal");

// duração real e formato pelo Data API (1 unidade a cada 50 vídeos)
const dur = {};
for (let i = 0; i < posts.length; i += 50) {
  const ids = posts.slice(i, i + 50).map((p) => p.external_id).join(",");
  const j = await yt(token, `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,status&id=${ids}`);
  for (const v of j.items || []) {
    const m = v.contentDetails.duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    dur[v.id] = { seg: (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0), privacidade: v.status.privacyStatus };
  }
}

const limite = addDays(new Date(), -ATRASO_ANALYTICS);
const linhas = await pool(posts, 4, async (p) => {
  const meta = metas[p.contenta_job_id];
  const cut = meta?.items?.find((c) => c.file === p.cut_file) ?? null;
  const inicio = new Date(p.published_at);
  const fim = addDays(inicio, DIAS - 1);
  const linha = {
    videoId: p.external_id,
    titulo: p.title,
    publicadoEm: p.published_at,
    job: p.contenta_job_id,
    corte: p.cut_file,
    duracaoS: dur[p.external_id]?.seg ?? null,
    privacidade: dur[p.external_id]?.privacidade ?? "sumiu",
    temMeta: !!cut,
    coldOpen: cut ? !!cut.coldOpen : null,
    coldOpenS: cut?.coldOpen?.endSec && cut?.coldOpen?.startSec ? +(cut.coldOpen.endSec - cut.coldOpen.startSec).toFixed(1) : null,
    brolls: cut ? (Array.isArray(cut.broll) ? cut.broll.length : 0) : null,
    pausasCortadasS: cut?.pausesRemovedSec ?? null,
    titulDoisPontos: /:/.test(p.title || ""),
    idadeCompleta: fim <= limite,
    views7d: null, engaged7d: null, duracaoMedia7d: null, percentualVisto7d: null, inscritos7d: null,
  };
  if (!linha.idadeCompleta) return linha;
  const q = new URLSearchParams({
    ids: "channel==MINE",
    startDate: isoDate(inicio),
    endDate: isoDate(fim),
    metrics: "views,engagedViews,averageViewDuration,averageViewPercentage,subscribersGained",
    filters: `video==${p.external_id}`,
  });
  try {
    const r = await yt(token, `https://youtubeanalytics.googleapis.com/v2/reports?${q}`);
    const row = r.rows?.[0] ?? [0, 0, 0, 0, 0];
    [linha.views7d, linha.engaged7d, linha.duracaoMedia7d, linha.percentualVisto7d, linha.inscritos7d] = row;
  } catch (e) {
    linha.erro = String(e.message).slice(0, 200);
  }
  return linha;
});

writeJson("linha-base.json", linhas);
const cols = Object.keys(linhas[0]);
const csv = [cols.join(";"), ...linhas.map((l) => cols.map((c) => String(l[c] ?? "").replace(/;/g, ",")).join(";"))].join("\n");
fs.writeFileSync(path.join(DATA_DIR, "linha-base.csv"), "\ufeff" + csv, "utf8");

// resumo por grupo
const medidos = linhas.filter((l) => l.idadeCompleta && l.views7d !== null && l.privacidade !== "sumiu");
function grupo(nome, ls) {
  const r = (k) => median(ls.map((l) => l[k]));
  const fmt = (x, d = 0) => (x === null ? "—" : x.toFixed(d));
  return `| ${nome} | ${ls.length} | ${fmt(r("views7d"))} | ${fmt(r("engaged7d"))} | ${fmt(r("percentualVisto7d"), 1)}% | ${fmt(r("duracaoMedia7d"), 1)} s | ${fmt(r("duracaoS"))} s |`;
}
const G = [
  ["Todos", medidos],
  ["Com cold open", medidos.filter((l) => l.coldOpen === true)],
  ["Sem cold open", medidos.filter((l) => l.coldOpen === false)],
  ["Sem meta.json", medidos.filter((l) => l.coldOpen === null)],
  ["0 b-roll", medidos.filter((l) => l.brolls === 0)],
  ["1+ b-roll", medidos.filter((l) => l.brolls > 0)],
  ["Título com dois-pontos", medidos.filter((l) => l.titulDoisPontos)],
  ["Título sem dois-pontos", medidos.filter((l) => !l.titulDoisPontos)],
  ["Até 45 s", medidos.filter((l) => l.duracaoS !== null && l.duracaoS <= 45)],
  ["46 a 75 s", medidos.filter((l) => l.duracaoS > 45 && l.duracaoS <= 75)],
  ["Mais de 75 s", medidos.filter((l) => l.duracaoS > 75)],
];
const datas = medidos.map((l) => l.publicadoEm).sort();
const md = `# Linha de base PROD-133 (gerado em ${isoDate(new Date())})

Shorts publicados pela fila no YouTube principal, de ${datas[0]?.slice(0, 10)} a ${datas.at(-1)?.slice(0, 10)}.
Métricas dos **${DIAS} primeiros dias** de cada vídeo (mesma idade para todos). Medianas.
${linhas.length} publicados; ${medidos.length} com os ${DIAS} dias completos e ainda no ar.

| Grupo | n | Views | Views engajadas | % visto | Duração média vista | Duração do vídeo |
|---|---|---|---|---|---|---|
${G.map(([n, l]) => grupo(n, l)).join("\n")}
`;
fs.writeFileSync(path.join(DATA_DIR, "linha-base.md"), md, "utf8");
console.log(md);
const erros = linhas.filter((l) => l.erro);
if (erros.length) console.log(`${erros.length} erros no Analytics, ex.: ${erros[0].erro}`);
