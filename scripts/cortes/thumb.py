#!/usr/bin/env python
"""
PROD-147 · thumb dos cortes longos (spec PROD-141, seção 2.3), montada por script e sem IA (D-4).

    python scripts/cortes/thumb.py 1                 # depois do editar-longo.py 1
    python scripts/cortes/thumb.py 1 --convidado 3 --apresentador 2   # troca os frames escolhidos

1) Frames do próprio bloco, a cada 1,5 s: YuNet acha os rostos em close; o SFace (OpenCV) separa as pessoas;
   o landmarker mede a abertura da boca (expressão). Convidado = a pessoa que mais aparece em close no bloco.
2) Os 5 melhores frames de cada pessoa vão para longos/render/<nome>.thumb/ (o dono escolhe).
3) Thumb 1280x720: convidado à esquerda, apresentador à direita, frase em 1ª pessoa no centro (2 a 4 palavras
   numa caixa #FEBD15), logo do PFC Cortes no canto superior direito e moldura #FEBD15 de 12 px. JPG < 2 MB.
"""
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from editar import DATA, FONTES_DIR, abertura_boca, detector, norm  # noqa: E402

TW, TH = 1280, 720
AMARELO = (254, 189, 21)
LONGOS = os.path.join(DATA, "longos")
LOGO = "C:/Users/willi/Documents/pfc-cortes-canal/pfc-cortes-foto.png"
MODELO_SFACE = os.path.join(DATA, "modelos", "face_recognition_sface_2021dec.onnx")
FONTE = os.path.join(FONTES_DIR, "Anton-Regular.ttf")


def amostrar(video, src0, src1, passo=1.5):
    det = detector()
    rec = cv2.FaceRecognizerSF.create(MODELO_SFACE, "")
    cap = cv2.VideoCapture(video)
    fw, fh = cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
    sw, sh = 960, int(960 * fh / fw)
    det.setInputSize((sw, sh))
    k = fw / sw
    out = []
    for t in np.arange(src0, src1, passo):
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, fr = cap.read()
        if not ok:
            break
        small = cv2.resize(fr, (sw, sh))
        _, faces = det.detect(small)
        for f in faces if faces is not None else []:
            if f[3] * k < fh * 0.16 or f[14] < 0.8:  # só close, com detecção confiável
                continue
            feat = rec.feature(rec.alignCrop(small, f)).flatten()
            x, y, w, h = (float(v) * k for v in f[:4])
            boca = abertura_boca(fr, x, y, w, h) or 0.0
            crop = fr[int(max(y, 0)):int(y + h), int(max(x, 0)):int(x + w)]
            nitidez = cv2.Laplacian(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var() if crop.size else 0
            out.append({"t": float(t), "box": (x, y, w, h), "feat": feat / np.linalg.norm(feat), "boca": boca,
                        "nitidez": nitidez, "frontal": float(abs(f[4] + f[6] - 2 * f[8]) / max(f[2], 1))})
    cap.release()
    return out, fw, fh


def agrupar(amostras, limiar=0.38):
    grupos = []
    for a in amostras:
        g = max(grupos, key=lambda g: float(g["centro"] @ a["feat"]), default=None)
        if g is not None and float(g["centro"] @ a["feat"]) >= limiar:
            g["itens"].append(a)
            c = np.mean([x["feat"] for x in g["itens"]], axis=0)
            g["centro"] = c / np.linalg.norm(c)
        else:
            grupos.append({"centro": a["feat"], "itens": [a]})
    return sorted(grupos, key=lambda g: -len(g["itens"]))


def melhores(itens, n=5):
    """Expressão forte (boca aberta), nítido e de frente; frames com pelo menos 4 s de distância."""
    nit = np.array([i["nitidez"] for i in itens]) + 1
    for i, v in zip(itens, nit):
        i["nota"] = i["boca"] * 8 + 0.4 * np.log(v) / np.log(nit.max() + 1) - 0.6 * i["frontal"]
    out = []
    for i in sorted(itens, key=lambda i: -i["nota"]):
        if all(abs(i["t"] - o["t"]) > 4 for o in out):
            out.append(i)
        if len(out) == n:
            break
    return out


def recorte(video, item, fw, fh, alvo_w, alvo_h):
    cap = cv2.VideoCapture(video)
    cap.set(cv2.CAP_PROP_POS_MSEC, item["t"] * 1000)
    _, fr = cap.read()
    cap.release()
    x, y, w, h = item["box"]
    ch = min(fh, h * 2.6)  # cabeça e ombros
    cw = ch * alvo_w / alvo_h
    if cw > fw:
        cw, ch = fw, fw * alvo_h / alvo_w
    cx, cy = x + w / 2, y + h / 2
    x0 = int(min(max(cx - cw / 2, 0), fw - cw))
    y0 = int(min(max(cy - ch * 0.40, 0), fh - ch))
    img = Image.fromarray(cv2.cvtColor(fr[y0:y0 + int(ch), x0:x0 + int(cw)], cv2.COLOR_BGR2RGB))
    img = img.resize((alvo_w, alvo_h), Image.LANCZOS)
    img = ImageEnhance.Contrast(img).enhance(1.12)
    return ImageEnhance.Color(img).enhance(1.15)


def linhas_texto(palavras, fonte, largura):
    linhas, atual = [], []
    for p in palavras:
        teste = " ".join(atual + [p])
        if atual and fonte.getlength(teste) > largura:
            linhas.append(atual)
            atual = [p]
        else:
            atual.append(p)
    if atual:
        linhas.append(atual)
    return linhas


def compor(convidado, apresentador, frase, destaque, destino):
    tela = Image.new("RGB", (TW, TH), (8, 8, 8))
    lw = 560
    for img, x, lado in ((convidado, 0, "esq"), (apresentador, TW - lw, "dir")):
        if img is None:
            continue
        mask = Image.new("L", (lw, TH), 255)
        d = ImageDraw.Draw(mask)
        for i in range(140):  # degradê na borda de dentro
            a = int(255 * i / 140)
            xx = lw - 140 + i if lado == "esq" else 139 - i
            d.line([(xx, 0), (xx, TH)], fill=255 - a)
        tela.paste(img, (x, 0), mask)
    # sombra embaixo para o texto
    sombra = Image.new("L", (TW, TH), 0)
    ds = ImageDraw.Draw(sombra)
    for i in range(TH // 2):
        ds.line([(0, TH // 2 + i), (TW, TH // 2 + i)], fill=int(200 * i / (TH // 2)))
    tela.paste(Image.new("RGB", (TW, TH), (0, 0, 0)), (0, 0), sombra)

    palavras = frase.upper().split()[:8]
    if isinstance(destaque, str):
        destaque = [destaque]
    alvo = {w for d_ in destaque for w in norm(d_)}
    for tam in range(150, 60, -4):
        f = ImageFont.truetype(FONTE, tam)
        ls = linhas_texto(palavras, f, TW - 220)
        alt_linha = int(tam * 1.12)
        if len(ls) <= 3 and alt_linha * len(ls) <= TH * 0.5:
            break
    d = ImageDraw.Draw(tela)
    y = TH - 70 - alt_linha * len(ls)
    for linha in ls:
        larg = f.getlength(" ".join(linha))
        x = (TW - larg) / 2
        for p in linha:
            lp = f.getlength(p)
            if norm(p) and norm(p)[0] in alvo:
                d.rectangle([x - 10, y + tam * 0.08, x + lp + 10, y + tam * 1.12], fill=AMARELO)
                d.text((x, y), p, font=f, fill=(10, 10, 10))
            else:
                d.text((x, y), p, font=f, fill=(255, 255, 255), stroke_width=max(6, tam // 16), stroke_fill=(0, 0, 0))
            x += lp + f.getlength(" ")
        y += alt_linha
    logo = Image.open(LOGO).convert("RGBA").resize((92, 92), Image.LANCZOS)
    tela.paste(logo, (TW - 92 - 30, 30), logo)
    ImageDraw.Draw(tela).rectangle([0, 0, TW - 1, TH - 1], outline=AMARELO, width=12)
    tela.save(destino, "JPEG", quality=90, optimize=True)
    return os.path.getsize(destino)


def thumb(n, bloco, esc_conv=1, esc_apr=1):
    nome = f"{n:02d}-{bloco['id']}"
    plano = json.load(open(os.path.join(LONGOS, "render", f"{nome}.plano.json"), encoding="utf-8"))
    video = os.path.join(DATA, "piloto", "fontes", f"{bloco['youtubeId']}.mp4")
    pasta = os.path.join(LONGOS, "render", f"{nome}.thumb")
    os.makedirs(pasta, exist_ok=True)
    cache = os.path.join(pasta, "amostras.npz")
    if os.path.exists(cache):
        z = np.load(cache, allow_pickle=True)
        amostras, fw, fh = list(z["amostras"]), float(z["fw"]), float(z["fh"])
    else:
        amostras, fw, fh = amostrar(video, bloco["inicioS"], bloco["fimS"])
        np.savez(cache, amostras=np.array(amostras, dtype=object), fw=fw, fh=fh)
    grupos = agrupar(amostras)
    print(f"[{n}] {len(amostras)} rostos em close; pessoas: {[len(g['itens']) for g in grupos[:4]]}")
    if not grupos:
        raise SystemExit("nenhum rosto em close no bloco")
    pessoas = {"convidado": melhores(grupos[0]["itens"]), "apresentador": melhores(grupos[1]["itens"]) if len(grupos) > 1 else []}
    lw = 560
    escolhidos = {}
    for papel, itens in pessoas.items():
        for k, it in enumerate(itens, 1):
            img = recorte(video, it, fw, fh, lw, TH)
            img.save(os.path.join(pasta, f"{papel}-{k}.jpg"), quality=88)
            if k == (esc_conv if papel == "convidado" else esc_apr):
                escolhidos[papel] = (img, it["t"])
    destino = os.path.join(LONGOS, "render", f"{nome}.thumb.jpg")
    tam = compor(escolhidos.get("convidado", (None,))[0], escolhidos.get("apresentador", (None,))[0],
                 plano["thumb"]["frase"], plano["thumb"]["destaque"], destino)
    print(f"   → {destino} ({tam / 1024:.0f} KB); candidatos em {pasta}")
    plano["thumb"].update({"arquivo": destino, "frameConvidadoS": escolhidos.get("convidado", (0, None))[1],
                           "frameApresentadorS": escolhidos.get("apresentador", (0, None))[1]})
    json.dump(plano, open(os.path.join(LONGOS, "render", f"{nome}.plano.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    return destino


# ---------------------------------------------------------------- formato Tica (referência TICARACATICAST Cortes)
MODELO_SEG = os.path.join(DATA, "modelos", "selfie_multiclass_256x256.tflite")
DELOGO = "delogo=x=30:y=54:w=178:h=306,delogo=x=1758:y=32:w=134:h=134"


def quadro(video, t, filtro=DELOGO):
    import subprocess
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", video, "-frames:v", "1", "-vf", filtro,
                          "-f", "image2pipe", "-vcodec", "png", "-"], capture_output=True).stdout
    return cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)


def recorte_pessoa(fr, box, alvo_h):
    """Pessoa recortada do fundo (MediaPipe multiclass), cabeça e ombros, com borda suave. RGBA."""
    import mediapipe as mp
    from mediapipe.tasks import python as mpt
    from mediapipe.tasks.python import vision
    fh, fw = fr.shape[:2]
    x, y, w, h = box
    ch = min(fh, h * 3.4)
    cw = min(fw, ch * 0.95)
    x0 = int(min(max(x + w / 2 - cw / 2, 0), fw - cw))
    y0 = int(min(max(y + h / 2 - ch * 0.36, 0), fh - ch))
    crop = cv2.cvtColor(fr[y0:y0 + int(ch), x0:x0 + int(cw)], cv2.COLOR_BGR2RGB)
    seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
        base_options=mpt.BaseOptions(model_asset_path=MODELO_SEG), output_confidence_masks=True))
    res = seg.segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(crop)))
    fundo = res.confidence_masks[0].numpy_view()
    alfa = np.clip((1 - fundo) * 1.4 - 0.2, 0, 1)
    alfa = cv2.GaussianBlur(alfa, (0, 0), 1.6)
    img = Image.fromarray(crop).convert("RGBA")
    img.putalpha(Image.fromarray((alfa * 255).astype(np.uint8)))
    img = ImageEnhance.Contrast(img).enhance(1.1)
    return img.resize((int(img.width * alvo_h / img.height), alvo_h), Image.LANCZOS)


def compor_tica(contexto, pessoa, texto, destaques, destino):
    """Imagem de contexto numa moldura neon (alto, à esquerda), uma pessoa recortada à direita e frase longa
    em caixa alta branca com as palavras-chave em #FEBD15 (sem caixa), embaixo."""
    tela = Image.new("RGB", (TW, TH), (6, 6, 6))
    bx0, by0, bx1, by1 = 34, 26, 880, 452
    ctx = contexto.resize((bx1 - bx0, by1 - by0), Image.LANCZOS)
    mask = Image.new("L", ctx.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, ctx.width - 1, ctx.height - 1], radius=26, fill=255)
    # brilho neon atrás da borda
    brilho = Image.new("RGB", (TW, TH), (0, 0, 0))
    gb = Image.new("L", (TW, TH), 0)
    ImageDraw.Draw(gb).rounded_rectangle([bx0 - 4, by0 - 4, bx1 + 4, by1 + 4], radius=30, outline=255, width=14)
    gb = gb.filter(ImageFilter.GaussianBlur(14))
    tela.paste(Image.new("RGB", (TW, TH), AMARELO), (0, 0), gb.point(lambda v: int(v * 0.75)))
    tela.paste(ctx, (bx0, by0), mask)
    ImageDraw.Draw(tela).rounded_rectangle([bx0, by0, bx1, by1], radius=26, outline=AMARELO, width=5)
    # pessoa recortada à direita, por cima da borda da moldura
    px = min(TW - pessoa.width + int(pessoa.width * 0.06), 880 - int(pessoa.width * 0.18))
    tela.paste(pessoa, (px, 470 - pessoa.height), pessoa)
    # sombra para o texto
    sombra = Image.new("L", (TW, TH), 0)
    ds = ImageDraw.Draw(sombra)
    for i in range(120):
        ds.line([(0, 400 + i), (TW, 400 + i)], fill=int(255 * i / 120))
    ds.rectangle([0, 520, TW, TH], fill=255)
    tela.paste(Image.new("RGB", (TW, TH), (6, 6, 6)), (0, 0), sombra)

    palavras = texto.upper().split()
    marcadas = set()
    ns = [norm(p) for p in palavras]
    for d_ in destaques:
        alvo = norm(d_)
        for i in range(len(ns)):
            if [x for n_ in ns[i:i + len(alvo)] for x in n_] == alvo:
                marcadas.update(range(i, i + len(alvo)))
    fonte = os.path.join(FONTES_DIR, "Poppins-Black.ttf")
    for tam in range(78, 30, -2):
        f = ImageFont.truetype(fonte, tam)
        linhas, atual = [], []
        for i, p in enumerate(palavras):
            if atual and f.getlength(" ".join(palavras[j] for j in atual + [i])) > TW - 50:
                linhas.append(atual)
                atual = [i]
            else:
                atual.append(i)
        linhas.append(atual)
        alt = int(tam * 1.08)
        if len(linhas) <= 3 and alt * len(linhas) <= TH - 480:
            break
    d = ImageDraw.Draw(tela)
    y = TH - 26 - alt * len(linhas)
    for linha in linhas:
        larg = f.getlength(" ".join(palavras[i] for i in linha))
        x = (TW - larg) / 2
        for i in linha:
            cor = AMARELO if i in marcadas else (255, 255, 255)
            d.text((x, y), palavras[i], font=f, fill=cor, stroke_width=3, stroke_fill=(0, 0, 0))
            x += f.getlength(palavras[i] + " ")
        y += alt
    logo = Image.open(LOGO).convert("RGBA").resize((74, 74), Image.LANCZOS)
    tela.paste(logo, (TW - 74 - 22, 22), logo)
    tela.save(destino, "JPEG", quality=90, optimize=True)
    return os.path.getsize(destino)


def quadro_limpo(nome, video, t):
    """Quadro da live em t, tirado da fonte limpa do editor (placa trocada pelo fundo da mesma câmera) quando ela
    cobre t; senão, da live como está (o editor só não deixa a fonte limpa quando a live não tem placa)."""
    import glob
    import re
    for arq in glob.glob(os.path.join(LONGOS, "trabalho", nome, "fonte-*.mp4")):
        m = re.search(r"fonte-(\d+)-(\d+)\.mp4$", arq)
        if m and int(m[1]) + 0.5 <= t <= int(m[2]) - 0.5:
            return quadro(arq, t - int(m[1]), DELOGO.split(",")[1])
    return quadro(video, t, DELOGO.split(",")[1])


def thumb_tica(n, bloco, cfg):
    nome = f"{n:02d}-{bloco['id']}"
    video = os.path.join(DATA, "piloto", "fontes", f"{bloco['youtubeId']}.mp4")
    # o que não veio do ajustes.json sai do plano do editor (frase_tica, destaques e momento do relato)
    pl = json.load(open(os.path.join(LONGOS, "render", f"{nome}.plano.json"), encoding="utf-8")).get("thumb", {})
    cfg = {"texto": pl.get("fraseTica"), "destaques": pl.get("destaquesTica", []), "contextoS": pl.get("contextoS"),
           **cfg}
    pasta = os.path.join(LONGOS, "render", f"{nome}.thumb")
    z = np.load(os.path.join(pasta, "amostras.npz"), allow_pickle=True)
    grupos = agrupar(list(z["amostras"]))
    papel = cfg.get("pessoa", "apresentador")
    itens = melhores(grupos[0 if papel == "convidado" else 1]["itens"])
    it = itens[cfg.get("candidato", 1) - 1]
    pessoa = recorte_pessoa(quadro_limpo(nome, video, it["t"]), it["box"], 500)
    # contexto: o quadro do momento, enquadrado no rosto de quem fala (proporção da moldura)
    if cfg.get("contextoS") is None:  # sem momento: o melhor quadro de quem não está recortado
        outro = melhores(grupos[1 if papel == "convidado" else 0]["itens"])
        cfg["contextoS"] = outro[0]["t"]
    fr = quadro_limpo(nome, video, cfg["contextoS"])
    fh, fw = fr.shape[:2]
    det = detector()
    det.setInputSize((fw, fh))
    _, faces = det.detect(fr)
    cx, cy = (fw / 2, fh / 2) if faces is None else max(((f[0] + f[2] / 2, f[1] + f[3] / 2, f[2] * f[3]) for f in faces), key=lambda v: v[2])[:2]
    ch = fh * 0.62
    cw = ch * (880 - 34) / (452 - 26)
    x0 = int(min(max(cx - cw * 0.55, 0), fw - cw))
    y0 = int(min(max(cy - ch * 0.42, 0), fh - ch))
    ctx = Image.fromarray(cv2.cvtColor(fr[y0:y0 + int(ch), x0:x0 + int(cw)], cv2.COLOR_BGR2RGB))
    ctx = ImageEnhance.Color(ImageEnhance.Contrast(ctx).enhance(1.12)).enhance(1.12)
    destino = os.path.join(LONGOS, "render", f"{nome}.thumb-tica.jpg")
    tam = compor_tica(ctx, pessoa, cfg["texto"], cfg.get("destaques", []), destino)
    print(f"   → {destino} ({tam / 1024:.0f} KB)")
    return destino


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    argv = sys.argv[1:]
    opc = lambda k, d: int(argv[argv.index(k) + 1]) if k in argv else d  # noqa: E731
    nums = [a for i, a in enumerate(argv) if not a.startswith("--") and (i == 0 or not argv[i - 1].startswith("--"))]
    fonte = os.path.join(LONGOS, "aprovados.json")
    if not os.path.exists(fonte):
        fonte = os.path.join(LONGOS, "lista-longos.json")
    blocos = json.load(open(fonte, encoding="utf-8"))
    for a in nums or ["1"]:
        i = int(a)
        b = blocos[i - 1]
        aj_arq = os.path.join(LONGOS, "ajustes.json")
        aj = (json.load(open(aj_arq, encoding="utf-8")).get(b["id"], {}) if os.path.exists(aj_arq) else {}).get("thumb", {})
        if "--tica" in argv:
            thumb_tica(i, b, aj.get("tica", {}))
            continue
        thumb(i, {**b, **{k: v for k, v in aj.items() if k in ("inicioS", "fimS")}},
              opc("--convidado", aj.get("convidado", 1)), opc("--apresentador", aj.get("apresentador", 1)))
