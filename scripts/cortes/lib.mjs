// Utilitários dos scripts da PROD-130 (cortes magnéticos). Só leitura no banco e no YouTube.
// Os arquivos de trabalho ficam fora do repo, em DATA_DIR (spec 5.1).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, "..", "..");
export const DATA_DIR = process.env.CORTES_DIR || "C:/Users/willi/Documents/cortes-magneticos";
fs.mkdirSync(DATA_DIR, { recursive: true });

/** Lê o .env.local do repo (ou do checkout principal, que é onde ele mora). */
export function loadEnv() {
  const cands = [path.join(REPO, ".env.local"), path.resolve(REPO, "..", "pfc-landing", ".env.local")];
  const out = {};
  const p = cands.find((c) => fs.existsSync(c));
  if (!p) return out;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}
export const env = loadEnv();

export async function supa(table, query) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado no .env.local");
  const r = await fetch(`${url}/rest/v1/${table}?${query}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(120000),
  });
  if (!r.ok) throw new Error(`Supabase ${r.status} em ${table}: ${await r.text()}`);
  return r.json();
}

/** Access token do YouTube do canal pedido ("principal" ou "cortes"), pelo refresh token do hub. */
export async function ytToken(canal = "principal") {
  const key = canal === "principal" ? "yt_refresh_token" : `yt_refresh_token_${canal}`;
  const [row] = await supa("producao_config", `key=eq.${key}&select=value`);
  if (!row?.value) throw new Error(`${key} não está em producao_config (canal não conectado)`);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: row.value,
      grant_type: "refresh_token",
    }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`token do YouTube: ${JSON.stringify(j)}`);
  return j.access_token;
}

export async function yt(token, url) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60000) });
    if (r.ok) return r.json();
    const t = await r.text();
    if (r.status >= 500 || r.status === 429) { await sleep(2000 * (i + 1)); continue; }
    throw new Error(`YouTube ${r.status}: ${t.slice(0, 300)}`);
  }
  throw new Error("YouTube: muitas falhas seguidas");
}

/** meta.json de um job do Contenta, a partir da URL de um corte dele no R2. */
export async function contentaMeta(cutUrl, jobId) {
  const base = cutUrl.split("/cuts/")[0];
  const r = await fetch(`${base}/metadata/${jobId}.meta.json`, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) return null;
  return r.json();
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
    }),
  );
  return out;
}

export function median(xs) {
  const a = xs.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export const isoDate = (d) => new Date(d).toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(new Date(d).getTime() + n * 86400000);

export function writeJson(name, data) {
  const p = path.join(DATA_DIR, name);
  fs.writeFileSync(p, JSON.stringify(data, null, 2), "utf8");
  return p;
}
