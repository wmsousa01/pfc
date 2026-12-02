import "server-only";
import { randomUUID } from "crypto";
import sharp from "sharp";
import { renderWithRefs, type AspectRatio } from "@/lib/producao/gemini";
import { download, getConfig, signedUrls, upload } from "@/lib/producao/store";
import { PASTA_FOTOS, type FotoTratada } from "@/lib/posts/tipos";
import { aplicarLuz } from "./fidelidade";
import { chavePrompt, promptPadrao } from "./prompt";

const PROPORCOES = (["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"] as AspectRatio[]).map((id) => {
  const [a, b] = id.split(":").map(Number);
  return { id, razao: a / b };
});

/** Lado maior da cópia enviada ao modelo: acima disso ele reduz de qualquer jeito. */
const LADO_ENVIO = 2048;

/**
 * Aplica o prompt do quadro numa foto já enviada. O modelo só aceita algumas
 * proporções, então a foto é cortada na mais próxima antes (senão ele inventa
 * borda). Guarda as duas versões: a fiel (luz e cor da IA nos pixels da foto)
 * e a da IA inteira.
 */
export async function tratarComIA(path: string, quadro: string): Promise<{ fiel: FotoTratada; ia: FotoTratada }> {
  const bruto = await download(path);
  if (!bruto) throw new Error("Não encontrei a foto enviada. Envie de novo.");

  const reta = await sharp(bruto).rotate().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = reta.info;
  const distancia = (razao: number) => Math.abs(Math.log(razao / (w / h)));
  const alvo = PROPORCOES.reduce((m, p) => (distancia(p.razao) < distancia(m.razao) ? p : m));
  const width = Math.min(w, Math.round(h * alvo.razao));
  const height = Math.min(h, Math.round(w / alvo.razao));
  const foto = await sharp(reta.data)
    .extract({ left: Math.floor((w - width) / 2), top: Math.floor((h - height) / 2), width, height })
    .jpeg({ quality: 95 })
    .toBuffer();
  const envio = await sharp(foto).resize(LADO_ENVIO, LADO_ENVIO, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();

  const prompt = (await getConfig(chavePrompt(quadro)))?.trim() || promptPadrao(quadro);
  const gerada = await renderWithRefs(prompt, [{ legenda: "fotografia original a tratar", data: envio, mime: "image/jpeg" }], alvo.id, "2K");
  const [fiel, ia] = await Promise.all([aplicarLuz(foto, gerada), sharp(gerada).jpeg({ quality: 93 }).toBuffer()]);

  const paths = [`${PASTA_FOTOS}${randomUUID()}.jpg`, `${PASTA_FOTOS}${randomUUID()}.jpg`];
  await Promise.all([upload(paths[0], fiel, "image/jpeg"), upload(paths[1], ia, "image/jpeg")]);
  const urls = await signedUrls(paths);
  return {
    fiel: { path: paths[0], url: urls.get(paths[0]) ?? "" },
    ia: { path: paths[1], url: urls.get(paths[1]) ?? "" },
  };
}
