import type { Platform } from "./store";

/**
 * Ritmo da publicação orgânica: a fila (publisher.ts) segura o que passar
 * disso e a aba Semana (/admin/marketing/semana) compara o publicado com a meta.
 *
 * Por que (auditoria de 16/11/2026): a fila soltava 195 posts numa semana e
 * nada na seguinte, publicava Shorts às 2h, 4h e 6h da manhã, e os 12 Reels
 * de teste por dia esbarraram no limite da Meta em 08/11 (104 recusados).
 */

/** Horário de Brasília em que a fila publica: das 10h00 às 21h59. */
export const JANELA = { inicio: 10, fim: 22 } as const;
export const JANELA_HORAS = JANELA.fim - JANELA.inicio;

/** Teto por 24h e intervalo mínimo entre dois posts da mesma rede. */
export const RITMO: Record<Platform, { porDia: number; intervaloMin: number }> = {
  // 4 por dia (decisão de 16/11/2026): Shorts trazem 89% das views do canal.
  // Horários fixos em auto-youtube.ts (10h, 13h, 16h, 19h + folga de até 40 min).
  youtube: { porDia: 4, intervaloMin: 2 * 60 },
  // 1 Reel no perfil + até 4 de teste.
  instagram: { porDia: 5, intervaloMin: 2 * 60 },
  facebook: { porDia: 2, intervaloMin: 5 * 60 },
  tiktok: { porDia: 2, intervaloMin: 5 * 60 },
};

/**
 * Shorts por dia em cada canal do YouTube (21/11/2026). Sem o canal de cortes,
 * o principal segue com RITMO.youtube.porDia. Com ele, o principal fica com os
 * shorts da região e o resto vai para o de cortes.
 *
 * A soma cabe na cota: cada upload custa 1.600 das 10.000 unidades/dia do
 * projeto do Google, e a cota é uma só para os dois canais. Em 19/12/2026 o
 * dono escolheu 2 no principal + 4 no de cortes (PROD-130, D-12): os cortes
 * magnéticos saem às 10h, 13h, 16h e 19h e os nacionais do auto-youtube
 * disputam as mesmas vagas. 6 × 1.600 = 9.600, sobram 400 para thumbs,
 * playlists e leituras; subir disso só com aumento de cota do Google.
 */
export const YT_POR_DIA = { principalComCortes: 2, cortes: 4 } as const;

/** Teto de Shorts por dia do canal, conforme o canal de cortes esteja conectado. */
export function ytPorDia(canal: "principal" | "cortes", cortesConectado: boolean): number {
  if (canal === "cortes") return YT_POR_DIA.cortes;
  return cortesConectado ? YT_POR_DIA.principalComCortes : RITMO.youtube.porDia;
}

/**
 * Reels de teste por 24h. A Meta não publica o número; com 12 por dia a conta
 * bateu "maximum number of trial reels" em 5 dias. Quando ela recusa mesmo
 * assim, a fila para os testes por 24 h (IG_TESTES_BLOQUEIO).
 */
export const IG_TESTES_POR_DIA = 4;
/** Chave em producao_config: até quando os testes ficam parados (ISO). */
export const IG_TESTES_BLOQUEIO = "ig_testes_bloqueio_ate";

/**
 * Conta da Meta travada (confirmação de identidade, código 368): a fila para
 * a rede inteira em vez de queimar as tentativas de cada post. Valor em
 * producao_config: JSON { ate: ISO, erro: string }. A aba Semana mostra o aviso
 * e tem o botão "Já confirmei" para tentar antes do prazo.
 */
export const contaBloqueadaChave = (platform: Platform) => `${platform}_conta_bloqueada`;
/** De quanto em quanto tempo a fila testa de novo uma conta travada. */
export const CONTA_BLOQUEADA_MS = 6 * 3_600_000;
export type ContaBloqueada = { ate: string; erro: string };
export function lerContaBloqueada(raw: string | null | undefined): ContaBloqueada | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as ContaBloqueada;
    return v?.ate ? v : null;
  } catch {
    return null;
  }
}

/**
 * Destaque do episódio (30/11/2026): o melhor corte de cada live sai PÚBLICO
 * logo depois do episódio, no perfil do Instagram (Reel normal, não teste) e
 * na Página do Facebook. Antes tudo saía como teste, que o seguidor não vê, e
 * a fila de testes atrasada jogava os cortes novos para duas semanas depois.
 *
 * O destaque pode sair até DESTAQUE_ATE (Brasília): os cortes ficam prontos
 * por volta das 23h, uma hora e pouco depois do fim da live. Não espera o
 * intervalo nem o teto do dia da rede (é um por episódio).
 */
export const CRIADO_DESTAQUE = "automático · destaque";
export const DESTAQUE_ATE = 24;
export const isDestaque = (p: { created_by?: string | null }) => p.created_by === CRIADO_DESTAQUE;

/**
 * O que vai para o Instagram. Cortes 16:9 saíram como Reel de teste com
 * 0 views; os de 60–90 s rendem menos que os de 30–45 s.
 */
export const IG_MAX_SEGUNDOS = 90;

/**
 * Quando promover um Reel de teste ao perfil. Nos 84 testes de 31/10 a
 * 14/11/2026, 13 dos 15 promovidos tinham 14 s ou mais de tempo médio
 * assistido; abaixo de 8 s nenhum passou de algumas centenas de views. O
 * tempo assistido só vale com público mínimo (minViews, ~2× a mediana dos
 * testes): com 80 views uma média de 40 s não diz nada.
 */
export const PROMOVER = { assistidoMs: 14_000, minViews: 300, views: 1_000, aposHoras: 48 } as const;

/**
 * Testes publicados a partir daqui saem com promoção automática da Meta
 * (SS_PERFORMANCE em meta.ts). Os anteriores são MANUAL e continuam com a
 * regra PROMOVER e a promoção no app.
 */
export const IG_PROMOCAO_AUTO_DESDE = Date.parse("2026-11-17T00:00:00-03:00");

/** Teste com promoção automática da Meta (não depende da equipe). */
export function promocaoAutomatica(p: { trial: boolean; published_at?: string | null }): boolean {
  return p.trial && !!p.published_at && Date.parse(p.published_at) >= IG_PROMOCAO_AUTO_DESDE;
}

/** Por quantos dias a fila continua lendo as métricas de um Reel publicado. */
export const METRICAS_DIAS = 14;

type PostComMetricas = {
  platform: Platform;
  trial: boolean;
  graduated_at?: string | null;
  published_at?: string | null;
  status?: string;
  metrics?: { views?: number; ig_reels_avg_watch_time?: number; erro?: string } | null;
};

/** Teste ainda não promovido que já bateu a regra de PROMOVER. */
export function valePromover(p: PostComMetricas, now = Date.now()): boolean {
  if (p.platform !== "instagram" || !p.trial || p.graduated_at || !p.published_at || !p.metrics) return false;
  if (p.status && p.status !== "publicado") return false;
  if (promocaoAutomatica(p)) return false;
  if (now - new Date(p.published_at).getTime() < PROMOVER.aposHoras * 3_600_000) return false;
  const views = p.metrics.views ?? 0;
  if (views >= PROMOVER.views) return true;
  return views >= PROMOVER.minViews && (p.metrics.ig_reels_avg_watch_time ?? 0) >= PROMOVER.assistidoMs;
}

/** Linhas da grade da semana e a meta de cada uma por dia. */
export type LinhaSemana = "youtube" | "ig_perfil" | "ig_teste" | "facebook" | "tiktok";
export const METAS: { key: LinhaSemana; label: string; porDia: number }[] = [
  { key: "youtube", label: "YouTube Shorts", porDia: RITMO.youtube.porDia },
  { key: "ig_perfil", label: "Instagram · perfil", porDia: 1 },
  { key: "ig_teste", label: "Instagram · teste", porDia: IG_TESTES_POR_DIA },
  { key: "facebook", label: "Facebook", porDia: 1 },
  { key: "tiktok", label: "TikTok", porDia: 1 },
];

export function linhaDo(p: { platform: Platform; trial: boolean; graduated_at?: string | null }): LinhaSemana {
  if (p.platform === "instagram") return p.trial && !p.graduated_at ? "ig_teste" : "ig_perfil";
  return p.platform;
}

const BRT_MS = 3 * 3_600_000;
const DIA = 86_400_000;

/** Hora cheia em Brasília (sem horário de verão desde 2019). */
export function horaBrasilia(t: number): number {
  return new Date(t - BRT_MS).getUTCHours();
}

/** Meia-noite em Brasília do dia de `t`, em ms UTC. */
function inicioDoDia(t: number): number {
  return Math.floor((t - BRT_MS) / DIA) * DIA + BRT_MS;
}

/**
 * O próprio `t` se cair na janela; senão a próxima abertura (10h), com até
 * 30 min de folga aleatória para os adiados da madrugada não saírem juntos.
 */
export function dentroDaJanela(t: number, fim: number = JANELA.fim): number {
  const h = horaBrasilia(t);
  if (h >= JANELA.inicio && h < fim) return t;
  const dia = inicioDoDia(t) + (h >= fim ? DIA : 0);
  return dia + JANELA.inicio * 3_600_000 + Math.floor(Math.random() * 30 * 60_000);
}

/** Segunda-feira (YYYY-MM-DD, Brasília) da semana de `t`. */
export function segundaDe(t: number): string {
  const d = new Date(inicioDoDia(t) - BRT_MS + 12 * 3_600_000); // meio-dia, longe da virada
  const dow = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - dow * DIA).toISOString().slice(0, 10);
}

/** Início (00h de segunda) e fim (00h da segunda seguinte) da semana, em ms UTC. */
export function limitesDaSemana(segunda: string): { ini: number; fim: number } {
  const ini = new Date(`${segunda}T00:00:00-03:00`).getTime();
  return { ini, fim: ini + 7 * DIA };
}

export function isSegunda(s: string | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.getUTCDay() === 1;
}
