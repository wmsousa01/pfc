import "server-only";
import { createHash } from "crypto";
import sharp from "sharp";
import { detectarCabecas, isGeminiConfigured } from "@/lib/producao/gemini";

/** Recorte das fotos dos posts em volta dos rostos. */

type Cabeca = { x0: number; y0: number; x1: number; y1: number };

/** Faixa da arte livre para os rostos: abaixo dos logos, acima do texto. */
type Area = { topo: number; base: number };

const ESPERA = 20_000;
/** A mesma foto é gerada várias vezes enquanto a equipe acerta o texto. */
const vistas = new Map<string, Promise<Cabeca[] | null>>();

/** Cabeças em fração da foto (0 a 1); null se a detecção falhou. */
async function procurar(foto: Buffer): Promise<Cabeca[] | null> {
  if (!isGeminiConfigured()) return null;
  let relogio: NodeJS.Timeout | undefined;
  try {
    const pequena = await sharp(foto).resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    const limite = new Promise<never>((_, falha) => {
      relogio = setTimeout(() => falha(new Error("a detecção de rostos demorou demais")), ESPERA);
    });
    const caixas = await Promise.race([detectarCabecas(pequena), limite]);
    return caixas.map(([y0, x0, y1, x1]) => ({ x0: x0 / 1000, y0: y0 / 1000, x1: x1 / 1000, y1: y1 / 1000 }));
  } catch (e) {
    console.error("[posts/enquadrar]", e);
    return null;
  } finally {
    clearTimeout(relogio);
  }
}

function cabecas(foto: Buffer): Promise<Cabeca[] | null> {
  const id = createHash("sha1").update(foto).digest("hex");
  let achado = vistas.get(id);
  if (!achado) {
    if (vistas.size > 60) vistas.clear();
    achado = procurar(foto).then((c) => {
      // Falha não fica guardada: a próxima geração tenta de novo.
      if (!c) vistas.delete(id);
      return c;
    });
    vistas.set(id, achado);
  }
  return achado;
}

const prender = (v: number, max: number) => Math.round(Math.min(Math.max(0, max), Math.max(0, v)));

/** Onde cortar a foto (já na escala da arte, W×H) em w×h. Cabeças em pixels dessa escala. */
function janela(W: number, H: number, w: number, h: number, lista: Cabeca[], area: Area): { left: number; top: number } {
  // Maiores primeiro: quando nem todos cabem, ficam os que estão mais perto da câmera.
  const ordem = [...lista].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
  let u = ordem[0];
  for (const c of ordem.slice(1)) {
    const j = { x0: Math.min(u.x0, c.x0), y0: Math.min(u.y0, c.y0), x1: Math.max(u.x1, c.x1), y1: Math.max(u.y1, c.y1) };
    if (j.x1 - j.x0 <= w && j.y1 - j.y0 <= h) u = j;
  }
  // Rosto inteiro acima do texto; se não couber, o topo da cabeça manda.
  let top = u.y0 - area.topo;
  if (u.y1 - top > area.base) top = Math.min(u.y1 - area.base, u.y0 - 24);
  return { left: prender((u.x0 + u.x1) / 2 - w / 2, W - w), top: prender(top, H - h) };
}

/**
 * Foto cobrindo w×h sem cortar rosto. Sem detecção, o corte vertical sai mais
 * de baixo do que de cima, para não perder a cabeça.
 */
export async function enquadrar(foto: Buffer, w: number, h: number, area: Area): Promise<Buffer> {
  const reta = await sharp(foto).rotate().toBuffer({ resolveWithObject: true });
  const escala = Math.max(w / reta.info.width, h / reta.info.height);
  const W = Math.max(w, Math.round(reta.info.width * escala));
  const H = Math.max(h, Math.round(reta.info.height * escala));
  const achadas = await cabecas(reta.data);
  if (!achadas?.length) {
    if (W > w) return sharp(reta.data).resize(w, h, { fit: "cover", position: "attention" }).toBuffer();
    return sharp(reta.data)
      .resize(W, H, { fit: "fill" })
      .extract({ left: 0, top: Math.round((H - h) * 0.15), width: w, height: h })
      .toBuffer();
  }
  const px = achadas.map((c) => ({ x0: c.x0 * W, x1: c.x1 * W, y0: c.y0 * H, y1: c.y1 * H }));
  return sharp(reta.data)
    .resize(W, H, { fit: "fill" })
    .extract({ ...janela(W, H, w, h, px, area), width: w, height: h })
    .toBuffer();
}
