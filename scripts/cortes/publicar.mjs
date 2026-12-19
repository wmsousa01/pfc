#!/usr/bin/env node
/**
 * PROD-139 · publica os cortes do piloto no canal PFC Cortes pela fila do site (spec PROD-130, 5.3).
 *
 *   node scripts/cortes/publicar.mjs            # ensaio: mostra títulos e horários, não grava nada
 *   node scripts/cortes/publicar.mjs --gravar   # sobe no R2 e agenda em social_posts
 *
 * Cada corte: MP4 no R2 em producao/cortes-magneticos/<trechoId>.mp4 → GET assinado de 7 dias →
 * social_posts { platform youtube, canal 'cortes', contenta_job_id 'cortes-magneticos', cut_file <trechoId> }.
 * O índice único (platform, contenta_job_id, cut_file) impede publicar o mesmo corte duas vezes.
 * Horários: os próximos livres do canal de cortes às 10h, 14h e 18h (BRT), com até 40 min de folga, como o auto-youtube.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { env, DATA_DIR, REPO, supa } from "./lib.mjs";

const GRAVAR = process.argv.includes("--gravar");
const HORARIOS = [10, 13, 16, 19]; // D-12: 4 por dia (2 uploads ficam para o principal)
const FOLGA_MS = 40 * 60_000;
const DIA = 86_400_000;
const BRT = -3 * 3_600_000;
const CRIADO_POR = env.CORTES_CRIADO_POR || "willian.m.sousa@gmail.com";
const TAGS = ["#podcast", "#podcastbrasil", "#cortesdepodcast", "#entrevista", "#shorts", "#cortes"];

// o worktree não tem node_modules: usa o do checkout principal
const nm = [path.join(REPO, "node_modules"), path.resolve(REPO, "..", "pfc-landing", "node_modules")].find((p) => fs.existsSync(p));
const require = createRequire(path.join(nm, "noop.js"));
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
});

const piloto = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "piloto.json"), "utf8"));
const RENDER = path.join(DATA_DIR, "piloto", "render");

function hash(s) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** "Mulher Bate Mais o Carro" → "Mulher bate mais o carro" (mantém siglas como BYD). */
const SIGLAS = new Set(["BYD", "IA", "PFC", "TV", "SP", "RJ", "EUA", "GTA"]);

function fraseCase(t) {
  const ws = t.split(" ");
  // tudo em maiúsculas: vira frase, mantendo as siglas
  if (ws.filter((w) => /[A-ZÀ-Ú]{2,}/.test(w) && w === w.toUpperCase()).length >= ws.length * 0.7) {
    return ws
      .map((w, i) => (SIGLAS.has(w.replace(/[^A-Z]/g, "")) ? w : i === 0 ? w[0] + w.slice(1).toLowerCase() : w.toLowerCase()))
      .join(" ")
      .replace(/\b(fiat uno|uno)\b/gi, (m) => m.replace(/\b\w/g, (c) => c.toUpperCase()));
  }
  const maiusculas = ws.filter((w) => /^[A-ZÀ-Ú][a-zà-ú]/.test(w)).length;
  if (maiusculas < ws.length * 0.6) return t;
  return ws.map((w, i) => (i === 0 || /^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase())).join(" ");
}

function legenda(plano, trecho) {
  const h = hash(trecho.id);
  const a = h % TAGS.length;
  const b = (a + 1 + ((h >>> 8) % (TAGS.length - 1))) % TAGS.length;
  return [
    plano.descricao,
    `Episódio completo no canal Fora da Caixa: https://youtu.be/${trecho.youtubeId}`,
    ["#PFCCortes", TAGS[a], TAGS[b]].join(" "),
  ].filter(Boolean).join("\n\n");
}

async function horariosLivres(n) {
  const agora = Date.now();
  const desde = new Date(agora - DIA).toISOString();
  const ocupados = (
    await supa("social_posts", `platform=eq.youtube&canal=eq.cortes&status=in.(agendado,publicando,processando,publicado)&scheduled_at=gte.${desde}&select=scheduled_at`)
  ).map((r) => Date.parse(r.scheduled_at));
  const meiaNoiteBrt = Math.floor((agora + BRT) / DIA) * DIA - BRT;
  const out = [];
  for (let d = 0; d < 30 && out.length < n; d++) {
    for (const h of HORARIOS) {
      const t = meiaNoiteBrt + d * DIA + h * 3_600_000;
      if (t < agora + 30 * 60_000) continue;
      if (ocupados.some((o) => Math.abs(o - t) < 90 * 60_000)) continue;
      out.push(new Date(t + Math.floor(Math.random() * FOLGA_MS)));
      if (out.length >= n) break;
    }
  }
  return out;
}

const itens = piloto
  .map((t, i) => ({ t, n: String(i + 1).padStart(2, "0") }))
  .filter(({ t }) => !String(t.status || "").startsWith("descartado"))
  .map(({ t, n }) => {
    const base = path.join(RENDER, `${n}-${t.id}`);
    return { trecho: t, mp4: `${base}.mp4`, plano: JSON.parse(fs.readFileSync(`${base}.plano.json`, "utf8")) };
  });
const jaNaFila = new Set(
  (await supa("social_posts", "platform=eq.youtube&contenta_job_id=eq.cortes-magneticos&select=cut_file")).map((r) => r.cut_file),
);
const novos = itens.filter((i) => !jaNaFila.has(i.trecho.id));
const horarios = await horariosLivres(novos.length);
const fmt = (d) => new Date(d.getTime() + BRT).toISOString().slice(0, 16).replace("T", " ");

for (const [k, it] of novos.entries()) {
  const titulo = fraseCase(it.plano.titulo).slice(0, 100);
  const caption = legenda(it.plano, it.trecho);
  console.log(`${fmt(horarios[k])} BRT · ${it.trecho.variante.padEnd(10)} · ${titulo}`);
  if (!GRAVAR) continue;
  const key = `producao/cortes-magneticos/${it.trecho.id}.mp4`;
  const existe = await s3.send(new HeadObjectCommand({ Bucket: env.R2_BUCKET, Key: key })).then(() => true, () => false);
  if (!existe) {
    await s3.send(new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, Body: fs.readFileSync(it.mp4), ContentType: "video/mp4" }));
  }
  const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key }), { expiresIn: 7 * 24 * 3600 });
  const r = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/social_posts`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      platform: "youtube",
      canal: "cortes",
      contenta_job_id: "cortes-magneticos",
      cut_file: it.trecho.id,
      video_url: url,
      thumb_url: null,
      title: titulo,
      caption,
      status: "agendado",
      scheduled_at: horarios[k].toISOString(),
      created_by: CRIADO_POR,
      trial: false,
      collaborators: [],
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`social_posts ${r.status}: ${JSON.stringify(j)}`);
  console.log(`   agendado ${j[0].id} (${key})`);
}
if (!novos.length) console.log("nada novo: todos os cortes do piloto já estão na fila");
if (!GRAVAR && novos.length) console.log("\nensaio: rode com --gravar para subir e agendar");
