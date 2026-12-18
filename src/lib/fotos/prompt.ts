/** Prompt de tratamento das fotos com IA: um padrão por quadro, que a equipe pode trocar na tela. */

import { QUADROS, isQuadroId, type QuadroId } from "@/lib/producao/quadros";

export const chavePrompt = (quadro: string) => `fotos_prompt:${quadro}`;

export const PROMPT_MAX = 14000;

type Tom = { sombras: string; recorte: string };

const TOM_PFC: Tom = { sombras: "navy profundo e preto neutro", recorte: "âmbar quente" };

/** O que muda de um quadro para o outro: a cor da luz de recorte e das sombras. */
const TONS: Record<QuadroId, Tom> = {
  "fora-da-caixa": TOM_PFC,
  "lado-a-lado-b": { sombras: "azul-marinho profundo e preto neutro", recorte: "laranja quente" },
  "pfc-news": { sombras: "navy profundo e preto neutro", recorte: "amarelo âmbar" },
  "pfc-visita": { sombras: "preto neutro com leve fundo esmeralda", recorte: "verde-esmeralda, sem tingir a pele" },
  "tateios-escolares": { sombras: "navy suave e preto neutro", recorte: "azul-celeste claro, sem tingir a pele" },
  "pfc-esporte-clube": { sombras: "verde-floresta profundo e preto neutro", recorte: "creme quente" },
  "pfc-papo-fit": { sombras: "preto e grafite", recorte: "amarelo, sóbrio e sem neon" },
};

export function promptPadrao(quadro: string): string {
  const tom = isQuadroId(quadro) ? TONS[quadro] : TOM_PFC;
  const nome = isQuadroId(quadro) ? QUADROS[quadro].name : "Fora da Caixa (geral)";
  return `# PROMPT MASTER — PFC CINEMATIC PREMIUM 4K
TRATAMENTO FOTOGRÁFICO PROFISSIONAL | PODCAST | INSTAGRAM | ULTRA HD | PRESERVAÇÃO ABSOLUTA
Quadro: ${nome}

## 1. OBJETIVO PRINCIPAL
Realizar um tratamento fotográfico cinematográfico premium na fotografia original fornecida, elevando sua qualidade visual ao padrão de grandes produções audiovisuais, editoriais e podcasts profissionais.
A imagem original deve ser a base absoluta do resultado.
O tratamento deve melhorar exclusivamente iluminação, contraste, nitidez, textura, equilíbrio de cores, profundidade e acabamento fotográfico.
O resultado deve parecer uma fotografia capturada com uma câmera profissional de alto desempenho, utilizando iluminação de estúdio cuidadosamente controlada.
NÃO RECRIAR A FOTOGRAFIA. APENAS APRIMORAR A IMAGEM EXISTENTE.

## 2. PRESERVAÇÃO ABSOLUTA DOS PARTICIPANTES
REGRA INEGOCIÁVEL: preservar integralmente a identidade e todas as características físicas de cada pessoa fotografada.
É terminantemente proibido:
- Alterar formato ou proporções do rosto.
- Modificar olhos, nariz, boca, orelhas ou mandíbula.
- Alterar cabelo, penteado, fios ou linha capilar.
- Modificar expressão facial ou direção do olhar.
- Alterar posição da cabeça ou do corpo.
- Modificar braços, mãos, dedos ou unhas.
- Alterar roupas, relógio ou acessórios.
- Modificar textura natural da pele de maneira artificial.
- Emagrecer, rejuvenescer ou modificar a anatomia.
- Aplicar reconstrução facial ou AI Face Enhancement.
- Recriar qualquer parte da pessoa por inteligência artificial.
Cada participante deve permanecer rigorosamente idêntico à fotografia original.

## 3. ILUMINAÇÃO CINEMATOGRÁFICA
Preservar a direção principal da iluminação existente, realizando refinamentos profissionais.
### Luz principal — Key Light
- Equilibrar a exposição do rosto.
- Recuperar, quando possível, detalhes nas áreas mais iluminadas.
- Reduzir o aspecto excessivamente esbranquiçado da iluminação.
- Manter a pele naturalmente iluminada.
- Preservar volumes faciais e transições de sombra.
### Luz de recorte — Rim Light
Adicionar uma luz de recorte cinematográfica extremamente sutil, em tonalidade ${tom.recorte}, incidindo suavemente nas bordas do cabelo e ombros.
A luz deve parecer fisicamente integrada ao ambiente original.
Não criar halos artificiais, contornos luminosos exagerados ou efeitos neon.
### Controle da iluminação lateral
Se houver uma área estourada ou excessivamente iluminada na fotografia:
- Reduzir a intensidade visual dessa região.
- Recuperar profundidade e tonalidades escuras do cenário.
- Controlar o aspecto de névoa esbranquiçada.
- Preservar os elementos existentes.
- Evitar pretos totalmente esmagados.
Se houver faixas escuras de cintilação da iluminação (flicker), uniformizar a luz entre elas.
O fundo deve permanecer reconhecível e fiel à fotografia original.

## 4. COLOR GRADING — PFC CINEMATIC 4K
Aplicar uma colorização cinematográfica sofisticada e realista.
Paleta principal:
- Sombras: ${tom.sombras}.
- Médios: tons naturais com leve profundidade cinematográfica.
- Altas luzes: branco neutro levemente aquecido.
- Luz de recorte: ${tom.recorte}, discreta.
- Pele: tons naturais, saudáveis e realistas.
Tratamento de cores:
- Aumentar discretamente a profundidade dos pretos.
- Preservar detalhes das roupas escuras e das claras.
- Evitar tonalidades azuladas na pele.
- Reduzir dominantes de cor indesejadas.
- Manter a mesa com sua tonalidade original.
- Preservar a cor dos objetos e equipamentos.
- Aplicar contraste cinematográfico moderado.
A colorização deve valorizar a fotografia sem descaracterizar suas cores originais.

## 5. TRATAMENTO PROFISSIONAL DE PELE
Aplicar refinamento dermatológico fotográfico extremamente natural.
Permitido:
- Redução sutil de ruído cromático.
- Suavização moderada de irregularidades causadas pela iluminação.
- Uniformização delicada de transições tonais.
- Preservação de poros e microtexturas.
- Correção de brilhos excessivos.
- Recuperação de detalhes faciais.
Proibido: pele plastificada, efeito porcelana, filtro de beleza, desfoque facial, alteração de traços, reconstrução de textura por IA, remoção generalizada de marcas naturais.
O resultado deve manter a aparência real da pele humana.

## 6. NITIDEZ ÓPTICA E MICROCONTRASTE
Aplicar aprimoramento de nitidez profissional, simulando o acabamento de uma lente cinematográfica de alta qualidade.
Priorizar: olhos e cílios naturalmente definidos, fios de cabelo preservados, textura das roupas, detalhes do microfone, contornos naturais das mãos, definição moderada dos objetos em primeiro plano.
Utilizar sharpening seletivo e microcontraste controlado.
Evitar oversharpening, halos, contornos artificiais, ruído acentuado ou texturas inventadas.

## 7. CENÁRIO E OBJETOS ORIGINAIS
Preservar integralmente o ambiente fotografado. Manter exatamente os elementos que aparecem na fotografia, como microfone e espuma, braço articulado, mesa e textura, garrafa de água, caneca, folhas e anotações, caneta, celular, cadeira, cortinas e painéis, televisor.
Não remover, adicionar, deslocar, substituir ou redesenhar objetos. Não incluir item que não esteja na fotografia.
É permitido apenas melhorar iluminação, contraste, definição e equilíbrio de cores desses elementos.

## 8. PROFUNDIDADE CINEMATOGRÁFICA
Criar separação visual sutil entre participante e fundo por meio de ajustes tonais localizados.
- Priorizar o participante como ponto focal.
- Escurecer delicadamente áreas secundárias.
- Manter o fundo com profundidade.
- Preservar a perspectiva original.
- Não gerar desfoque artificial excessivo.
- Não simular lentes que modifiquem a geometria da fotografia.
O resultado deve apresentar profundidade cinematográfica natural.

## 9. ENQUADRAMENTO
Devolver a fotografia com exatamente o mesmo enquadramento, proporção e posição dos elementos da imagem enviada.
Não cortar, não ampliar, não girar, não esticar e não inventar conteúdo nas laterais ou fora do enquadramento original.

## 10. QUALIDADE FINAL — ULTRA HD 4K
Aplicar processamento fotográfico de alta qualidade: redução inteligente de ruído, correção de artefatos de compressão, nitidez óptica natural, preservação de microdetalhes existentes, gradientes suaves nas sombras, contraste equilibrado, recuperação tonal quando houver informação disponível, upscaling de alta qualidade sem inventar detalhes anatômicos.
Evitar banding, posterização, halos, oversmoothing, sharpening excessivo e artefatos de inteligência artificial.

## 11. RESTRIÇÕES ABSOLUTAS
NEGATIVE PROMPT: Face alteration, face reconstruction, AI face enhancement, facial retouching distortion, identity change, artificial skin, plastic skin, beauty filter, altered hairstyle, altered expression, changed eye direction, changed anatomy, extra fingers, missing fingers, modified hands, modified clothing, replaced objects, removed objects, invented background, excessive bloom, artificial rim light, oversharpening, extreme HDR, excessive saturation, crushed blacks, color contamination, fake bokeh, artificial textures, CGI appearance, generative reconstruction, illustration, painterly effect.

## 12. RESULTADO ESPERADO
Entregar uma fotografia editorial cinematográfica premium, com aparência de produção profissional de podcast.
ROSTO 100% FIEL AO ORIGINAL.
ILUMINAÇÃO EQUILIBRADA E CINEMATOGRÁFICA.
PELE NATURAL E TEXTURIZADA.
NITIDEZ PROFISSIONAL SEM ARTIFICIALIDADE.
SOMBRAS PROFUNDAS COM DETALHES PRESERVADOS.
LUZ DE RECORTE SUAVE: ${tom.recorte}.
CORES REALISTAS E SOFISTICADAS.
QUALIDADE ULTRA HD, PRONTA PARA INSTAGRAM.

### DIRETRIZ FINAL
Enhance the original photograph. Do not regenerate it. Preserve absolute photographic authenticity, facial identity, body anatomy, original objects, composition and realistic skin texture. Apply premium cinematic color grading, subtle rim lighting, balanced exposure, natural optical sharpness and professional editorial finishing. The final result must look like the exact same photograph, professionally color graded and retouched, never AI-generated.`;
}
