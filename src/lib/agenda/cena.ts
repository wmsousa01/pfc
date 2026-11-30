import "server-only";
import sharp from "sharp";
import { renderWithRefs, type AspectRatio, type ImagemRef } from "@/lib/producao/gemini";
import type { QuadroId, QuadroTheme } from "@/lib/producao/quadros";
import type { Headline } from "@/lib/producao/store";
import { TZ, WEEKDAYS, brtDate } from "./store";

/**
 * Arte desenhada pelo Gemini a partir das fotos reais, no padrão dos
 * "PROMPT MASTER" que a equipe usava no ChatGPT: estúdio cinematográfico
 * azul × âmbar, apresentador à esquerda e convidado à direita, headline
 * gigante embaixo, selo AO VIVO com data e hora.
 *
 * Lições das thumbs dos cortes (ver src/lib/producao/prompt.ts): o prompt diz
 * exatamente quantas pessoas existem e quem é quem, e o logo só é citado
 * quando vai junto — senão o modelo inventa gente e desenha logo falso.
 */

export type Img = { buf: Buffer; mime: string };
/** `img` null: a pessoa não tem foto própria e aparece nos frames do episódio. */
/**
 * `marca`: o convidado é clube ou empresa e `img` é o logo dele (a foto do
 * perfil é o escudo). Vai como logotipo no lugar do convidado; chamado de
 * "fotografia", o modelo inventava uma pessoa com a camisa do time.
 */
export type PessoaCena = {
  nome: string;
  papel: string;
  host: boolean;
  img: Img | null;
  marca?: boolean;
  semNome?: boolean;
  /** Material de logo que virou a imagem da marca: não vai de novo como referência. */
  logoMaterialId?: string;
};
// `semNome`: pessoa que só existe nos frames (PFC Visita sem apresentador
// cadastrado, ou o dono do lugar quando o convidado é a marca). Entra
// recortada do frame, sem identificação escrita.
export type RefCena = { legenda: string; img: Img };

export type CenaInput = {
  quadro: QuadroTheme;
  inicio: string;
  /** Chamada do dia: "HOJE" no lugar do dia da semana. */
  hoje: boolean;
  pessoas: PessoaCena[];
  logo: Img | null;
  refs: RefCena[];
  headline: Headline;
  topicos: string | null;
  sub: string | null;
  cena: string | null;
  tema: string | null;
  /** Frames do próprio episódio gravado (PFC Visita): as pessoas reais e o lugar. */
  frames: Img[];
  /** Episódio gravado estreia no YouTube, não é ao vivo. */
  gravado: boolean;
  /**
   * Frame que vira a foto base (pessoas sem foto própria, só no vídeo): a arte
   * edita o frame em vez de recompor a cena. Recortadas e reposicionadas, as
   * pessoas mudavam de pose e o modelo redesenhava os rostos.
   */
  baseFrame?: Img;
};

/** Identidade de cada quadro nas artes da equipe. */
const ESTILO: Record<QuadroId, string> = {
  "fora-da-caixa":
    "Fundo azul-marinho e preto profundo, reflexos azul elétrico e ciano, iluminação âmbar e dourada nas laterais, textos brancos e dourados, contraste elevado. Atmosfera de estúdio de podcast premium.",
  "lado-a-lado-b":
    "LADO ESQUERDO azul elétrico (navy profundo, reflexos ciano, linhas luminosas) e LADO DIREITO laranja/âmbar quente, com uma transição diagonal entre os dois universos — a identidade Lado A × Lado B. Textos brancos e laranja intenso.",
  "pfc-news":
    "Telejornal moderno: newsroom contemporânea com grandes painéis digitais, mapas e elementos gráficos ABSTRATOS (sem texto legível), linhas luminosas azuis, detalhes laranja/âmbar, reflexos realistas. Urgência, credibilidade e autoridade jornalística. Textos brancos; horário em faixa laranja/amarela.",
  "pfc-visita":
    "Luz natural quente com faixas verticais de luz verde-esmeralda e bokeh verde suave; fundo escuro, textos brancos e verdes.",
  "tateios-escolares":
    "Faixas de luz azul-celeste e bokeh ciano suave, clima mais leve e amigável; fundo escuro, textos brancos e azul-celeste.",
  "pfc-esporte-clube":
    "Clube esportivo: fundo verde-floresta profundo com rede de alambrado em losangos desfocada, faixas laterais de luz verde e luz principal creme quente. Textos creme e brancos, tipografia de escudo esportivo. Energia de vestiário e arquibancada local.",
  "pfc-papo-fit":
    "Editorial esportivo cinematográfico: fundo preto profundo (#090909) e grafite (#242424), amarelo #FFCC00 em destaques e em uma ou duas diagonais discretas, muito espaço negativo e composição assimétrica. Contraste controlado, sombras profundas, tons de pele naturais. Textos brancos e amarelos; headline em caixa alta condensada, pesada e em itálico. Sem neon, brilhos, cromados, partículas, 3D ou elementos genéricos de academia.",
};

const PRESERVAR = `PRESERVAÇÃO ABSOLUTA DAS PESSOAS (prioridade máxima, acima de qualquer estilo)
Trate cada fotografia como um recorte colado na arte, não como inspiração: os rostos são os da foto, não um redesenho.
- Rosto, olhos, nariz, boca, formato da cabeça, linha do cabelo, barba, rugas, marcas e textura de pele exatamente como na foto. Nada de pele lisa, olhos maiores, queixo afinado ou rosto rejuvenescido.
- A luz do rosto continua a da foto original: o color grading e a luz de recorte do cenário tocam só o contorno da silhueta e o fundo, nunca remodelam o rosto.
- Mesmo ângulo de cabeça e mesma expressão da foto; não vire o rosto para encaixar na composição — ajuste a composição à pessoa.
- Não reconstruir nem "melhorar" rostos (sem AI face enhancement); não alterar expressão, idade, cabelo, barba, óculos, tatuagens, tom de pele, roupas ou acessórios.
- Não deformar mãos, braços ou proporções; não criar pessoas parecidas: são estas pessoas.
- Não adicionar nenhuma outra pessoa, nem ao fundo, nem silhueta reconhecível. Não repetir a mesma pessoa.`;

const PROIBIDO = `PROIBIDO
- Texto além do listado em TEXTOS OBRIGATÓRIOS; manchetes falsas, marcas d'água, nomes de patrocinadores.
- Repetir um texto: cada item de TEXTOS OBRIGATÓRIOS aparece uma única vez na arte.
- Logotipos inventados ou redesenhados.
- Erros de ortografia: confira cada acento, cedilha e ponto de interrogação.
- Visual genérico de IA, HDR exagerado, pele plastificada, aparência de ilustração.`;

/** "QUINTA" / "29/10" / "19H30" */
function partesData(iso: string) {
  const d = new Date(iso);
  const wd = WEEKDAYS[new Date(`${brtDate(d)}T12:00:00-03:00`).getUTCDay()];
  const dia = d.toLocaleDateString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
  const [hh, mm] = d.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).split(":");
  return { wd, dia, hora: `${hh}H${mm === "00" ? "" : mm}` };
}

/** "SEGUNDA-FEIRA" (sábado e domingo não têm "-feira"). */
export function diaCompleto(iso: string): string {
  const { wd } = partesData(iso);
  return (wd === "sábado" || wd === "domingo" ? wd : `${wd}-feira`).toUpperCase();
}

export function chamada(iso: string, hoje: boolean): { dia: string; hora: string } {
  const p = partesData(iso);
  return { dia: `${hoje ? "HOJE" : p.wd.toUpperCase()} • ${p.dia}`, hora: `ÀS ${p.hora}` };
}

type FormatoCena = "feed" | "story" | "thumb";

const FORMATO: Record<FormatoCena, { aspect: AspectRatio; w: number; h: number; texto: string }> = {
  feed: { aspect: "4:5", w: 1080, h: 1350, texto: "Instagram Feed vertical 4:5. Margens de segurança de 60 px; tipografia grande e legível no celular." },
  story: {
    aspect: "9:16",
    w: 1080,
    h: 1920,
    texto:
      "Story/Reels/TikTok vertical 9:16. Os 14% de cima e os 18% de baixo ficam cobertos pela interface do app: nenhum texto, logo ou rosto nessas faixas — nelas o mesmo cenário continua, sem emenda nem faixa de outra cor.",
  },
  thumb: { aspect: "16:9", w: 1280, h: 720, texto: "Thumbnail do YouTube horizontal 16:9, alto CTR, margem de segurança de 60 px, legível em tela pequena." },
};

function quadroNome(t: QuadroTheme) {
  return t.name === "Fora da Caixa" ? "PFC — PAPO FORA DA CAIXA" : `${t.name.toUpperCase()} — PFC | PAPO FORA DA CAIXA`;
}

/** Monta o prompt e a lista de imagens na ordem em que o prompt cita. */
function montar(c: CenaInput, f: FormatoCena): { prompt: string; refs: ImagemRef[] } {
  const refs: ImagemRef[] = [];
  const add = (legenda: string, img: Img) => {
    refs.push({ legenda, data: img.buf, mime: img.mime });
    return refs.length;
  };

  const marcas = c.pessoas.filter((p) => p.marca);
  const hosts = c.pessoas.filter((p) => p.host);
  const convidados = c.pessoas.filter((p) => !p.host);
  const solo = c.pessoas.length === 1;
  // O logo do convidado ocupa o lugar dele na composição, mas não conta como pessoa.
  const n = c.pessoas.length - marcas.length;
  const marcaTxt = marcas.map((m) => m.nome).join(" e ");
  // Com alguém do lugar nos frames, o logo vai junto dele; sem ninguém, ocupa o lugar do convidado.
  const marcaNoLugar = marcas.length > 0 && !c.pessoas.some((p) => !p.host && !p.marca);
  // Estreia de quadro sem apresentador cadastrado: a arte é só o logo do quadro e os textos.
  const semGente = c.pessoas.length === 0 && c.frames.length === 0;
  // Só apresentadores, mais de um (estreia sem convidado): lado a lado, na ordem das imagens.
  const soHosts = convidados.length === 0 && hosts.length > 1;
  const rotulo = (p: PessoaCena) =>
    p.semNome ? (p.host ? (hosts.length > 1 ? `o ${p.nome.toLowerCase()}` : "o apresentador") : "o convidado") : p.nome;

  const baseI = c.baseFrame ? add("FOTO BASE — frame real do episódio gravado: as pessoas reais, onde e como estão.", c.baseFrame) : null;
  const framesI = baseI ? [] : c.frames.slice(0, 3).map((fr) => add("FRAME DO EPISÓDIO GRAVADO — as pessoas reais e o lugar.", fr));
  const nosFrames = framesI.length ? `IMAGEM ${framesI.join(", ")}` : null;

  // Posições: apresentador(es) à esquerda, convidado(s) à direita. Sozinho, à direita com o texto à esquerda.
  // Na foto base as pessoas já estão lá: só os logos entram como imagem.
  const descPessoas = c.pessoas.filter((p) => !baseI || p.marca).map((p) => {
    const lado = solo
      ? "à DIREITA, grande, da cintura ou do peito para cima"
      : soHosts
        ? hosts.indexOf(p) === 0
          ? "à ESQUERDA"
          : hosts.indexOf(p) === hosts.length - 1
            ? "à DIREITA, no mesmo plano e na mesma escala de quem está à esquerda"
            : "no CENTRO, no mesmo plano e na mesma escala dos outros"
      : p.host
        ? "à ESQUERDA"
        : f === "story"
          ? "à DIREITA, no mesmo plano e na mesma escala de quem está à esquerda"
          : "à DIREITA, em primeiro plano, com presença dominante";
    if (p.marca) {
      const i = add(`LOGOTIPO de ${p.nome} (convidado: clube/empresa — NÃO é uma pessoa).`, p.img!);
      return `- IMAGEM ${i}: logotipo de ${p.nome} — ${p.papel}. ${p.nome} é um clube/empresa, NÃO uma pessoa: o logotipo, grande e fiel à imagem, ${marcaNoLugar ? `ocupa o lugar do convidado ${lado}` : "fica em destaque ao lado do convidado, junto do nome"}. Não desenhar nenhuma pessoa para representá-lo, nem ninguém com o uniforme ou o escudo dele.`;
    }
    if (!p.img) return `- ${p.nome} — ${p.papel}: sem foto própria; é ${p.host ? "o apresentador" : "o convidado (o dono ou responsável pelo lugar)"} que aparece nos frames do episódio (${nosFrames}). Recorte dele dos frames. Posicionar ${lado}.`;
    if (p.semNome) {
      const i = add(`FOTOGRAFIA ${p.host ? "do apresentador" : "do convidado"} (recorte do frame do episódio).`, p.img);
      return `- IMAGEM ${i}: ${p.host ? rotulo(p) : `o convidado, responsável pelo ${marcaTxt || "lugar"}`}. Posicionar ${lado}.`;
    }
    const i = add(`FOTOGRAFIA de ${p.nome} (${p.host ? "apresentador" : "convidado"}).`, p.img);
    return `- IMAGEM ${i}: ${p.nome} — ${p.papel}. Posicionar ${lado}.`;
  });
  const logoI = c.logo ? add(`LOGOTIPO OFICIAL do ${c.quadro.name}. Usar exatamente como está.`, c.logo) : null;
  const refsI = c.refs.map((r) => `- IMAGEM ${add(r.legenda, r.img)}: ${r.legenda}`);

  const { dia, hora } = chamada(c.inicio, c.hoje);
  const h = c.headline;
  const headline = [h.l1, h.l2, h.l3].filter(Boolean).join(" / ");

  const textos: string[] = [];
  if (f === "thumb") {
    textos.push(`HEADLINE em ${h.l3 ? "três" : "duas"} linhas: ${[h.l1, h.l2, h.l3].filter(Boolean).map((l) => `"${l}"`).join(" / ")}`);
  } else {
    textos.push(`HEADLINE: ${[h.l1, h.l2, h.l3].filter(Boolean).map((l) => `"${l}"`).join(" / ")}`);
    textos.push(c.gravado ? `SELO VERMELHO LUMINOSO: "▶ ESTREIA"` : `SELO VERMELHO LUMINOSO: "● AO VIVO"`);
    textos.push(`DATA: "${dia}"`);
    textos.push(`HORÁRIO: "${hora}"`);
    textos.push(`"NO YOUTUBE" com o ícone vermelho oficial do YouTube`);
    if (!solo || convidados.length)
      for (const p of c.pessoas.filter((x) => !x.semNome))
        textos.push(
          `IDENTIFICAÇÃO${p.marca ? ` (${baseI ? "junto do convidado, à direita na foto base" : "embaixo do logotipo"}, não de uma pessoa)` : baseI ? ` (junto da pessoa ${p.host ? "da esquerda" : "da direita"} na foto base)` : ""}: "${p.nome.toUpperCase()}" e, menor, "${p.papel.toUpperCase()}"`
        );
    if (c.topicos) textos.push(`TÓPICOS (linha abaixo da headline): "${c.topicos.toUpperCase()}"`);
    if (c.sub) textos.push(`FRASE DE APOIO (menor, abaixo dos tópicos): "${c.sub.toUpperCase()}"`);
  }
  if (!c.logo) textos.push(`NOME DO PROGRAMA em texto simples no topo: "${c.quadro.name.toUpperCase()}" (sem desenhar símbolo nem logotipo)`);

  // Story com 2+ pessoas: cada uma na sua faixa vertical, para ninguém ficar atrás de ninguém.
  const gente = c.pessoas.filter((p) => !p.marca);
  const faixas =
    gente.length === 2
      ? `${rotulo(gente[0])} ocupa só a metade ESQUERDA da arte e ${rotulo(gente[1])} só a metade DIREITA`
      : `cada pessoa ocupa só a sua faixa vertical (1/${gente.length} da largura), da esquerda para a direita: ${gente.map(rotulo).join(", ")}`;
  const semGenteComp =
    f === "thumb"
      ? `COMPOSIÇÃO 16:9 SEM PESSOAS
- Logotipo oficial grande, à direita ou no centro-direita, como protagonista da arte, integrado ao cenário com luz e sombra.
- Headline gigante à esquerda, tipografia pesada, condensada, ocupando quase toda a altura útil.
- SEM nomes, SEM data, SEM horário, SEM tópicos nesta versão.`
      : `COMPOSIÇÃO SEM PESSOAS
- Logotipo oficial grande na metade de cima, como protagonista da arte, integrado ao cenário com luz e sombra.
- Selo ${c.gravado ? "ESTREIA" : "AO VIVO"}, data, horário e "NO YOUTUBE" logo abaixo do logotipo, com destaque: quem vê entende em menos de 2 segundos o programa, o dia e o horário.
- Headline gigante na metade de baixo, ocupando 55% a 90% da largura; tópicos e frase de apoio logo abaixo.`;
  const composicao = semGente
    ? semGenteComp
    : baseI
    ? f === "thumb"
      ? `COMPOSIÇÃO 16:9 A PARTIR DA FOTO BASE
- As pessoas exatamente como na foto base, ocupando os ~60% de cima. Pode aproximar ou recortar o frame, sem mover ninguém.
${c.logo ? "- Logotipo oficial no alto, entre as cabeças ou no canto, sem cobrir rostos.\n" : ""}- Região inferior (~40%): a headline gigante sobre a parte de baixo da foto (mesa, balcão), tipografia pesada, condensada e tridimensional, ocupando quase toda a largura útil.
- SEM nomes, SEM data, SEM horário, SEM tópicos nesta versão.`
      : `COMPOSIÇÃO A PARTIR DA FOTO BASE
- As pessoas da foto base numa faixa no meio da arte, inteiras, lado a lado como estão na foto. Para preencher o formato vertical, estenda o próprio lugar da foto para cima e para baixo, sem emenda, em vez de mover as pessoas.
${c.logo ? "- Logotipo oficial no topo, centralizado.\n" : ""}- Acima das pessoas: selo ${c.gravado ? "ESTREIA" : "AO VIVO"}, data, horário e "NO YOUTUBE". Abaixo: headline gigante, tópicos e frase de apoio. Nada cobre os rostos.
- Identificação discreta junto de cada pessoa.`
    : f === "thumb"
      ? `COMPOSIÇÃO 16:9
- Região superior (~60%): ${marcaNoLugar ? `o apresentador à esquerda e o logotipo de ${marcaTxt} grande à direita, no lugar do convidado (sem pessoa desse lado)` : solo ? "a pessoa grande à direita" : "as pessoas lado a lado, rostos grandes, nítidos e expressivos"}; fundo de estúdio desfocado.
${c.logo ? "- Logotipo oficial na região superior central, entre as pessoas.\n" : ""}- Região inferior (~40%): a headline gigante, tipografia pesada, condensada e tridimensional, ocupando quase toda a largura útil.
- SEM nomes, SEM data, SEM horário, SEM tópicos nesta versão.`
      : solo
        ? `COMPOSIÇÃO
- A pessoa domina o lado DIREITO; a headline e a chamada dominam o lado ESQUERDO.
${c.logo ? "- Logotipo oficial no canto superior esquerdo.\n" : ""}- "${hora.replace("ÀS ", "")}" e o dia com enorme destaque: a pessoa precisa entender em menos de 2 segundos o programa, o dia e o horário.`
        : `COMPOSIÇÃO
- ${hosts.length && convidados.length ? "Apresentador à esquerda, convidado à direita" : soHosts ? "Os apresentadores lado a lado" : "As pessoas lado a lado"}, enquadramento cinematográfico de meio corpo, rostos grandes na metade de cima.${marcaNoLugar ? ` O convidado é o logotipo de ${marcaTxt}, grande, sem nenhuma pessoa desse lado.` : ""}
${c.logo ? "- Logotipo oficial no topo, centralizado.\n" : ""}- Selo ${c.gravado ? "ESTREIA" : "AO VIVO"}, data, horário e "NO YOUTUBE" na região central, entre as pessoas, sem cobrir rostos.
- Identificação de cada pessoa ao lado dela, discreta, sem disputar com a headline.
- Headline gigante na metade de baixo, ocupando 55% a 90% da largura, sem cobrir rostos; tópicos logo abaixo.${
            f === "story" && n >= 2
              ? `
- PESSOAS SEPARADAS, LADO A LADO, NENHUMA NA FRENTE DA OUTRA: ${faixas}, com uma faixa estreita do cenário visível entre os corpos, de cima a baixo. Nenhuma parte de uma pessoa (ombro, braço, cabeça, objeto na mão) entra na faixa da outra nem passa na frente dela. Todas no mesmo plano, na mesma escala e com os olhos na mesma altura, de meio corpo (da cintura para cima), de frente para a câmera, com a cabeça inteira dentro da arte e folga até as bordas: nenhum rosto cortado.`
              : ""
          }`;

  const prompt = `ARTE PROMOCIONAL CINEMATOGRÁFICA PREMIUM — ${quadroNome(c.quadro)}
${f === "thumb" ? `Thumbnail ${c.gravado ? "do episódio" : "da live"} no YouTube` : c.gravado ? "Divulgação da estreia do episódio gravado no YouTube" : "Divulgação do episódio ao vivo no YouTube"}${c.tema ? `, tema: ${c.tema}` : ""}.

FORMATO
${FORMATO[f].texto}
A arte ocupa a tela inteira, de borda a borda: sem faixas vazias, molduras ou barras.

${
  semGente
    ? `PESSOAS — NENHUMA. A arte não tem pessoa alguma: nada de rosto, corpo, mão, silhueta ou sombra de gente, nem ao fundo. Não invente apresentador nem convidado.`
    : baseI
    ? `PESSOAS — as ${n} pessoas da FOTO BASE (IMAGEM ${baseI}), e só elas: ${n === 2 ? "à esquerda o apresentador, à direita o convidado" : "como estão na foto"}.
É uma EDIÇÃO da foto base, não uma cena nova. Cada pessoa fica EXATAMENTE como na foto: mesma posição entre elas, pose, ângulo da cabeça, direção do olhar, expressão, mãos e roupas. Não reposicionar, não virar ninguém para a câmera, não redesenhar rostos. Ignore quem aparece ao fundo da foto, desfocado ou cortado pela borda.
${descPessoas.length ? `${descPessoas.join("\n")}\n` : ""}`
    : `PESSOAS — exatamente ${n} ${n === 1 ? "pessoa" : "pessoas"} na arte, nem mais nem menos:
${descPessoas.join("\n")}`
}
${nosFrames ? `
FRAMES DO EPISÓDIO (${nosFrames}): imagens reais do episódio gravado. O cenário parte do lugar real que eles mostram (fachada, salão, produtos), com o tratamento cinematográfico abaixo. As pessoas dos frames são as mesmas das fotografias: os rostos vêm das fotografias, sem misturar nem inventar.
` : ""}${semGente ? "" : PRESERVAR}
${logoI ? `\nLOGOTIPO: IMAGEM ${logoI}. Preservar símbolo, tipografia, cores e proporções; não redesenhar nem criar outra versão. Só integrar com luz e sombra suaves.` : "\nNão há logotipo enviado: não desenhe nenhum símbolo ou logo."}
${refsI.length ? `\nREFERÊNCIAS DO EPISÓDIO (use como elementos do cenário, sem copiar textos delas):\n${refsI.join("\n")}` : ""}

IDENTIDADE VISUAL
${ESTILO[c.quadro.id]}
Color grading cinematográfico no cenário: pretos densos, sombras navy, profundidade de campo.${semGente ? "" : " Nas pessoas, só um leve recorte de luz âmbar no contorno; pele com a textura e o tom da fotografia."}

CENÁRIO
${baseI ? "O lugar real da foto base, reconhecível, com o tratamento acima: escurecer, desfocar o fundo e aplicar a luz do quadro. Elementos do tema só nas áreas estendidas.\n" : ""}${c.cena ? `${c.cena}\n` : ""}Elementos do tema no segundo plano, desfocados, sem competir com ${semGente ? "o logotipo" : "rostos"} e headline. Telas e documentos só com grafismos abstratos, sem texto legível.

${composicao}

TEXTOS OBRIGATÓRIOS — escrever exatamente assim, em maiúsculas, e nada além disso:
${textos.map((t) => `- ${t}`).join("\n")}
Headline: tipografia sans-serif condensada extrabold, acabamento metálico; ${c.quadro.id === "lado-a-lado-b" ? "primeira linha branco quente, linha de destaque laranja intenso" : c.quadro.id === "pfc-news" ? "branco com destaque amarelo/laranja" : c.quadro.id === "pfc-papo-fit" ? "primeira linha branca, linha de destaque amarelo #FFCC00, em itálico, sem acabamento metálico" : "primeira linha branco metálico, linha de destaque dourado/âmbar"}, sombra profunda e leve profundidade 3D. Headline completa: ${headline}.

${PROIBIDO}

REVISÃO ANTES DE ENTREGAR
${f === "thumb" ? "" : `✓ "${dia}" e "${hora}" exatamente assim — não troque o dia da semana nem a data.\n`}${semGente ? "✓ Nenhuma pessoa na arte; o logotipo do quadro fiel à imagem enviada." : `✓ ${n} ${n === 1 ? "pessoa" : "pessoas"}${baseI ? ", na mesma pose e posição da foto base" : ""}, os rostos idênticos às fotografias: quem conhece a pessoa a reconhece na hora, sem cara de IA.`}
✓ Ortografia perfeita.`;

  return { prompt, refs };
}

/** Redimensiona para o tamanho final e comprime: Instagram só publica JPEG; a thumb do YouTube aceita até 2 MB. */
export async function jpegFinal(img: Buffer, w: number, h: number): Promise<Buffer> {
  const flat = await sharp(img).resize(w, h, { fit: "cover", position: "attention" }).png().toBuffer();
  for (const quality of [90, 82, 72]) {
    const out = await sharp(flat).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.length < 2_000_000) return out;
  }
  throw new Error("Arte acima de 2 MB mesmo comprimida.");
}

/**
 * Os três formatos, todos direto das fotos e em paralelo. Recompor a partir
 * do feed gerado (como a thumb fazia) copiava rostos que a IA já tinha
 * alterado e alterava de novo; no story, ainda encaixava o 4:5 com faixas
 * vazias em cima e embaixo.
 */
export async function gerarCenas(c: CenaInput): Promise<{ feed: Buffer; story: Buffer; thumb: Buffer }> {
  // Sem ninguém, a arte sai só com o logo do quadro (estreia antes de ter apresentador).
  // Com alguém sem foto, não: o modelo inventaria o rosto dele.
  const semGente = c.pessoas.length === 0 && c.frames.length === 0;
  if (!semGente && !c.pessoas.some((p) => p.img && !p.marca) && c.frames.length === 0) {
    throw new Error("Sem foto de ninguém: suba a foto do apresentador ou do convidado, ou tire frames do vídeo.");
  }
  if (semGente && !c.logo) {
    throw new Error("Sem foto de ninguém nem logo do quadro: suba o logo em Produção → Config ou a foto de alguém.");
  }
  // Gente que só existe no vídeo: a arte parte do frame marcado, com as pessoas onde estão.
  if (c.frames.length && c.pessoas.some((p) => !p.img && !p.marca)) c = { ...c, baseFrame: c.frames[0] };
  const um = async (f: FormatoCena) => {
    const { prompt, refs } = montar(c, f);
    const img = await renderWithRefs(prompt, refs, FORMATO[f].aspect);
    return jpegFinal(img, FORMATO[f].w, FORMATO[f].h);
  };
  const [feed, story, thumb] = await Promise.all([um("feed"), um("story"), um("thumb")]);
  return { feed, story, thumb };
}

// ---- Agenda da semana ----

export type CardSemana = {
  quadro: QuadroTheme;
  inicio: string;
  /** Arte aprovada do episódio (feed): a melhor referência de pessoas, logo e cenário. */
  arte: Img | null;
  /** Sem arte aprovada, as fotos e o logo vão direto. */
  pessoas: PessoaCena[];
  gravado: boolean;
  logo: Img | null;
  /** `marca`: o convidado é a empresa/clube (entra o logotipo, não uma pessoa). */
  convidados: { nome: string; papel: string; marca?: boolean; semFoto?: boolean }[];
  apresentadores: string[];
  headline: Headline;
  topicos: string | null;
};

/** Agenda da semana 3:4 (1080×1440): cabeçalho, um card por episódio, rodapé AO VIVO NO YOUTUBE. */
export async function gerarCenaSemana(cards: CardSemana[], logoPfc: Img | null, primeiroHoje: boolean): Promise<Buffer> {
  if (cards.length === 0) throw new Error("Nenhum episódio confirmado nesta semana.");
  const refs: ImagemRef[] = [];
  const add = (legenda: string, img: Img) => {
    refs.push({ legenda, data: img.buf, mime: img.mime });
    return refs.length;
  };
  const logoI = logoPfc ? add("LOGOTIPO OFICIAL PFC — PAPO FORA DA CAIXA.", logoPfc) : null;

  const linhasRevisao: string[] = [];
  const blocos = cards.map((k, idx) => {
    const p = partesData(k.inicio);
    const diaSemana = diaCompleto(k.inicio);
    const hojeAqui = primeiroHoje && idx === 0;
    const horario = `ÀS ${p.hora}`;
    const quem = k.convidados.length ? k.convidados.map((c) => c.nome).join(" E ") : null;
    linhasRevisao.push(`${p.dia} — ${diaSemana} — ${p.hora} — ${k.quadro.name.toUpperCase()}${quem ? ` COM ${quem.toUpperCase()}` : ""}`);

    const imgs: string[] = [];
    if (k.arte) imgs.push(`IMAGEM ${add(`ARTE ORIGINAL do episódio ${k.quadro.name} de ${p.dia} — referência de pessoas, logotipo e cenário.`, k.arte)} (arte original do episódio: use as pessoas, o logotipo e o clima dela)`);
    else {
      for (const pe of k.pessoas.filter((x): x is PessoaCena & { img: Img } => !!x.img)) imgs.push(
          pe.marca
            ? `IMAGEM ${add(`LOGOTIPO de ${pe.nome} (convidado — clube/empresa, NÃO é uma pessoa) — card ${idx + 1}.`, pe.img)} (logotipo de ${pe.nome}, sem desenhar pessoa para representá-lo)`
            : `IMAGEM ${add(`FOTOGRAFIA de ${pe.nome} (${pe.host ? "apresentador" : "convidado"}) — card ${idx + 1}.`, pe.img)} (${pe.nome}, ${pe.papel})`
        );
      if (k.logo) imgs.push(`IMAGEM ${add(`LOGOTIPO OFICIAL do ${k.quadro.name}.`, k.logo)} (logotipo do ${k.quadro.name})`);
    }
    const h = [k.headline.l1, k.headline.l2, k.headline.l3].filter(Boolean).join(" ");
    return `CARD ${idx + 1} — ${k.quadro.name.toUpperCase()}
Referências: ${imgs.join("; ") || "nenhuma"}
Participantes: ${[
      ...k.apresentadores.map((a) => `${a} (apresentador, à esquerda)`),
      ...k.convidados.map((c) =>
        c.marca
          ? `${c.nome} — ${c.papel} (empresa: só o logotipo, NÃO é uma pessoa)`
          : c.semFoto
            ? `${c.nome} — ${c.papel} (só o nome no texto: NÃO aparece como pessoa no card)`
            : `${c.nome} — ${c.papel} (convidado, à direita)`
      ),
    ].join("; ")}
Pessoas no card: ${
      k.arte
        ? "exatamente as pessoas que aparecem na arte original, nem mais nem menos, cada uma uma única vez (não duplique ninguém nem invente pessoas para completar os participantes)"
        : `exatamente ${k.apresentadores.length + k.convidados.filter((c) => !c.marca && !c.semFoto).length}, cada uma uma única vez`
    }
Textos obrigatórios:
- DATA (enorme, branco e dourado): "${p.dia}"
- DIA: "${diaSemana}"
- HORÁRIO: "${[hojeAqui && "HOJE", k.gravado && "ESTREIA", horario].filter(Boolean).join(" ")}"
- PROGRAMA: logotipo ou nome "${k.quadro.name.toUpperCase()}"
${quem ? `- CONVIDADO: "${quem.toUpperCase()}"${k.convidados[0]?.papel ? ` e, menor, "${k.convidados.map((c) => c.papel.toUpperCase()).join(" | ")}"` : ""}\n` : ""}- HEADLINE: "${h}"
${k.topicos ? `- TÓPICOS (pequeno): "${k.topicos.toUpperCase()}"\n` : ""}Estilo do card: ${ESTILO[k.quadro.id]}`;
  });

  const prompt = `ARTE DA AGENDA DA SEMANA — PFC | PAPO FORA DA CAIXA
Cinematic premium 4K, Instagram feed vertical 3:4 (1080 × 1440), margens de segurança de 60 px, tipografia grande e legível no celular.

OBJETIVO
Uma única arte com a programação da semana: ${cards.length} ${cards.length === 1 ? "card horizontal" : "cards horizontais empilhados verticalmente"}, na ordem cronológica abaixo, com bordas luminosas e separação equilibrada. Use as imagens fornecidas como referência de participantes, logotipos e identidade de cada programa.

CABEÇALHO
${logoI ? `Logotipo oficial (IMAGEM ${logoI}) no topo, centralizado, sem redesenhar.` : 'Sem logotipo enviado: escreva "PFC — PAPO FORA DA CAIXA" em texto, sem desenhar símbolo.'}
Título "AGENDA DA SEMANA" em tipografia condensada extrabold, metálico branco e dourado.

IDENTIDADE GERAL
Fundo azul-marinho e preto profundo, reflexos azul elétrico e ciano, iluminação âmbar e laranja, textos brancos e dourados, contraste elevado, atmosfera de estúdio audiovisual. Cada card mantém a identidade do próprio programa. Dentro de cada card, as pessoas de um lado e a data grande num box à direita.

${blocos.join("\n\n")}

RODAPÉ
Uma única faixa centralizada: "▶ AO VIVO NO YOUTUBE", com o ícone vermelho oficial do YouTube.

HIERARQUIA
1. AGENDA DA SEMANA  2. As datas  3. Dias e horários  4. Programas e convidados  5. Headlines  6. Tópicos  7. AO VIVO NO YOUTUBE

${PRESERVAR}
- Cada pessoa aparece só no próprio card, e uma única vez: nunca a mesma pessoa duas vezes.

${PROIBIDO}

REVISÃO OBRIGATÓRIA — as datas e os dias da semana abaixo estão CORRETOS e devem ser reproduzidos exatamente, nesta ordem:
${linhasRevisao.map((l) => `✓ ${l}`).join("\n")}
Não alterar, inverter ou inventar datas, dias da semana ou horários.`;

  const img = await renderWithRefs(prompt, refs, "3:4");
  return jpegFinal(img, 1080, 1440);
}
