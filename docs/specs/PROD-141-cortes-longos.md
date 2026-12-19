# PROD-141: cortes longos no PFC Cortes (piloto 16:9)

| | |
|---|---|
| **Issue** | PROD-141 (épica) |
| **Onda** | onda-0 (base) → onda-3 (publicar e medir) |
| **Time líder** | Marketing (seleção, título e thumb) com Pipeline (edição) e Dados (garimpo e medição) |
| **Bloqueada por** | aumento de cota da API do YouTube (pedido em 19/12/2026) e verificação do PFC Cortes, as duas só para a onda 3 (ver 8.3) |
| **Status** | aprovada (19/12/2026, pelo dono) |

Segue o modelo de `docs/specs/_MODELO.md` (PR #101) e reaproveita o que a PROD-130 (cortes magnéticos) já construiu:
o garimpo, as legendas baixadas, o `editar.py`, o `publicar.mjs` e o `medir.mjs`.

## Decisões

### Do tech lead (aprovadas pelo dono em 19/12/2026)
- **D-1. Piloto por script, como na PROD-130.** Os scripts ficam em `scripts/cortes/` e reaproveitam o que já existe.
  O Contenta só muda se o piloto ganhar.
- **D-2. Formato:** 16:9, 1920x1080, **8 a 15 min**, um bloco contínuo da live sobre um assunto só. Acima de
  15 min o canal precisa estar verificado, e os canais de referência ficam em 8 a 20 min.
- **D-3. Volume:** **1 corte longo por dia durante 14 dias**, às 20h, no PFC Cortes. Os 4 magnéticos continuam.
  Só começa depois da cota nova (5.5).
- **D-4. Thumb montada por script, sem IA.** Usa frames reais do episódio, texto e moldura (2.3). Motivo: o Gemini
  já inventou pessoa e logo nas thumbs da produção e na agenda da semana.
- **D-5. Sem legenda queimada no piloto.** O YouTube gera a legenda automática. Corte longo é visto no feed e na
  TV, com som ligado. Se a medição mostrar queda nos primeiros 30 s, a legenda vira braço do teste na leva seguinte.
- **D-6. Mesmas exclusões da PROD-130:** só lives de 2026, sem política e sem saúde/doença grave. Nada que já
  esteja numa curadoria das coletâneas ou que já tenha saído como corte longo no principal.

### Do dono (19/12/2026)
- **D-7. Destino: PFC Cortes** (era a P-1).
- **D-8. Sem cota nova, o piloto espera** (era a P-2). Nenhum corte magnético é trocado por longo; as ondas 1 e 2
  podem andar antes, e a onda 3 só começa com a cota aprovada.

### Espera o dono
- **P-3.** Verificar o PFC Cortes por telefone (`owner-action`). Sem isso, a API não aceita capa personalizada.

---

## 1. Problema e resultado esperado

**Problema.**
- O PFC Cortes nasceu em 19/12/2026 só com Shorts. Short não conta nas 4.000 horas de vídeo longo que o YPP exige,
  e quase não leva o público para as playlists e para o vídeo sugerido. Sem vídeo longo, o canal nacional não
  monetiza e depende só do feed de Shorts.
- Os maiores canais de cortes do Brasil vivem de vídeo longo. O Cortes do Inteligência (4,12 mi) publica cerca de
  8 longos por dia, e o Cortes do Flow (3,27 mi) cerca de 6 (`Documents/cortes-magneticos/referencias-canais-cortes.md`).
- No principal, os cortes longos não funcionaram: 243 cortes de 2 a 15 min, com mediana de cerca de 5 a 10 views
  (auditorias de 16 e 21/11/2026). Mas eles saíram do Contenta sem pacote. O título era o do corte, a capa era um
  frame qualquer, o trecho era escolhido por tempo e não por história, e o público do canal era local.

**Hipótese.** O que faltou foi o pacote, não o formato. Com seleção de bloco que se sustenta sozinho, thumb no
padrão dos grandes canais, título com promessa e um canal de público nacional, o corte longo passa a render.

**Resultado esperado.** Em 14 dias, sabemos com números se o corte longo no PFC Cortes gera mais **minutos
assistidos por upload** do que o corte magnético. Upload é a unidade cara, porque cada um gasta 1.600 de cota.
Se gerar, o formato entra no ritmo do canal e vira recurso do Contenta. Se não gerar, fica registrado por que e
o formato é descartado com dados.

### Fora do escopo
- Cortes longos no canal principal (ver P-1).
- Instagram, TikTok e Facebook.
- Tela no admin. A aprovação é por página HTML, como na PROD-130.
- Mudar o Contenta. Isso só acontece se o piloto ganhar, em spec própria.

---

## 2. Conteúdo e método

### 2.1 Seleção: quais blocos entram (onda 1)

**Fonte.** As legendas das 96 lives de 2026 que o garimpo da PROD-134 já baixou
(`Documents/cortes-magneticos/legendas/`, 170 h). Não precisa baixar áudio de novo para escolher; só para editar.

**O que é um bloco.** Um trecho contínuo de 8 a 15 min sobre **um assunto só**. Ele começa numa pergunta ou no
início de uma história e termina quando o assunto fecha, antes de a conversa mudar de rumo.

**Nota de 0 a 10 por bloco.** Entra quem tira 7 ou mais.

| Critério | Peso | Pergunta |
|---|---|---|
| Interesse nacional | 3 | Alguém de outro estado clica sem saber quem é o convidado? |
| Promessa de thumb | 2 | Existe uma frase do convidado, em primeira pessoa, que vira thumb e que o bloco paga? |
| Arco | 2 | Tem começo, virada e fechamento dentro do bloco? |
| Se entende sozinho | 2 | Dá para acompanhar sem o resto da live? |
| Ritmo | 1 | Tem pouca enrolação e pouca leitura de chat ou de patrocínio no meio? |

**Calibração do Gemini** (lição da PROD-134, em que tudo saiu com nota alta):
- a régua vai no prompt com 2 exemplos de bloco bom e 2 de bloco ruim;
- no máximo 1 bloco por live acima de 8,5;
- etiqueta `revisarSaude` por regex, a mesma da PROD-134 (trombose, anticoncepcional, anabolizante, álcool...).

**O que performa no canal nacional** (auditorias de 16 e 21/11/2026): comportamento e psicologia, policial,
virada de vida, erro e fracasso. Futebol amador e B2B local ficam no principal.

**Relação com os cortes magnéticos.** Um bloco longo pode conter um trecho que já saiu como Short magnético. Isso
é bom: o Short aponta para o longo pelo "vídeo relacionado" (2.4). O que não pode é repetir um corte longo que
já saiu no principal: o garimpo confere a sobreposição de tempo com os cortes longos do Contenta no R2.

**Saída da onda 1:** `garimpo-longos.json` com cerca de 30 blocos (contrato em 5.2) e `aprovacao-longos.html`, com
player do trecho (`&t=`), nota, frase de thumb e título propostos. O dono aprova pelo menos 14.

### 2.2 Edição (onda 2)

| Tempo | O que acontece | Regra |
|---|---|---|
| 0–15 s | **Teaser:** 1 a 3 frases do ápice do bloco | Cortado antes da resposta, igual ao cold open dos Shorts. Sem vinheta nem logo. |
| ~15 s | Corte para o começo do bloco | Flash de 2 quadros e whoosh. Sem "fala, galera" nem apresentação. |
| 15 s–fim | O bloco em ordem | Tirar silêncios acima de 0,7 s e trechos de leitura de chat ou de patrocínio que não fazem parte da história. |
| a cada 20–40 s | Mudança visual | Zoom de impacto na fala forte ou imagem literal de 2 a 5 s (D-11 da PROD-130), sem tirar o rosto da tela por mais de 5 s. |
| fim | Corte seco no fechamento | Sem "se inscreva" falado. Os últimos 20 s ficam limpos para a tela final. |

**Outras regras:**
- palavrão com bipe, como nas coletâneas (o original fica guardado);
- sem efeito sonoro de meme e sem emoji na tela;
- faixa inferior pequena nos primeiros 10 s, com o assunto em até 5 palavras, na fonte e na cor do PFC Cortes
  (#FEBD15);
- marca d'água discreta do PFC Cortes no canto (a mesma dos Shorts);
- **tela final** (vídeo do episódio completo no principal e playlist dos cortes): a API não configura tela final.
  Ela é posta à mão no Studio, ou copiada de um vídeo modelo pela opção "Importar de um vídeo".

### 2.3 Thumb (onda 2)

A fórmula dos canais de referência (Flow e Inteligência), montada por script (D-4):
- **dois rostos grandes nas laterais**, o convidado e o apresentador, com expressão forte (riso, espanto, olhar
  sério). Os frames vêm do próprio bloco: o YuNet acha o rosto e o landmarker mede a abertura da boca, como no
  `editar.py`. O script escolhe os 5 melhores de cada pessoa e o dono escolhe na página de aprovação;
- **frase em primeira pessoa** no centro, com até 8 palavras, ocupando metade da thumb. De 2 a 4 palavras ficam
  destacadas numa caixa #FEBD15 com texto preto; o resto vai em branco com contorno preto;
- logo do PFC Cortes pequeno no canto superior direito;
- moldura #FEBD15 de 12 px. Todas as thumbs do canal ficam com a mesma estrutura;
- saída em JPG 1280x720 com menos de 2 MB.

**Proibido na thumb:**
- frase que o bloco não paga;
- rosto de pessoa que não está no episódio;
- imagem de IA;
- em tema sensível (policial, violência, luto), rosto de terceiros. Os rostos do convidado e do apresentador
  podem aparecer, porque são eles que contam a história.

### 2.4 Título, descrição, capítulos e tags

- **Título:** até 70 caracteres, com caixa alta nas palavras-chave e promessa de revelação que o vídeo paga.
  Termina com um descritor do convidado, porque o público nacional não conhece o nome
  (ex.: "COMO EU SAÍ DA CADEIA E ABRI 3 EMPRESAS - EX-DETENTO EMPRESÁRIO"). Proibido: dois-pontos (mediana 7 contra
  31 sem, na linha de base da PROD-133), palavrão e promessa de dinheiro fácil.
- **Descrição:**
  1. uma linha sobre quem é o convidado e do que se fala;
  2. `Assista ao episódio completo: <link do principal>`;
  3. **capítulos**: de 3 a 6, o primeiro em `00:00`, cada um com pelo menos 10 s;
  4. `Papo Fora da Caixa · Mogi Guaçu/SP` e 3 hashtags.
- **Tags:** o nome do canal, o convidado, o assunto, "cortes podcast" e "melhores momentos".
- **Vídeo relacionado nos Shorts:** o Short magnético que saiu do mesmo bloco ganha o longo como vídeo relacionado.
  A API não faz isso; é no Studio, como em `horas-validas-ypp`.

**Prompt do Gemini (um por bloco aprovado).** Entrada: a legenda do bloco com tempo por palavra.

```text
Você edita cortes longos para um canal brasileiro de cortes de podcast. O público não conhece o convidado.
Devolva JSON com:
- teaser: de 1 a 3 frases LITERAIS do ápice do bloco, 8 a 15 s no total, que parem antes da resposta.
- frase_thumb: até 8 palavras, em primeira pessoa, que o bloco paga; destaque: 2 a 4 dessas palavras.
- titulo: até 70 caracteres, caixa alta nas palavras-chave, termina com " - " + descritor do convidado
  (profissão ou situação, nunca o nome). Sem dois-pontos, sem palavrão.
- capitulos: de 3 a 6 {inicio_s, titulo}, o primeiro em 0.
- descritor: quem é o convidado, em uma linha.
- cortar: trechos {inicio_s, fim_s, motivo} de leitura de chat, patrocínio ou conversa fora do assunto.
- imagens: até 4 momentos {citacao LITERAL, busca_en}; só coisa concreta, nunca pessoa ou marca real.
Se o bloco não fecha o assunto, devolva {"descartar": "motivo"}.
```

Saída esperada (exemplo):

```json
{
  "teaser": ["eu saí de lá com uma sacola e 40 reais", "e jurei que nunca mais ia voltar"],
  "frase_thumb": "EU SAÍ DA CADEIA COM 40 REAIS",
  "destaque": ["CADEIA", "40 REAIS"],
  "titulo": "COMO EU SAÍ DA CADEIA E ABRI 3 EMPRESAS - EX-DETENTO EMPRESÁRIO",
  "capitulos": [
    { "inicio_s": 0, "titulo": "A prisão" },
    { "inicio_s": 210, "titulo": "O primeiro emprego" },
    { "inicio_s": 480, "titulo": "A primeira empresa" }
  ],
  "descritor": "Ex-detento que virou empresário em Mogi Guaçu",
  "cortar": [{ "inicio_s": 305, "fim_s": 341, "motivo": "leitura de chat" }],
  "imagens": [{ "citacao": "uma sacola e 40 reais", "busca_en": "plastic bag cash on table" }]
}
```

---

## 3. Regras de negócio, termos e LGPD

Valem as da PROD-130 (seção 3): o conteúdo é do PFC; trecho sensível do convidado leva a marca "pedir ok ao
convidado" e a retirada é feita em até 48 h; foto do convidado só a que ele mandou; Pexels sem sugerir endosso;
efeitos só de biblioteca livre; o canal de cortes não entra nas entregas de patrocínio.

Específico do longo:
- **Rosto do convidado na thumb.** Vem de frame do próprio episódio, sem distorção que ridicularize. Se a frase
  for sobre assunto sensível dele, o "pedir ok" vale também para a thumb.
- **Patrocínio citado na live.** Leitura de patrocínio sai do corte (2.2). Patrocinador citado dentro da história
  pode ficar, mas não conta como entrega.
- **Conteúdo reutilizado.** O corte longo é do próprio dono, com seleção, teaser, capítulos e thumb próprios. Mesmo
  assim, se o PFC Cortes pedir o YPP, o revisor vê um canal de cortes de outro canal do mesmo dono. O "Sobre" do
  PFC Cortes precisa dizer que ele é o canal de cortes do Papo Fora da Caixa, com link para o principal (conferir
  antes da onda 3).

---

## 4. Telas e estados

**Não se aplica no piloto.** A aprovação da onda 1 é `aprovacao-longos.html`, gerada pelo script: player do
bloco, nota, título e frase de thumb. A da onda 2 mostra a thumb montada com os 5 frames de cada rosto para
escolher, e o vídeo renderizado.

---

## 5. Dados e contrato

### 5.1 Visão geral

```
legendas (PROD-134) ──▶ garimpo-longos.mjs ──▶ garimpo-longos.json ──▶ aprovação (HTML)
                         (Gemini nota blocos                              (dono marca ✓)
                          de 8–15 min)                                          │
                                                                                ▼
                         thumb.py (frames + texto) ◀── plano (Gemini) ◀── editar-longo.py (16:9)
                                   │                                            │
YouTube Analytics ◀── medir.mjs ◀── social_posts (canal 'cortes', formato 'longo') ◀── R2
```

Os arquivos de trabalho ficam em `C:\Users\willi\Documents\cortes-magneticos\longos\`, fora do repo. Os scripts
ficam em `scripts/cortes/`.

### 5.2 Contrato (tipos)

```ts
/** Um bloco candidato (saída da onda 1). */
export type BlocoLongo = {
  id: string;                 // `${youtubeId}-${inicioS}-L`
  youtubeId: string;          // live de origem no canal principal
  quadro: string;
  convidadoId: string | null;
  inicioS: number;
  fimS: number;               // fimS - inicioS entre 480 e 900
  nota: number;
  notas: { nacional: number; thumb: number; arco: number; sozinho: number; ritmo: number };
  tema: string;
  sensivel: boolean;
  revisarSaude: boolean;
  magneticosDentro: string[]; // ids de Trecho (PROD-130) contidos no bloco
  jaLongoNoPrincipal: string | null; // videoId do corte longo do Contenta que se sobrepõe; se houver, o bloco cai
  status: "candidato" | "aprovado" | "recusado" | "editado" | "publicado";
};

/** Plano de edição (saída do prompt de 2.4). */
export type PlanoLongo = {
  blocoId: string;
  teaser: Janela[];
  cortar: (Omit<Janela, "citacao"> & { motivo: string })[];
  imagens: Imagem[];          // tipo Imagem da PROD-130, sem "ia"
  titulo: string;
  descricao: string;
  capitulos: { inicioS: number; titulo: string }[];
  thumb: { frase: string; destaque: string[]; frameConvidadoS: number; frameApresentadorS: number; arquivo: string };
};

/** Medição por vídeo (onda 3), com os campos a mais que o longo pede. */
export type MedicaoLonga = Medicao & {
  minutosAssistidos: number;  // estimatedMinutesWatched
  retencao30s: number;        // audienceWatchRatio em elapsedVideoTimeRatio do ponto mais próximo de 30 s
  trafego: { sugeridos: number; navegacao: number; busca: number; shorts: number; externo: number }; // % por insightTrafficSourceType
  ctrStudio: number | null;   // CTR de impressões, lida à mão no Studio (não existe na API)
};
```

### 5.3 Publicação

A fila de hoje (`publisher.ts`) foi feita para Shorts: monta a URL `youtube.com/shorts/<id>` e não aplica capa.
Para o longo, **uma migração e um PR pequeno na onda 3**:

- migração (próximo número livre): `social_posts.formato text not null default 'short'`, com check `in ('short','longo')`;
- `publisher.ts`, quando `formato = 'longo'`:
  1. usa a descrição do post como está (com capítulos), sem a regra de "link no começo" do Short;
  2. depois do upload, chama `setThumbnail` (que já existe em `youtube-api.ts`) com o `thumb_url`;
  3. grava a URL `https://www.youtube.com/watch?v=<id>`;
- o post entra com `canal = 'cortes'`, `contenta_job_id = 'cortes-longos'`, `cut_file = <blocoId>` e
  `trial = false`. O índice único `(platform, contenta_job_id, cut_file)` impede o mesmo bloco duas vezes;
- horário fixo às 20h, 1 por dia, contando no mesmo teto diário do canal (`YT_POR_DIA.cortes`).

Alternativa sem migração: o `publicar.mjs` sobe direto pela API, fora da fila. Isso foi descartado, porque a fila
é o que impede post duplicado e respeita a cota dos dois canais.

### 5.4 Medição e comparação

- **Linha de base (onda 0):**
  - os cortes de 2 a 15 min do principal em 2026: mediana de views e de minutos assistidos aos 7 dias,
    percentual visto e origem do tráfego;
  - os cortes magnéticos do PFC Cortes no mesmo período do piloto: minutos assistidos por upload.
- **Leitura:** `medir.mjs` (tarefa diária das 9h) ganha os campos de `MedicaoLonga`, em 1, 3, 7 e 14 dias. A curva
  de retenção vem do relatório `audienceWatchRatio` por `elapsedVideoTimeRatio`, e a origem do tráfego de
  `insightTrafficSourceType`. A CTR de impressões não existe na API: o dono lê no Studio aos 7 dias, ou ela fica
  vazia.
- **Metas do piloto (propostas, o dono ajusta):**
  - **minutos assistidos por upload aos 14 dias ≥ 3x a mediana dos magnéticos.** É a métrica que decide, porque o
    upload é o custo;
  - percentual visto médio ≥ 30%;
  - pelo menos 30% das views vindas de sugeridos ou navegação, sinal de que o YouTube está distribuindo;
  - mediana de views aos 7 dias ≥ 10x a dos cortes longos do principal.

### 5.5 Custo

| Item | Custo |
|---|---|
| Cota do YouTube | 1.600 do upload + 50 da capa = **1.650 por corte longo**. Hoje (10.000/dia), 4 magnéticos + 2 do principal = 9.600: **não cabe** um longo. Com os 30.000 pedidos, cabe com folga. Se o pedido for negado, ver P-2. |
| Gemini | baixo: 170 h de legenda em texto, sem áudio, mais um plano por bloco aprovado |
| Render | local (ffmpeg), cerca de 15 min por corte em 1080p |
| Download | yt-dlp da live inteira (cerca de 4 min com `-N 8`); no máximo 3 lives por dia por causa do bloqueio |
| Pexels | grátis; a chave ainda está com o dono (PROD-132). Sem ela, o Pixabay |

---

## 6. Plano de tela

**Não se aplica no piloto** (ver 4).

---

## 7. Critérios de aceite

**Onda 0 · Base**
- [x] Spec aprovada pelo dono, com P-1 e P-2 respondidas (19/12/2026: D-7 e D-8).
- [ ] Cota nova da API do YouTube aprovada (pedido de 19/12/2026, 30.000/dia).
- [ ] PFC Cortes verificado (aceita capa personalizada e vídeo acima de 15 min).
- [ ] Linha de base dos cortes longos do principal registrada em `longos/linha-base.md`.

**Onda 1 · Seleção**
- [ ] `garimpo-longos.json` com ≥ 30 blocos de 8 a 15 min e nota ≥ 7, de pelo menos 3 quadros, sem tema da D-6.
- [ ] No máximo 1 bloco por live acima de 8,5.
- [ ] Nenhum bloco sobreposto a corte longo do principal ou a curadoria das coletâneas.
- [ ] O dono aprovou ≥ 14 blocos.

**Onda 2 · Edição e thumb**
- [ ] 14 cortes renderizados em 1920x1080, de 8 a 15 min, com teaser nos primeiros 15 s e corte seco no fim.
- [ ] Nenhum silêncio acima de 0,7 s fora das pausas de suspense; leitura de chat e de patrocínio fora.
- [ ] 14 thumbs 1280x720, com dois rostos reais do episódio, frase que o vídeo paga e moldura #FEBD15; nenhuma com IA.
- [ ] Capítulos válidos em todas as descrições (primeiro em 00:00, ≥ 3, cada um ≥ 10 s).
- [ ] O dono assistiu e aprovou os 14 com as thumbs.

**Onda 3 · Publicar e medir**
- [ ] Migração `formato` aplicada e `publisher.ts` subindo longo com capa e URL `watch?v=`.
- [ ] 14 cortes publicados no PFC Cortes, 1 por dia às 20h, sem empurrar nenhum magnético para o dia seguinte.
- [ ] Tela final posta em todos e vídeo relacionado ligado nos Shorts do mesmo bloco.
- [ ] Medição em 1, 3, 7 e 14 dias e relatório de uma página: as metas de 5.4 batidas ou não, e a decisão.

---

## 8. Fora do escopo, riscos e dependências

### 8.1 Ondas e tarefas (criar no PROD depois da aprovação)

| Onda | Tarefa | Time |
|---|---|---|
| 0 | Verificar o PFC Cortes por telefone | **dono** (`owner-action`) |
| 0 | Linha de base dos cortes longos do principal | Dados |
| 1 | `scripts/cortes/garimpo-longos.mjs`: blocos de 8 a 15 min + nota | Dados |
| 1 | Revisão e aprovação dos blocos | **dono** (`owner-action`) e Marketing |
| 2 | `scripts/cortes/editar-longo.py`: teaser, cortes, zoom, imagens, bipe | Pipeline |
| 2 | `scripts/cortes/thumb.py`: frames, frase e moldura | Design e Pipeline |
| 3 | Migração `formato` + `publisher.ts` com capa | Backend |
| 3 | Publicar, tela final, vídeo relacionado e `medir.mjs` com os campos novos | Dados e **dono** (Studio) |

### 8.2 Fora do escopo
- Corte longo no principal, salvo se a P-1 mudar o destino.
- Teste A/B de thumb ("Testar e comparar" do Studio). Não existe na API; o dono pode usar à mão em 2 ou 3 vídeos.
- Monetização do PFC Cortes. O piloto mede se o caminho existe; o pedido de YPP é outra decisão.
- Integração com o Contenta (spec EDIT-nn se o piloto ganhar).

### 8.3 Riscos e dependências

| Risco | O que fazer |
|---|---|
| Google nega ou demora a cota | O piloto espera; ou, com a P-2, troca 1 magnético por dia por 1 longo durante 14 dias. |
| PFC Cortes não verificado | `thumbnails.set` falha e o vídeo sai com frame automático, o que invalida o teste. A onda 3 só começa com o canal verificado. |
| Thumb promete o que o vídeo não paga | A página de aprovação mostra frase e bloco lado a lado; o dono recusa. Gancho que não paga derruba retenção e é enganoso. |
| Gemini dá nota alta para tudo | Régua com exemplos e limite por live (2.1). |
| yt-dlp bloqueado ("not a bot") | No máximo 3 lives por dia; usar primeiro as 11 lives já baixadas na PROD-130. |
| Mesmo bloco no principal e no PFC Cortes | O garimpo confere a sobreposição com os cortes longos do Contenta no R2 (`jaLongoNoPrincipal`). |
| Coletâneas usam o mesmo acervo até 11/01 | Excluir os trechos de `coletaneas-2026-12/curadoria/*.json`. |
| Convidado incomodado com thumb de corte nacional | "Pedir ok" em trecho sensível, também para a thumb; retirada em 48 h. |

### 8.4 Perguntas ao dono
- ~~**P-1. Canal de destino.**~~ Resolvida: PFC Cortes (D-7). Recomendado: **PFC Cortes**, pelo público nacional e porque o canal precisa de vídeo
  longo para um dia monetizar. A alternativa é o principal, onde cada hora assistida conta para renovar o YPP (hoje
  3.502 de 4.000 h). Mas o corte longo lá teve mediana de 5 a 10 views, então somaria pouco.
- ~~**P-2. Sem cota nova:**~~ Resolvida: esperar a cota (D-8). trocar 1 magnético por dia por 1 longo durante os 14 dias do piloto, ou esperar a cota?
- **P-3. Verificação do PFC Cortes** (`owner-action`): Studio → Configurações → Canal → Qualificação de recursos →
  verificar por telefone.
