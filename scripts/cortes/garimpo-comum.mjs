// Funções comuns aos garimpos (Shorts da PROD-130 e longos da PROD-141).
import fs from "node:fs";
import path from "node:path";
import { env, sleep } from "./lib.mjs";

/** Palavras de saúde que o filtro do Gemini às vezes deixa passar (D-7): vira etiqueta para o dono revisar. */
export const SAUDE_RE = /alco[oó]l|alcoolatra|bebida|droga|cocaína|maconha|rem[eé]dio|doen[cç]a|c[aâ]ncer|depress|trombose|cirurgi|anabol|horm[oô]ni|diagn[oó]stic|m[eé]dico|hospital|suic/i;

export function norm(s) {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
}

/** Acha a frase literal perto de `aprox` (±`janela` s); devolve o tempo da 1ª palavra (início) ou da última + 0,8 s (fim). */
export function acharFrase(palavras, frase, aprox, lado, janela = 90) {
  const alvo = norm(frase);
  if (alvo.length < 3) return null;
  const toks = [];
  palavras.forEach((p, i) => norm(p.w).forEach((w) => toks.push({ w, i })));
  let melhor = null;
  for (let k = 0; k < toks.length; k++) {
    const t0 = palavras[toks[k].i].t;
    if (Math.abs(t0 - aprox) > janela) continue;
    let acertos = 0;
    for (let a = 0; a < alvo.length && k + a < toks.length; a++) if (toks[k + a].w === alvo[a]) acertos++;
    const sc = acertos / alvo.length;
    if (sc >= 0.6 && (!melhor || sc > melhor.sc || (sc === melhor.sc && Math.abs(t0 - aprox) < Math.abs(melhor.t0 - aprox)))) {
      const ult = toks[Math.min(k + alvo.length - 1, toks.length - 1)].i;
      melhor = { sc, t0, fim: (palavras[ult + 1]?.t ?? palavras[ult].t + 0.8) };
    }
  }
  if (!melhor) return null;
  return lado === "inicio" ? Math.max(0, melhor.t0 - 0.15) : Math.min(melhor.fim, melhor.t0 + 60) + 0.2;
}

export function sobrepoe(a0, a1, b0, b1) {
  const inter = Math.min(a1, b1) - Math.max(a0, b0);
  return inter > 0.3 * Math.min(a1 - a0, b1 - b0);
}

export function quadroDe(t) {
  const s = norm(t).join(" ");
  if (s.includes("lado a lado b")) return "lado-a-lado-b";
  if (s.includes("papo fit")) return "pfc-papo-fit";
  if (s.includes("esporte clube")) return "pfc-esporte-clube";
  if (s.includes("pfc news")) return "pfc-news";
  if (s.includes("pfc visita") || s.includes("conheca")) return "pfc-visita";
  if (s.includes("fora do frame")) return "fora-do-frame";
  return "fora-da-caixa";
}

/** Trechos das coletâneas que vieram de live (youtube_id + inicio_s/fim_s) e títulos, para o prompt. */
export function carregarColetaneas() {
  const dir = "C:/Users/willi/Documents/coletaneas-2026-12/curadoria";
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    try {
      for (const it of JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))) {
        if (it.youtube_id && it.inicio_s != null) out.push({ youtubeId: it.youtube_id, inicio: it.inicio_s, fim: it.fim_s, titulo: it.titulo });
      }
    } catch { /* arquivo de rascunho */ }
  }
  return out;
}

export function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

/** Chamada ao Gemini com resposta em JSON pelo schema. */
export async function geminiJson(partes, schema, { model = env.GEMINI_TEXT_MODEL || "gemini-3.5-flash", temperature = 0.2 } = {}) {
  const body = {
    contents: [{ role: "user", parts: partes.map((text) => ({ text })) }],
    generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature },
  };
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": env.GOOGLE_AI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(300000),
    });
    const j = await r.json();
    if (r.ok) {
      const txt = j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "{}";
      return { ...JSON.parse(txt), uso: j.usageMetadata };
    }
    if (r.status === 429 || r.status >= 500) { await sleep(5000 * (i + 1)); continue; }
    throw new Error(`Gemini ${r.status}: ${j.error?.message}`);
  }
  throw new Error("Gemini: muitas falhas seguidas");
}
