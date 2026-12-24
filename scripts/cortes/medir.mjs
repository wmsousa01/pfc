#!/usr/bin/env node
/**
 * PROD-130 onda 3 · Medição dos cortes no PFC Cortes (spec 5.4). Só leitura.
 *
 *   node scripts/cortes/medir.mjs            # mede e atualiza medicao.json / medicao.md
 *
 * Pode rodar quantas vezes quiser (o ideal é 1 vez por dia): cada rodada completa o que ficou faltando.
 *
 * - Vídeos: o que a fila publicou no canal de cortes (social_posts, canal 'cortes', status publicado).
 *   Origem `magnetico` = contenta_job_id 'cortes-magneticos' (variante e formato vêm do piloto.json / leva);
 *   origem `longo` = contenta_job_id 'cortes-longos' (PROD-141, 16:9 de 8 a 16 min, link watch?v=);
 *   origem `contenta` = os nacionais do auto-youtube.
 * - Marcos de 1, 3, 7 e 14 dias: YouTube Analytics da janela [dia da publicação, +N-1]. O Analytics leva ~2
 *   a 3 dias para fechar o dia, então o marco só é gravado quando a janela fechou; até lá fica pendente.
 * - Foto do momento: viewCount do Data API a cada rodada (sem atraso, serve para olhar o dia 1 cedo).
 * - Comparação: medianas por origem, variante (com-gancho, sem-gancho, manchete) e formato (humor, causo; D-9),
 *   contra a linha de base do principal (linha-base.json, 7 dias) e as metas do piloto.
 * - Longos ficam fora de "Todos" e "Contenta" e têm seção própria: minutos assistidos, % visto e parte de
 *   sugeridos + navegação, comparados com a faixa de 8 a 15 min da linha de base sem Shorts (longos/linha-base.json).
 */
import fs from "node:fs";
import path from "node:path";
import { supa, ytToken, yt, median, isoDate, addDays, writeJson, DATA_DIR } from "./lib.mjs";

const MARCOS = [1, 3, 7, 14];
const ATRASO_ANALYTICS = 3;
const METAS = { engajadoPct: 60, vistoPct: 40, views7d: 16 }; // spec 1 / linha de base da PROD-133
const METRICAS = "views,engagedViews,averageViewDuration,averageViewPercentage,subscribersGained,likes,shares,estimatedMinutesWatched";
// origem do tráfego (mesmo agrupamento de linha-base-longos.mjs): "sugeridos + navegação" é o que o YouTube distribuiu sozinho
const ORIGENS = {
  RELATED_VIDEO: "sugeridos", END_SCREEN: "sugeridos",
  SUBSCRIBER: "navegacao", YT_OTHER_PAGE: "navegacao", YT_CHANNEL: "navegacao", PLAYLIST: "navegacao", NOTIFICATION: "navegacao",
  YT_SEARCH: "busca", SHORTS: "shorts", EXT_URL: "externo", NO_LINK_OTHER: "externo",
};
const origemDe = (jobId) => (jobId === "cortes-magneticos" ? "magnetico" : jobId === "cortes-longos" ? "longo" : "contenta");

const ler = (nome, padrao) => {
  const p = path.join(DATA_DIR, nome);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : padrao;
};

// variante e formato de cada trecho: piloto.json e as levas seguintes (leva-*.json, mesmo formato)
const trechos = {};
for (const f of fs.readdirSync(DATA_DIR).filter((f) => f === "piloto.json" || /^leva-.*\.json$/.test(f))) {
  for (const t of ler(f, [])) trechos[t.id] = { ...t, leva: f.replace(/\.json$/, "") };
}

const posts = await supa(
  "social_posts",
  "platform=eq.youtube&canal=eq.cortes&status=eq.publicado&external_id=not.is.null" +
    "&select=id,contenta_job_id,cut_file,title,external_id,published_at&order=published_at.asc",
);
console.log(`${posts.length} vídeos publicados no PFC Cortes`);
if (!posts.length) process.exit(0);

const token = await ytToken("cortes");

// duração, privacidade e contadores do momento (Data API, 1 unidade a cada 50 vídeos)
const agora = {};
for (let i = 0; i < posts.length; i += 50) {
  const ids = posts.slice(i, i + 50).map((p) => p.external_id).join(",");
  const j = await yt(token, `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,status,statistics&id=${ids}`);
  for (const v of j.items || []) {
    const m = v.contentDetails.duration?.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/); // P0D enquanto processa
    agora[v.id] = {
      duracaoS: m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : null,
      privacidade: v.status.privacyStatus,
      views: +v.statistics.viewCount || 0,
      likes: +v.statistics.likeCount || 0,
      comentarios: +v.statistics.commentCount || 0,
    };
  }
}

const hist = ler("medicao.json", {});
const fechado = addDays(new Date(), -ATRASO_ANALYTICS);
const quando = new Date().toISOString();

for (const p of posts) {
  const id = p.external_id;
  const t = p.contenta_job_id === "cortes-magneticos" ? trechos[p.cut_file] : null;
  const h = (hist[id] ??= { marcos: {}, fotos: [] });
  const origem = origemDe(p.contenta_job_id);
  Object.assign(h, {
    videoId: id,
    url: origem === "longo" ? `https://youtube.com/watch?v=${id}` : `https://youtube.com/shorts/${id}`,
    titulo: p.title,
    publicadoEm: p.published_at,
    origem,
    trecho: p.cut_file,
    leva: t?.leva ?? null,
    variante: t?.variante ?? (p.contenta_job_id === "cortes-magneticos" ? "?" : "contenta"),
    formato: t?.formato ?? (p.contenta_job_id === "cortes-magneticos" ? "humor" : null), // piloto: faixa de humor (D-8)
    duracaoS: agora[id]?.duracaoS ?? h.duracaoS ?? null,
    privacidade: agora[id]?.privacidade ?? "sumiu",
  });
  if (agora[id]) {
    const idadeH = (Date.now() - new Date(p.published_at).getTime()) / 3600000;
    h.fotos.push({ em: quando, idadeH: +idadeH.toFixed(1), views: agora[id].views, likes: agora[id].likes, comentarios: agora[id].comentarios });
  }

  const inicio = new Date(p.published_at);
  for (const n of MARCOS) {
    // longo medido antes desta versão (como "contenta") não tem minutos nem tráfego: mede de novo
    if (h.marcos[n]?.final && (origem !== "longo" || h.marcos[n].sugNavPct !== undefined)) continue;
    const fim = addDays(inicio, n - 1);
    if (fim > fechado) continue; // janela ainda aberta no Analytics
    const q = new URLSearchParams({
      ids: "channel==MINE",
      startDate: isoDate(inicio),
      endDate: isoDate(fim),
      metrics: METRICAS,
      filters: `video==${id}`,
    });
    try {
      const r = await yt(token, `https://youtubeanalytics.googleapis.com/v2/reports?${q}`);
      const row = r.rows?.[0] ?? METRICAS.split(",").map(() => 0);
      const m = Object.fromEntries(METRICAS.split(",").map((k, i) => [k, row[i]]));
      h.marcos[n] = {
        final: true,
        views: m.views,
        engajadoPct: m.views ? +((100 * m.engagedViews) / m.views).toFixed(1) : null,
        vistoPct: m.averageViewPercentage,
        duracaoMediaS: m.averageViewDuration,
        inscritos: m.subscribersGained,
        likes: m.likes,
        compartilhamentos: m.shares,
        minutos: m.estimatedMinutesWatched,
      };
      if (origem === "longo") {
        const tq = new URLSearchParams({ ...Object.fromEntries(q), dimensions: "insightTrafficSourceType", metrics: "views" });
        const t = await yt(token, `https://youtubeanalytics.googleapis.com/v2/reports?${tq}`);
        let tot = 0, sugNav = 0;
        for (const [tipo, v] of t.rows || []) {
          tot += v;
          if (["sugeridos", "navegacao"].includes(ORIGENS[tipo])) sugNav += v;
        }
        h.marcos[n].sugNavPct = tot ? +((100 * sugNav) / tot).toFixed(1) : null;
      }
    } catch (e) {
      h.marcos[n] = { final: false, erro: String(e.message).slice(0, 200) };
    }
  }
}
writeJson("medicao.json", hist);

// ---------- relatório ----------
const videos = Object.values(hist).filter((v) => v.privacidade !== "sumiu");
const fmt = (x, d = 0, suf = "") => (x === null || x === undefined ? "—" : `${(+x).toFixed(d)}${suf}`);
function linhaGrupo(nome, vs, n) {
  const ok = vs.filter((v) => v.marcos[n]?.final);
  if (!ok.length) return `| ${nome} | 0 | — | — | — | — |`;
  const med = (k) => median(ok.map((v) => v.marcos[n][k]));
  return `| ${nome} | ${ok.length} | ${fmt(med("views"))} | ${fmt(med("engajadoPct"), 1, "%")} | ${fmt(med("vistoPct"), 1, "%")} | ${fmt(med("inscritos"))} |`;
}
const curtos = videos.filter((v) => v.origem !== "longo");
const longos = videos.filter((v) => v.origem === "longo");
const grupos = [
  ["Todos (sem os longos)", curtos],
  ["Magnéticos", videos.filter((v) => v.origem === "magnetico")],
  ["· com gancho", videos.filter((v) => v.variante === "com-gancho")],
  ["· sem gancho", videos.filter((v) => v.variante === "sem-gancho")],
  ["· manchete (D-10)", videos.filter((v) => v.variante === "manchete")],
  ["· humor (30–45 s)", videos.filter((v) => v.origem === "magnetico" && v.formato === "humor")],
  ["· causo (60–120 s)", videos.filter((v) => v.origem === "magnetico" && v.formato === "causo")],
  ["Contenta (auto-youtube)", curtos.filter((v) => v.origem === "contenta")],
].filter(([, vs]) => vs.length);

// linha de base do principal, mesma janela de 7 dias
const base = ler("linha-base.json", []).filter((l) => l.idadeCompleta && l.views7d !== null && l.privacidade !== "sumiu");
const baseLinha = base.length
  ? `| Linha de base (principal, 7 d) | ${base.length} | ${fmt(median(base.map((l) => l.views7d)))} | ${fmt(
      median(base.map((l) => (l.views7d ? (100 * l.engaged7d) / l.views7d : null))),
      1,
      "%",
    )} | ${fmt(median(base.map((l) => l.percentualVisto7d)), 1, "%")} | ${fmt(median(base.map((l) => l.inscritos7d)))} |`
  : "";

const tabelas = MARCOS.map((n) => {
  const corpo = grupos.map(([nome, vs]) => linhaGrupo(nome, vs, n)).join("\n");
  return `### ${n} dia${n > 1 ? "s" : ""}\n\n| Grupo | n | Views | Passou do início | % visto | Inscritos |\n|---|---|---|---|---|---|\n${corpo}${
    n === 7 && baseLinha ? "\n" + baseLinha : ""
  }`;
}).join("\n\n");

// cortes longos (PROD-141): seção própria, contra a faixa de 8 a 15 min da linha de base sem Shorts
const baseLongos = ler(path.join("longos", "linha-base.json"), []).filter((l) => l.idadeCompleta && l.views7d !== undefined && l.duracaoS >= 480);
const baseLongosLinha = baseLongos.length
  ? (() => {
      const sn = (l) => {
        const t = l.trafegoViews7d;
        const tot = t ? Object.values(t).reduce((a, b) => a + b, 0) : 0;
        return tot ? (100 * (t.sugeridos + t.navegacao)) / tot : null;
      };
      return `| Linha de base (principal, 8 a 15 min, 7 d) | ${baseLongos.length} | ${fmt(median(baseLongos.map((l) => l.views7d)))} | ${fmt(
        median(baseLongos.map((l) => l.minutos7d)),
      )} | ${fmt(median(baseLongos.map((l) => l.visto7d)), 1, "%")} | ${fmt(median(baseLongos.map(sn)), 0, "%")} | ${fmt(median(baseLongos.map((l) => l.inscritos7d)))} |`;
    })()
  : "";
const tabelaLongos = longos.length
  ? MARCOS.map((n) => {
      const ok = longos.filter((v) => v.marcos[n]?.final && v.marcos[n].sugNavPct !== undefined);
      const med = (k) => median(ok.map((v) => v.marcos[n][k]));
      const linha = ok.length
        ? `| Longos | ${ok.length} | ${fmt(med("views"))} | ${fmt(med("minutos"))} | ${fmt(med("vistoPct"), 1, "%")} | ${fmt(med("sugNavPct"), 0, "%")} | ${fmt(med("inscritos"))} |`
        : "| Longos | 0 | — | — | — | — | — |";
      return `### ${n} dia${n > 1 ? "s" : ""}\n\n| Grupo | n | Views | Minutos por upload | % visto | Sugeridos + navegação | Inscritos |\n|---|---|---|---|---|---|---|\n${linha}${
        n === 7 && baseLongosLinha ? "\n" + baseLongosLinha : ""
      }`;
    }).join("\n\n")
  : "Nenhum longo publicado ainda.";

// metas do piloto, aos 7 dias, só magnéticos
const mag7 = videos.filter((v) => v.origem === "magnetico" && v.marcos[7]?.final);
const metaTxt = mag7.length
  ? (() => {
      const e = median(mag7.map((v) => v.marcos[7].engajadoPct));
      const s = median(mag7.map((v) => v.marcos[7].vistoPct));
      const w = median(mag7.map((v) => v.marcos[7].views));
      const ok = (x, alvo) => (x !== null && x >= alvo ? "✅" : "❌");
      return `Aos 7 dias, ${mag7.length} magnéticos medidos:
- passou do início ${fmt(e, 1, "%")} (meta ≥ ${METAS.engajadoPct}%) ${ok(e, METAS.engajadoPct)}
- % visto ${fmt(s, 1, "%")} (meta ≥ ${METAS.vistoPct}%) ${ok(s, METAS.vistoPct)}
- mediana de views ${fmt(w)} (meta ≥ ${METAS.views7d}) ${ok(w, METAS.views7d)}`;
    })()
  : "Nenhum magnético com 7 dias fechados no Analytics ainda.";

const porVideo = videos
  .sort((a, b) => a.publicadoEm.localeCompare(b.publicadoEm))
  .map((v) => {
    const foto = v.fotos.at(-1);
    const m = (n) => (v.marcos[n]?.final ? `${v.marcos[n].views} · ${fmt(v.marcos[n].engajadoPct, 0, "%")} · ${fmt(v.marcos[n].vistoPct, 0, "%")}` : "…");
    return `| ${v.publicadoEm.slice(5, 10)} | [${(v.titulo || "").slice(0, 55)}](${v.url}) | ${v.origem === "magnetico" ? v.variante : v.origem} | ${v.formato ?? "—"} | ${fmt(v.duracaoS, 0, " s")} | ${foto ? `${foto.views} (${fmt(foto.idadeH / 24, 1)} d)` : "—"} | ${MARCOS.map(m).join(" | ")} |`;
  })
  .join("\n");

const md = `# Medição dos cortes no PFC Cortes (atualizado em ${quando.slice(0, 16).replace("T", " ")} UTC)

Marcos pelo YouTube Analytics (janela fechada; atraso de ~${ATRASO_ANALYTICS} dias). Medianas.
"Passou do início" = views engajadas ÷ views.

## Metas do piloto

${metaTxt}

## Por grupo

${tabelas}

## Cortes longos (PROD-141)

Fora das tabelas acima. Medianas; "minutos por upload" = minutos assistidos na janela. Aos 7 dias, comparados com os
vídeos de 8 a 15 min do principal (linha de base sem Shorts).

${tabelaLongos}

## Por vídeo

Marcos: views · passou do início · % visto. "Agora" = contador público na última rodada.

| Data | Título | Variante | Formato | Duração | Agora | 1 d | 3 d | 7 d | 14 d |
|---|---|---|---|---|---|---|---|---|---|
${porVideo}
`;
fs.writeFileSync(path.join(DATA_DIR, "medicao.md"), md, "utf8");
console.log(md);
const erros = videos.flatMap((v) => Object.values(v.marcos).filter((m) => m.erro));
if (erros.length) console.log(`${erros.length} erros no Analytics, ex.: ${erros[0].erro}`);
