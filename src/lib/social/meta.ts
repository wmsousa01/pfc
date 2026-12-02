import "server-only";
import { activeConnection, saveConnection } from "./store";

/**
 * Meta (Facebook + Instagram) pela Graph API, com o token da Página.
 *
 * O login devolve um token de usuário curto → trocado por um longo (60 dias)
 * → o /me/accounts com o token longo devolve tokens de Página que NÃO expiram.
 * O Instagram (conta Business/Creator ligada à Página) publica com o mesmo
 * token da Página.
 */
const V = process.env.META_GRAPH_VERSION || "v23.0";
const GRAPH = `https://graph.facebook.com/${V}`;

const SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
  "business_management",
  // Campanhas pagas (/admin/campanhas).
  "ads_management",
  "ads_read",
].join(",");

export class MetaError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly subcode: number | null = null
  ) {
    super(message);
  }
  /** Token inválido/revogado: a conexão precisa ser refeita. */
  get tokenDead(): boolean {
    return this.code === 190;
  }
  /**
   * A conta (não o post) está travada: a Meta pede confirmação de identidade
   * no app ou bloqueou a publicação por um tempo (código 368). Foi o que deixou
   * 113 vídeos do Facebook em erro em nov/2026: cada post gastava 3 tentativas
   * num problema que só se resolve no celular de quem administra a Página.
   */
  get contaBloqueada(): boolean {
    return this.code === 368 || /confirm your identity|checkpoint/i.test(this.message);
  }
  /** O perfil convidado não pode ser marcado (o post em si está certo): dá para publicar sem o convite. */
  get collabRecusado(): boolean {
    return this.subcode === 2207066 || /cannot be tagged on this media/i.test(this.message);
  }
}

export function isMetaConfigured(): boolean {
  return !!(process.env.META_APP_ID && process.env.META_APP_SECRET);
}

/**
 * App do tipo Business usa o Facebook Login for Business: as permissões vêm
 * da configuração (META_LOGIN_CONFIG_ID) e o `scope` é ignorado. Sem ela,
 * cai no login clássico com a lista de escopos.
 */
export function metaAuthUrl(redirectUri: string, state: string): string {
  const configId = process.env.META_LOGIN_CONFIG_ID;
  const params = new URLSearchParams({
    client_id: process.env.META_APP_ID ?? "",
    redirect_uri: redirectUri,
    state,
    response_type: "code",
    ...(configId ? { config_id: configId, override_default_response_type: "true" } : { scope: SCOPES }),
  });
  return `https://www.facebook.com/${V}/dialog/oauth?${params}`;
}

export async function graph<T>(path: string, params: Record<string, string> = {}, method: "GET" | "POST" = "GET"): Promise<T> {
  const qs = new URLSearchParams(params);
  const res = await fetch(method === "GET" ? `${GRAPH}${path}?${qs}` : `${GRAPH}${path}`, {
    method,
    ...(method === "POST" ? { body: qs, headers: { "Content-Type": "application/x-www-form-urlencoded" } } : {}),
    cache: "no-store",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error ?? {};
    // A Meta às vezes manda error_user_msg vazio: com `??` o erro chegava como
    // "Meta 400: " sem nada (foi o caso dos 112 vídeos do Facebook em nov/2026).
    const texto = e.error_user_msg || e.message || "erro sem mensagem";
    const codigo = [e.code && `código ${e.code}`, e.error_subcode && `subcódigo ${e.error_subcode}`, e.type, e.fbtrace_id && `trace ${e.fbtrace_id}`]
      .filter(Boolean)
      .join(" · ");
    throw new MetaError(`Meta ${res.status}: ${texto}${codigo ? ` (${codigo})` : ""}`, e.code ?? null, e.error_subcode ?? null);
  }
  return json as T;
}

type Page = { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } };

/**
 * Qual Página usar: META_PAGE_ID manda; senão a única; senão a que já era a
 * principal; senão a do Fora da Caixa pelo nome. Com várias e nenhuma
 * reconhecida, pede para fixar. As outras viram perfis extras do Instagram.
 */
function pickPage(pages: Page[], atual: string | null): Page {
  const forced = process.env.META_PAGE_ID;
  if (forced) {
    const p = pages.find((x) => x.id === forced);
    if (!p) throw new Error(`META_PAGE_ID ${forced} não está entre as Páginas autorizadas.`);
    return p;
  }
  if (pages.length === 1) return pages[0];
  const jaEra = atual ? pages.find((p) => p.id === atual) : undefined;
  if (jaEra) return jaEra;
  const pfc = pages.filter((p) => /fora\s*da\s*caixa|pfc/i.test(p.name));
  if (pfc.length === 1) return pfc[0];
  if (pages.length === 0) throw new Error("Nenhuma Página autorizada. Marque a Página do Fora da Caixa no login da Meta.");
  throw new Error(
    `Várias Páginas autorizadas (${pages.map((p) => `${p.name} = ${p.id}`).join("; ")}). Defina META_PAGE_ID na Vercel.`
  );
}

/**
 * Troca o code do callback e grava Página e Instagram. Devolve o que conectou.
 * `comTokenDeUsuario` recebe o token longo de usuário (as campanhas pagas
 * usam ele: anúncio não aceita token de Página) e devolve o que anexar.
 */
export async function connectMeta(
  code: string,
  redirectUri: string,
  comTokenDeUsuario?: (token: string) => Promise<string | null>
): Promise<string> {
  const app = { client_id: process.env.META_APP_ID ?? "", client_secret: process.env.META_APP_SECRET ?? "" };
  const short = await graph<{ access_token: string }>("/oauth/access_token", { ...app, redirect_uri: redirectUri, code });
  const long = await graph<{ access_token: string }>("/oauth/access_token", {
    ...app,
    grant_type: "fb_exchange_token",
    fb_exchange_token: short.access_token,
  });
  const pages = await graph<{ data: Page[] }>("/me/accounts", {
    fields: "id,name,access_token,instagram_business_account{id,username}",
    access_token: long.access_token,
  });
  const atual = await activeConnection("facebook").catch(() => null);
  const page = pickPage(pages.data ?? [], atual?.accountId ?? null);
  const extra = comTokenDeUsuario ? await comTokenDeUsuario(long.access_token) : null;
  const sufixo = extra ? ` · anúncios: ${extra}` : "";

  await saveConnection({ platform: "facebook", accountId: page.id, accountName: page.name, token: page.access_token, scopes: SCOPES });

  // O Instagram das outras Páginas marcadas no login (ex.: Lado A Lado B)
  // vira perfil extra, escolhido post a post. Cada um publica com o token da sua Página.
  const extras: string[] = [];
  for (const p of pages.data ?? []) {
    const extra = p.instagram_business_account;
    if (p.id === page.id || !extra || extra.id === page.instagram_business_account?.id) continue;
    await saveConnection({
      platform: "instagram",
      accountId: extra.id,
      accountName: extra.username ? `@${extra.username}` : p.name,
      token: p.access_token,
      scopes: SCOPES,
      principal: false,
    });
    extras.push(extra.username ? `@${extra.username}` : p.name);
  }
  const maisPerfis = extras.length ? ` · perfis extras: ${extras.join(", ")}` : "";

  const ig = page.instagram_business_account;
  if (!ig) return `${page.name} (sem Instagram Business ligado à Página)${maisPerfis}${sufixo}`;
  await saveConnection({
    platform: "instagram",
    accountId: ig.id,
    accountName: ig.username ? `@${ig.username}` : null,
    token: page.access_token,
    scopes: SCOPES,
  });
  return `${page.name} + ${ig.username ? `@${ig.username}` : "Instagram"}${maisPerfis}${sufixo}`;
}

// ---- Instagram Reels: container → processamento → media_publish ----

/**
 * `trial` = Reel de teste: só não seguidores veem. SS_PERFORMANCE: o próprio
 * Instagram promove aos seguidores os que forem bem. A API não promove um
 * teste já publicado (no MANUAL só pelo app) e não informa quais a Meta
 * promoveu. Até 16/11/2026 era MANUAL: ver IG_PROMOCAO_AUTO_DESDE.
 */
export async function igCreateReel(
  igId: string,
  token: string,
  videoUrl: string,
  caption: string,
  trial = false,
  collaborators: string[] = []
): Promise<string> {
  const r = await graph<{ id: string }>(
    `/${igId}/media`,
    {
      media_type: "REELS",
      video_url: videoUrl,
      caption: caption.slice(0, 2200),
      ...(trial ? { trial_params: JSON.stringify({ graduation_strategy: "SS_PERFORMANCE" }) } : { share_to_feed: "true" }),
      // Convite de collab (até 3): o perfil aceita no app e o Reel aparece nos dois.
      ...(collaborators.length ? { collaborators: JSON.stringify(collaborators.slice(0, 3)) } : {}),
      access_token: token,
    },
    "POST"
  );
  return r.id;
}

/**
 * Arte de divulgação: imagem no feed (com convite de collab para até 3
 * perfis — o convidado aceita no app e o post aparece nos dois) ou Story
 * (Story não aceita collab). A Meta baixa a imagem da URL.
 */
export async function igCreateImage(
  igId: string,
  token: string,
  imageUrl: string,
  opts: { story?: boolean; caption?: string; collaborators?: string[] }
): Promise<string> {
  const r = await graph<{ id: string }>(
    `/${igId}/media`,
    {
      image_url: imageUrl,
      ...(opts.story
        ? { media_type: "STORIES" }
        : {
            caption: (opts.caption ?? "").slice(0, 2200),
            ...(opts.collaborators?.length ? { collaborators: JSON.stringify(opts.collaborators.slice(0, 3)) } : {}),
          }),
      access_token: token,
    },
    "POST"
  );
  return r.id;
}

/**
 * Arte do feed com convite de collab. Se a Meta recusa um dos perfis (em
 * 02/12/2026 um @ recusado derrubou feed e story), tira só esse e tenta de
 * novo: o post sai e quem chamou recebe os recusados para avisar a equipe.
 */
export async function igCreateImageComCollab(
  igId: string,
  token: string,
  imageUrl: string,
  opts: { caption?: string; collaborators: string[] }
): Promise<{ id: string; recusados: string[] }> {
  let collaborators = opts.collaborators.slice(0, 3);
  const recusados: string[] = [];
  for (;;) {
    try {
      return { id: await igCreateImage(igId, token, imageUrl, { caption: opts.caption, collaborators }), recusados };
    } catch (e) {
      if (!(e instanceof MetaError) || !e.collabRecusado || collaborators.length === 0) throw e;
      const user = /user @?([\w.]+) cannot be tagged/i.exec(e.message)?.[1]?.toLowerCase();
      // Sem reconhecer o @ na mensagem, sai sem nenhum convite.
      const fora = collaborators.filter((c) => c.toLowerCase() === user);
      recusados.push(...(fora.length ? fora : collaborators));
      collaborators = fora.length ? collaborators.filter((c) => !fora.includes(c)) : [];
    }
  }
}

/** Aviso para a equipe; null quando a Meta aceitou todos os convites. */
export function avisoCollab(recusados: string[]): string | null {
  if (recusados.length === 0) return null;
  const quem = recusados.map((u) => `@${u}`).join(", ");
  return `A Meta não aceitou ${quem} como collab, e o feed saiu sem esse convite. Confira se o @ está certo e se o perfil permite ser marcado.`;
}

/**
 * Perfil público de outra conta pelo Business Discovery: só funciona com
 * conta Business ou Creator — perfil pessoal volta erro (código 110).
 */
export async function igBusinessDiscovery(
  igId: string,
  token: string,
  username: string
): Promise<{ username: string; name: string | null; biography: string | null; followers: number | null; picture: string | null }> {
  const r = await graph<{ business_discovery?: any }>(`/${igId}`, {
    fields: `business_discovery.username(${username}){username,name,biography,followers_count,profile_picture_url}`,
    access_token: token,
  });
  const b = r.business_discovery ?? {};
  return {
    username: b.username ?? username,
    name: b.name ?? null,
    biography: b.biography ?? null,
    followers: typeof b.followers_count === "number" ? b.followers_count : null,
    picture: b.profile_picture_url ?? null,
  };
}

export type IgPostPublico = {
  id: string;
  caption: string;
  timestamp: string;
  permalink: string;
  mediaType: string;
  /** Imagem do post (no carrossel, a capa). Vídeo e Reel ficam sem: a URL seria do vídeo. URL temporária da CDN. */
  imageUrl: string | null;
  likes: number | null;
  comments: number | null;
};

/**
 * Posts recentes de outro perfil Business/Creator, pelo mesmo Business
 * Discovery (não é scraping: é a API oficial, com a conta conectada).
 * Perfil pessoal ou inexistente volta com erro 110.
 */
export async function igBusinessMedia(igId: string, token: string, username: string, limit = 25): Promise<IgPostPublico[]> {
  const r = await graph<{ business_discovery?: any }>(`/${igId}`, {
    fields: `business_discovery.username(${username}){media.limit(${limit}){id,caption,timestamp,permalink,media_type,media_url,like_count,comments_count}}`,
    access_token: token,
  });
  const items: any[] = r.business_discovery?.media?.data ?? [];
  return items.map((m) => ({
    id: String(m.id),
    caption: String(m.caption ?? ""),
    timestamp: String(m.timestamp ?? ""),
    permalink: String(m.permalink ?? ""),
    mediaType: String(m.media_type ?? ""),
    imageUrl: m.media_type !== "VIDEO" && typeof m.media_url === "string" ? m.media_url : null,
    likes: typeof m.like_count === "number" ? m.like_count : null,
    comments: typeof m.comments_count === "number" ? m.comments_count : null,
  }));
}

/** Quantos posts a conta publicou pela API nas últimas 24h (o teto da Meta é 100). */
export async function igPublishingUsage(igId: string, token: string): Promise<number> {
  const r = await graph<{ data?: { quota_usage?: number }[] }>(`/${igId}/content_publishing_limit`, {
    fields: "quota_usage",
    access_token: token,
  });
  return r.data?.[0]?.quota_usage ?? 0;
}

const REEL_METRICS = "views,reach,likes,comments,shares,saved,ig_reels_avg_watch_time";

export async function igReelInsights(mediaId: string, token: string): Promise<Record<string, number>> {
  const r = await graph<{ data: { name: string; values?: { value: number }[]; total_value?: { value: number } }[] }>(
    `/${mediaId}/insights`,
    { metric: REEL_METRICS, access_token: token }
  );
  return Object.fromEntries(r.data.map((m) => [m.name, m.total_value?.value ?? m.values?.[0]?.value ?? 0]));
}

/** FINISHED | IN_PROGRESS | ERROR | EXPIRED | PUBLISHED */
export async function igContainerStatus(containerId: string, token: string): Promise<{ code: string; detail: string | null }> {
  const r = await graph<{ status_code?: string; status?: string }>(`/${containerId}`, {
    fields: "status_code,status",
    access_token: token,
  });
  return { code: r.status_code ?? "IN_PROGRESS", detail: r.status ?? null };
}

export async function igPublish(igId: string, token: string, containerId: string): Promise<{ id: string; url: string | null }> {
  const r = await graph<{ id: string }>(`/${igId}/media_publish`, { creation_id: containerId, access_token: token }, "POST");
  const m = await graph<{ permalink?: string }>(`/${r.id}`, { fields: "permalink", access_token: token }).catch(() => ({
    permalink: undefined,
  }));
  return { id: r.id, url: m.permalink ?? null };
}

// ---- Facebook: vídeo na Página, a Meta baixa direto da URL ----

export async function fbPublishVideo(
  pageId: string,
  token: string,
  videoUrl: string,
  title: string,
  description: string
): Promise<{ id: string; url: string }> {
  const r = await graph<{ id: string }>(
    `/${pageId}/videos`,
    { file_url: videoUrl, title: title.slice(0, 255), description, access_token: token },
    "POST"
  );
  return { id: r.id, url: `https://www.facebook.com/${pageId}/videos/${r.id}/` };
}
