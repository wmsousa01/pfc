import sharp, { type Sharp } from "sharp";

/**
 * Leva a luz e a cor da imagem tratada pela IA para os pixels da foto original.
 *
 * O modelo de imagem sempre redesenha um pouco (pele, óculos, mãos), e a regra
 * do tratamento é não mudar a pessoa. Aqui a versão da IA serve só de
 * referência: em cada região calcula-se o ajuste de tom (ganho + deslocamento,
 * por canal) que leva a foto à referência, e ele é aplicado na foto em
 * resolução cheia. Traço, textura e objetos vêm sempre do original.
 * (Filtro guiado rápido: He e Sun, 2015.)
 */

const LADO = 640;
/** Janela em fração do lado maior. Calibrada com foto real: maior deixa a foto chapada e halo no contorno; as faixas de luz voltam. */
const RAIO = 0.012;
const EPS = 0.0006;
/** Fora disso é traço diferente entre as imagens, não luz. */
const GANHO_MIN = 0.35;
const GANHO_MAX = 2.2;

function media(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    let soma = 0;
    let n = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) (soma += src[y * w + x + r]), n++;
      if (x - r - 1 >= 0) (soma -= src[y * w + x - r - 1]), n--;
      if (x >= 0) tmp[y * w + x] = soma / n;
    }
  }
  for (let x = 0; x < w; x++) {
    let soma = 0;
    let n = 0;
    for (let y = -r; y < h; y++) {
      if (y + r < h) (soma += tmp[(y + r) * w + x]), n++;
      if (y - r - 1 >= 0) (soma -= tmp[(y - r - 1) * w + x]), n--;
      if (y >= 0) out[y * w + x] = soma / n;
    }
  }
  return out;
}

const produto = (a: Float32Array, b: Float32Array) => a.map((v, i) => v * b[i]);

function coeficientes(guia: Float32Array, alvo: Float32Array, w: number, h: number) {
  const r = Math.max(4, Math.round(Math.max(w, h) * RAIO));
  const mG = media(guia, w, h, r);
  const mA = media(alvo, w, h, r);
  const mGG = media(produto(guia, guia), w, h, r);
  const mGA = media(produto(guia, alvo), w, h, r);
  const a = new Float32Array(guia.length);
  const b = new Float32Array(guia.length);
  for (let i = 0; i < a.length; i++) {
    const variancia = mGG[i] - mG[i] * mG[i];
    const cov = mGA[i] - mG[i] * mA[i];
    // Em área lisa o ajuste tende ao ganho médio da região (e não a zero), para a textura não sumir.
    const base = Math.min(GANHO_MAX, Math.max(GANHO_MIN, (mA[i] + 0.02) / (mG[i] + 0.02)));
    a[i] = Math.min(GANHO_MAX, Math.max(GANHO_MIN, (cov + EPS * base) / (variancia + EPS)));
    b[i] = mA[i] - a[i] * mG[i];
  }
  return { a: media(a, w, h, r), b: media(b, w, h, r) };
}

/** `original` e `tratada` precisam ter o mesmo enquadramento. Devolve JPEG no tamanho do original. */
export async function aplicarLuz(original: Buffer, tratada: Buffer): Promise<Buffer> {
  const foto = await sharp(original).rotate().removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = foto.info;
  const escala = Math.min(1, LADO / Math.max(W, H));
  const w = Math.max(8, Math.round(W * escala));
  const h = Math.max(8, Math.round(H * escala));
  const pequena = (b: Sharp) => b.removeAlpha().toColourspace("srgb").resize(w, h, { fit: "fill" }).raw().toBuffer();
  const [g, t] = await Promise.all([
    pequena(sharp(foto.data, { raw: { width: W, height: H, channels: 3 } })),
    pequena(sharp(tratada)),
  ]);

  // Coeficientes reduzidos por canal: r,g,b ganho e r,g,b deslocamento.
  const mapas: Float32Array[] = [];
  for (let c = 0; c < 3; c++) {
    const guia = new Float32Array(w * h);
    const alvo = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      guia[i] = g[i * 3 + c] / 255;
      alvo[i] = t[i * 3 + c] / 255;
    }
    const { a, b } = coeficientes(guia, alvo, w, h);
    mapas.push(a, b);
  }

  const saida = Buffer.allocUnsafe(W * H * 3);
  const x0s = new Int32Array(W);
  const fxs = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const px = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / W - 0.5));
    x0s[x] = Math.min(w - 2, Math.floor(px));
    fxs[x] = px - x0s[x];
  }
  for (let y = 0; y < H; y++) {
    const py = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / H - 0.5));
    const y0 = Math.min(h - 2, Math.floor(py));
    const fy = py - y0;
    for (let x = 0; x < W; x++) {
      const i = y0 * w + x0s[x];
      const fx = fxs[x];
      const k00 = (1 - fx) * (1 - fy);
      const k10 = fx * (1 - fy);
      const k01 = (1 - fx) * fy;
      const k11 = fx * fy;
      const p = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) {
        const a = mapas[c * 2];
        const b = mapas[c * 2 + 1];
        const ga = a[i] * k00 + a[i + 1] * k10 + a[i + w] * k01 + a[i + w + 1] * k11;
        const de = b[i] * k00 + b[i + 1] * k10 + b[i + w] * k01 + b[i + w + 1] * k11;
        const v = ga * foto.data[p + c] + de * 255;
        saida[p + c] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
      }
    }
  }
  return sharp(saida, { raw: { width: W, height: H, channels: 3 } })
    .sharpen({ sigma: 0.9, m1: 0.3, m2: 1.2 })
    .jpeg({ quality: 93 })
    .toBuffer();
}
