#!/usr/bin/env node
/**
 * PROD-144 · garimpo dos cortes longos (spec PROD-141, seção 2.1). Só leitura no banco e no YouTube.
 *
 *   node scripts/cortes/garimpo-longos.mjs [--limite N] [--refazer]
 *
 * Usa as legendas que o garimpo da PROD-134 já baixou (DATA_DIR/legendas); não baixa nada.
 * 1) longos/analise/<id>.json: o Gemini lê a live inteira e devolve até 3 blocos de 8 a 15 min com nota.
 * 2) Bordas pela legenda (frase literal → tempo por palavra).
 * 3) Fora: tema proibido (D-6), nota < 7, duração fora da faixa, sobreposição com as coletâneas e com corte
 *    longo do Contenta já publicado no principal (índice das coletâneas + meta.json no R2).
 * 4) longos/garimpo-longos.json (tipo BlocoLongo da spec 5.2) + longos/aprovacao-longos.html.
 */
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, pool, writeJson, contentaMeta } from "./lib.mjs";
import { palavrasJson3, textoComTempo, mmss } from "./legenda.mjs";
import { SAUDE_RE, acharFrase, sobrepoe, quadroDe, carregarColetaneas, esc, geminiJson } from "./garimpo-comum.mjs";

const args = process.argv.slice(2);
const REFAZER = args.includes("--refazer");
const LIMITE = args.includes("--limite") ? +args[args.indexOf("--limite") + 1] : Infinity;
const NOTA_MIN = 7;
const PESOS = { nacional: 3, thumb: 2, arco: 2, sozinho: 2, ritmo: 1 };
const MIN_S = 540; // 9 min de bloco: a edição tira ~10% (silêncio, chat), e o corte final fica ≥ 8 min
const MAX_S = 1020; // 17 min de bloco → ~15 min editado
const LISTA = 30;
const INDICE = "C:/Users/willi/Documents/coletaneas-2026-12/tools/cache/indice.json";

const LEG = path.join(DATA_DIR, "legendas");
const OUT = path.join(DATA_DIR, "longos");
const ANA = path.join(OUT, "analise");
fs.mkdirSync(ANA, { recursive: true });

const legFile = (id) => path.join(LEG, `${id}.pt-orig.json3`);
const lives = [
  ...new Map(JSON.parse(fs.readFileSync(path.join(DATA_DIR, "lives-2026.json"), "utf8")).map((l) => [l.youtubeId, l])).values(),
]
  .filter((l) => fs.existsSync(legFile(l.youtubeId)))
  .slice(0, LIMITE);
console.log(`${lives.length} lives com legenda`);

// ---------- 1) Gemini ----------
const PROMPT = `Você garimpa CORTES LONGOS (vídeos de 8 a 15 minutos, 16:9) de lives de um podcast brasileiro (PFC, de Mogi Guaçu/SP) para um canal de cortes NACIONAL no YouTube, no estilo dos canais Cortes do Flow e Cortes do Inteligência. O público não conhece o convidado nem a cidade.

Leia a transcrição inteira (cada linha começa com [segundos desde o início]) e devolva até 3 BLOCOS.

Um bloco:
- é um trecho CONTÍNUO de 9 a 16 minutos (540 a 960 s) sobre UM assunto só (a edição tira cerca de 10% em silêncios, e o vídeo final precisa ter pelo menos 8 minutos);
- começa numa pergunta ou no início de uma história (nunca no meio de uma resposta, nunca em "fala, galera" ou leitura de chat);
- termina quando o assunto fecha, antes de a conversa mudar de rumo;
- primeira_frase e ultima_frase: as palavras LITERAIS da transcrição (6 a 12 palavras cada), sem corrigir nada;
- inicio_s e fim_s: os segundos dessas frases.

Notas de 0 a 10. SEJA DURO: a régua é o que um desconhecido de outro estado assiste até o fim no YouTube, não o que é interessante na conversa.
- nacional (peso 3): alguém de outro estado clica sem saber quem é o convidado? Comportamento, psicologia, virada de vida, erro e fracasso, policial, dinheiro do dia a dia, curiosidade rendem. Negócio local, cidade, vereador/prefeitura, evento da região e futebol amador valem no máximo 3.
- thumb (peso 2): existe uma frase do convidado, em primeira pessoa, que vira thumb ("EU SAÍ DA CADEIA COM 40 REAIS") e que o bloco PAGA?
- arco (peso 2): tem começo, virada e fechamento dentro do bloco? Conversa que só vai e volta vale no máximo 4.
- sozinho (peso 2): dá para acompanhar sem o resto da live?
- ritmo (peso 1): pouca enrolação, pouca leitura de chat ou de patrocínio no meio.

Régua com exemplos:
- BOM (9): o convidado conta como perdeu tudo num negócio, o que fez no fundo do poço e como se reergueu; começa na pergunta "como foi quebrar?" e termina no que ele faria diferente. Frase de thumb: "EU PERDI 2 MILHÕES EM 6 MESES".
- BOM (8): um policial descreve a ocorrência mais estranha da carreira, do chamado ao desfecho, com detalhes e reação dos apresentadores.
- RUIM (4): 12 minutos de opinião sobre "o mercado hoje em dia", sem história, sem virada, sem frase em primeira pessoa que prometa algo.
- RUIM (3): bloco que mistura três assuntos (a carreira, um evento da cidade e um recado aos patrocinadores) porque a conversa mudou de rumo no meio.
Numa live típica, a maioria dos blocos fica entre 5 e 7. No máximo UM bloco por live pode ter média acima de 8,5. Se a live não tiver bloco bom, devolva lista vazia.

proibido = true quando o assunto principal do bloco é:
- política: candidato, partido, eleição, vereador, prefeito, governo, debate público, poder público;
- saúde: doença ou diagnóstico, remédio, anticoncepcional, hormônio, anabolizante, efeito colateral, cirurgia, tratamento, morte por doença. Treino, dieta e rotina de atleta NÃO são saúde, a menos que falem de doença, remédio ou substância.
Mesmo assim devolva, marcado.
sensivel = true quando o bloco expõe a vida do convidado (prisão, família, doença, dívida, briga), para pedir o ok dele.

Também proponha:
- frase_thumb: até 8 palavras, em CAIXA ALTA, primeira pessoa, dita ou claramente sustentada pelo convidado, que o bloco paga. Sem palavrão, sem nome próprio.
- titulo: até 70 caracteres, em português natural e frase completa, caixa alta nas palavras-chave, promessa de revelação que o bloco paga, terminando com " - " + descritor do convidado (profissão ou situação, nunca o nome). Sem dois-pontos, sem palavrão, sem dinheiro fácil.
- descritor: quem é o convidado, em uma linha, sem o nome.
- resumo: 2 frases do que acontece no bloco.
- justificativa: 1 frase dizendo por que a nota "nacional" não é mais alta.

Não repita assuntos já usados nas coletâneas desta live: {USADOS}`;

const SCHEMA = {
  type: "object",
  properties: {
    blocos: {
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
          frase_thumb: { type: "string" }, titulo: { type: "string" }, descritor: { type: "string" },
          resumo: { type: "string" }, justificativa: { type: "string" },
        },
        required: ["primeira_frase", "ultima_frase", "inicio_s", "fim_s", "tema", "notas", "proibido", "sensivel",
          "frase_thumb", "titulo", "descritor", "resumo", "justificativa"],
      },
    },
  },
  required: ["blocos"],
};

const usadas = carregarColetaneas();
let tokens = 0;
await pool(lives, 4, async (l) => {
  const f = path.join(ANA, `${l.youtubeId}.json`);
  if (fs.existsSync(f) && !REFAZER) return;
  const usadosLive = usadas.filter((u) => u.youtubeId === l.youtubeId).map((u) => `"${u.titulo}"`).join("; ") || "nenhum";
  try {
    const out = await geminiJson(
      [PROMPT.replace("{USADOS}", usadosLive), `Título da live: ${l.titulo}\n\n${textoComTempo(palavrasJson3(legFile(l.youtubeId)))}`],
      SCHEMA,
    );
    tokens += out.uso?.totalTokenCount || 0;
    fs.writeFileSync(f, JSON.stringify(out, null, 2), "utf8");
    console.log(`analisada ${l.youtubeId}: ${out.blocos?.length ?? 0} blocos`);
  } catch (e) {
    console.log(`erro ${l.youtubeId}: ${e.message}`);
  }
});
if (tokens) console.log(`tokens do Gemini nesta rodada: ${tokens}`);

// ---------- 2) e 3) bordas e filtros ----------
const longosContenta = await cortesLongosContenta();
const magneticos = fs.existsSync(path.join(DATA_DIR, "garimpo.json"))
  ? JSON.parse(fs.readFileSync(path.join(DATA_DIR, "garimpo.json"), "utf8"))
  : [];
const blocos = [];
const descartes = { proibido: 0, nota: 0, duracao: 0, coletanea: 0, longoNoPrincipal: 0 };
for (const l of lives) {
  const f = path.join(ANA, `${l.youtubeId}.json`);
  if (!fs.existsSync(f)) continue;
  const ana = JSON.parse(fs.readFileSync(f, "utf8"));
  const palavras = palavrasJson3(legFile(l.youtubeId));
  for (const b of ana.blocos || []) {
    const nota = +(Object.entries(PESOS).reduce((s, [k, w]) => s + w * (b.notas[k] ?? 0), 0) / 10).toFixed(1);
    if (b.proibido) { descartes.proibido++; continue; }
    if (nota < NOTA_MIN) { descartes.nota++; continue; }
    const ini = acharFrase(palavras, b.primeira_frase, b.inicio_s, "inicio", 180);
    const fim = acharFrase(palavras, b.ultima_frase, b.fim_s, "fim", 180);
    const inicioS = ini ?? b.inicio_s;
    const fimS = fim ?? b.fim_s;
    const dur = fimS - inicioS;
    if (dur < MIN_S || dur > MAX_S) { descartes.duracao++; continue; }
    if (usadas.some((u) => u.youtubeId === l.youtubeId && sobrepoe(u.inicio, u.fim, inicioS, fimS))) { descartes.coletanea++; continue; }
    const longo = longosContenta.filter((c) => c.youtubeId === l.youtubeId && sobrepoe(c.inicio, c.fim, inicioS, fimS));
    const publicado = longo.find((c) => c.publicadoId);
    if (publicado) { descartes.longoNoPrincipal++; continue; }
    blocos.push({
      id: `${l.youtubeId}-${Math.round(inicioS)}-L`,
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
      notas: b.notas,
      tema: b.tema,
      sensivel: b.sensivel,
      revisarSaude: SAUDE_RE.test(`${b.titulo} ${b.resumo} ${b.tema} ${b.frase_thumb}`),
      magneticosDentro: magneticos
        .filter((m) => m.youtubeId === l.youtubeId && m.inicioS >= inicioS - 2 && m.fimS <= fimS + 2)
        .map((m) => m.id),
      jaLongoNoPrincipal: null,
      longoContentaNaoPublicado: longo.map((c) => c.file),
      fraseThumb: b.frase_thumb,
      titulo: b.titulo.replace(/\s*:\s*/g, ", "), // sem dois-pontos (spec 2.4)
      descritor: b.descritor,
      resumo: b.resumo,
      justificativa: b.justificativa,
      primeiraFrase: b.primeira_frase,
      ultimaFrase: b.ultima_frase,
      status: "candidato",
    });
  }
}
blocos.sort((a, b) => b.nota - a.nota || a.duracaoS - b.duracaoS);
// no máximo 1 bloco acima de 8,5 por live (calibração da spec): o excedente desce para 8,5
const altos = {};
for (const b of blocos) {
  if (b.nota <= 8.5) continue;
  if (altos[b.youtubeId]) { b.notaOriginal = b.nota; b.nota = 8.5; } else altos[b.youtubeId] = true;
}
blocos.sort((a, b) => b.nota - a.nota || a.duracaoS - b.duracaoS);
writeJson("longos/garimpo-longos.json", blocos);

// lista para o dono: no máximo 1 por live (2 se a nota for ≥ 9)
const porLive = {};
const lista = [];
for (const b of blocos) {
  const n = porLive[b.youtubeId] || 0;
  if (n >= (b.nota >= 9 ? 2 : 1)) continue;
  porLive[b.youtubeId] = n + 1;
  lista.push(b);
  if (lista.length >= LISTA) break;
}
writeJson("longos/lista-longos.json", lista);
fs.writeFileSync(path.join(OUT, "aprovacao-longos.html"), paginaAprovacao(lista, blocos.length), "utf8");

const quadros = {};
for (const b of lista) quadros[b.quadro] = (quadros[b.quadro] || 0) + 1;
console.log(`\n${blocos.length} blocos com nota ≥ ${NOTA_MIN}; lista de ${lista.length}`, quadros);
console.log("descartados:", descartes);
console.log(`bordas conferidas pela legenda: ${blocos.filter((b) => b.bordaConferida).length}/${blocos.length}`);
console.log(`na lista: revisar saúde ${lista.filter((b) => b.revisarSaude).length}, pedir ok ${lista.filter((b) => b.sensivel).length}, com magnético dentro ${lista.filter((b) => b.magneticosDentro.length).length}`);
console.log(`→ ${path.join(OUT, "aprovacao-longos.html")}`);

// ---------- auxiliares ----------
/** Cortes horizontais do Contenta (índice das coletâneas) com a janela na live; `publicadoId` se saiu no principal. */
async function cortesLongosContenta() {
  if (!fs.existsSync(INDICE)) { console.log("índice das coletâneas não encontrado: sem conferência de corte longo"); return []; }
  const ind = JSON.parse(fs.readFileSync(INDICE, "utf8"));
  const publicados = new Map(Object.entries(ind.horizontais || {}).map(([vid, h]) => [h.file, vid]));
  const horiz = ind.cortes.filter((c) => c.outputFormat !== "portrait");
  const jobs = [...new Set(horiz.map((c) => c.jobId))];
  const out = [];
  await pool(jobs, 6, async (job) => {
    const c0 = horiz.find((c) => c.jobId === job);
    const id = c0.videoSource?.match(/(?:v=|youtu\.be\/|live\/)([\w-]{11})/)?.[1];
    const meta = id ? await contentaMeta(c0.url, job) : null;
    for (const it of meta?.items || []) {
      if (it.startSec == null) continue;
      out.push({ youtubeId: id, inicio: it.startSec, fim: it.endSec, file: it.file, publicadoId: publicados.get(it.file) ?? null });
    }
  });
  console.log(`cortes horizontais do Contenta: ${out.length} com janela (${out.filter((c) => c.publicadoId).length} publicados no principal)`);
  return out;
}

function paginaAprovacao(bs, total) {
  const cards = bs.map((b, i) => `
<article class="card" data-id="${esc(b.id)}">
  <div class="topo"><span class="n">${i + 1}</span><span class="nota">${b.nota.toFixed(1)}</span>
    <span class="tag">${esc(b.quadro)}</span><span class="tag">${esc(b.tema)}</span>
    <span class="tag">${mmss(b.duracaoS)}</span>${b.sensivel ? '<span class="tag alerta">pedir ok ao convidado</span>' : ""}
    ${b.bordaConferida ? "" : '<span class="tag aviso">borda aproximada</span>'}
    ${b.revisarSaude ? '<span class="tag alerta">revisar: saúde?</span>' : ""}
    ${b.magneticosDentro.length ? `<span class="tag ok">${b.magneticosDentro.length} short(s) magnético(s) dentro</span>` : ""}
    ${b.longoContentaNaoPublicado.length ? '<span class="tag aviso">sobrepõe corte do Contenta não publicado</span>' : ""}</div>
  <div class="thumb">${esc(b.fraseThumb)}</div>
  <p class="titulo">${esc(b.titulo)}</p>
  <p class="desc">${esc(b.descritor)}</p>
  <p>${esc(b.resumo)}</p>
  <p class="frases"><b>Começa:</b> “${esc(b.primeiraFrase)}”<br><b>Termina:</b> “${esc(b.ultimaFrase)}”</p>
  <p class="notas">nacional ${b.notas.nacional} · thumb ${b.notas.thumb} · arco ${b.notas.arco} · sozinho ${b.notas.sozinho} · ritmo ${b.notas.ritmo}${b.notaOriginal ? ` · (era ${b.notaOriginal}; 2º acima de 8,5 nesta live)` : ""}</p>
  <p class="notas">${esc(b.justificativa)}</p>
  <p class="live">${esc(b.live)} (${b.liveEm}) · ${mmss(b.inicioS)}–${mmss(b.fimS)}
    · <a href="https://www.youtube.com/watch?v=${b.youtubeId}&t=${Math.floor(b.inicioS)}s" target="_blank" rel="noopener">abrir no YouTube</a></p>
  <div class="player" data-src="https://www.youtube-nocookie.com/embed/${b.youtubeId}?start=${Math.floor(b.inicioS)}&end=${Math.ceil(b.fimS)}&autoplay=1"><button class="play">▶ assistir o bloco</button></div>
  <div class="acoes"><button class="sim">✓ aprovar</button><button class="nao">✗ recusar</button></div>
</article>`).join("");
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cortes longos PROD-144 · aprovação</title>
<style>
body{font-family:system-ui,sans-serif;background:#111;color:#eee;margin:0;padding:16px 16px 80px;max-width:860px;margin-inline:auto}
h1{font-size:20px}.card{background:#1c1c1c;border:2px solid #2a2a2a;border-radius:12px;padding:14px;margin:14px 0}
.card.ok{border-color:#2e9e5b}.card.fora{border-color:#7a2a2a;opacity:.55}
.topo{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.n{color:#888}.nota{background:#febd15;color:#111;font-weight:700;border-radius:6px;padding:2px 8px}
.tag{background:#2a2a2a;border-radius:6px;padding:2px 8px;font-size:12px}.alerta{background:#7a2a2a}.aviso{background:#5a4a10}.tag.ok{background:#1f4d33}
.thumb{margin:12px 0 6px;font:900 26px/1.15 Impact,'Arial Black',sans-serif;letter-spacing:.3px;color:#fff;text-shadow:0 0 3px #000,2px 2px 0 #000;
background:#000;border:6px solid #febd15;border-radius:6px;padding:14px 16px;aspect-ratio:16/5;display:flex;align-items:center}
.titulo{color:#febd15;font-weight:600;margin:4px 0}.desc{color:#aaa;margin:0 0 8px;font-size:14px}
.frases,.notas,.live{font-size:13px;color:#bbb}a{color:#7fb3ff}
.player{margin:8px 0;aspect-ratio:16/9;background:#000;border-radius:8px;display:grid;place-items:center}
.player iframe{width:100%;height:100%;border:0;border-radius:8px}button{font:inherit;padding:10px 14px;border-radius:8px;border:0;cursor:pointer}
.play{background:#333;color:#eee}.acoes{display:flex;gap:8px}.sim{background:#2e9e5b;color:#fff}.nao{background:#444;color:#eee}
.barra{position:fixed;bottom:0;left:0;right:0;background:#000d;padding:10px 16px;display:flex;gap:12px;align-items:center;justify-content:center}
.barra button{background:#febd15;color:#111;font-weight:700}
</style></head><body>
<h1>Cortes longos · os ${bs.length} melhores de ${total} blocos com nota ≥ ${NOTA_MIN}</h1>
<p>Blocos de 8 a 15 min das lives de 2026, no máximo 1 por live (2 quando a nota é 9 ou mais). Meta: aprovar pelo menos 14.
A faixa amarela é a frase proposta para a thumb, e embaixo vem o título. Confira se o bloco <b>paga</b> a frase.</p>
<p>Assista, marque ✓ ou ✗ e clique em <b>Baixar aprovação</b> no fim. As marcas ficam salvas neste navegador.</p>
${cards}
<div class="barra"><span id="cont"></span><button id="baixar">Baixar aprovação</button></div>
<script>
const K="garimpo-longos-prod144";const st=JSON.parse(localStorage.getItem(K)||"{}");
function pinta(){document.querySelectorAll(".card").forEach(c=>{c.classList.toggle("ok",st[c.dataset.id]==="aprovado");c.classList.toggle("fora",st[c.dataset.id]==="recusado")});
const v=Object.values(st);document.getElementById("cont").textContent=v.filter(x=>x==="aprovado").length+" aprovados · "+v.filter(x=>x==="recusado").length+" recusados";}
document.querySelectorAll(".card").forEach(c=>{
c.querySelector(".sim").onclick=()=>{st[c.dataset.id]="aprovado";localStorage.setItem(K,JSON.stringify(st));pinta()};
c.querySelector(".nao").onclick=()=>{st[c.dataset.id]="recusado";localStorage.setItem(K,JSON.stringify(st));pinta()};
c.querySelector(".play").onclick=()=>{const p=c.querySelector(".player");p.innerHTML='<iframe allow="autoplay; encrypted-media" allowfullscreen src="'+p.dataset.src+'"></iframe>'};});
document.getElementById("baixar").onclick=()=>{const b=new Blob([JSON.stringify(st,null,2)],{type:"application/json"});
const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="aprovacao-longos.json";a.click();};
pinta();
</script></body></html>`;
}
