// Torna privados os vídeos marcados "privar" na planilha revisada.
// Uso: node privar.mjs <.env.local> <planilha.csv> <log.jsonl> [--limite N] [--aplicar]
// Sem --aplicar só simula. Cada update custa 50 unidades da cota diária (10.000),
// que é a mesma da produção: o limite padrão (80/dia = 4.000) deixa folga para os uploads.
// O log permite retomar no dia seguinte sem repetir.
import fs from "node:fs";
const args = process.argv.slice(2);
const [envPath, csvPath, logPath] = args;
const aplicar = args.includes("--aplicar");
const li = args.indexOf("--limite");
const limite = li > -1 ? +args[li + 1] : 80;

const env = Object.fromEntries(
  fs.readFileSync(envPath, "utf8").split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")]; })
);

function parseCsv(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ";" || c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur.replace(/\r$/, "")); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
const [head, ...data] = parseCsv(fs.readFileSync(csvPath, "utf8").replace(/^﻿/, ""));
const iDec = head.indexOf("decisao"), iId = head.indexOf("id");
const feitos = new Set(fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.ok).map((l) => l.id) : []);
const alvo = data.filter((r) => r[iId] && r[iDec]?.trim().toLowerCase() === "privar" && !feitos.has(r[iId])).map((r) => r[iId]);
console.log(`marcados para privar e ainda pendentes: ${alvo.length} (já feitos: ${feitos.size}); nesta rodada: ${Math.min(limite, alvo.length)}`);
if (!aplicar) { console.log("simulação — rode com --aplicar para executar"); process.exit(0); }

const sb = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/producao_config?key=eq.yt_refresh_token&select=value`, {
  headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
}).then((r) => r.json());
const tok = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: sb[0].value, grant_type: "refresh_token" }),
}).then((r) => r.json());
const H = { Authorization: `Bearer ${tok.access_token}`, "Content-Type": "application/json" };
const Y = "https://www.googleapis.com/youtube/v3";
const lote = alvo.slice(0, limite);
for (let i = 0; i < lote.length; i += 50) {
  const ids = lote.slice(i, i + 50);
  const cur = await fetch(`${Y}/videos?part=status&id=${ids.join(",")}`, { headers: H }).then((r) => r.json());
  for (const v of cur.items || []) {
    if (v.status.privacyStatus !== "public") { fs.appendFileSync(logPath, JSON.stringify({ id: v.id, ok: true, pulado: v.status.privacyStatus }) + "\n"); continue; }
    // part=status substitui o bloco inteiro: reenvia os campos atuais e só troca a privacidade.
    const status = {
      privacyStatus: "private",
      embeddable: v.status.embeddable,
      license: v.status.license,
      publicStatsViewable: v.status.publicStatsViewable,
      selfDeclaredMadeForKids: v.status.madeForKids ?? v.status.selfDeclaredMadeForKids ?? false,
    };
    const r = await fetch(`${Y}/videos?part=status`, { method: "PUT", headers: H, body: JSON.stringify({ id: v.id, status }) });
    const ok = r.ok;
    const erro = ok ? undefined : (await r.text()).slice(0, 200);
    fs.appendFileSync(logPath, JSON.stringify({ id: v.id, ok, erro, em: new Date().toISOString() }) + "\n");
    if (!ok) { console.error("erro", v.id, erro); if (/quota/i.test(erro)) process.exit(1); }
  }
}
console.log("rodada concluída");
