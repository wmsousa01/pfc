#!/usr/bin/env python
"""
PROD-138 · editor dos cortes magnéticos (spec PROD-130, seções 2.2 e 2.3). Render local, sem custo de Modal.

    python scripts/cortes/editar.py 1            # o 1º do piloto.json
    python scripts/cortes/editar.py 1 3 5 --refazer-plano

Entrada: DATA_DIR/piloto.json (trechos aprovados) e a live inteira em DATA_DIR/piloto/fontes/<youtubeId>.mp4.
Saída:   DATA_DIR/piloto/render/<n>-<id>.mp4 e <n>-<id>.plano.json (o PlanoEdicao da spec 5.2, com a origem das imagens).

Ordem do corte (spec 2.2):
  0 s     rosto + texto do gancho (só na variante "com-gancho")
  0–3 s   cold open: a frase mais forte, cortada no auge, com riser por baixo
  ~3 s    flash branco de 2 quadros + whoosh → volta ao começo do contexto
  meio    contexto sem pausas, zoom de impacto nas ênfases, imagens em tela dividida
  fim     desfecho (o corte termina nele)
"""
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
import urllib.parse
import urllib.request

import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(AQUI, "..", ".."))
DATA = os.environ.get("CORTES_DIR", "C:/Users/willi/Documents/cortes-magneticos")
FONTES_DIR = os.path.join(AQUI, "fonts")
MODELO_ROSTO = os.path.join(DATA, "modelos", "face_landmarker.task")
W, H = 1080, 1920
FPS = 30
MARGEM = 4.0  # s antes/depois do trecho para a transcrição achar as frases


# ---------------------------------------------------------------- utilitários
def env():
    out = {}
    for p in (os.path.join(REPO, ".env.local"), os.path.join(REPO, "..", "pfc-landing", ".env.local")):
        if os.path.exists(p):
            for linha in open(p, encoding="utf-8"):
                m = re.match(r"^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$", linha)
                if m:
                    out[m.group(1)] = m.group(2).strip().strip('"').strip("'")
            break
    return out


ENV = env()


def run(args):
    r = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        raise SystemExit(f"falhou: {' '.join(args[:6])}…\n{r.stderr[-2500:]}")
    return r


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    return [w for w in re.sub(r"[^a-z0-9 ]", " ", s).split() if w]


def ass_t(t):
    t = max(0.0, t)
    h = int(t // 3600)
    m = int((t % 3600) // 60)
    s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def esc_ass(s):
    return s.replace("\\", "").replace("{", "(").replace("}", ")")


# ---------------------------------------------------------------- transcrição
def transcrever(video, ini, fim, cache):
    """Palavras com tempo ABSOLUTO na live (faster-whisper, o áudio entra como numpy)."""
    if os.path.exists(cache):
        return json.load(open(cache, encoding="utf-8"))
    from faster_whisper import WhisperModel

    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", f"{ini:.3f}", "-i", video, "-t", f"{fim - ini:.3f}",
         "-ac", "1", "-ar", "16000", "-f", "f32le", "-"],
        capture_output=True,
    ).stdout
    audio = np.frombuffer(raw, dtype=np.float32)
    modelo = WhisperModel("medium", device="cpu", compute_type="int8")
    segs, _ = modelo.transcribe(audio, language="pt", word_timestamps=True, vad_filter=False, beam_size=5)
    palavras = []
    for s in segs:
        for w in s.words or []:
            palavras.append({"t0": round(ini + w.start, 3), "t1": round(ini + w.end, 3), "w": w.word.strip()})
    json.dump(palavras, open(cache, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return palavras


def achar(palavras, frase, perto=None, janela=40.0):
    """Índices [i, j] das palavras que casam com a frase literal (60% das palavras em ordem)."""
    alvo = norm(frase)
    if len(alvo) < 2:
        return None
    toks = []
    for i, p in enumerate(palavras):
        for w in norm(p["w"]):
            toks.append((w, i))
    melhor = None
    for k in range(len(toks)):
        if perto is not None and abs(palavras[toks[k][1]]["t0"] - perto) > janela:
            continue
        acertos, a, b = 0, 0, k
        while a < len(alvo) and b < len(toks):
            if toks[b][0] == alvo[a]:
                acertos += 1
                b += 1
            a += 1
        sc = acertos / len(alvo)
        if sc >= 0.6 and (melhor is None or sc > melhor[0]):
            fim_tok = min(k + len(alvo) - 1, len(toks) - 1)
            melhor = (sc, toks[k][1], toks[fim_tok][1])
    return None if melhor is None else [melhor[1], melhor[2]]


# ---------------------------------------------------------------- plano (Gemini)
PROMPT_PLANO = """Você edita Shorts para um canal brasileiro de cortes de podcast. O público não conhece o convidado.
A transcrição abaixo tem cada palavra com o segundo em que é dita. Devolva JSON com:
- gancho_texto: até 7 palavras, CAIXA ALTA, que criam SUSPENSE (consequência, contraste, segredo ou número) e que o trecho responde. Evite começar com "COMO" ou "POR QUE". Sem dois-pontos, sem nome de pessoa, sem palavrão. Fiel ao que o trecho mostra. Se o gancho sugerido abaixo cumpre isso, use-o igual.
- cold_open: a frase LITERAL mais forte do trecho, de 2,5 a 6 segundos, que pare ANTES da resposta (cria suspense).
- inicio_contexto: a frase LITERAL (6 a 10 palavras) onde a história começa.
- desfecho: a frase LITERAL (6 a 12 palavras) que fecha a história; o corte termina nela.
- enfases: até 5 palavras ou expressões LITERAIS curtas (1 a 3 palavras) para zoom de impacto: números, viradas, palavras fortes.
- imagens: até 3 momentos {citacao LITERAL de 3 a 8 palavras, tipo: "banco"|"ia", busca_en: termos em inglês para banco de imagens, prompt_ia: descrição visual em inglês}. "ia" só para ideia abstrata (sentimento, conceito); NUNCA pessoa real, marca ou lugar identificável. "banco" para coisa concreta (objeto, lugar genérico, situação). Nenhuma imagem nos 3 primeiros segundos da história.
- titulo: até 60 caracteres, mesma promessa do gancho, sem dois-pontos.
- descricao: 1 frase com a promessa do vídeo.
- correcoes: lista {errado, certo} de palavras que a transcrição automática errou (nomes próprios, marcas, termos técnicos), com "errado" exatamente como aparece na transcrição.
Do início do contexto até o fim do desfecho deve dar entre 30 e 45 segundos de fala (no máximo 50 se o desfecho exigir). Para caber, comece o contexto o mais tarde possível: o cold open já apresenta o assunto.{LIMITE}
Se o trecho não tem desfecho, devolva {"descartar": "motivo"}.

Assunto aprovado: {RESUMO}
Gancho sugerido no garimpo: {GANCHO}
"""


def gemini_json(model, partes, schema=None, temp=0.3):
    body = {"contents": [{"role": "user", "parts": partes}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": temp}}
    if schema:
        body["generationConfig"]["responseSchema"] = schema
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=json.dumps(body).encode("utf-8"),
        headers={"x-goog-api-key": ENV["GOOGLE_AI_API_KEY"], "Content-Type": "application/json"},
    )
    j = json.loads(urllib.request.urlopen(req, timeout=300).read())
    txt = "".join(p.get("text", "") for p in j["candidates"][0]["content"]["parts"])
    return json.loads(txt)


def planejar(trecho, palavras, cache, refazer=False, limite=""):
    if os.path.exists(cache) and not refazer:
        return json.load(open(cache, encoding="utf-8"))
    linhas, atual, t_atual = [], [], None
    for p in palavras:
        if t_atual is None or p["t0"] - t_atual >= 2:
            if atual:
                linhas.append(f"[{t_atual:.1f}] " + " ".join(atual))
            atual, t_atual = [], p["t0"]
        atual.append(p["w"])
    if atual:
        linhas.append(f"[{t_atual:.1f}] " + " ".join(atual))
    prompt = PROMPT_PLANO.replace("{RESUMO}", trecho["resumo"]).replace("{GANCHO}", trecho["ganchoTexto"]).replace("{LIMITE}", limite)
    plano = gemini_json(ENV.get("GEMINI_TEXT_MODEL", "gemini-3.5-flash"), [{"text": prompt}, {"text": "\n".join(linhas)}])
    json.dump(plano, open(cache, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    return plano


# ---------------------------------------------------------------- linha do tempo
PALAVROES = {"porra", "caralho", "merda", "puta", "putaria", "foda", "fodeu", "foder", "fudeu", "buceta", "cacete",
             "arrombado", "viado", "cuzao", "bosta", "fdp"}


def aplicar_correcoes(saida, corr):
    """Troca na legenda as palavras que a transcrição errou (pode juntar 2 a 3 palavras numa só)."""
    if not corr:
        return
    k = 0
    while k < len(saida):
        for n in (3, 2, 1):
            chave = " ".join(w for p in saida[k:k + n] for w in norm(p["w"]))
            if len(saida[k:k + n]) == n and chave in corr:
                saida[k]["texto"] = corr[chave]
                for p in saida[k + 1:k + n]:
                    p["texto"] = ""
                break
        k += 1


def intervalos_de_fala(palavras, i0, i1, folga=0.12, pausa_max=0.35):
    """Pedaços da fonte entre as palavras i0..i1, com as pausas longas cortadas (sobra `folga` de respiro)."""
    out = []
    a = palavras[i0]["t0"] - 0.08
    ult = palavras[i0]["t1"]
    for k in range(i0 + 1, i1 + 1):
        p = palavras[k]
        if p["t0"] - ult > pausa_max:
            out.append([a, ult + folga])
            a = p["t0"] - folga
        ult = max(ult, p["t1"])
    out.append([a, ult + 0.25])
    return out


def montar_linha(palavras, plano):
    """Linha do tempo de saída: lista de pedaços {src0, src1, out0, tipo}. Também devolve as palavras no relógio de saída."""
    ini_ctx = achar(palavras, plano["inicio_contexto"])
    fim_ctx = achar(palavras, plano["desfecho"])
    co = achar(palavras, plano["cold_open"])
    if not ini_ctx or not fim_ctx:
        raise SystemExit("não achei o início do contexto ou o desfecho na transcrição")
    i0, i1 = ini_ctx[0], fim_ctx[1]
    pedacos = []
    t = 0.0
    if co:
        c0, c1 = co
        dur_co = palavras[c1]["t1"] - palavras[c0]["t0"]
        if dur_co > 7:  # cold open longo demais: fica com o começo da frase
            while c1 > c0 and palavras[c1]["t1"] - palavras[c0]["t0"] > 6:
                c1 -= 1
        for a, b in intervalos_de_fala(palavras, c0, c1, folga=0.06, pausa_max=0.3):
            pedacos.append({"src0": a, "src1": b, "out0": t, "tipo": "cold"})
            t += b - a
    t_flash = t
    for a, b in intervalos_de_fala(palavras, i0, i1):
        pedacos.append({"src0": a, "src1": b, "out0": t, "tipo": "ctx"})
        t += b - a
    # palavras no relógio de saída
    saida = []
    for p in pedacos:
        for k, w in enumerate(palavras):
            if w["t0"] >= p["src0"] - 0.01 and w["t1"] <= p["src1"] + 0.05:
                d = p["out0"] - p["src0"]
                saida.append({"t0": w["t0"] + d, "t1": w["t1"] + d, "w": w["w"], "tipo": p["tipo"], "k": k})
    return pedacos, saida, t_flash, t


# ---------------------------------------------------------------- enquadramento
_LAND = None


def rosto_modelo():
    global _LAND
    if _LAND is None:
        import mediapipe as mp
        from mediapipe.tasks import python as mpt
        from mediapipe.tasks.python import vision

        opts = vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=MODELO_ROSTO), num_faces=4)
        _LAND = (mp, vision.FaceLandmarker.create_from_options(opts))
    return _LAND


MODELO_YUNET = os.path.join(DATA, "modelos", "face_detection_yunet_2023mar.onnx")
_YUNET = None


def detector():
    """YuNet (OpenCV) acha rostos de perfil e a meia distância, que o FaceLandmarker (feito para selfie) perde."""
    global _YUNET
    if _YUNET is None:
        _YUNET = cv2.FaceDetectorYN.create(MODELO_YUNET, "", (960, 540), 0.6, 0.3, 50)
    return _YUNET


def abertura_boca(fr, x, y, w, h):
    """Abertura da boca (0..~0,15) pelo FaceLandmarker rodando só no recorte do rosto; None se não achar."""
    mp, land = rosto_modelo()
    fh, fw = fr.shape[:2]
    m = 0.35
    x0, y0 = int(max(x - w * m, 0)), int(max(y - h * m, 0))
    x1, y1 = int(min(x + w * (1 + m), fw)), int(min(y + h * (1 + m), fh))
    crop = fr[y0:y1, x0:x1]
    if crop.size == 0:
        return None
    crop = cv2.resize(crop, (256, int(256 * crop.shape[0] / max(crop.shape[1], 1))))
    res = land.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(crop, cv2.COLOR_BGR2RGB)))
    if not res.face_landmarks:
        return None
    lm = res.face_landmarks[0]
    alt = max(p.y for p in lm) - min(p.y for p in lm)
    return abs(lm[14].y - lm[13].y) / max(alt, 1e-3)


def analisar(video, src0, src1, passo=1 / 6):
    """Amostras {t, rostos:[{cx, cy, w, h, boca}], hist} entre src0 e src1 (px no quadro de origem)."""
    det = detector()
    cap = cv2.VideoCapture(video)
    fw, fh = cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
    sw, sh = 960, int(960 * fh / fw)
    det.setInputSize((sw, sh))
    k = fw / sw
    out = []
    t = src0
    while t <= src1:
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, fr = cap.read()
        if not ok:
            break
        small = cv2.resize(fr, (sw, sh))
        _, faces = det.detect(small)
        rostos = []
        for f in faces if faces is not None else []:
            x, y, w, h = (float(v) * k for v in f[:4])
            if h < fh * 0.04:  # quadro na parede, gente ao fundo
                continue
            boca = abertura_boca(fr, x, y, w, h)
            rostos.append({"cx": x + w / 2, "cy": y + h / 2, "w": w, "h": h, "boca": boca if boca is not None else 0.0})
        hist = cv2.calcHist([cv2.cvtColor(small, cv2.COLOR_BGR2HSV)], [0, 1], None, [16, 16], [0, 180, 0, 256])
        cv2.normalize(hist, hist)
        out.append({"t": t, "rostos": rostos, "hist": hist})
        t += passo
    cap.release()
    return out, fw, fh


def enquadrar(video, src0, src1):
    """Lista de [t0, t1, cx, cy, alt_rosto] (fonte) com o centro do recorte 9:16 em quem está falando.
    Troca de câmera = corte seco; dentro do mesmo plano o recorte só muda a cada 1,5 s e se o falante mudar."""
    amostras, fw, fh = analisar(video, src0, src1)
    if not amostras:
        return [[src0, src1, fw / 2, fh / 2, fh * 0.3]], fw, fh
    # planos (troca de câmera pelo histograma)
    planos, ini = [], 0
    for k in range(1, len(amostras)):
        if cv2.compareHist(amostras[k - 1]["hist"], amostras[k]["hist"], cv2.HISTCMP_CORREL) < 0.7:
            planos.append((ini, k - 1))
            ini = k
    planos.append((ini, len(amostras) - 1))

    janelas = []
    for a, b in planos:
        k = a
        while k <= b:
            fim = min(b, k + 8)  # ~1,5 s
            bloco = amostras[k:fim + 1]
            # agrupa rostos por posição x e mede quanto a boca de cada um se mexe
            grupos = []
            for s in bloco:
                for r in s["rostos"]:
                    g = next((g for g in grupos if abs(g["cx"] - r["cx"]) < r["w"] * 0.8), None)
                    if g is None:
                        g = {"cx": r["cx"], "cy": r["cy"], "h": r["h"], "bocas": []}
                        grupos.append(g)
                    g["bocas"].append(r["boca"])
                    g["cx"] = 0.7 * g["cx"] + 0.3 * r["cx"]
                    g["cy"] = 0.7 * g["cy"] + 0.3 * r["cy"]
            if grupos:
                fala = max(grupos, key=lambda g: (np.std(g["bocas"]) if len(g["bocas"]) > 2 else 0) + 0.002 * len(g["bocas"]))
                cx, cy, alt = fala["cx"], fala["cy"], fala["h"]
            else:
                cx, cy, alt = fw / 2, fh * 0.4, fh * 0.3
            t0 = bloco[0]["t"]
            t1 = amostras[fim + 1]["t"] if fim + 1 < len(amostras) else src1
            janelas.append([t0, t1, cx, cy, alt, a])
            k = fim + 1
    # estabiliza: dentro do mesmo plano, mantém o recorte se o novo centro está perto
    out = []
    for j in janelas:
        if out and out[-1][5] == j[5] and abs(out[-1][2] - j[2]) < fw * 0.06:
            out[-1][1] = j[1]
        else:
            out.append(j)
    out[0][0] = src0
    out[-1][1] = src1
    return [o[:5] for o in out], fw, fh


# ---------------------------------------------------------------- imagens (spec 2.3)
def imagem_pexels(busca, destino):
    key = ENV.get("PEXELS_API_KEY")
    if not key:
        return None
    req = urllib.request.Request(
        "https://api.pexels.com/v1/search?" + urllib.parse.urlencode({"query": busca, "orientation": "landscape", "per_page": 5}),
        headers={"Authorization": key},
    )
    j = json.loads(urllib.request.urlopen(req, timeout=60).read())
    for f in j.get("photos", []):
        urllib.request.urlretrieve(f["src"]["large2x"], destino)
        return f"pexels:{f['id']} {f['url']}"
    return None


def imagem_ia(prompt, destino):
    model = ENV.get("GEMINI_IMAGE_MODEL", "gemini-3-pro-image")
    texto = ("Photorealistic editorial b-roll still for a vertical social video. " + prompt +
             ". No people's faces, no text, no logos, no brands, no recognizable places. Natural light, shallow depth of field.")
    body = {"contents": [{"role": "user", "parts": [{"text": texto}]}],
            "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "16:9"}}}
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
        data=json.dumps(body).encode("utf-8"),
        headers={"x-goog-api-key": ENV["GOOGLE_AI_API_KEY"], "Content-Type": "application/json"},
    )
    j = json.loads(urllib.request.urlopen(req, timeout=300).read())
    import base64

    for p in j["candidates"][0]["content"]["parts"]:
        if "inlineData" in p:
            open(destino, "wb").write(base64.b64decode(p["inlineData"]["data"]))
            return f"ia:{model} {texto}"
    return None


def janelas_imagem(plano, palavras_saida, dur, pasta, tema_sensivel):
    """Imagens do plano → [{out0, out1, arquivo, fonte, origem}], com as regras de 2.3."""
    out = []
    for n, im in enumerate(plano.get("imagens", [])[:3]):
        idx = achar(palavras_saida, im["citacao"])
        if not idx:
            continue
        t0 = palavras_saida[idx[0]]["t0"]
        t1 = min(t0 + 4.0, max(t0 + 2.5, palavras_saida[idx[1]]["t1"]))
        if t0 < 3.0 or t1 > dur - 1.5 or palavras_saida[idx[0]]["tipo"] == "cold":
            continue
        if out and t0 - out[-1]["out1"] < 6.0:
            continue
        arq = os.path.join(pasta, f"img{n + 1}.jpg")
        origem, fonte = None, None
        if os.path.exists(arq) and os.path.exists(arq + ".origem"):
            origem = open(arq + ".origem", encoding="utf-8").read()
            fonte = origem.split(":")[0]
        elif im.get("tipo") == "banco":
            busca = im.get("busca_en", "")
            if tema_sensivel:
                busca += " no people"
            origem = imagem_pexels(busca, arq)
            fonte = "pexels" if origem else None
        elif im.get("tipo") == "ia":
            origem = imagem_ia(im.get("prompt_ia") or im.get("busca_en", ""), arq)
            fonte = "ia" if origem else None
        if not origem:
            continue
        open(arq + ".origem", "w", encoding="utf-8").write(origem)
        out.append({"out0": t0, "out1": t1, "arquivo": arq, "fonte": fonte, "origem": origem, "citacao": im["citacao"]})
    return out


# ---------------------------------------------------------------- render
def render_pedaco(video, src0, src1, cx, cy, alt, fw, fh, zoom, destino, imagem=None, img_t=0.0):
    d = src1 - src0
    # recorte 9:16 que enquadra o rosto: altura cheia, com zoom de impacto opcional
    ch = fh / zoom
    cw = ch * 9 / 16
    x = min(max(cx - cw / 2, 0), fw - cw)
    y = min(max(cy - ch * 0.42, 0), fh - ch) if zoom > 1 else 0
    af = f"afade=t=in:d=0.012,afade=t=out:st={max(d - 0.012, 0):.3f}:d=0.012"
    if imagem is None:
        vf = f"crop={cw:.0f}:{ch:.0f}:{x:.0f}:{y:.0f},scale={W}:{H}:flags=lanczos,setsar=1,fps={FPS}"
        run(["ffmpeg", "-v", "error", "-y", "-ss", f"{src0:.3f}", "-i", video, "-t", f"{d:.3f}",
             "-vf", vf, "-af", af, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
             "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", destino])
        return
    # tela dividida: imagem em cima (zoom lento), quem fala embaixo
    bh = H // 2
    bch = min(fh, alt * 2.6)
    bcw = bch * W / bh
    if bcw > fw:
        bcw, bch = fw, fw * bh / W
    bx = min(max(cx - bcw / 2, 0), fw - bcw)
    by = min(max(cy - bch * 0.45, 0), fh - bch)
    frames = int(math.ceil(d * FPS)) + 2
    fc = (f"[0:v]crop={bcw:.0f}:{bch:.0f}:{bx:.0f}:{by:.0f},scale={W}:{bh}:flags=lanczos,setsar=1,fps={FPS}[b];"
          f"[1:v]scale={W * 2}:{bh * 2}:force_original_aspect_ratio=increase,crop={W * 2}:{bh * 2},zoompan=z='min(1+0.0009*(on+{int(img_t * FPS)}),1.2)':"
          f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={W}x{bh}:fps={FPS},setsar=1[t];"
          f"[t][b]vstack,trim=duration={d:.3f}[v]")
    run(["ffmpeg", "-v", "error", "-y", "-ss", f"{src0:.3f}", "-i", video, "-loop", "1", "-i", imagem,
         "-t", f"{d:.3f}", "-filter_complex", fc, "-map", "[v]", "-map", "0:a", "-af", af,
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", destino])


def sfx(pasta):
    """Whoosh e riser gerados pelo ffmpeg (sem licença de terceiros)."""
    whoosh = os.path.join(pasta, "whoosh.wav")
    riser = os.path.join(pasta, "riser.wav")
    bip = os.path.join(pasta, "bip.wav")
    if not os.path.exists(whoosh):
        run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "anoisesrc=d=0.55:c=pink:a=0.9",
             "-af", "highpass=f=400,lowpass=f=6000,afade=t=in:d=0.3:curve=exp,afade=t=out:st=0.3:d=0.25,volume=0.9",
             "-ar", "48000", "-ac", "2", whoosh])
    if not os.path.exists(riser):
        run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
             "aevalsrc=0.25*sin(2*PI*(120*t+90*t*t))+0.15*sin(2*PI*(240*t+180*t*t)):d=3:s=48000",
             "-af", "afade=t=in:d=2.5:curve=exp,afade=t=out:st=2.9:d=0.1,volume=0.5", "-ac", "2", riser])
    if not os.path.exists(bip):
        run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=1000:d=1:sample_rate=48000",
             "-af", "volume=0.35", "-ac", "2", bip])
    return whoosh, riser, bip


def montar_ass(palavras_saida, plano, variante, t_flash, dur, janelas_img, caminho):
    amarelo = "&H0015BDFE"  # #FEBD15 (amarelo da marca PFC Cortes) em BGR
    cab = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Leg,Poppins Black,128,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,11,4,5,90,90,0,1
Style: Gancho,Anton,150,{amarelo},&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,1,0,3,22,0,5,90,90,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    # legenda palavra a palavra: grupos de até 3 palavras / 1,3 s; a palavra falada fica amarela
    grupos, g = [], []
    for p in [x for x in palavras_saida if x["texto"]]:
        if g and (len(g) >= 3 or p["t1"] - g[0]["t0"] > 1.3 or p["t0"] - g[-1]["t1"] > 0.4):
            grupos.append(g)
            g = []
        g.append(p)
    if g:
        grupos.append(g)
    for gi, g in enumerate(grupos):
        fim_g = grupos[gi + 1][0]["t0"] if gi + 1 < len(grupos) else dur
        fim_g = min(fim_g, g[-1]["t1"] + 0.6)
        y = 1250
        # com imagem na tela, a legenda desce para a metade de baixo
        if any(j["out0"] <= g[0]["t0"] < j["out1"] for j in janelas_img):
            y = 1480
        for k, p in enumerate(g):
            t0 = p["t0"]
            t1 = g[k + 1]["t0"] if k + 1 < len(g) else fim_g
            partes = []
            for m, q in enumerate(g):
                txt = esc_ass(q["texto"].upper())
                partes.append(f"{{\\c{amarelo}}}{txt}{{\\c&H00FFFFFF&}}" if m == k else txt)
            pop = "\\fscx92\\fscy92\\t(0,90,\\fscx100\\fscy100)" if k == 0 else ""
            ev.append(f"Dialogue: 1,{ass_t(t0)},{ass_t(t1)},Leg,,0,0,0,,{{\\pos({W // 2},{y}){pop}}}" + " ".join(partes))
    if variante == "com-gancho":
        txt = esc_ass(plano["gancho_texto"].upper())
        palavras_g = txt.split()
        if len(palavras_g) > 3:  # 2 linhas equilibradas
            meio = math.ceil(len(palavras_g) / 2)
            txt = " ".join(palavras_g[:meio]) + "\\N" + " ".join(palavras_g[meio:])
        fim_g = max(2.6, t_flash)
        ev.append(f"Dialogue: 2,{ass_t(0)},{ass_t(fim_g)},Gancho,,0,0,0,,{{\\pos({W // 2},420)\\fscx70\\fscy70"
                  f"\\t(0,140,\\fscx106\\fscy106)\\t(140,240,\\fscx100\\fscy100)\\fad(0,180)}}{txt}")
    open(caminho, "w", encoding="utf-8").write(cab + "\n".join(ev) + "\n")


def editar(n, trecho, refazer_plano=False):
    yid = trecho["youtubeId"]
    video = os.path.join(DATA, "piloto", "fontes", f"{yid}.mp4")
    if not os.path.exists(video):
        raise SystemExit(f"falta a live {video}")
    pasta = os.path.join(DATA, "piloto", "trabalho", f"{n:02d}-{trecho['id']}")
    os.makedirs(pasta, exist_ok=True)
    os.makedirs(os.path.join(DATA, "piloto", "render"), exist_ok=True)

    palavras = transcrever(video, trecho["inicioS"] - MARGEM, trecho["fimS"] + MARGEM, os.path.join(pasta, "palavras.json"))
    plano = planejar(trecho, palavras, os.path.join(pasta, "plano-ia.json"), refazer_plano)
    if plano.get("descartar"):
        raise SystemExit(f"o Gemini descartou: {plano['descartar']}")

    pedacos, saida, t_flash, dur = montar_linha(palavras, plano)
    for _ in range(2):  # passou de 50 s: pede um plano mais curto (spec D-8)
        if dur <= 50:
            break
        print(f"   {dur:.1f} s: pedindo um plano mais curto")
        aviso = (f" ATENÇÃO: a versão anterior começava em \"{plano['inicio_contexto']}\" e deu {dur - t_flash:.0f} s de contexto;"
                 f" corte pelo menos {dur - 45:.0f} s, começando mais tarde.")
        plano = planejar(trecho, palavras, os.path.join(pasta, "plano-ia.json"), True, aviso)
        pedacos, saida, t_flash, dur = montar_linha(palavras, plano)
    corr = {" ".join(norm(c.get("errado", ""))): c.get("certo", "") for c in plano.get("correcoes", []) if c.get("certo")}
    for p in saida:
        p["texto"] = "***" if any(w in PALAVROES for w in norm(p["w"])) else p["w"]
    aplicar_correcoes(saida, corr)
    print(f"[{n}] {trecho['titulo']} · {dur:.1f} s (cold open {t_flash:.1f} s, {len(pedacos)} pedaços)")

    janelas_img = janelas_imagem(plano, saida, dur, pasta, trecho.get("sensivel", False))
    # ênfases (relógio de saída)
    enf = []
    for e in plano.get("enfases", [])[:5]:
        idx = achar(saida, e)
        if idx and saida[idx[0]]["tipo"] == "ctx":
            enf.append((saida[idx[0]]["t0"] - 0.08, saida[idx[1]]["t1"] + 0.3))

    # corta cada pedaço nas trocas de enquadramento, ênfases e imagens
    clipes = []
    for p in pedacos:
        quadros, fw, fh = enquadrar(video, p["src0"], p["src1"])
        d_off = p["out0"] - p["src0"]
        for q0, q1, cx, cy, alt in quadros:
            o0, o1 = q0 + d_off, q1 + d_off
            cortes = sorted({o0, o1, *[x for e in enf for x in e if o0 < x < o1],
                             *[x for j in janelas_img for x in (j["out0"], j["out1"]) if o0 < x < o1]})
            for a, b in zip(cortes, cortes[1:]):
                if b - a < 1 / FPS:
                    continue
                meio = (a + b) / 2
                img = next((j for j in janelas_img if j["out0"] <= meio < j["out1"]), None)
                zoom = 1.18 if any(e0 <= meio < e1 for e0, e1 in enf) and not img else 1.0
                clipes.append({"src0": a - d_off, "src1": b - d_off, "cx": cx, "cy": cy, "alt": alt, "fw": fw, "fh": fh,
                               "zoom": zoom, "img": img["arquivo"] if img else None, "img_t": (a - img["out0"]) if img else 0})
    lista = os.path.join(pasta, "lista.txt")
    with open(lista, "w", encoding="utf-8") as f:
        for i, c in enumerate(clipes):
            arq = os.path.join(pasta, f"c{i:03d}.mp4")
            render_pedaco(video, c["src0"], c["src1"], c["cx"], c["cy"], c["alt"], c["fw"], c["fh"], c["zoom"], arq, c["img"], c["img_t"])
            f.write(f"file '{arq.replace(os.sep, '/')}'\n")
    base = os.path.join(pasta, "base.mp4")
    run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", base])

    ass = os.path.join(pasta, "leg.ass")
    montar_ass(saida, plano, trecho["variante"], t_flash, dur, janelas_img, ass)
    whoosh, riser, bip = sfx(pasta)

    # áudio: riser sob o cold open, whoosh no flash, bip nos palavrões, loudnorm
    bips = [p for p in saida if p["texto"] == "***"]
    ins = ["-i", base, "-i", whoosh, "-i", riser] + sum((["-i", bip] for _ in bips), [])
    fa = [f"[1:a]adelay={int(max(t_flash - 0.35, 0) * 1000)}|{int(max(t_flash - 0.35, 0) * 1000)}[wh]",
          f"[2:a]atrim=end={max(t_flash, 0.5):.3f},volume=0.35,afade=t=out:st={max(t_flash - 0.3, 0):.3f}:d=0.3[ri]"]
    voz = "[0:a]"
    if bips:
        cond = "+".join(f"between(t,{p['t0']:.3f},{p['t1']:.3f})" for p in bips)
        fa.append(f"[0:a]volume=enable='{cond}':volume=0[vz]")
        voz = "[vz]"
        for k, p in enumerate(bips):
            ms = int(p["t0"] * 1000)
            fa.append(f"[{3 + k}:a]atrim=end={p['t1'] - p['t0']:.3f},adelay={ms}|{ms}[b{k}]")
    mix = voz + "[wh][ri]" + "".join(f"[b{k}]" for k in range(len(bips)))
    fa.append(f"{mix}amix=inputs={3 + len(bips)}:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]")
    assf = ass.replace("\\", "/").replace(":", "\\:")
    fontes = FONTES_DIR.replace("\\", "/").replace(":", "\\:")
    f0 = int(round(t_flash * FPS))
    fv = (f"[0:v]drawbox=x=0:y=0:w=iw:h=ih:color=white@0.85:t=fill:enable='between(n,{f0},{f0 + 1})',"
          f"subtitles='{assf}':fontsdir='{fontes}'[vout]")
    nome = f"{n:02d}-{trecho['id']}"
    destino = os.path.join(DATA, "piloto", "render", f"{nome}.mp4")
    run(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", fv + ";" + ";".join(fa),
         "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", destino])

    plano_final = {
        "trechoId": trecho["id"], "variante": trecho["variante"],
        "ganchoTexto": plano["gancho_texto"] if trecho["variante"] == "com-gancho" else None,
        "coldOpen": plano.get("cold_open"), "inicioContexto": plano["inicio_contexto"], "desfecho": plano["desfecho"],
        "enfases": plano.get("enfases", []), "titulo": plano["titulo"], "descricao": plano.get("descricao", ""),
        "duracaoS": round(dur, 1), "coldOpenS": round(t_flash, 1),
        "imagens": [{k: j[k] for k in ("out0", "out1", "fonte", "origem", "citacao")} for j in janelas_img],
        "palavroes": len(bips),
    }
    json.dump(plano_final, open(os.path.join(DATA, "piloto", "render", f"{nome}.plano.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=2)
    print(f"   → {destino}  ({len(janelas_img)} imagens, {len(bips)} bips)")
    return destino


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    refazer = "--refazer-plano" in sys.argv
    piloto = json.load(open(os.path.join(DATA, "piloto.json"), encoding="utf-8"))
    falhas = []
    # sem argumentos: todos os do piloto, menos os descartados na edição (ficam no fim do arquivo como registro)
    for a in args or [str(i + 1) for i, t in enumerate(piloto) if not str(t.get("status", "")).startswith("descartado")]:
        i = int(a)
        try:
            editar(i, piloto[i - 1], refazer)
        except SystemExit as e:  # um corte com problema não para o lote
            print(f"[{i}] FALHOU: {str(e)[:600]}")
            falhas.append(i)
    if falhas:
        raise SystemExit(f"falharam: {falhas}")
