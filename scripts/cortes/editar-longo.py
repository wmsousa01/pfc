#!/usr/bin/env python
"""
PROD-146 · editor dos cortes longos 16:9 (spec PROD-141, seções 2.2 e 2.4). Render local, sem custo de Modal.

    python scripts/cortes/editar-longo.py 1                # o 1º de longos/lista-longos.json
    python scripts/cortes/editar-longo.py 1 --refazer-plano

Entrada: DATA_DIR/longos/lista-longos.json (ou aprovados.json, quando houver) e a live em DATA_DIR/piloto/fontes/<id>.mp4.
Saída:   DATA_DIR/longos/render/<n>-<id>.mp4, .plano.json (PlanoLongo da spec 5.2) e .descricao.txt.

Ordem do corte (spec 2.2):
  0–15 s   teaser: 1 a 3 frases do ápice, cortadas antes da resposta, com riser por baixo
  ~15 s    flash branco de 2 quadros + whoosh → começo do bloco
  depois   o bloco em ordem, sem silêncios acima de 0,7 s e sem leitura de chat/patrocínio;
           zoom de impacto nas falas fortes (uma mudança visual a cada 20–40 s); imagem literal quando houver banco
  fim      corte seco no fechamento; os últimos 20 s ficam limpos para a tela final
Sem legenda queimada (D-5). Palavrão com bipe. Faixa inferior nos primeiros 10 s e marca d'água do PFC Cortes.
"""
import json
import os
import subprocess
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from editar import (DATA, ENV, FONTES_DIR, PALAVROES, achar, ass_t, detector, esc_ass, gemini_json, imagem_pexels,  # noqa: E402
                    intervalos_de_fala, norm, run, sfx, transcrever)

W, H = 1920, 1080
FPS = 30
MARGEM = 6.0
LONGOS = os.path.join(DATA, "longos")
LOGO = "C:/Users/willi/Documents/pfc-cortes-canal/pfc-cortes-foto.png"
AMARELO_ASS = "&H0015BDFE"  # #FEBD15 em BGR
# elementos da transmissão que não vão para o corte (coordenadas no quadro 1920x1080 da live):
# placa "Sua marca no episódio certo" com QR (canto superior esquerdo) e logo do quadro (canto superior direito)
# A placa fica sobre a luminária numa das câmeras: em vez de interpolar (delogo), o canto é trocado pelo mesmo
# canto de um quadro sem placa da mesma câmera ("fundo limpo", ver fonte_limpa). O logo fica sobre fundo escuro.
# O tamanho da placa muda de live para live (a mesma arte em outra escala): ela é medida pelo QR (ver medir_placa).
PLACA = (8, 20, 206, 342)  # x, y, w, h quando o QR não é achado (8 px além da moldura, para a borda suave cair fora)
# moldura da placa em relação ao QR, em larguras do QR: esquerda, direita, cima, baixo (medido em 2 lives)
PLACA_QR = (0.477, 0.48, 1.733, 0.743)
FOLGA = 16  # a borda suave da colagem (6 px + desfoque de 4) tem de cair toda fora da moldura, senão a moldura vaza
LOGO_X, LOGO_Y, LOGO_W, LOGO_H = 1758, 32, 134, 134  # logo do quadro (canto superior direito)
DELOGO = f"delogo=x={LOGO_X}:y={LOGO_Y}:w={LOGO_W}:h={LOGO_H}"
AJUSTES = os.path.join(DATA, "longos", "ajustes.json")


def com_ajustes(bloco):
    """Ajustes do dono por bloco (longos/ajustes.json): inicioS/fimS, primeiraFrase/ultimaFrase, titulo, thumb."""
    aj = json.load(open(AJUSTES, encoding="utf-8")).get(bloco["id"], {}) if os.path.exists(AJUSTES) else {}
    return {**bloco, **{k: v for k, v in aj.items() if k != "thumb"}}, aj
FIM_LIMPO = 20.0

PROMPT = """Você edita cortes longos (8 a 15 min, 16:9) para um canal brasileiro de cortes de podcast, o PFC Cortes. O público não conhece o convidado.
A transcrição abaixo tem cada trecho com o segundo em que é dito (relógio da live). Devolva JSON com:
- teaser: de 1 a 3 frases LITERAIS do ápice do bloco (6 a 20 palavras cada), 8 a 15 s no total, que parem ANTES da resposta e criem curiosidade. Em ordem de impacto, não de tempo.
- frase_thumb: até 8 palavras, CAIXA ALTA, em primeira pessoa, que o bloco paga. Sugestão do garimpo: {FRASE}
- destaque: de 2 a 4 palavras da frase_thumb que vão na caixa amarela.
- frase_tica: a história em uma frase completa, em terceira pessoa, de 14 a 24 palavras, que conta o fato mais forte do bloco sem entregar o desfecho e termina com "...". Ex.: "Ela levou um tiro no rosto aos 18 anos, e a bala ficou um ano alojada até sair sozinha..."
- destaques_tica: de 2 a 3 expressões LITERAIS da frase_tica (2 a 4 palavras cada), as que carregam o choque.
- momento_contexto: frase LITERAL (6 a 10 palavras) do convidado no momento mais forte do relato, para a imagem da thumb.
- titulo: até 70 caracteres, em português natural e frase completa (sem abreviar palavra para caber), caixa alta nas palavras-chave (o resto em minúsculas), promessa de revelação que o bloco paga, terminando com " - " + descritor do convidado em CAIXA ALTA (profissão ou situação, nunca o nome). Sem dois-pontos, sem palavrão. Sugestão: {TITULO}
- descritor: quem é o convidado, em uma linha, sem o nome.
- linha_descricao: 1 frase sobre o convidado e o assunto, para a descrição do vídeo.
- capitulos: de 3 a 6 {frase: LITERAL (6 a 10 palavras) onde o capítulo começa, titulo: até 5 palavras}. O primeiro começa na primeira frase do bloco.
- cortar: trechos {de: frase LITERAL onde começa, ate: frase LITERAL onde termina, motivo} de leitura de chat, recado de patrocinador, pedido de like ou conversa fora do assunto. Só o que não faz parte da história. Pode ser vazio.
- enfases: de 12 a 20 expressões LITERAIS curtas (1 a 4 palavras), espalhadas pelo bloco (uma a cada 20 a 40 s), nas falas fortes: números, viradas, revelações, reações.
- imagens: até 4 momentos {citacao LITERAL de 3 a 8 palavras, busca_en}; só coisa concreta (objeto, lugar genérico, situação), nunca pessoa, marca ou lugar identificável.
- faixa: o assunto em até 5 palavras, para a faixa inferior.
- hashtags: 3 hashtags sem espaço (a primeira #podcast).
- tags: de 5 a 10 tags (assunto, descritor do convidado, "cortes podcast", "melhores momentos").
Só use fatos ditos na transcrição: profissão, lugar, torcida, números e desfechos que o convidado não disse não entram no titulo, na frase_tica, no descritor nem nas tags (na dúvida, use a descrição do garimpo).
Se o bloco não fecha o assunto, devolva {"descartar": "motivo"}.

Assunto aprovado: {RESUMO}
"""


def medir_placa(cap, dur):
    """((x, y, w, h) da placa nesta live, com FOLGA px além da moldura; QR (x, y, w, h); imagem do QR) ou (PLACA, None, None):
    acha o QR na mediana dos quadros com placa."""
    quadros = []
    for t in np.linspace(5, dur - 5, 120):
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, fr = cap.read()
        if ok and fr[185:285, 60:160].mean() > 90:
            quadros.append(cv2.cvtColor(fr[:600, :600], cv2.COLOR_BGR2GRAY))
    if len(quadros) < 5:
        return PLACA, None, None
    med = np.median(np.stack(quadros), 0).astype(np.uint8)
    ok, pts = cv2.QRCodeDetector().detect(cv2.resize(med, None, fx=3, fy=3, interpolation=cv2.INTER_NEAREST))
    if not ok:
        return PLACA, None, None
    pts = pts.reshape(-1, 2) / 3
    qx0, qy0 = pts.min(0)
    qx1, qy1 = pts.max(0)
    lado = ((qx1 - qx0) + (qy1 - qy0)) / 2
    e, d, c, b = PLACA_QR
    x0, y0 = max(0, int(qx0 - e * lado) - FOLGA), max(0, int(qy0 - c * lado) - FOLGA)
    x1, y1 = int(qx1 + d * lado) + FOLGA, int(qy1 + b * lado) + FOLGA
    q = (int(qx0), int(qy0), int(qx1 - qx0), int(qy1 - qy0))
    return (x0, y0, x1 - x0, y1 - y0), q, med[q[1]:q[1] + q[3], q[0]:q[0] + q[2]].copy()


def fonte_limpa(video, ini, fim, pasta):
    """Trecho [ini, fim] da live com o canto da placa trocado pelo fundo limpo da mesma câmera.
    Devolve (arquivo, segundo da live em que ele começa); a live sem placa volta como está, com 0."""
    destino = os.path.join(pasta, f"fonte-{ini:.0f}-{fim:.0f}.mp4")
    if os.path.exists(destino):
        return destino, ini
    cap = cv2.VideoCapture(video)
    dur = cap.get(cv2.CAP_PROP_FRAME_COUNT) / cap.get(cv2.CAP_PROP_FPS)
    (x, y, w, h), qr, qr_img = medir_placa(cap, dur)
    # a câmera é reconhecida pela faixa de 40 px em volta do canto (é ela que precisa casar com o fundo limpo)
    anel = np.zeros((y + h + 40, x + w + 40), bool)
    anel[:, :] = True
    anel[y:y + h, x:x + w] = False

    def tem_placa(fr):
        if qr is None:
            return fr[185:285, 60:160].mean() > 90  # o QR é branco
        # correlação com o QR: pega também a placa entrando ou saindo (meio transparente), que não serve de fundo
        qx, qy, qw, qh = qr
        g = cv2.cvtColor(fr[qy:qy + qh, qx:qx + qw], cv2.COLOR_BGR2GRAY)
        return cv2.matchTemplate(g, qr_img, cv2.TM_CCOEFF_NORMED)[0, 0] > 0.3

    def assinatura(fr):
        return fr[:y + h + 40, :x + w + 40][anel][::7].astype(np.float32)

    placas, com = [], 0
    for t in np.arange(5, dur, 8):
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, fr = cap.read()
        if not ok:
            break
        if tem_placa(fr):
            com += 1
        else:
            sig = assinatura(fr)
            perto = min(placas, key=lambda p_: np.abs(sig - p_["sig"]).mean(), default=None)
            if perto is None or np.abs(sig - perto["sig"]).mean() > 4:
                placas.append({"sig": sig, "cantos": [fr[y:y + h, x:x + w].copy()], "t": float(t)})
            elif len(perto["cantos"]) < 7:
                perto["cantos"].append(fr[y:y + h, x:x + w].copy())
    # mediana dos cantos de cada câmera: some com a placa meio transparente de uma entrada/saída e com quem passou
    for p_ in placas:
        p_["canto"] = np.median(np.stack(p_.pop("cantos")), 0).astype(np.float32)
    if com < 0.05 * (dur - 5) / 8:  # live sem a placa do QR: nada a limpar
        cap.release()
        print("   live sem placa: fonte original")
        return video, 0.0
    print(f"   fundo limpo: placa em x={x}..{x + w}, y={y}..{y + h}; {len(placas)} câmeras/planos sem placa")
    mask = np.zeros((h, w), np.float32)
    mask[6:-6, 6:-6] = 1
    mask = cv2.GaussianBlur(mask, (0, 0), 4)[..., None]
    fps = cap.get(cv2.CAP_PROP_FPS)
    fw, fh = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{fw}x{fh}", "-r", f"{fps}",
                            "-i", "-", "-ss", f"{ini:.3f}", "-t", f"{fim - ini:.3f}", "-i", video, "-map", "0:v", "-map", "1:a",
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "15", "-pix_fmt", "yuv420p", "-c:a", "copy",
                            "-shortest", destino], stdin=subprocess.PIPE)
    cap.set(cv2.CAP_PROP_POS_MSEC, ini * 1000)
    n, sem_par = int((fim - ini) * fps), 0
    ultimo = None
    for i in range(n):
        ok, fr = cap.read()
        if not ok:
            break
        if tem_placa(fr):
            if i % 15 == 0 or ultimo is None:  # a câmera é reavaliada 2x por segundo
                sig = assinatura(fr)
                ultimo = min(placas, key=lambda p_: np.abs(sig - p_["sig"]).mean(), default=None)
                if ultimo is not None and np.abs(sig - ultimo["sig"]).mean() > 18:
                    ultimo = None
            reg = fr[y:y + h, x:x + w].astype(np.float32)
            if ultimo is not None:
                fr[y:y + h, x:x + w] = (ultimo["canto"] * mask + reg * (1 - mask)).astype(np.uint8)
            else:
                # sem fundo limpo (ex.: TV do estúdio que troca de slide atrás da placa): o inpaint desenhava
                # losangos espelhados; um zoom de ~1,13x ancorado no canto superior direito tira a placa do quadro.
                # O logo do quadro é apagado antes, porque o zoom o tiraria da área do delogo.
                sem_par += 1
                m = np.zeros(fr.shape[:2], np.uint8)
                m[LOGO_Y:LOGO_Y + LOGO_H, LOGO_X:LOGO_X + LOGO_W] = 255
                fr = cv2.inpaint(fr, m, 5, cv2.INPAINT_TELEA)
                x0 = x + w
                cw = fw - x0
                fr = cv2.resize(fr[0:round(cw * fh / fw), x0:fw], (fw, fh), interpolation=cv2.INTER_LANCZOS4)
        enc.stdin.write(fr.tobytes())
    enc.stdin.close()
    enc.wait()
    cap.release()
    if sem_par:
        print(f"   {sem_par} quadros sem câmera parecida: zoom de {fw / (fw - x - w):.2f}x sem o canto da placa")
    return destino, ini


def linhas_com_tempo(palavras, passo=4.0):
    linhas, atual, t = [], [], None
    for p in palavras:
        if t is None or p["t0"] - t >= passo:
            if atual:
                linhas.append(f"[{t:.1f}] " + " ".join(atual))
            atual, t = [], p["t0"]
        atual.append(p["w"])
    if atual:
        linhas.append(f"[{t:.1f}] " + " ".join(atual))
    return "\n".join(linhas)


def planejar(bloco, palavras, cache, refazer=False):
    if os.path.exists(cache) and not refazer:
        return json.load(open(cache, encoding="utf-8"))
    prompt = (PROMPT.replace("{FRASE}", bloco["fraseThumb"]).replace("{TITULO}", bloco["titulo"])
              .replace("{RESUMO}", bloco["resumo"]))
    plano = gemini_json(ENV.get("GEMINI_TEXT_MODEL", "gemini-3.5-flash"), [{"text": prompt}, {"text": linhas_com_tempo(palavras)}])
    json.dump(plano, open(cache, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    return plano


def montar_linha(palavras, plano, bloco):
    """Pedaços {src0, src1, out0, tipo} e as palavras no relógio de saída."""
    i_ini = achar(palavras, bloco["primeiraFrase"], bloco["inicioS"], 60)
    i_fim = achar(palavras, bloco["ultimaFrase"], bloco["fimS"], 60)
    # a frase vem da legenda do YouTube e o Whisper às vezes escreve diferente ("quatro" x "4"):
    # sem casar a frase, vale o tempo da borda, que o garimpo já conferiu na legenda
    i0 = i_ini[0] if i_ini else next(k for k, p in enumerate(palavras) if p["t0"] >= bloco["inicioS"] - 0.3)
    i1 = i_fim[1] if i_fim else max(k for k, p in enumerate(palavras) if p["t1"] <= bloco["fimS"] + 0.3)

    # trechos a cortar (índices de palavras)
    fora = []
    for c in plano.get("cortar", []):
        a, b = achar(palavras, c.get("de", "")), achar(palavras, c.get("ate", ""))
        if a and b and i0 < a[0] <= b[1] < i1 and palavras[b[1]]["t1"] - palavras[a[0]]["t0"] < 120:
            fora.append((a[0], b[1], c.get("motivo", "")))
    fora.sort()

    pedacos, t = [], 0.0
    # teaser
    usados = 0.0
    for frase in plano.get("teaser", [])[:3]:
        idx = achar(palavras, frase)
        if not idx:
            continue
        c0, c1 = idx
        while c1 > c0 and palavras[c1]["t1"] - palavras[c0]["t0"] > 7.5:
            c1 -= 1
        if usados + palavras[c1]["t1"] - palavras[c0]["t0"] > 16:
            break
        for a, b in intervalos_de_fala(palavras, c0, c1, folga=0.06, pausa_max=0.3):
            pedacos.append({"src0": a, "src1": b, "out0": t, "tipo": "teaser"})
            t += b - a
            usados += b - a
    t_flash = t
    # bloco em ordem, sem os trechos cortados e sem silêncio acima de 0,7 s
    segs, k = [], i0
    for a, b, _ in fora:
        if a - 1 >= k:
            segs.append((k, a - 1))
        k = max(k, b + 1)
    if k <= i1:
        segs.append((k, i1))
    for s0, s1 in segs:
        for a, b in intervalos_de_fala(palavras, s0, s1, folga=0.2, pausa_max=0.7):
            pedacos.append({"src0": a, "src1": b, "out0": t, "tipo": "bloco"})
            t += b - a
    saida = []
    for p in pedacos:
        d = p["out0"] - p["src0"]
        for kk, w in enumerate(palavras):
            if w["t0"] >= p["src0"] - 0.01 and w["t1"] <= p["src1"] + 0.05:
                saida.append({"t0": w["t0"] + d, "t1": w["t1"] + d, "w": w["w"], "tipo": p["tipo"], "k": kk})
    return pedacos, saida, t_flash, t, fora


def rosto_em(video, src0, src1):
    """Centro do maior rosto entre src0 e src1 (para o zoom de impacto)."""
    det = detector()
    cap = cv2.VideoCapture(video)
    fw, fh = cap.get(cv2.CAP_PROP_FRAME_WIDTH), cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
    sw, sh = 960, int(960 * fh / fw)
    det.setInputSize((sw, sh))
    melhores = []
    for t in np.linspace(src0, max(src0, src1 - 0.1), 3):
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
        ok, fr = cap.read()
        if not ok:
            continue
        _, faces = det.detect(cv2.resize(fr, (sw, sh)))
        if faces is not None and len(faces):
            f = max(faces, key=lambda f: f[2] * f[3])
            k = fw / sw
            melhores.append(((f[0] + f[2] / 2) * k, (f[1] + f[3] / 2) * k, f[3] * k))
    cap.release()
    if not melhores:
        return None, fw, fh
    return tuple(np.median(np.array(melhores), axis=0)), fw, fh


def render_pedaco(video, src0, src1, destino, zoom=None, imagem=None, img_t=0.0):
    d = src1 - src0
    af = f"afade=t=in:d=0.012,afade=t=out:st={max(d - 0.012, 0):.3f}:d=0.012"
    enc = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", destino]
    if imagem:
        frames = int(np.ceil(d * FPS)) + 2
        fc = (f"[1:v]scale={W * 2}:{H * 2}:force_original_aspect_ratio=increase,crop={W * 2}:{H * 2},"
              f"zoompan=z='min(1+0.0008*(on+{int(img_t * FPS)}),1.15)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
              f"d={frames}:s={W}x{H}:fps={FPS},setsar=1,trim=duration={d:.3f}[v]")
        run(["ffmpeg", "-v", "error", "-y", "-ss", f"{src0:.3f}", "-i", video, "-loop", "1", "-i", imagem, "-t", f"{d:.3f}",
             "-filter_complex", fc, "-map", "[v]", "-map", "0:a", "-af", af, *enc])
        return
    if zoom:
        cx, cy, alt, fw, fh, z = zoom
        cw, ch = fw / z, fh / z
        x = min(max(cx - cw / 2, 0), fw - cw)
        y = min(max(cy - ch * 0.42, 0), fh - ch)
        vf = f"{DELOGO},crop={cw:.0f}:{ch:.0f}:{x:.0f}:{y:.0f},scale={W}:{H}:flags=lanczos,setsar=1,fps={FPS}"
    else:
        vf = f"{DELOGO},scale={W}:{H}:flags=lanczos,setsar=1,fps={FPS}"
    run(["ffmpeg", "-v", "error", "-y", "-ss", f"{src0:.3f}", "-i", video, "-t", f"{d:.3f}", "-vf", vf, "-af", af, *enc])


def montar_ass(plano, dur, caminho):
    faixa = esc_ass(plano.get("faixa", "").upper())
    cab = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Faixa,Anton,58,&H00111111,&H00FFFFFF,{AMARELO_ASS},{AMARELO_ASS},0,0,0,0,100,100,1,0,3,18,0,1,90,90,80,1
"""
    ev = []
    if faixa:
        ev.append(f"Dialogue: 1,{ass_t(0.4)},{ass_t(min(10.0, dur - FIM_LIMPO))},Faixa,,0,0,0,,"
                  f"{{\\fad(220,220)\\move(40,{H - 80},90,{H - 80},0,220)}}{faixa}")
    open(caminho, "w", encoding="utf-8").write(cab + "\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
                                               + "\n".join(ev) + "\n")


def editar(n, bloco, refazer=False):
    bloco, aj = com_ajustes(bloco)
    yid = bloco["youtubeId"]
    video = os.path.join(DATA, "piloto", "fontes", f"{yid}.mp4")
    if not os.path.exists(video):
        raise SystemExit(f"falta a live {video}")
    pasta = os.path.join(LONGOS, "trabalho", f"{n:02d}-{bloco['id']}")
    os.makedirs(pasta, exist_ok=True)
    os.makedirs(os.path.join(LONGOS, "render"), exist_ok=True)

    palavras = transcrever(video, bloco["inicioS"] - MARGEM, bloco["fimS"] + MARGEM, os.path.join(pasta, f"palavras-{bloco['inicioS']:.0f}-{bloco['fimS']:.0f}.json"))
    plano = planejar(bloco, palavras, os.path.join(pasta, "plano-ia.json"), refazer)
    if plano.get("descartar"):
        raise SystemExit(f"o Gemini descartou: {plano['descartar']}")
    if aj.get("titulo"):
        plano["titulo"] = aj["titulo"]
    pedacos, saida, t_flash, dur, fora = montar_linha(palavras, plano, bloco)
    for p in saida:
        p["bip"] = any(w in PALAVROES for w in norm(p["w"]))
    print(f"[{n}] {plano['titulo']} · {dur / 60:.1f} min (teaser {t_flash:.1f} s, {len(pedacos)} pedaços, "
          f"{len(fora)} trechos cortados)")

    # ênfases → zoom; imagens (só banco: IA fica fora dos longos)
    enf = []
    for e in plano.get("enfases", []):
        idx = achar(saida, e)
        if idx and saida[idx[0]]["tipo"] == "bloco":
            a, b = saida[idx[0]]["t0"] - 0.1, max(saida[idx[1]]["t1"] + 0.6, saida[idx[0]]["t0"] + 2.0)
            if b < dur - FIM_LIMPO and all(abs(a - x[0]) > 12 for x in enf):
                enf.append((a, b))
    imgs = []
    for m, im in enumerate(plano.get("imagens", [])[:4]):
        idx = achar(saida, im["citacao"])
        if not idx or saida[idx[0]]["tipo"] != "bloco":
            continue
        t0 = saida[idx[0]]["t0"]
        t1 = min(t0 + 4.0, max(t0 + 2.5, saida[idx[1]]["t1"]))
        if t1 > dur - FIM_LIMPO:
            continue
        arq = os.path.join(pasta, f"img{m + 1}.jpg")
        origem = imagem_pexels(im.get("busca_en", ""), arq) if ENV.get("PEXELS_API_KEY") else None
        if origem:
            imgs.append({"out0": t0, "out1": t1, "arquivo": arq, "origem": origem, "citacao": im["citacao"]})
    print(f"   {len(enf)} zooms, {len(imgs)} imagens" + ("" if ENV.get("PEXELS_API_KEY") else " (sem chave do Pexels)"))

    ini_f = min(p["src0"] for p in pedacos) - 1
    fim_f = max(p["src1"] for p in pedacos) + 1
    limpo, desloc = fonte_limpa(video, ini_f, fim_f, pasta)

    clipes = []
    for p in pedacos:
        d_off = p["out0"] - p["src0"]
        o0, o1 = p["src0"] + d_off, p["src1"] + d_off
        cortes = sorted({o0, o1, *[x for e in enf for x in e if o0 < x < o1],
                         *[x for j in imgs for x in (j["out0"], j["out1"]) if o0 < x < o1]})
        for a, b in zip(cortes, cortes[1:]):
            if b - a < 1 / FPS:
                continue
            meio = (a + b) / 2
            img = next((j for j in imgs if j["out0"] <= meio < j["out1"]), None)
            z = any(e0 <= meio < e1 for e0, e1 in enf) and not img
            clipes.append({"src0": a - d_off, "src1": b - d_off, "zoom": z, "img": img, "img_t": (a - img["out0"]) if img else 0})
    lista = os.path.join(pasta, "lista.txt")
    with open(lista, "w", encoding="utf-8") as f:
        for i, c in enumerate(clipes):
            arq = os.path.join(pasta, f"c{i:04d}.mp4")
            zoom = None
            if c["zoom"]:
                r, fw, fh = rosto_em(video, c["src0"], c["src1"])
                if r:
                    zoom = (r[0], r[1], r[2], fw, fh, 1.22)
            render_pedaco(limpo, c["src0"] - desloc, c["src1"] - desloc, arq, zoom,
                          c["img"]["arquivo"] if c["img"] else None, c["img_t"])
            f.write(f"file '{arq.replace(os.sep, '/')}'\n")
            if i % 40 == 0:
                print(f"   pedaço {i + 1}/{len(clipes)}")
    base = os.path.join(pasta, "base.mp4")
    run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lista, "-c", "copy", base])

    ass = os.path.join(pasta, "faixa.ass")
    montar_ass(plano, dur, ass)
    whoosh, riser, bip = sfx(pasta)
    bips = [p for p in saida if p["bip"]]
    ins = ["-i", base, "-i", LOGO, "-i", whoosh, "-i", riser] + sum((["-i", bip] for _ in bips), [])
    fa = [f"[2:a]adelay={int(max(t_flash - 0.35, 0) * 1000)}|{int(max(t_flash - 0.35, 0) * 1000)}[wh]",
          f"[3:a]atrim=end={max(t_flash, 0.5):.3f},volume=0.3,afade=t=out:st={max(t_flash - 0.3, 0):.3f}:d=0.3[ri]"]
    voz = "[0:a]"
    if bips:
        cond = "+".join(f"between(t,{p['t0']:.3f},{p['t1']:.3f})" for p in bips)
        fa.append(f"[0:a]volume=enable='{cond}':volume=0[vz]")
        voz = "[vz]"
        for k, p in enumerate(bips):
            ms = int(p["t0"] * 1000)
            fa.append(f"[{4 + k}:a]atrim=end={p['t1'] - p['t0']:.3f},adelay={ms}|{ms}[b{k}]")
    mix = voz + "[wh][ri]" + "".join(f"[b{k}]" for k in range(len(bips)))
    fa.append(f"{mix}amix=inputs={3 + len(bips)}:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]")
    assf = ass.replace("\\", "/").replace(":", "\\:")
    fontes = FONTES_DIR.replace("\\", "/").replace(":", "\\:")
    f0 = int(round(t_flash * FPS))
    fim_marca = max(dur - FIM_LIMPO, 0)
    fv = (f"[1:v]scale=96:96,format=rgba,colorchannelmixer=aa=0.75[logo];"
          f"[0:v]drawbox=x=0:y=0:w=iw:h=ih:color=white@0.85:t=fill:enable='between(n,{f0},{f0 + 1})'[v1];"
          f"[v1][logo]overlay=x=W-w-36:y=36:enable='lt(t,{fim_marca:.2f})'[v2];"
          f"[v2]subtitles='{assf}':fontsdir='{fontes}'[vout]")
    nome = f"{n:02d}-{bloco['id']}"
    destino = os.path.join(LONGOS, "render", f"{nome}.mp4")
    run(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", fv + ";" + ";".join(fa),
         "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", destino])

    # capítulos no relógio de saída (o primeiro em 0:00, cada um com pelo menos 10 s)
    caps = []
    for c in plano.get("capitulos", []):
        idx = achar(saida, c.get("frase", ""))
        t = saida[idx[0]]["t0"] if idx else None
        if t is None:
            continue
        if not caps:
            t = 0.0
        if caps and t - caps[-1][0] < 10:
            continue
        caps.append((t, c["titulo"]))
    if not caps or caps[0][0] != 0:
        caps.insert(0, (0.0, "Início"))

    def mmss(s):
        s = int(s)
        return f"{s // 60:02d}:{s % 60:02d}"

    descricao = "\n".join([
        plano.get("linha_descricao", ""), "",
        f"Assista ao episódio completo: https://youtu.be/{yid}", "",
        *[f"{mmss(t)} {tt}" for t, tt in caps], "",
        "Papo Fora da Caixa · Mogi Guaçu/SP",
        " ".join(plano.get("hashtags", ["#podcast"])[:3]),
    ])
    open(os.path.join(LONGOS, "render", f"{nome}.descricao.txt"), "w", encoding="utf-8").write(
        f"{plano['titulo']}\n\n{descricao}\n\nTags: {', '.join(plano.get('tags', []))}\n")
    idx = achar(palavras, plano.get("momento_contexto") or "")
    contexto_s = round(palavras[idx[0]]["t0"] + 0.4, 1) if idx else None
    final = {
        "blocoId": bloco["id"], "titulo": plano["titulo"], "descricao": descricao, "tags": plano.get("tags", []),
        "teaser": plano.get("teaser", []), "teaserS": round(t_flash, 1), "duracaoS": round(dur, 1),
        "cortar": [{"de": palavras[a]["t0"], "ate": palavras[b]["t1"], "motivo": m} for a, b, m in fora],
        "capitulos": [{"inicioS": round(t, 1), "titulo": tt} for t, tt in caps],
        "enfases": [round(a, 1) for a, _ in enf],
        "imagens": [{k: j[k] for k in ("out0", "out1", "origem", "citacao")} for j in imgs],
        "thumb": {"frase": plano.get("frase_thumb"), "destaque": plano.get("destaque", []),
                  "fraseTica": plano.get("frase_tica"), "destaquesTica": plano.get("destaques_tica", []),
                  "contextoS": contexto_s},
        "descritor": plano.get("descritor"), "palavroes": len(bips),
    }
    json.dump(final, open(os.path.join(LONGOS, "render", f"{nome}.plano.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(f"   → {destino}")
    return destino


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    fonte = os.path.join(LONGOS, "aprovados.json")
    if not os.path.exists(fonte):
        fonte = os.path.join(LONGOS, "lista-longos.json")
    blocos = json.load(open(fonte, encoding="utf-8"))
    for a in args or ["1"]:
        i = int(a)
        editar(i, blocos[i - 1], "--refazer-plano" in sys.argv)
