#!/usr/bin/env python
"""PROD-138 · página local para o dono assistir e aprovar os cortes do piloto (DATA_DIR/piloto/galeria.html)."""
import glob
import html
import json
import os

DATA = os.environ.get("CORTES_DIR", "C:/Users/willi/Documents/cortes-magneticos")
R = os.path.join(DATA, "piloto", "render")

cards = []
for plano_f in sorted(glob.glob(os.path.join(R, "*.plano.json"))):
    p = json.load(open(plano_f, encoding="utf-8"))
    mp4 = os.path.basename(plano_f).replace(".plano.json", ".mp4")
    n = mp4[:2]
    imgs = "".join(f"<li>{html.escape(i['fonte'])}: “{html.escape(i['citacao'])}”</li>" for i in p["imagens"]) or "<li>nenhuma</li>"
    gancho = html.escape(p["ganchoTexto"]) if p["ganchoTexto"] else "<i>sem texto de gancho</i>"
    cards.append(f"""
<article data-id="{html.escape(p['trechoId'])}">
  <video src="render/{mp4}" controls preload="metadata" playsinline></video>
  <div class="info">
    <div class="topo"><b>#{n}</b> <span class="tag {p['variante']}">{p['variante']}</span> <span class="tag">{p['duracaoS']} s</span></div>
    <h2>{html.escape(p['titulo'])}</h2>
    <p><b>Gancho:</b> {gancho}</p>
    <p><b>Cold open:</b> “{html.escape(p['coldOpen'] or '')}”</p>
    <p><b>Imagens:</b></p><ul>{imgs}</ul>
    <p class="desc">{html.escape(p.get('descricao', ''))}</p>
    <div class="acoes"><button class="sim">✓ aprovar</button><button class="nao">✗ refazer</button></div>
    <textarea placeholder="o que mudar (opcional)"></textarea>
  </div>
</article>""")

pagina = f"""<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Piloto PROD-138 · cortes magnéticos</title>
<style>
body{{font-family:system-ui,sans-serif;background:#111;color:#eee;margin:0 auto;padding:16px 16px 90px;max-width:1100px}}
h1{{font-size:20px}}article{{display:grid;grid-template-columns:300px 1fr;gap:18px;background:#1c1c1c;border:2px solid #2a2a2a;border-radius:12px;padding:14px;margin:14px 0}}
article.ok{{border-color:#2e9e5b}}article.fora{{border-color:#9e2e2e}}
video{{width:300px;aspect-ratio:9/16;background:#000;border-radius:8px}}
h2{{font-size:19px;margin:8px 0;color:#febd15}}p,li{{font-size:14px;color:#ccc}}.desc{{color:#999}}
.tag{{background:#2a2a2a;border-radius:6px;padding:2px 8px;font-size:12px}}.com-gancho{{background:#6b5a00}}.sem-gancho{{background:#333}}
button{{font:inherit;padding:10px 14px;border-radius:8px;border:0;cursor:pointer}}.sim{{background:#2e9e5b;color:#fff}}.nao{{background:#444;color:#eee}}
.acoes{{display:flex;gap:8px;margin:10px 0}}textarea{{width:100%;min-height:50px;background:#111;color:#eee;border:1px solid #333;border-radius:8px;padding:8px;font:inherit}}
.barra{{position:fixed;bottom:0;left:0;right:0;background:#000d;padding:10px;display:flex;gap:12px;justify-content:center;align-items:center}}
.barra button{{background:#febd15;color:#111;font-weight:700}}
@media (max-width:700px){{article{{grid-template-columns:1fr}}video{{width:100%}}}}
</style></head><body>
<h1>Piloto · {len(cards)} cortes para o canal de cortes</h1>
<p>Metade com texto de gancho, metade sem (teste A/B). Assista, marque e clique em <b>Baixar revisão</b>.</p>
{''.join(cards)}
<div class="barra"><span id="cont"></span><button id="baixar">Baixar revisão</button></div>
<script>
const K="piloto-prod138";const st=JSON.parse(localStorage.getItem(K)||"{{}}");
function salva(){{localStorage.setItem(K,JSON.stringify(st));pinta()}}
function pinta(){{document.querySelectorAll("article").forEach(a=>{{const s=st[a.dataset.id]||{{}};a.classList.toggle("ok",s.status==="aprovado");a.classList.toggle("fora",s.status==="refazer");a.querySelector("textarea").value=s.nota||""}});
const v=Object.values(st);document.getElementById("cont").textContent=v.filter(x=>x.status==="aprovado").length+" aprovados · "+v.filter(x=>x.status==="refazer").length+" para refazer"}}
document.querySelectorAll("article").forEach(a=>{{const id=a.dataset.id;
a.querySelector(".sim").onclick=()=>{{st[id]={{...(st[id]||{{}}),status:"aprovado"}};salva()}};
a.querySelector(".nao").onclick=()=>{{st[id]={{...(st[id]||{{}}),status:"refazer"}};salva()}};
a.querySelector("textarea").onchange=e=>{{st[id]={{...(st[id]||{{}}),nota:e.target.value}};salva()}}}});
document.getElementById("baixar").onclick=()=>{{const b=new Blob([JSON.stringify(st,null,2)],{{type:"application/json"}});const l=document.createElement("a");l.href=URL.createObjectURL(b);l.download="revisao-piloto.json";l.click()}};
pinta();
</script></body></html>"""
destino = os.path.join(DATA, "piloto", "galeria.html")
open(destino, "w", encoding="utf-8").write(pagina)
print(destino)
