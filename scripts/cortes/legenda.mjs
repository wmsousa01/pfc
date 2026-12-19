// Legenda automática do YouTube (json3) → palavras com tempo e texto em blocos com marca de tempo.
import fs from "node:fs";

/** Palavras com tempo em segundos, a partir do json3 do YouTube. */
export function palavrasJson3(file) {
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  const out = [];
  for (const ev of j.events || []) {
    if (!ev.segs) continue;
    const t0 = (ev.tStartMs || 0) / 1000;
    for (const s of ev.segs) {
      const w = (s.utf8 || "").replace(/\s+/g, " ").trim();
      if (!w) continue;
      out.push({ t: +(t0 + (s.tOffsetMs || 0) / 1000).toFixed(2), w });
    }
  }
  return out;
}

export const mmss = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(r).padStart(2, "0")}`;
};

/** Texto em linhas de ~`passo` segundos, cada uma com "[seg] texto" (segundos absolutos, inteiros). */
export function textoComTempo(palavras, passo = 15) {
  const linhas = [];
  let atual = null;
  for (const p of palavras) {
    if (!atual || p.t - atual.t >= passo) {
      if (atual) linhas.push(atual);
      atual = { t: Math.floor(p.t), ws: [] };
    }
    atual.ws.push(p.w);
  }
  if (atual) linhas.push(atual);
  return linhas.map((l) => `[${l.t}] ${l.ws.join(" ")}`).join("\n");
}

/** Palavras dentro de uma janela, para conferir borda. */
export function janela(palavras, ini, fim) {
  return palavras.filter((p) => p.t >= ini && p.t <= fim);
}
