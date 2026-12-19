#!/usr/bin/env node
/**
 * PROD-134 · garimpo das lives de 2026 (spec PROD-130, seção 2.1). Só leitura no banco e no YouTube.
 *
 *   node scripts/cortes/lives-2026.mjs          # antes: a lista de lives
 *   node scripts/cortes/garimpo.mjs [--so-legendas] [--limite N] [--refazer]
 *
 * Etapas (cada uma retoma de onde parou; os arquivos ficam em DATA_DIR):
 * 1) legendas/<id>.pt-orig.json3: legenda automática do YouTube (yt-dlp, só legenda, 1 a cada ~6 s).
 * 2) analise/<id>.json: o Gemini lê a live inteira (texto com tempo) e devolve até 6 trechos com nota.
 * 3) Bordas: a primeira e a última frase LITERAIS são achadas nas palavras da legenda (tempo por palavra).
 * 4) Fora: tema proibido (D-7), trecho já usado nas coletâneas, trecho que já virou short com 1 mil+ views.
 * 5) garimpo.json (tipo Trecho da spec 5.2) + aprovacao.html (o dono marca ✓/✗ e exporta).
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { env, DATA_DIR, pool, sleep, writeJson, contentaMeta } from "./lib.mjs";
import { palavrasJson3, textoComTempo, mmss } from "./legenda.mjs";

const args = process.argv.slice(2);
const SO_LEGENDAS = args.includes("--so-legendas");
const REFAZER = args.includes("--refazer");
const LIMITE = args.includes("--limite") ? +args[args.indexOf("--limite") + 1] : Infinity;
const MODEL = env.GEMINI_TEXT_MODEL || "gemini-3.5-flash";
const NOTA_MIN = 7;
const PESOS = { nacional: 3, comeco: 2, desfecho: 2, sozinho: 2, emocao: 1 };

const LEG = path.join(DATA_DIR, "legendas");
const ANA = path.join(DATA_DIR, "analise");
fs.mkdirSync(LEG, { recursive: true });
fs.mkdirSync(ANA, { recursive: true });

const lives = [
  ...new Map(JSON.parse(fs.readFileSync(path.join(DATA_DIR, "lives-2026.json"), "utf8")).map((l) => [l.youtubeId, l])).values(),
].slice(0, LIMITE);
const LISTA_CURTA = 40;
/** Palavras de saúde que o filtro do Gemini às vezes deixa passar (D-7): vira etiqueta para o dono revisar. */
const SAUDE_RE = /alco[oó]l|alcoolatra|bebida|droga|cocaína|maconha|rem[eé]dio|doen[cç]a|c[aâ]ncer|depress|trombose|cirurgi|anabol|horm[oô]ni|diagn[oó]stic|m[eé]dico|hospital|suic/i;

// ---------- 1) legendas ----------
const legFile = (id) => path.join(LEG, `${id}.pt-orig.json3`);
let bloqueado = false;
for (const l of lives) {
  if (fs.existsSync(legFile(l.youtubeId)) || bloqueado) continue;
  const r = spawnSync(
    "yt-dlp",
    ["--skip-download", "--write-auto-subs", "--sub-langs", "pt-orig", "--sub-format", "json3",
     "-o", path.join(LEG, "%(id)s.%(ext)s"), `https://www.youtube.com/watch?v=${l.youtubeId}`],
    { encoding: "utf8", timeout: 120000 },
  );
  const saida = `${r.stdout}\n${r.stderr}`;
  if (/not a bot|Sign in to confirm|HTTP Error 429/i.test(saida)) {
    console.log(`YouTube bloqueou o yt-dlp em ${l.youtubeId}; parando os downloads (o resto segue com o que já tem).`);
    bloqueado = true;
    break;
  }
  console.log(fs.existsSync(legFile(l.youtubeId)) ? `legenda ok ${l.youtubeId}` : `sem legenda ${l.youtubeId}`);
  await sleep(6000);
}
const comLegenda = lives.filter((l) => fs.existsSync(legFile(l.youtubeId)));
console.log(`legendas: ${comLegenda.length}/${lives.length}`);
if (SO_LEGENDAS) process.exit(0);

// ---------- 2) Gemini ----------
const usadas = carregarColetaneas();
const PROMPT = `Você garimpa trechos de lives de um podcast brasileiro (PFC, de Mogi Guaçu/SP) para um canal de CORTES NACIONAL no YouTube Shorts. O público não conhece o convidado nem a cidade.

Leia a transcrição inteira (cada linha começa com [segundos desde o início]) e devolva até 6 trechos que funcionem sozinhos como Short.

Cada trecho:
- 30 a 45 segundos (até 60 só se o desfecho exigir; spec PROD-130, D-8).
- Começa numa frase de impacto ou na pergunta que abre a história; termina logo depois do desfecho.
- primeira_frase e ultima_frase: as palavras LITERAIS da transcrição (6 a 12 palavras cada), sem corrigir nada.
- inicio_s e fim_s: os segundos aproximados dessas frases.

Notas de 0 a 10. SEJA DURO: a régua é o que viraliza no YouTube Shorts brasileiro, não o que é interessante na conversa.
- 9–10: raro. Um desconhecido para de rolar o feed na hora (ex.: "vendemos tudo e compramos um Celta", "você é o vilão do Toy Story?").
- 7–8: bom Short; história clara com virada ou curiosidade forte.
- 5–6: interessante para quem já acompanha o podcast.
- 0–4: depende de contexto, é opinião genérica, conselho vago ou assunto local.
Numa live típica, a maioria dos trechos fica entre 5 e 7. No máximo UM trecho por live pode ter média acima de 8,5.

Critérios:
- nacional: alguém de outro estado se importa sem saber quem fala? (curiosidade, cultura pop, comportamento, psicologia, história de virada, erro e fracasso, policial, dinheiro do dia a dia rendem; negócio local, cidade, vereador/prefeitura, evento da região, futebol amador valem no máximo 3)
- comeco: existe uma frase de impacto que funciona sozinha como gancho?
- desfecho: a história fecha (revelação, número, virada, piada) dentro do trecho? Opinião sem desfecho vale no máximo 4.
- sozinho: dá para entender sem o resto da conversa?
- emocao: riso, choque, indignação, identificação?

proibido = true quando o assunto é:
- política: candidato, partido, eleição, vereador, prefeito, governo, debate público, poder público;
- saúde: qualquer doença ou diagnóstico (trombose, câncer, depressão, ansiedade como doença), remédio, anticoncepcional, hormônio, anabolizante, efeito colateral, cirurgia, tratamento, morte por doença. Treino, dieta e rotina de atleta NÃO são saúde, a menos que falem de doença, remédio ou substância.
Mesmo assim devolva, marcado.
sensivel = true quando o trecho expõe a vida do convidado (prisão, família, doença, dívida, briga), para pedir o ok dele.
justificativa: 1 frase dizendo por que a nota "nacional" não é mais alta.

Também proponha:
- gancho_texto: até 7 palavras em CAIXA ALTA que abrem uma pergunta que o trecho responde. Sem dois-pontos, sem nome próprio, sem palavrão.
- titulo: até 60 caracteres, mesma promessa, sem dois-pontos. Fiel ao trecho: não prometa o que o trecho não mostra.
- cold_open: a frase LITERAL mais forte do trecho (que pare antes da resposta).
- resumo: 1 frase do que acontece.

Não repita assuntos já usados nas coletâneas desta live: {USADOS}

Se a live não tiver nada bom, devolva lista vazia. Prefira 3 trechos excelentes a 6 medianos.`;

const SCHEMA = {
  type: "object",
  properties: {
    trechos: {
      type: "array",
      items: {
        type: "object",
        properties: {
          primeira_frase: { type: "string" }, ultima_frase: { type: "string" },
          inicio_s: { type: "number" }, fim_s: { type: "number" },
          tema: { type: "string" },
          notas: {
            type: "object",
            properties: Object.fromEntries(Object.keys(PESOS).map((k) => [k, { type: "number" }])),
            required: Object.keys(PESOS),
          },
          proibido: { type: "boolean" }, sensivel: { type: "boolean" },
          gancho_texto: { type: "string" }, titulo: { type: "string" },
          cold_open: { type: "string" }, resumo: { type: "string" }, justificativa: { type: "string" },
        },
        required: ["primeira_frase", "ultima_frase", "inicio_s", "fim_s", "tema", "notas", "proibido", "sensivel",
          "gancho_texto", "titulo", "cold_open", "resumo", "justificativa"],
      },
    },
  },
  required: ["trechos"],
};

async function gemini(texto, titulo, id) {
  const usadosLive = usadas.filter((u) => u.youtubeId === id).map((u) => `"${u.titulo}"`).join("; ") || "nenhum";
  const body = {
    contents: [{ role: "user", parts: [{ text: PROMPT.replace("{USADOS}", usadosLive) }, { text: `Título da live: ${titulo}\n\n${texto}` }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.2 },
  };
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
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

let tokens = 0;
await pool(comLegenda, 4, async (l) => {
  const f = path.join(ANA, `${l.youtubeId}.json`);
  if (fs.existsSync(f) && !REFAZER) return;
  const palavras = palavrasJson3(legFile(l.youtubeId));
  try {
    const out = await gemini(textoComTempo(palavras), l.titulo, l.youtubeId);
    tokens += out.uso?.totalTokenCount || 0;
    fs.writeFileSync(f, JSON.stringify(out, null, 2), "utf8");
    console.log(`analisada ${l.youtubeId}: ${out.trechos?.length ?? 0} trechos`);
  } catch (e) {
    console.log(`erro ${l.youtubeId}: ${e.message}`);
  }
});
if (tokens) console.log(`tokens do Gemini nesta rodada: ${tokens}`);

// ---------- 3) e 4) bordas e filtros ----------
const publicados = await cortesPublicados();
const trechos = [];
const descartes = { nota: 0, proibido: 0, coletanea: 0, principal: 0, duracao: 0 };
for (const l of comLegenda) {
  const f = path.join(ANA, `${l.youtubeId}.json`);
  if (!fs.existsSync(f)) continue;
  const ana = JSON.parse(fs.readFileSync(f, "utf8"));
  const palavras = palavrasJson3(legFile(l.youtubeId));
  for (const t of ana.trechos || []) {
    const nota = +(Object.entries(PESOS).reduce((s, [k, w]) => s + w * (t.notas[k] ?? 0), 0) / 10).toFixed(1);
    if (t.proibido) { descartes.proibido++; continue; }
    if (nota < NOTA_MIN) { descartes.nota++; continue; }
    const ini = acharFrase(palavras, t.primeira_frase, t.inicio_s, "inicio");
    const fim = acharFrase(palavras, t.ultima_frase, t.fim_s, "fim");
    const inicioS = ini ?? t.inicio_s;
    const fimS = fim ?? t.fim_s;
    const dur = fimS - inicioS;
    if (dur < 15 || dur > 75) /* folga sobre os 60 s: a edição ainda corta pausas */ { descartes.duracao++; continue; }
    if (usadas.some((u) => u.youtubeId === l.youtubeId && sobrepoe(u.inicio, u.fim, inicioS, fimS))) { descartes.coletanea++; continue; }
    const jaNoPrincipal = publicados.find((p) => p.youtubeId === l.youtubeId && sobrepoe(p.inicio, p.fim, inicioS, fimS)) ?? null;
    if (jaNoPrincipal && jaNoPrincipal.views >= 1000) { descartes.principal++; continue; }
    trechos.push({
      id: `${l.youtubeId}-${Math.round(inicioS)}`,
      youtubeId: l.youtubeId,
      live: l.titulo,
      liveEm: l.em.slice(0, 10),
      quadro: quadroDe(l.titulo),
      convidadoId: null,
      inicioS: +inicioS.toFixed(2),
      fimS: +fimS.toFixed(2),
      duracaoS: Math.round(dur),
      bordaConferida: ini !== null && fim !== null,
      nota,
      notas: t.notas,
      tema: t.tema,
      sensivel: t.sensivel,
      jaNoPrincipal: jaNoPrincipal ? { videoId: jaNoPrincipal.videoId, views: jaNoPrincipal.views } : null,
      ganchoTexto: t.gancho_texto,
      titulo: t.titulo,
      coldOpen: t.cold_open,
      resumo: t.resumo,
      justificativa: t.justificativa,
      primeiraFrase: t.primeira_frase,
      ultimaFrase: t.ultima_frase,
      revisarSaude: SAUDE_RE.test(`${t.titulo} ${t.resumo} ${t.tema} ${t.gancho_texto}`),
      status: "candidato",
    });
  }
}
trechos.sort((a, b) => b.nota - a.nota || a.duracaoS - b.duracaoS);
writeJson("garimpo.json", trechos);
// lista curta para o dono: no máximo 1 por live (2 se a nota for ≥ 9), os LISTA_CURTA melhores
const porLive = {};
const curta = [];
for (const t of trechos) {
  const n = porLive[t.youtubeId] || 0;
  if (n >= (t.nota >= 9 ? 2 : 1)) continue;
  porLive[t.youtubeId] = n + 1;
  curta.push(t);
  if (curta.length >= LISTA_CURTA) break;
}
writeJson("lista-curta.json", curta);
fs.writeFileSync(path.join(DATA_DIR, "aprovacao.html"), paginaAprovacao(curta, trechos.length), "utf8");
const quadros = {};
for (const t of trechos) quadros[t.quadro] = (quadros[t.quadro] || 0) + 1;
console.log(`\n${trechos.length} trechos com nota ≥ ${NOTA_MIN}`, quadros);
console.log(`lista curta: ${curta.length} (revisar saúde: ${curta.filter((t) => t.revisarSaude).length}, pedir ok: ${curta.filter((t) => t.sensivel).length})`);
console.log("descartados:", descartes);
console.log(`bordas conferidas pela legenda: ${trechos.filter((t) => t.bordaConferida).length}/${trechos.length}`);
console.log(`→ ${path.join(DATA_DIR, "aprovacao.html")}`);

// ---------- auxiliares ----------
function norm(s) {
  return (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
}

/** Acha a frase literal perto de `aprox` (±90 s); devolve o tempo da 1ª palavra (início) ou da última + 0,8 s (fim). */
function acharFrase(palavras, frase, aprox, lado) {
  const alvo = norm(frase);
  if (alvo.length < 3) return null;
  const toks = [];
  palavras.forEach((p, i) => norm(p.w).forEach((w) => toks.push({ w, i })));
  let melhor = null;
  for (let k = 0; k < toks.length; k++) {
    const t0 = palavras[toks[k].i].t;
    if (Math.abs(t0 - aprox) > 90) continue;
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

function sobrepoe(a0, a1, b0, b1) {
  const inter = Math.min(a1, b1) - Math.max(a0, b0);
  return inter > 0.3 * Math.min(a1 - a0, b1 - b0);
}

function quadroDe(t) {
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
function carregarColetaneas() {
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

/** Cortes do Contenta já publicados no principal, com a janela na live e as views de 7 dias (linha-base). */
async function cortesPublicados() {
  const base = path.join(DATA_DIR, "linha-base.json");
  if (!fs.existsSync(base)) return [];
  const linhas = JSON.parse(fs.readFileSync(base, "utf8"));
  const porJob = {};
  for (const l of linhas) (porJob[l.job] ||= []).push(l);
  const out = [];
  await pool(Object.keys(porJob), 6, async (job) => {
    const url = (await import("./lib.mjs")).supa;
    const [p] = await url("social_posts", `contenta_job_id=eq.${job}&video_url=not.is.null&select=video_url&limit=1`);
    const meta = p ? await contentaMeta(p.video_url, job) : null;
    const id = meta?.videoSource?.match(/(?:v=|youtu\.be\/|live\/)([\w-]{11})/)?.[1];
    if (!id) return;
    for (const l of porJob[job]) {
      const c = meta.items.find((x) => x.file === l.corte);
      if (c) out.push({ youtubeId: id, inicio: c.startSec, fim: c.endSec, videoId: l.videoId, views: l.views7d ?? 0 });
    }
  });
  return out;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function paginaAprovacao(ts, total = ts.length) {
  const cards = ts.map((t, i) => `
<article class="card" data-id="${esc(t.id)}">
  <div class="topo"><span class="n">${i + 1}</span><span class="nota">${t.nota.toFixed(1)}</span>
    <span class="tag">${esc(t.quadro)}</span><span class="tag">${esc(t.tema)}</span>
    <span class="tag">${t.duracaoS}s</span>${t.sensivel ? '<span class="tag alerta">pedir ok ao convidado</span>' : ""}
    ${t.bordaConferida ? "" : '<span class="tag aviso">borda aproximada</span>'}
    ${t.revisarSaude ? '<span class="tag alerta">revisar: saúde?</span>' : ""}
    ${t.jaNoPrincipal ? `<span class="tag aviso">já virou short (${t.jaNoPrincipal.views} views)</span>` : ""}</div>
  <h2>${esc(t.ganchoTexto)}</h2>
  <p class="titulo">Título: ${esc(t.titulo)}</p>
  <p>${esc(t.resumo)}</p>
  <p class="frases"><b>Cold open:</b> “${esc(t.coldOpen)}”<br><b>Começa:</b> “${esc(t.primeiraFrase)}”<br><b>Termina:</b> “${esc(t.ultimaFrase)}”</p>
  <p class="notas">nacional ${t.notas.nacional} · começo ${t.notas.comeco} · desfecho ${t.notas.desfecho} · sozinho ${t.notas.sozinho} · emoção ${t.notas.emocao}</p>
  <p class="live">${esc(t.live)} (${t.liveEm}) · ${mmss(t.inicioS)}–${mmss(t.fimS)}
    · <a href="https://www.youtube.com/watch?v=${t.youtubeId}&t=${Math.floor(t.inicioS)}s" target="_blank" rel="noopener">abrir no YouTube</a></p>
  <div class="player" data-src="https://www.youtube-nocookie.com/embed/${t.youtubeId}?start=${Math.floor(t.inicioS)}&end=${Math.ceil(t.fimS)}&autoplay=1"><button class="play">▶ assistir o trecho</button></div>
  <div class="acoes"><button class="sim">✓ aprovar</button><button class="nao">✗ recusar</button></div>
</article>`).join("");
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Garimpo PROD-134 · aprovação</title>
<style>
body{font-family:system-ui,sans-serif;background:#111;color:#eee;margin:0;padding:16px 16px 80px;max-width:820px;margin-inline:auto}
h1{font-size:20px}.card{background:#1c1c1c;border:2px solid #2a2a2a;border-radius:12px;padding:14px;margin:14px 0}
.card.ok{border-color:#2e9e5b}.card.fora{border-color:#7a2a2a;opacity:.55}
.topo{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.n{color:#888}.nota{background:#ffcc00;color:#111;font-weight:700;border-radius:6px;padding:2px 8px}
.tag{background:#2a2a2a;border-radius:6px;padding:2px 8px;font-size:12px}.alerta{background:#7a2a2a}.aviso{background:#5a4a10}
h2{font-size:22px;margin:10px 0 4px;letter-spacing:.3px}.titulo{color:#ffcc00;margin:0 0 8px}.frases,.notas,.live{font-size:13px;color:#bbb}
a{color:#7fb3ff}.player{margin:8px 0;aspect-ratio:16/9;background:#000;border-radius:8px;display:grid;place-items:center}
.player iframe{width:100%;height:100%;border:0;border-radius:8px}button{font:inherit;padding:10px 14px;border-radius:8px;border:0;cursor:pointer}
.play{background:#333;color:#eee}.acoes{display:flex;gap:8px}.sim{background:#2e9e5b;color:#fff}.nao{background:#444;color:#eee}
.barra{position:fixed;bottom:0;left:0;right:0;background:#000d;padding:10px 16px;display:flex;gap:12px;align-items:center;justify-content:center}
.barra button{background:#ffcc00;color:#111;font-weight:700}
</style></head><body>
<h1>Garimpo das lives de 2026 · os ${ts.length} melhores de ${total} trechos com nota ≥ ${NOTA_MIN}</h1>\n<p>No máximo 1 trecho por live (2 quando a nota é 9 ou mais). Meta: aprovar pelo menos 15. Os outros ficam como reserva em garimpo.json.</p>
<p>Assista, marque ✓ ou ✗ e clique em <b>Baixar aprovação</b> no fim. As marcas ficam salvas neste navegador.</p>
${cards}
<div class="barra"><span id="cont"></span><button id="baixar">Baixar aprovação</button></div>
<script>
const K="garimpo-prod134";const st=JSON.parse(localStorage.getItem(K)||"{}");
function pinta(){document.querySelectorAll(".card").forEach(c=>{c.classList.toggle("ok",st[c.dataset.id]==="aprovado");c.classList.toggle("fora",st[c.dataset.id]==="recusado")});
const v=Object.values(st);document.getElementById("cont").textContent=v.filter(x=>x==="aprovado").length+" aprovados · "+v.filter(x=>x==="recusado").length+" recusados";}
document.querySelectorAll(".card").forEach(c=>{
c.querySelector(".sim").onclick=()=>{st[c.dataset.id]="aprovado";localStorage.setItem(K,JSON.stringify(st));pinta()};
c.querySelector(".nao").onclick=()=>{st[c.dataset.id]="recusado";localStorage.setItem(K,JSON.stringify(st));pinta()};
c.querySelector(".play").onclick=e=>{const p=c.querySelector(".player");p.innerHTML='<iframe allow="autoplay; encrypted-media" allowfullscreen src="'+p.dataset.src+'"></iframe>'};});
document.getElementById("baixar").onclick=()=>{const b=new Blob([JSON.stringify(st,null,2)],{type:"application/json"});
const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="aprovacao-garimpo.json";a.click();};
pinta();
</script></body></html>`;
}
