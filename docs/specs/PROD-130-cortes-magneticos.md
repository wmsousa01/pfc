# PROD-130: cortes magnéticos para o canal de cortes

| | |
|---|---|
| **Issue** | PROD-130 (épica) |
| **Onda** | onda-0 (spec e base) → onda-4 (levar ao Contenta) |
| **Time líder** | Marketing (seleção e gancho) com Pipeline (edição) e Dados (garimpo e medição) |
| **Bloqueada por** | canal de cortes criado e conectado em /admin/producao/config (onda 3; ver 8.3) |
| **Status** | aprovada (19/12/2026, pelo dono) |

## Decisões

### Do dono (19/12/2026)
- **D-1.** Pode usar banco de imagens (Pexels) e a foto do convidado nos cortes.
- **D-2.** A spec fica no pfc-landing, em `docs/specs/` (pasta nova, modelo trazido do Posiciona).

### Do tech lead (19/12/2026)
- **D-3.** O piloto (ondas 1 a 3) é feito por **script**, fora do Contenta. O Contenta só muda na onda 4 e só com o
  que melhorar os números da onda 3. Motivo: o render do Contenta tem um PR por vez no `generateCutsWorker` e
  publicação manual no Modal; testar estilo lá é lento e afeta os outros clientes.
- **D-4.** IA de imagem só para ideia abstrata (ansiedade, dinheiro, tempo). **Nunca** para pessoa real, marca
  ou lugar identificável. Motivo: o Gemini já inventou pessoa e logo nas thumbs e na agenda da semana.
- **D-5.** Os scripts do piloto ficam no repo (`scripts/cortes/`), não no scratchpad. Os da Real Imóveis e das
  coletâneas se perderam ou ficaram fora do repo.

- **D-6.** Garimpo **só nas lives de 2026** (era a P-2).
- **D-7.** Temas proibidos iguais aos das coletâneas: **sem política e sem saúde/doença grave** (era a P-3).
- **D-8.** Duração-alvo de **30 a 45 s** (era 30 a 60 s), pela linha de base da PROD-133: até 45 s tem mediana
  de 14 views em 7 dias; acima de 75 s, 5 views e 17% visto. Desde a D-9, vale para humor e frase solta.

### Do dono, pelo estudo dos maiores canais de cortes (19/12/2026)
Base: `Documents/cortes-magneticos/referencias-canais-cortes.md` (Cortes do Inteligência, Flow, Ticaracaticast,
CarianiTV, Nael Cortes, Falatuh; 12 cortes assistidos). Valem **a partir da próxima leva**, depois da medição do
piloto; os 10 cortes agendados de 19 a 22/12 não mudam.
- **D-9. Duração por formato (ajusta a D-8).** Humor e frase solta: 30 a 45 s. **Causo com desfecho** (histórias
  de vida, futebol, nostalgia): **60 a 120 s**, indo até o desfecho. O garimpo marca o `formato` de cada trecho e
  o `medir.mjs` compara as duas faixas separadamente. Referência: os Shorts de história do Nael com 9 mi de views
  têm 91 s e 178 s; a média de Shorts do canal nos últimos 30 dias é de 140 s.
- **D-10. Manchete fixa, terceiro braço do teste (só causos).** Faixa no topo o vídeo inteiro, caixa alta amarela
  #FEBD15 com contorno preto (formato do Nael e do Falatuh), e nesse braço **sem legenda da fala**. Os outros dois
  braços continuam: texto de gancho só no início e sem gancho.
- **D-11. Imagem de apoio literal nos causos.** Quando a fala cita algo concreto (objeto, lugar, situação), entra
  a imagem disso por 2 a 5 s com transição rápida; alvo de 3 a 5 mudanças de plano a cada 10 s. Torna a chave do
  Pexels (PROD-132) prioridade; sem ela, Pixabay. A D-4 continua valendo para IA de imagem.
- **D-12. Volume: 4 cortes magnéticos por dia no PFC Cortes + 2 uploads no principal** (era a P-4). O pedido era
  até 6 magnéticos, mas a cota só comporta 6 uploads por dia somando os dois canais (ver 5.5). O auto-youtube do
  principal passa a no máximo 2 por dia nos dias em que saem cortes magnéticos.

### Espera o dono (ver 8.4)
- ~~**P-1.** Nome e conta de marca do canal de cortes.~~ Resolvida: PFC Cortes (@PFCCortes), conectado em 19/12
  (PR #100).

---

## 1. Problema e resultado esperado

**Problema.** O canal principal vive de short viral (89% das views), mas a mediana caiu de 313 (2025) para 7
(nov/26). A audiência é nacional (Guaçu, Mirim e Campinas somam ~1,5% das views). Hoje os cortes saem só da live
nova, com o mesmo estilo para tudo. O acervo de 273 lives, com histórias que funcionam fora da região, está
parado. O canal de cortes nacional (PR #100) já está no código, mas sem conteúdo pensado para ele.

**Resultado esperado.** Toda semana, o canal de cortes recebe shorts escolhidos no acervo e editados para prender
nos 3 primeiros segundos:
- gancho em texto;
- a frase mais forte antes do contexto;
- corte antes da resposta;
- imagem que mostra o que está sendo dito.

Ao fim do piloto, sabemos com números qual parte da edição muda a retenção. Essa parte vira recurso do Contenta
e passa a valer para toda live nova.

### Fora do escopo
- Mudar os cortes que vão para o canal principal (local).
- Cortes longos 16:9 (a auditoria mostrou que não rendem; mediana 10).
- Instagram e TikTok no piloto. O mesmo arquivo pode ir depois, mas a medição da onda 3 é só no YouTube.
- Tela no admin. O piloto não tem tela; a tela do garimpo entra na spec da onda 4.

---

## 2. Conteúdo e método

### 2.1 Seleção: quais trechos entram (onda 1)

**Fonte.** As lives de 2026 do canal principal (D-6) (`producao_lives`) e os cortes longos do Contenta já guardados no R2
(`indice.json` das coletâneas). A transcrição sai do áudio. O Gemini lê blocos de 50 min, do mesmo jeito que
nas coletâneas, e cada borda é conferida transcrevendo uma janela curta. Os timestamps do Gemini em áudio
longo às vezes saem em m:ss ou comprimidos.

**Nota de 0 a 10 por trecho.** Entra quem tira 7 ou mais.

| Critério | Peso | Pergunta |
|---|---|---|
| Interesse nacional | 3 | Alguém de outro estado se importa sem saber quem é o convidado? |
| Começo forte | 2 | Existe uma frase de impacto que funciona sozinha como gancho? |
| Desfecho | 2 | A história fecha (revelação, número, virada) dentro de 45 s? |
| Se entende sozinho | 2 | Dá para entender sem o resto da conversa? |
| Emoção | 1 | Riso, choque, indignação, identificação? |

**O que performa** (auditorias de 16 e 21/11/2026): comportamento e psicologia, policial, história pessoal
de virada, erro e fracasso ("deu tudo errado").

**O que fica fora:**
- futebol amador e B2B local, que vão para o principal;
- política e saúde/doença grave (D-7);
- trecho que depende de piada interna;
- trecho cujo short no principal já passou de 1 mil views, porque o mesmo corte não vai aos dois canais. Trecho
  que no principal ficou com 10 views ou menos (lista dos 611 Shorts mortos) pode ser reeditado.

**Duração.** Depende do formato que o garimpo marca (D-9):
- `humor` (piada, frase solta, opinião): 30 a 45 s depois da edição (D-8); acima de 45 s só se o desfecho exigir
  (máx. 60 s);
- `causo` (história com desfecho): 60 a 120 s, sempre até o desfecho.

**Regras de edição que valem para todos** (do estudo de referências):
- começar já na primeira frase da história, sem vinheta nem apresentação;
- terminar com corte seco no ápice (frase de impacto ou pico da risada), sem pedido de inscrição nem tela final;
- 1 a 3 cortes para a reação do apresentador nos picos; no humor, tela dividida;
- tirar respiros e silêncios, salvo a pausa que faz parte do suspense;
- sem efeitos sonoros de meme e sem emoji na tela;
- palavrão censurado com @ na legenda (`m@t@r`), sem bipe no áudio.

**Saída da onda 1:** `garimpo.json` com ~30 trechos (contrato em 5.2) e uma lista para o dono aprovar: título,
nota, gancho proposto e link do trecho no YouTube com `&t=`.

### 2.2 Os 3 primeiros segundos (o gancho)

A ordem do corte editado:

| Tempo | O que acontece | Regra |
|---|---|---|
| 0,0 s | Primeiro quadro já com rosto falando + **texto do gancho** | Sem vinheta, sem logo, sem tela preta. |
| 0–3 s | **Cold open:** a frase mais forte do trecho (2,5 a 6 s) | Cortada no auge, antes de responder. Riser ou whoosh por baixo. |
| ~3 s | Transição curta (flash branco de 2 quadros + whoosh) | Volta ao começo do contexto. |
| meio | Contexto até a resposta | Pausas cortadas e mudança visual a cada 2 a 4 s (zoom de impacto, imagem, palavra destacada). |
| fim | **Desfecho** + a última frase emendando na primeira | Vira loop. Sem "se inscreva" falado. |

**O texto do gancho:**
- até 7 palavras, caixa alta, 2 linhas no máximo, no terço de cima;
- some quando entra a legenda;
- abre uma pergunta que o vídeo **responde**. Gancho que o vídeo não paga derruba a retenção e é enganoso;
- formas que funcionam:
  - consequência: "ELE PERDEU TUDO EM 3 MESES";
  - segredo: "NINGUÉM TE CONTA ISSO SOBRE ACADEMIA";
  - contraste: "SAIU DA CADEIA E VIROU EMPRESÁRIO";
  - número: "R$ 40 MIL NUM ÚNICO ERRO".
- proibido:
  - nome do convidado como gancho (o público nacional não o conhece);
  - dois-pontos (título com dois-pontos tem mediana 7, contra 31 sem);
  - palavrão;
  - promessa de dinheiro fácil.

**Prompt do Gemini (um por trecho aprovado).** Entrada: a transcrição do trecho com tempo por palavra.

```text
Você edita shorts para um canal brasileiro de cortes de podcast. O público não conhece o convidado.
Devolva JSON com:
- gancho_texto: até 7 palavras, caixa alta, que abre uma pergunta que o trecho responde. Sem dois-pontos,
  sem nome próprio, sem palavrão.
- cold_open: a frase LITERAL mais forte do trecho, 2,5 a 6 s, que pare antes da resposta.
- inicio_contexto: a frase LITERAL onde a história começa.
- desfecho: a frase LITERAL que responde ao gancho.
- enfases: até 6 palavras LITERAIS para zoom de impacto.
- imagens: até 3 momentos {citacao LITERAL, tipo: "convidado"|"logo"|"banco"|"ia", busca_en: termos em inglês}.
  "ia" só para ideia abstrata; nunca pessoa, marca ou lugar real.
- titulo: até 60 caracteres, mesma promessa do gancho, sem dois-pontos.
Se o trecho não tem desfecho dentro dele, devolva {"descartar": "motivo"}.
```

Saída esperada (exemplo de um trecho do Fora da Caixa sobre quebrar a empresa):

```json
{
  "gancho_texto": "ELE PERDEU TUDO EM 3 MESES",
  "cold_open": "eu olhei pro extrato e tinha 12 reais",
  "inicio_contexto": "a gente tinha acabado de abrir a segunda loja",
  "desfecho": "foi ali que eu aprendi a separar o meu dinheiro do da empresa",
  "enfases": ["12 reais", "segunda loja", "separar"],
  "imagens": [
    { "citacao": "tinha 12 reais", "tipo": "banco", "busca_en": "empty wallet bank statement" },
    { "citacao": "o meu sócio sumiu", "tipo": "ia", "busca_en": "empty office chair dramatic light" }
  ],
  "titulo": "Ele abriu a segunda loja e ficou com 12 reais"
}
```

As citações literais são localizadas nas palavras pelo mesmo casamento que o Contenta usa (`findQuoteSpan`, 60%
das palavras em ordem).

### 2.3 Imagens por contexto

O layout é o do b-roll do Contenta (EDIT-16): **tela dividida**. A imagem fica em cima, com zoom lento, e quem
fala fica embaixo. A fala nunca é cortada e o rosto nunca sai da tela.

**De onde vem cada imagem, em ordem de preferência:**

| # | Fonte | Quando | Onde está |
|---|---|---|---|
| 1 | **Foto do convidado** | Quando a fala é sobre a vida dele ("quando eu era criança", "minha primeira loja") e ele mandou foto | `agenda_convidados.foto_path` e `agenda_materiais` tipo `foto` |
| 2 | **Logo ou escudo** do que é citado | Clube, marca ou patrocinador que o próprio episódio cita | `agenda_materiais` tipo `logo`, escudos já usados nas artes |
| 3 | **Pexels** (foto ou vídeo curto) | Coisa concreta: lugar genérico, objeto, situação | API do Pexels, busca pelos termos `busca_en` |
| 4 | **IA** (Gemini) | Só ideia abstrata, sem pessoa, marca ou lugar real | igual ao Contenta hoje |

**Limites:**
- até 3 imagens por corte;
- 2,5 a 4 s cada, com pelo menos 6 s entre uma e outra;
- nenhuma nos 3 primeiros segundos (são do gancho) nem no último 1,5 s;
- **em tema sensível** (policial, violência, luto), imagem do banco **sem rosto**, porque a pessoa da foto não
  autorizou ser associada ao assunto;
- convidado sem foto enviada: usar um frame do próprio vídeo, nunca uma foto achada na internet.

### 2.4 Título, descrição e identidade

- **Título:** o do Gemini, revisado na lista de aprovação.
- **Descrição:** 1 linha com a promessa e o link do **episódio completo no canal principal**, que leva o público
  ao canal local. Depois `#shorts` e 2 hashtags do tema.
- **Identidade do canal de cortes:** legenda palavra a palavra com a palavra falada destacada, na fonte e na
  cor que o Design definir na onda 2. Não precisa ser igual à do principal. A marca PFC aparece só na faixa
  final de 1 s e na marca d'água discreta.

---

## 3. Regras de negócio, termos e LGPD

- **Conteúdo é do PFC.** As lives são do canal. O corte vai para outro canal do mesmo dono, sem problema de
  direito. A edição pesada (gancho, imagem, nova ordem) também afasta a regra de **conteúdo reutilizado** do
  YouTube.
- **Convidado.** O convidado aceitou aparecer no episódio, não num corte nacional com gancho forte. Na lista de
  aprovação, trecho com história sensível do convidado (prisão, doença, família) leva a marca
  **"pedir ok ao convidado"**. Pedido de retirada é atendido em até 48 h (privar o vídeo).
- **Foto do convidado.** Só a que ele mandou pelo /convidado ou que está nos materiais do episódio (D-1). Nada
  copiado do Instagram dele.
- **Pexels.** Licença gratuita, sem atribuição obrigatória. Proibido sugerir que a pessoa da foto endossa algo
  ou está ligada ao assunto (por isso a regra do tema sensível em 2.3). Guardar o id e o link da imagem usada.
- **Áudio.** Efeitos (whoosh, riser) só de biblioteca com licença livre ou da Biblioteca de áudio do YouTube.
  Sem música de terceiros.
- **Patrocinador.** O canal de cortes **não** entra nas entregas de patrocínio do quadro, porque a mídia vendida
  é local. Logo de patrocinador só aparece se ele for citado na fala (fonte 2 de 2.3).
- **Palavrão.** Bip (como nas coletâneas). Guardar o original.

---

## 4. Telas e estados

**Não se aplica no piloto.** A aprovação da onda 1 é uma página HTML gerada pelo script (lista com player do
trecho, nota, gancho e título), aberta localmente. A tela do garimpo no admin (`/admin/producao`, aba
"Garimpo") entra na spec da onda 4.

**Design entrega na onda 2:**
- estilo do texto do gancho, da legenda e da faixa final, com print de 1 quadro de cada;
- fonte e cores do canal de cortes;
- regra de posição: o gancho no terço de cima, sem invadir a área de interface do Shorts (nem os 15% de baixo
  nem a coluna da direita).

---

## 5. Dados e contrato

### 5.1 Visão geral

```
producao_lives / R2 ──▶ garimpo.mjs ──▶ garimpo.json ──▶ aprovação (HTML) ──▶ editar.py ──▶ MP4 9:16
                         (transcrição +                   (dono marca ✓)        (gancho, imagens,
                          Gemini nota)                                           legenda, bip)
                                                                                    │
YouTube Analytics ◀── medir.mjs ◀── social_posts (canal = 'cortes') ◀── R2 ◀───────┘
```

Arquivos de trabalho (vídeo baixado, transcrições, renders) ficam em `C:\Users\willi\Documents\cortes-magneticos\`,
fora do repo, como nas coletâneas. Os **scripts** ficam em `scripts/cortes/` (D-5).

### 5.2 Contrato (tipos)

```ts
/** Um trecho candidato do acervo (saída da onda 1). */
export type Trecho = {
  id: string;                 // `${youtubeId}-${inicioS}`
  youtubeId: string;          // live de origem no canal principal
  quadro: string;             // slug do quadro (fora-da-caixa, lado-a-lado-b, ...)
  convidadoId: string | null; // agenda_convidados.id, quando achado
  inicioS: number;            // borda conferida por transcrição
  fimS: number;
  nota: number;               // 0–10, pesos de 2.1
  notas: { nacional: number; comeco: number; desfecho: number; sozinho: number; emocao: number };
  tema: string;               // "comportamento", "policial", "virada", ...
  sensivel: boolean;          // pede ok ao convidado (seção 3)
  jaNoPrincipal: { videoId: string; views: number } | null;
  status: "candidato" | "aprovado" | "recusado" | "editado" | "publicado";
};

/** Plano de edição de um trecho aprovado (saída do prompt de 2.2). */
export type PlanoEdicao = {
  trechoId: string;
  ganchoTexto: string;
  coldOpen: Janela;
  inicioContexto: number;     // s, relógio do trecho
  desfecho: Janela;
  enfases: Janela[];
  imagens: Imagem[];
  titulo: string;
  descricao: string;
};

export type Janela = { inicioS: number; fimS: number; citacao: string };

export type Imagem = Janela & {
  fonte: "convidado" | "logo" | "pexels" | "ia";
  arquivo: string;            // caminho local do arquivo baixado/gerado
  origem: string | null;      // R2 path, URL do Pexels (com id) ou o prompt da IA
};

/** Uma medição por vídeo publicado (onda 3). */
export type Medicao = {
  trechoId: string;
  videoId: string;
  diasNoAr: 1 | 3 | 7 | 14;
  views: number;
  duracaoMediaS: number;      // averageViewDuration
  percentualVisto: number;    // averageViewPercentage
  inscritos: number;          // subscribersGained
  variante: "magnetico" | "contenta"; // ver 5.4
};
```

### 5.3 Publicação

Vale o caminho que já funciona para vídeo que não veio do Contenta (anúncio da Real Imóveis):
1. subir o MP4 no R2 em `producao/cortes-magneticos/<trechoId>.mp4`;
2. gerar um GET assinado de 7 dias;
3. inserir em `social_posts` com:
   - `platform = 'youtube'`;
   - `canal = 'cortes'` (coluna da migração 038);
   - `trial = false`;
   - `contenta_job_id = 'cortes-magneticos'` e `cut_file = <trechoId>`, para o índice único
     `(platform, contenta_job_id, cut_file)` impedir a mesma publicação duas vezes;
   - `created_by` = e-mail do dono.

Ritmo: os horários do canal de cortes (10h, 14h e 18h), no máximo 3 por dia, nunca em lote. Com a D-12, 4 por dia
(10h, 13h, 16h e 19h), com pelo menos 90 min de distância de qualquer outro post do canal.

**Título e descrição no PFC Cortes:**
- título: frase comum, sem caixa alta, que conta o conflito e esconde o desfecho, de preferência com pergunta
  ("Dentista se deu bem atendendo mendigo?");
- descrição: 1 linha do caso, `Episódio completo: <link do principal>` e 3 hashtags (`#podcast`, convidado, tema);
- tags: nome do canal, convidado e tema. **Nenhuma migração
nova no piloto.**

### 5.4 Medição e comparação

- **Linha de base (onda 0):**
  - shorts do principal dos últimos 60 dias, separados em com e sem cold open (o `meta.json` do Contenta tem
    `coldOpen` por corte);
  - os primeiros shorts nacionais que o auto-youtube mandar ao canal de cortes, que são a variante `contenta`.
- **Variante `magnetico`:** os cortes do piloto. Meta: **percentual visto maior que o da variante `contenta`**
  e mediana de views 2x maior aos 7 dias.
- **Leitura:** `medir.mjs` com o refresh token do canal de cortes (`yt_refresh_token_cortes`), em 1, 3, 7 e 14
  dias. O OAuth do hub já pede `yt-analytics.readonly` (`youtube-api.ts`), então o token do canal de cortes
  serve para isso.
- **Teste por parte da edição:** nos 10 primeiros, metade com o texto do gancho e metade sem, para saber se o
  texto paga o esforço. O resto da edição é igual nas duas metades.
- **Próxima leva (D-9 e D-10):** resultados separados por formato (`humor` e `causo`). Nos causos, três braços:
  `gancho` (texto só no início), `sem-gancho` e `manchete` (faixa fixa, sem legenda).

### 5.5 Custo

| Item | Custo |
|---|---|
| Gemini (nota de ~100 h de áudio + plano por trecho) | baixo; mesma chave do hub |
| Pexels | grátis (limite de 200 buscas/h) |
| IA de imagem | ≤ 1 por corte, quando não houver alternativa |
| Render | local (ffmpeg + PIL), sem custo de Modal |
| Cota do YouTube | 1.600 por upload, a mesma cota de 10.000/dia dos dois canais. Com 3 do piloto + 3 do auto-youtube no canal de cortes + 2 no principal = 12.800, **passa da cota**. No piloto, os cortes magnéticos **substituem** os nacionais do auto-youtube nos dias em que saem. |
| Cota com a D-12 | 10.000 ÷ 1.600 = **6 uploads por dia no total**, somando os dois canais (9.600; sobram 400 para leituras e capas). O auto-youtube do principal sobe até 4 por dia em dia de gravação (1–2 no recesso), então 6 magnéticos (9.600) só cabem em dia sem upload no principal. Decisão (D-12): **4 magnéticos + 2 do principal** = 9.600 por dia. Conferir no console do Google Cloud o custo atual de `videos.insert`. |

---

## 6. Plano de tela

**Não se aplica no piloto** (ver 4). Na onda 4, a tela do garimpo e da aprovação entra em `/admin/producao`, com
spec própria.

---

## 7. Critérios de aceite

**Onda 0 · Base**
- [ ] Spec aprovada pelo dono (comentário "aprovado" no PR ou na PROD-130).
- [ ] Canal de cortes criado e conectado em /admin/producao/config (`yt_channel_cortes` preenchido).
- [ ] Chave do Pexels (ou da alternativa, ver 8.3) em `PEXELS_API_KEY` no `.env.local`.
- [ ] Linha de base registrada: mediana de views e percentual visto dos shorts com e sem cold open (60 dias).

**Onda 1 · Seleção**
- [ ] `garimpo.json` com ≥ 30 trechos de nota ≥ 7, de pelo menos 3 quadros, sem nenhum tema de D-7, todos de lives de 2026 (D-6).
- [ ] Bordas de cada trecho conferidas por transcrição (nenhuma começa ou termina no meio de palavra).
- [ ] Página de aprovação aberta pelo dono, com ≥ 15 trechos aprovados.

**Onda 2 · Edição**
- [ ] 10 cortes renderizados em 9:16, 1080x1920, 30 a 45 s (máx. 60 s quando o desfecho exigir).
- [ ] Em todos: rosto e texto do gancho no primeiro quadro, cold open antes do contexto e loop no fim.
- [ ] Nenhuma imagem de IA com pessoa, marca ou lugar real; nenhuma imagem com rosto em tema sensível.
- [ ] A origem de cada imagem está registrada (`Imagem.origem`).
- [ ] O dono assistiu e aprovou os 10.

**Onda 3 · Publicar e medir**
- [ ] 10 cortes publicados no canal de cortes, no máximo 3 por dia, nos horários da fila.
- [ ] Medição em 1, 3, 7 e 14 dias de cada um, comparada com a variante `contenta`.
- [ ] Relatório de uma página: o que ganhou, o que não fez diferença, o que vai para o Contenta.

**Onda 4 · Contenta**
- [ ] Spec EDIT-nn aberta no repo do Contenta só com o que ganhou na onda 3.

---

## 8. Fora do escopo, riscos e dependências

### 8.1 Ondas e tarefas (criar no PROD após a aprovação)

| Onda | Tarefa | Time |
|---|---|---|
| 0 | Criar e conectar o canal de cortes | **dono** (`owner-action`) |
| 0 | Conseguir a chave do Pexels | **dono** (`owner-action`) |
| 0 | Linha de base com e sem cold open | Dados |
| 1 | `scripts/cortes/garimpo.mjs`: transcrição + nota | Dados |
| 1 | Critérios e revisão dos 30 trechos | Marketing |
| 2 | Estilo do gancho, da legenda e da faixa final | Design |
| 2 | `scripts/cortes/editar.py`: render com gancho, imagens e bip | Pipeline |
| 3 | Publicar pela fila e `medir.mjs` | Dados |
| 4 | Spec EDIT-nn no Contenta | Tech lead |

### 8.2 Fora do escopo
- Tela no admin (onda 4).
- Mudar o auto-youtube, além de pausar os nacionais nos dias do piloto (5.5).
- Instagram e TikTok.
- Monetização do canal de cortes. O canal novo começa do zero e não herda o YPP do principal.

### 8.3 Riscos e dependências

| Risco | O que fazer |
|---|---|
| **O Pexels parou de emitir chaves** (motivo de o Contenta trocar para IA, comentário em `broll.ts`) | O dono tenta em pexels.com/api. Se não sair, a alternativa é o Pixabay (API grátis, licença parecida); a fonte 3 de 2.3 vira "banco" com qualquer dos dois. |
| Canal de cortes não conectado até a onda 3 | As ondas 1 e 2 não dependem dele. A onda 3 espera. |
| yt-dlp bloqueado ("not a bot") depois de ~4 lives | Usar primeiro os cortes longos do Contenta no R2 e a cache `cache/yt/` das coletâneas. Baixar no máximo 3 lives por dia. |
| Gancho que não paga (clickbait) | A lista de aprovação mostra gancho e desfecho lado a lado; o dono recusa se não bater. |
| Convidado incomodado com corte nacional | Marca "pedir ok" em trecho sensível; retirada em 48 h (seção 3). |
| Cota do YouTube | Ver 5.5. |
| Coletâneas (até 11/01) usam o mesmo acervo | Não usar trecho que já está numa curadoria das coletâneas (`coletaneas-2026-12/curadoria/*.json`). |

### 8.4 Perguntas ao dono
- **P-1.** Qual o nome do canal de cortes? Já existe a conta de marca?
