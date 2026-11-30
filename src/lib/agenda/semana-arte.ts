import "server-only";
import path from "path";
import opentype from "opentype.js";
import sharp, { type OverlayOptions, type Sharp } from "sharp";
import { anton, prepareLogo } from "@/lib/producao/compose";
import type { QuadroTheme } from "@/lib/producao/quadros";
import { diaCompleto } from "./cena";
import { TZ } from "./store";

/**
 * Arte da agenda da semana montada sem IA. Cada card leva a arte aprovada do
 * episódio como ela é (a peça que a equipe já fez e aprovou), sobre um fundo
 * tirado dela mesma, e os textos de data e horário são vetorizados aqui.
 * Pedir ao Gemini para "usar as pessoas da arte original" não funcionava:
 * ele redesenhava todo mundo e inventava rostos.
 */

export type CardSemana = {
  quadro: QuadroTheme;
  inicio: string;
  /** Arte aprovada do episódio (feed 4:5). */
  arte: Buffer | null;
  /** Sem arte aprovada: foto de quem participa, ou o logo do quadro. */
  foto: Buffer | null;
  logo: Buffer | null;
  gravado: boolean;
  convidados: string[];
  headline: string;
};

const W = 1080;
const H = 1440;
const M = 48;
const OURO = "#f5c542";
const TOPO_CARDS = 246;
const FIM_CARDS = H - 104;
const GAP = 22;

let noto: opentype.Font | null = null;
function corpo(): opentype.Font {
  noto ??= opentype.loadSync(path.join(process.cwd(), "assets/fonts/NotoSans-Regular.ttf"));
  return noto;
}
type Fonte = "titulo" | "corpo";
const fonte = (f: Fonte) => (f === "titulo" ? anton() : corpo());

/** Sem emoji e sem caractere que a fonte não tem (sairia um quadradinho). */
function limpo(f: Fonte, t: string): string {
  const fo = fonte(f);
  return Array.from(t.replace(/\s+/g, " ").trim())
    .filter((ch) => ch === " " || fo.charToGlyphIndex(ch) > 0)
    .join("");
}

const largura = (f: Fonte, t: string, tam: number) => fonte(f).getAdvanceWidth(t, tam);

function texto(f: Fonte, t: string, x: number, y: number, tam: number, cor: string, alinhar: "start" | "middle" | "end" = "start") {
  const w = largura(f, t, tam);
  const x0 = alinhar === "end" ? x - w : alinhar === "middle" ? x - w / 2 : x;
  return `<path d="${fonte(f).getPath(t, x0, y, tam).toPathData(2)}" fill="${cor}"/>`;
}

/** Maior tamanho (até `max`) em que a linha cabe em `w`. */
function caberLinha(f: Fonte, t: string, w: number, max: number, min = 12) {
  let tam = max;
  while (tam > min && largura(f, t, tam) > w) tam -= 1;
  return tam;
}

function quebrar(f: Fonte, t: string, tam: number, w: number): string[] {
  const linhas: string[] = [];
  let atual = "";
  for (const p of t.split(" ").filter(Boolean)) {
    const prox = atual ? `${atual} ${p}` : p;
    if (atual && largura(f, prox, tam) > w) {
      linhas.push(atual);
      atual = p;
    } else atual = prox;
  }
  if (atual) linhas.push(atual);
  return linhas;
}

/** Maior tamanho em que o texto cabe em `maxLinhas`; no mínimo, corta com reticências. */
function caberBloco(f: Fonte, t: string, w: number, max: number, min: number, maxLinhas: number) {
  for (let tam = max; tam >= min; tam -= 2) {
    const linhas = quebrar(f, t, tam, w);
    if (linhas.length <= maxLinhas && linhas.every((l) => largura(f, l, tam) <= w)) return { tam, linhas };
  }
  const linhas = quebrar(f, t, min, w).slice(0, maxLinhas);
  if (quebrar(f, t, min, w).length > maxLinhas) linhas[maxLinhas - 1] = `${linhas[maxLinhas - 1].replace(/\s+\S*$/, "")}…`;
  return { tam: min, linhas };
}

function partes(iso: string) {
  const d = new Date(iso);
  const dia = d.toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
  const [hh, mm] = d.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).split(":");
  return { dia, hora: `${hh}H${mm === "00" ? "" : mm}` };
}

/** Fundo do card: a própria arte, desfocada e escura, para cada card manter a cor do quadro. */
async function fundoCard(src: Buffer | null, w: number, h: number, q: QuadroTheme): Promise<Buffer> {
  if (src) {
    return sharp(src)
      .rotate()
      .resize(w, h, { fit: "cover", position: "centre" })
      .blur(28)
      .modulate({ brightness: 0.42, saturation: 1.15 })
      .toBuffer();
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#05070c"/><stop offset="1" stop-color="${q.accent[2]}" stop-opacity="0.45"/></linearGradient></defs><rect width="${w}" height="${h}" fill="#05070c"/><rect width="${w}" height="${h}" fill="url(#g)"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** A peça do episódio inteira (4:5), com cantos arredondados. */
async function miniatura(k: CardSemana, tw: number, th: number): Promise<Buffer> {
  const raio = Math.round(th * 0.05);
  const mascara = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}"><rect width="${tw}" height="${th}" rx="${raio}" fill="#fff"/></svg>`);
  let base: Sharp;
  if (k.arte) base = sharp(k.arte).rotate().resize(tw, th, { fit: "cover", position: "top" });
  else if (k.foto) base = sharp(k.foto).rotate().resize(tw, th, { fit: "cover", position: "attention" });
  else {
    const fundo = sharp({ create: { width: tw, height: th, channels: 4, background: "#0b0b0b" } });
    const logo = k.logo ? await prepareLogo(k.logo).catch(() => null) : null;
    if (!logo) return fundo.composite([{ input: mascara, blend: "dest-in" }]).png().toBuffer();
    const l = await sharp(logo).resize(Math.round(tw * 0.75), Math.round(th * 0.5), { fit: "inside" }).png().toBuffer();
    const { width = 0, height = 0 } = await sharp(l).metadata();
    return fundo
      .composite([{ input: l, left: Math.round((tw - width) / 2), top: Math.round((th - height) / 2) }, { input: mascara, blend: "dest-in" }])
      .png()
      .toBuffer();
  }
  return sharp(await base.png().toBuffer()).composite([{ input: mascara, blend: "dest-in" }]).png().toBuffer();
}

async function card(k: CardSemana, w: number, h: number, idx: number, hoje: boolean): Promise<Buffer> {
  const q = k.quadro;
  const cor = q.accent[1];
  const pad = Math.round(h * 0.05);
  const th = h - 2 * pad;
  const tw = Math.round(th * 0.8);
  const direita = idx % 2 === 0;
  const xMini = direita ? w - pad - tw : pad;
  const x0 = direita ? 34 : pad + tw + 34;
  const x1 = direita ? w - pad - tw - 30 : w - 34;
  const livre = x1 - x0;

  const p = partes(k.inicio);
  const svg: string[] = [];
  // Escurece o lado do texto para a leitura não depender da arte.
  svg.push(
    `<defs><linearGradient id="s" x1="${direita ? 0 : 1}" y1="0" x2="${direita ? 1 : 0}" y2="0"><stop offset="0" stop-color="#000" stop-opacity="0.6"/><stop offset="1" stop-color="#000" stop-opacity="0.1"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#s)"/>`
  );

  // Coluna da data. Com pouco espaço (duas colunas de cards), ela ocupa tudo.
  const comInfo = livre >= 520;
  const colData = comInfo ? Math.min(250, Math.round(livre * 0.36)) : livre;
  const dataTam = caberLinha("titulo", p.dia, colData, Math.round(h * 0.4));
  const diaTxt = limpo("corpo", diaCompleto(k.inicio));
  const diaTam = caberLinha("corpo", diaTxt, colData, Math.round(h * 0.085));
  const horaTxt = limpo("titulo", [hoje && "HOJE", k.gravado && "ESTREIA", `ÀS ${p.hora}`].filter(Boolean).join(" • "));
  const horaTam = caberLinha("titulo", horaTxt, colData - 28, Math.round(h * 0.09));
  const pilulaH = Math.round(horaTam * 1.45);
  const blocoData = dataTam * 0.92 + diaTam * 1.5 + 14 + pilulaH;
  let y = (h - blocoData) / 2 + dataTam * 0.92;
  const cx = x0 + colData / 2;
  if (!comInfo) {
    // Sem a coluna de informação, o nome do quadro vai acima da data.
    const nomeTam = caberLinha("titulo", limpo("titulo", q.name.toUpperCase()), colData, Math.round(h * 0.1));
    y += nomeTam * 0.6;
    svg.push(texto("titulo", limpo("titulo", q.name.toUpperCase()), cx, y - dataTam * 0.92 - 10, nomeTam, cor, "middle"));
  }
  svg.push(texto("titulo", p.dia, cx, y, dataTam, "#ffffff", "middle"));
  y += diaTam * 1.5;
  svg.push(texto("corpo", diaTxt, cx, y, diaTam, "#ffffffdd", "middle"));
  y += 14;
  const pilulaW = largura("titulo", horaTxt, horaTam) + 28;
  svg.push(`<rect x="${cx - pilulaW / 2}" y="${y}" width="${pilulaW}" height="${pilulaH}" rx="${pilulaH / 2}" fill="${cor}"/>`);
  svg.push(texto("titulo", horaTxt, cx, y + pilulaH / 2 + horaTam * 0.36, horaTam, "#111111", "middle"));

  if (comInfo) {
    // Coluna da informação: quadro, headline e quem participa.
    const ix = x0 + colData + 34;
    const iw = x1 - ix;
    svg.push(`<rect x="${ix - 18}" y="${pad + 10}" width="2" height="${h - 2 * pad - 20}" fill="#ffffff22"/>`);
    const nome = limpo("titulo", q.name.toUpperCase());
    const nomeTam = caberLinha("titulo", nome, iw, Math.round(h * 0.13));
    const head = caberBloco("titulo", limpo("titulo", k.headline.toUpperCase()), iw, Math.round(h * 0.13), Math.round(h * 0.075), 2);
    const com = k.convidados.length ? limpo("corpo", `COM ${k.convidados.join(" E ")}`.toUpperCase()) : "";
    const comBloco = com ? caberBloco("corpo", com, iw, Math.round(h * 0.07), Math.round(h * 0.05), 2) : null;
    const alt =
      nomeTam * 0.95 + 14 + head.linhas.length * head.tam * 1.08 + (comBloco ? 12 + comBloco.linhas.length * comBloco.tam * 1.3 : 0);
    let yi = (h - alt) / 2 + nomeTam * 0.85;
    svg.push(texto("titulo", nome, ix, yi, nomeTam, cor));
    yi += 14;
    for (const l of head.linhas) {
      yi += head.tam * 1.08;
      svg.push(texto("titulo", l, ix, yi - head.tam * 0.12, head.tam, "#ffffff"));
    }
    if (comBloco) {
      yi += 12;
      for (const l of comBloco.linhas) {
        yi += comBloco.tam * 1.3;
        svg.push(texto("corpo", l, ix, yi - comBloco.tam * 0.3, comBloco.tam, "#ffffffbb"));
      }
    }
  }

  const raio = 22;
  svg.push(`<rect x="1.5" y="1.5" width="${w - 3}" height="${h - 3}" rx="${raio}" fill="none" stroke="${cor}" stroke-width="3"/>`);
  const camadaTexto = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${svg.join("")}</svg>`);
  const mascara = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${raio}" fill="#fff"/></svg>`);

  const fundo = await fundoCard(k.arte ?? k.foto, w, h, q);
  const mini = await miniatura(k, tw, th);
  const montado = await sharp(fundo)
    .composite([
      { input: camadaTexto, left: 0, top: 0 },
      { input: mini, left: xMini, top: pad },
    ])
    .png()
    .toBuffer();
  return sharp(montado).composite([{ input: mascara, blend: "dest-in" }]).png().toBuffer();
}

/** Arte 3:4 (1080 × 1440): logo, título, um card por episódio e o rodapé do YouTube. */
export async function montarArteSemana(cards: CardSemana[], logoPfc: Buffer | null, primeiroHoje: boolean): Promise<Buffer> {
  if (cards.length === 0) throw new Error("Nenhum episódio confirmado nesta semana.");
  // Até 5 episódios, uma coluna; acima disso os cards ficam baixos demais e vão em duas.
  const colunas = cards.length <= 5 ? 1 : 2;
  const linhas = Math.ceil(cards.length / colunas);
  const cw = Math.floor((W - 2 * M - (colunas - 1) * GAP) / colunas);
  const espaco = FIM_CARDS - TOPO_CARDS;
  const ch = Math.min(300, Math.floor((espaco - (linhas - 1) * GAP) / linhas));
  const topo = TOPO_CARDS + Math.round((espaco - (linhas * ch + (linhas - 1) * GAP)) / 2);

  const fundo = `<defs>
<radialGradient id="a" cx="0" cy="0.55" r="0.6"><stop offset="0" stop-color="#1e5bd6" stop-opacity="0.45"/><stop offset="1" stop-color="#1e5bd6" stop-opacity="0"/></radialGradient>
<radialGradient id="b" cx="1" cy="0.6" r="0.55"><stop offset="0" stop-color="#e8771a" stop-opacity="0.35"/><stop offset="1" stop-color="#e8771a" stop-opacity="0"/></radialGradient>
<linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#b9c2cf"/></linearGradient>
<linearGradient id="o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe28a"/><stop offset="1" stop-color="#d79a1e"/></linearGradient>
</defs>
<rect width="${W}" height="${H}" fill="#060a14"/><rect width="${W}" height="${H}" fill="url(#a)"/><rect width="${W}" height="${H}" fill="url(#b)"/>`;

  const t1 = "AGENDA ";
  const t2 = "DA SEMANA";
  const tTam = caberLinha("titulo", t1 + t2, W - 2 * M, 104);
  const tW = largura("titulo", t1 + t2, tTam);
  const tx = (W - tW) / 2;
  const titulo = [
    texto("titulo", t1, tx, 216, tTam, "url(#t)"),
    texto("titulo", t2, tx + largura("titulo", t1, tTam), 216, tTam, "url(#o)"),
  ].join("");

  const rod = "AO VIVO NO YOUTUBE";
  const rTam = 40;
  const icone = 58;
  const rW = icone + 16 + largura("titulo", rod, rTam);
  const rx = (W - rW) / 2;
  const ry = H - 52;
  const rodape = [
    `<rect x="${rx}" y="${ry - 34}" width="${icone}" height="40" rx="10" fill="#ff0000"/>`,
    `<path d="M${rx + icone * 0.4} ${ry - 25} L${rx + icone * 0.4} ${ry - 3} L${rx + icone * 0.68} ${ry - 14} Z" fill="#fff"/>`,
    texto("titulo", rod, rx + icone + 16, ry, rTam, "#ffffff"),
  ].join("");

  const base = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${fundo}${titulo}${rodape}</svg>`);
  const camadas: OverlayOptions[] = [];

  if (logoPfc) {
    const l = await prepareLogo(logoPfc).catch(() => null);
    if (l) {
      const pequeno = await sharp(l).resize(240, 84, { fit: "inside" }).png().toBuffer();
      const { width = 0 } = await sharp(pequeno).metadata();
      camadas.push({ input: pequeno, left: Math.round((W - width) / 2), top: 30 });
    }
  } else {
    const marca = limpo("titulo", "PFC — PAPO FORA DA CAIXA");
    camadas.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="120">${texto("titulo", marca, W / 2, 90, 44, OURO, "middle")}</svg>`), left: 0, top: 0 });
  }

  for (let i = 0; i < cards.length; i++) {
    const col = i % colunas;
    const lin = Math.floor(i / colunas);
    const buf = await card(cards[i], cw, ch, i, primeiroHoje && i === 0);
    // Card que sobra sozinho na última linha fica no meio.
    const sozinho = colunas === 2 && i === cards.length - 1 && cards.length % 2 === 1;
    camadas.push({ input: buf, left: sozinho ? Math.round((W - cw) / 2) : M + col * (cw + GAP), top: topo + lin * (ch + GAP) });
  }

  return sharp(base).composite(camadas).jpeg({ quality: 92 }).toBuffer();
}
