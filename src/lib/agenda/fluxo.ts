import "server-only";
import sharp from "sharp";
import { QUADROS, isQuadroId, type QuadroId } from "@/lib/producao/quadros";
import { download, getConfig, remover, signedUrls, upload, type Headline } from "@/lib/producao/store";
import {
  addToPlaylist,
  connectedChannel,
  createBroadcast,
  deleteBroadcast,
  listPlaylists,
  setThumbnail,
  updateBroadcast,
} from "@/lib/producao/youtube-api";
import { MetaError, avisoCollab, igBusinessDiscovery, igContainerStatus, igCreateImage, igCreateImageComCollab, igPublish } from "@/lib/social/meta";
import { activeConnection, revokeConnection } from "@/lib/social/store";
import { gerarArtes, type OpcoesArte } from "./arte";
import { gerarBriefing } from "./briefing";
import { calendarAccount, deleteEvent, upsertEvent } from "./gcal";
import { runSemanaQueue } from "./semana";
import { trocarData } from "./trocar-data";
import { reagendarVideo, suspenderVideo } from "./video";
import {
  CONVIDADO,
  apresentadoresDoEpisodio,
  convidadosDe,
  db,
  getArte,
  getEpisodio,
  logAgenda,
  ehGravado,
  naoEstreou,
  newToken,
  quandoLongo,
  updateConvidado,
  updateEpisodio,
  vagasLivres,
  type Convidado,
  type Episodio,
  type IgFormato,
} from "./store";

export const AUTOMACAO = "automação";
/** Stream fixo do estúdio (a chave do OBS) em que toda live nova é ligada. */
export const YT_STREAM_KEY = "yt_stream_id";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A live agendada ou, no episódio gravado, o vídeo enviado. */
export const youtubeUrl = (ep: Pick<Episodio, "yt_broadcast_id" | "yt_video_id">) => {
  const id = ep.yt_broadcast_id ?? ep.yt_video_id;
  return id ? `https://www.youtube.com/watch?v=${id}` : null;
};

async function mustGet(id: string): Promise<Episodio> {
  const ep = await getEpisodio(id);
  if (!ep) throw new Error("Episódio não encontrado.");
  return ep;
}

// ---- Convidado: foto e perfil do Instagram ----

/** Foto já girada, no máximo 1600 px, gravada como JPEG no caminho dado. */
async function gravarFoto(path: string, file: File): Promise<void> {
  if (!file.type.startsWith("image/")) throw new Error("A foto precisa ser uma imagem (JPG, PNG ou WebP).");
  const jpeg = await sharp(Buffer.from(await file.arrayBuffer()))
    .rotate()
    .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
  await upload(path, jpeg, "image/jpeg");
}

export async function salvarFoto(convidadoId: string, file: File): Promise<string> {
  const path = `agenda/convidados/${convidadoId}.jpg`;
  await gravarFoto(path, file);
  await updateConvidado(convidadoId, { foto_path: path });
  return path;
}

/** Foto padrão do apresentador, a que entra em toda arte do quadro. */
export async function salvarFotoApresentador(id: string, file: File): Promise<void> {
  // Nome novo a cada troca: a URL assinada antiga não mostra a foto velha do cache.
  const path = `agenda/apresentadores/${id}-${Date.now().toString(36)}.jpg`;
  await gravarFoto(path, file);
  const { data: antes } = await db().from("agenda_apresentadores").select("foto_path").eq("id", id).maybeSingle();
  const { error } = await db().from("agenda_apresentadores").update({ foto_path: path }).eq("id", id);
  if (error) throw new Error(error.message);
  if (antes?.foto_path) await remover([antes.foto_path]);
}

/** Lê o perfil público do convidado. Sem Instagram conectado ou perfil pessoal, grava o motivo. */
export async function atualizarPerfilIg(c: Convidado): Promise<void> {
  if (!c.instagram) return;
  const conn = await activeConnection("instagram");
  if (!conn) return;
  try {
    const p = await igBusinessDiscovery(conn.accountId, conn.token, c.instagram);
    await updateConvidado(c.id, { ig_perfil: p });
  } catch (e) {
    const erro =
      e instanceof MetaError && e.code === 110
        ? "Perfil pessoal ou inexistente: a Meta só mostra contas Business/Creator."
        : msg(e);
    await updateConvidado(c.id, { ig_perfil: { username: c.instagram, name: null, biography: null, followers: null, picture: null, erro } });
  }
}

// ---- Agendamento ----

export type NovoConvidado = {
  nome: string;
  email: string | null;
  whatsapp: string | null;
  instagram: string | null;
  bio: string | null;
  temas: string | null;
  divulgar: string | null;
  links: string | null;
  cargo: string | null;
};

/**
 * Pedido do próprio convidado (link público). O horário tem que estar entre
 * as vagas livres agora; o índice único segura dois pedidos no mesmo segundo.
 */
export async function agendar(quadro: QuadroId, inicio: string, dados: NovoConvidado): Promise<Convidado> {
  const vaga = (await vagasLivres(quadro)).find((v) => v.inicio === inicio);
  if (!vaga) throw new Error("Esse horário acabou de ser ocupado. Escolha outro.");
  const { convidado } = await criarEpisodio({ quadro, inicio, duracao_min: vaga.duracao_min, tema: null }, dados, null);
  return convidado!;
}

/**
 * Episódio novo com o primeiro convidado. `actor` null = o próprio convidado.
 * Sem `dados`, sai sem convidado (PFC News: só o apresentador da semana).
 */
export async function criarEpisodio(
  ep: { quadro: QuadroId; inicio: string; duracao_min: number; tema: string | null; gravado?: boolean },
  dados: NovoConvidado | null,
  actor: string | null
): Promise<{ episodioId: string; convidado: Convidado | null }> {
  const { data: novo, error } = await db()
    .from("agenda_episodios")
    .insert({ ...ep, status: actor ? "confirmado" : "solicitado", created_by: actor })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") throw new Error("Esse horário acabou de ser ocupado. Escolha outro.");
    throw new Error(error.message);
  }
  const c = dados ? await adicionarConvidado(novo.id, dados) : null;
  await logAgenda(novo.id, actor ?? CONVIDADO, actor ? "criou o episódio" : "pediu o horário", dados?.nome);
  return { episodioId: novo.id, convidado: c };
}

export async function adicionarConvidado(episodioId: string, dados: NovoConvidado): Promise<Convidado> {
  const { data, error } = await db()
    .from("agenda_convidados")
    .insert({ episodio_id: episodioId, token: newToken(), ...dados, briefing_em: dados.bio || dados.temas ? new Date().toISOString() : null })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return data as Convidado;
}

// ---- Google Calendar ----

/** Cria/atualiza o evento. Sem agenda conectada, não faz nada; erro vai para o histórico. */
export async function sincronizarAgenda(epId: string, actor: string): Promise<void> {
  if (!(await calendarAccount())) return;
  const ep = await mustGet(epId);
  try {
    if (ep.status === "cancelado") {
      if (ep.gcal_event_id) {
        await deleteEvent(ep.gcal_event_id);
        await updateEpisodio(ep.id, { gcal_event_id: null });
      }
      return;
    }
    if (ep.status !== "confirmado") return;
    const eventId = await upsertEvent(ep, await convidadosDe(ep.id), youtubeUrl(ep));
    if (eventId !== ep.gcal_event_id) await updateEpisodio(ep.id, { gcal_event_id: eventId });
  } catch (e) {
    await logAgenda(ep.id, actor, "falhou no Google Calendar", msg(e));
  }
}

// ---- Status ----

/**
 * Gravado antes (ex.: recesso de fim de ano): vai ao ar como estreia, com o vídeo
 * agendado no YouTube, em vez de live. A live que já existia sai do ar.
 */
export async function marcarGravado(epId: string, gravado: boolean, actor: string): Promise<void> {
  const ep = await mustGet(epId);
  if (ep.status === "cancelado") throw new Error("Episódio cancelado.");
  if (!gravado && ep.quadro === "pfc-visita") throw new Error("O PFC Visita é sempre gravado.");
  if (!gravado && (ep.video_drive_id || ep.video_arquivo_id)) throw new Error("Já tem vídeo ligado: ele vai ao ar como estreia.");
  if (gravado && ep.yt_broadcast_id) {
    await deleteBroadcast(ep.yt_broadcast_id);
    await updateEpisodio(ep.id, { yt_broadcast_id: null });
    await logAgenda(ep.id, actor, "apagou a live (o episódio vai ao ar como estreia)");
  }
  await updateEpisodio(ep.id, { gravado });
  await logAgenda(ep.id, actor, gravado ? "marcou como gravado: vai ao ar como estreia" : "voltou para ao vivo");
  await sincronizarAgenda(ep.id, actor);
}

export async function confirmar(epId: string, actor: string): Promise<void> {
  const ep = await mustGet(epId);
  if (ep.status === "cancelado") throw new Error("Episódio cancelado: crie outro.");
  await updateEpisodio(ep.id, { status: "confirmado" });
  await logAgenda(ep.id, actor, "confirmou");
  await sincronizarAgenda(ep.id, actor);
  // O briefing já fica pronto para o apresentador; falha aqui não desfaz a confirmação.
  if (!ep.briefing) await gerarBriefingPara(ep.id, AUTOMACAO).catch((e) => logAgenda(ep.id, AUTOMACAO, "falhou no briefing", msg(e)));
}

export async function cancelar(epId: string, actor: string, motivo: string | null): Promise<void> {
  const ep = await mustGet(epId);
  await updateEpisodio(ep.id, { status: "cancelado", ig_status: ep.ig_status === "agendado" ? "nenhum" : ep.ig_status });
  await logAgenda(ep.id, actor, "cancelou", motivo ?? undefined);
  await sincronizarAgenda(ep.id, actor);
  if (ep.yt_broadcast_id) {
    await deleteBroadcast(ep.yt_broadcast_id)
      .then(() => updateEpisodio(ep.id, { yt_broadcast_id: null }))
      .catch((e) => logAgenda(ep.id, actor, "falhou ao apagar a live", msg(e)));
  }
  await suspenderVideo(ep).catch((e) => logAgenda(ep.id, actor, "falhou ao tirar o vídeo da agenda do YouTube", msg(e)));
}

/** Ação gravada no histórico; a tela usa a última para listar o que falta refazer. */
export const REAGENDOU = "reagendou";

/**
 * Muda a data do episódio, inclusive do que passou da data sem ir ao ar (a
 * rodada da agenda já o tinha dado como gravado): volta a confirmado. A data
 * antiga sai da legenda e dos textos do YouTube; o post já publicado fica no
 * perfil (com a data velha) e o Instagram volta a ficar livre para postar de novo.
 * A arte tem a data desenhada: a tela avisa para gerar outra.
 */
export async function reagendar(epId: string, inicio: Date, duracaoMin: number, motivo: string | null, actor: string): Promise<void> {
  const ep = await mustGet(epId);
  if (ep.status === "cancelado") throw new Error("Episódio cancelado: crie outro.");
  if (inicio.getTime() <= Date.now()) throw new Error("Escolha uma data que ainda não passou.");
  const antes = new Date(ep.inicio);
  if (ep.yt_video_id && antes.getTime() <= Date.now()) {
    throw new Error("O vídeo já estreou no YouTube nessa data. Para ir ao ar de novo, crie outro episódio.");
  }
  if (ep.ig_status === "publicando") throw new Error("O Instagram está publicando agora: espere um minuto e tente de novo.");

  const mudou = inicio.getTime() !== antes.getTime();
  const troca = (s: string | null | undefined) => (s && mudou ? trocarData(s, antes, inicio) : s);
  const b = ep.briefing;
  const briefing = b
    ? { ...b, legenda_ig: troca(b.legenda_ig) ?? "", titulo_live: troca(b.titulo_live) ?? "", descricao_yt: troca(b.descricao_yt) ?? "" }
    : null;
  const { error } = await db()
    .from("agenda_episodios")
    .update({
      inicio: inicio.toISOString(),
      duracao_min: duracaoMin,
      // Passou da data sem ir ao ar: volta para a fila do que vai acontecer.
      status: ep.status === "realizado" ? "confirmado" : ep.status,
      briefing,
      ig_legenda: troca(ep.ig_legenda) ?? null,
      // Post programado ou publicado foi com a arte e a legenda da data antiga.
      ...(mudou ? { ig_status: "nenhum" as const, ig_publicar_em: null, ig_erro: null, ig_posts: [] } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", ep.id);
  if (error) throw new Error(error.code === "23505" ? "Já tem episódio desse quadro nesse horário." : error.message);

  await logAgenda(ep.id, actor, REAGENDOU, `${quandoLongo(ep.inicio)} → ${quandoLongo(inicio.toISOString())}${motivo ? ` · ${motivo}` : ""}`);
  if (ep.status === "realizado") await logAgenda(ep.id, actor, "voltou para confirmado (não foi ao ar)");
  if (!mudou) {
    // Só a duração mudou: nada a refazer.
  } else if (ep.ig_posts.length) {
    await logAgenda(ep.id, actor, "deixou no perfil os posts com a data antiga", ep.ig_posts.map((p) => p.url ?? p.id).join(" "));
  } else if (ep.ig_status === "agendado") {
    await logAgenda(ep.id, actor, "cancelou o post programado do Instagram (data antiga)");
  }

  await sincronizarAgenda(ep.id, actor);
  if (ep.yt_broadcast_id) await sincronizarLive(ep.id, actor).catch((e) => logAgenda(ep.id, actor, "falhou ao reagendar a live", msg(e)));
  await reagendarVideo(ep, inicio).catch((e) => logAgenda(ep.id, actor, "falhou ao reagendar o vídeo", msg(e)));
}

// ---- Briefing e artes ----

export async function gerarBriefingPara(epId: string, actor: string): Promise<void> {
  const ep = await mustGet(epId);
  const [convidados, hosts] = await Promise.all([convidadosDe(ep.id), apresentadoresDoEpisodio(ep)]);
  if (convidados.length === 0 && !ep.tema) throw new Error("Episódio sem convidado: escreva o tema da semana nas notas.");
  const b = await gerarBriefing(ep, convidados, hosts);
  await updateEpisodio(ep.id, { briefing: b, ig_legenda: ep.ig_legenda ?? b.legenda_ig });
  await logAgenda(ep.id, actor, "gerou o briefing");
}

export async function gerarArtesPara(epId: string, actor: string, headline: Headline | null, opts: OpcoesArte): Promise<void> {
  const ep = await mustGet(epId);
  const convidados = await convidadosDe(ep.id);
  const h = headline ?? ep.briefing?.arte;
  if (!h?.l1 || !h.l2) throw new Error("Gere o briefing ou escreva a headline da arte.");
  const arte = await gerarArtes(ep, convidados, h, actor, opts);
  await logAgenda(ep.id, actor, `gerou as artes (${opts.modo === "ia" ? "IA" : "recorte"})`, [h.l1, h.l2, h.l3].filter(Boolean).join(" / "));
  // A primeira arte já entra aprovada; trocar é um clique.
  if (!ep.arte_id) await updateEpisodio(ep.id, { arte_id: arte.id });
}

export async function aprovarArte(epId: string, arteId: string, actor: string): Promise<void> {
  const ep = await mustGet(epId);
  const arte = await getArte(arteId);
  if (!arte || arte.episodio_id !== ep.id) throw new Error("Arte não encontrada.");
  await updateEpisodio(ep.id, { arte_id: arte.id });
  await logAgenda(ep.id, actor, "escolheu a arte");
  // Live já criada recebe a thumb nova.
  if (ep.yt_broadcast_id) {
    const jpeg = await download(arte.thumb_path);
    if (jpeg) await setThumbnail(ep.yt_broadcast_id, jpeg).catch((e) => logAgenda(ep.id, actor, "falhou na thumb da live", msg(e)));
  }
}

// ---- Live no YouTube ----

function liveInput(ep: Episodio, convidados: Convidado[]) {
  const quadro = isQuadroId(ep.quadro) ? QUADROS[ep.quadro].name : ep.quadro;
  const nomes = convidados.map((c) => c.nome).join(" e ");
  const com = nomes ? ` com ${nomes}` : "";
  const start = new Date(ep.inicio);
  return {
    title: ep.briefing?.titulo_live || `${quadro}${com}${ep.tema ? ` | ${ep.tema}` : ""}`,
    description: ep.briefing?.descricao_yt || `${quadro} ao vivo${com}.`,
    start,
    end: new Date(start.getTime() + ep.duracao_min * 60_000),
  };
}

/** Cria a live (ou atualiza, se já existe), com a thumb aprovada e na playlist do quadro. */
export async function sincronizarLive(epId: string, actor: string): Promise<string> {
  const ep = await mustGet(epId);
  if (ep.status !== "confirmado") throw new Error("Confirme o episódio antes de criar a live.");
  if (ehGravado(ep)) throw new Error("Episódio gravado: ele vai para o YouTube pelo envio do vídeo, como estreia, não por live.");
  if (!(await connectedChannel())) throw new Error("Canal do YouTube não conectado (/admin/producao/config).");
  const convidados = await convidadosDe(ep.id);
  const input = liveInput(ep, convidados);

  if (ep.yt_broadcast_id) {
    await updateBroadcast(ep.yt_broadcast_id, input);
    await logAgenda(ep.id, actor, "atualizou a live");
    return ep.yt_broadcast_id;
  }

  const id = await createBroadcast(input, await getConfig(YT_STREAM_KEY));
  await updateEpisodio(ep.id, { yt_broadcast_id: id });
  await logAgenda(ep.id, actor, "criou a live", input.title);

  // Daqui para baixo é acabamento: falha vira aviso no histórico, a live fica.
  const arte = ep.arte_id ? await getArte(ep.arte_id) : null;
  const jpeg = arte ? await download(arte.thumb_path) : null;
  if (jpeg) await setThumbnail(id, jpeg).catch((e) => logAgenda(ep.id, actor, "falhou na thumb da live", msg(e)));
  if (isQuadroId(ep.quadro)) {
    const titulo = QUADROS[ep.quadro].episodes;
    await listPlaylists()
      .then((pls) => pls.find((p) => p.title.trim().toLowerCase() === titulo.toLowerCase()))
      .then((pl) => (pl ? addToPlaylist(pl.id, id) : undefined))
      .catch((e) => logAgenda(ep.id, actor, "falhou ao pôr na playlist", msg(e)));
  }
  // O convite da agenda ganha o link da live.
  await sincronizarAgenda(ep.id, actor);
  return id;
}

// ---- Instagram: arte de divulgação ----

export async function programarInstagram(
  epId: string,
  opts: { formatos: IgFormato[]; legenda: string; collab: boolean; quando: Date | null },
  actor: string
): Promise<void> {
  const ep = await mustGet(epId);
  if (!ep.arte_id) throw new Error("Gere e escolha a arte primeiro.");
  if (opts.formatos.length === 0) throw new Error("Escolha feed, story ou os dois.");
  if (!(await activeConnection("instagram"))) throw new Error("Instagram não conectado (/admin/marketing).");
  await updateEpisodio(ep.id, {
    ig_formatos: opts.formatos,
    ig_legenda: opts.legenda,
    ig_collab: opts.collab,
    ig_publicar_em: (opts.quando ?? new Date()).toISOString(),
    ig_status: "agendado",
    ig_erro: null,
  });
  await logAgenda(ep.id, actor, opts.quando ? "programou o Instagram" : "mandou publicar no Instagram", opts.formatos.join(" + "));
  if (!opts.quando) await publicarInstagram(ep.id);
}

/** Publica os formatos que ainda não saíram. Reentrante: o que já saiu fica em ig_posts. */
async function publicarInstagram(epId: string): Promise<void> {
  // Trava: só uma rodada pega o episódio.
  const { data: claimed } = await db()
    .from("agenda_episodios")
    .update({ ig_status: "publicando", updated_at: new Date().toISOString() })
    .eq("id", epId)
    .eq("ig_status", "agendado")
    .select("*")
    .maybeSingle();
  if (!claimed) return;
  const ep = claimed as Episodio;
  const conn = await activeConnection("instagram");
  try {
    if (!conn) throw new Error("Instagram não conectado (/admin/marketing).");
    const arte = ep.arte_id ? await getArte(ep.arte_id) : null;
    if (!arte) throw new Error("Arte não encontrada.");
    const convidados = await convidadosDe(ep.id);
    const collaborators = ep.ig_collab ? convidados.map((c) => c.instagram).filter((v): v is string => !!v) : [];
    const urls = await signedUrls([arte.feed_path, arte.story_path]);

    const posts = [...ep.ig_posts];
    let aviso: string | null = null;
    for (const formato of ep.ig_formatos) {
      if (posts.some((p) => p.formato === formato)) continue;
      const url = urls.get(formato === "feed" ? arte.feed_path : arte.story_path);
      if (!url) throw new Error("Não consegui assinar a URL da arte.");
      let container: string;
      if (formato === "story") {
        container = await igCreateImage(conn.accountId, conn.token, url, { story: true });
      } else {
        const r = await igCreateImageComCollab(conn.accountId, conn.token, url, { caption: ep.ig_legenda ?? "", collaborators });
        container = r.id;
        aviso = avisoCollab(r.recusados);
      }
      // Imagem costuma ficar pronta na hora; espera até 30 s por garantia.
      for (let i = 0; i < 6; i++) {
        const s = await igContainerStatus(container, conn.token);
        if (s.code === "FINISHED") break;
        if (s.code === "ERROR" || s.code === "EXPIRED") throw new Error(`Instagram recusou a arte: ${s.detail ?? s.code}`);
        await sleep(5_000);
      }
      const r = await igPublish(conn.accountId, conn.token, container);
      posts.push({ formato, id: r.id, url: r.url });
      await updateEpisodio(ep.id, { ig_posts: posts });
      await logAgenda(ep.id, AUTOMACAO, `publicou no Instagram (${formato})`, r.url ?? undefined);
      if (formato === "feed" && aviso) await logAgenda(ep.id, AUTOMACAO, "collab recusado pela Meta", aviso);
    }
    // Publicado com ig_erro = aviso (o post saiu, o convite de collab não).
    await updateEpisodio(ep.id, { ig_status: "publicado", ig_erro: aviso });
  } catch (e) {
    if (e instanceof MetaError && e.tokenDead && conn) await revokeConnection(conn.id);
    await updateEpisodio(ep.id, { ig_status: "erro", ig_erro: msg(e) });
    await logAgenda(ep.id, AUTOMACAO, "falhou no Instagram", msg(e));
  }
}

/**
 * Rodada da agenda, junto da fila social (a cada 5 min): publica os posts
 * programados que venceram e dá baixa nos episódios que já passaram.
 */
export async function runAgendaQueue(): Promise<{ instagram: number; semanas: number; realizados: number }> {
  const agora = new Date().toISOString();
  const { data: devidos } = await db()
    .from("agenda_episodios")
    .select("id")
    .eq("ig_status", "agendado")
    .neq("status", "cancelado")
    .lte("ig_publicar_em", agora)
    .limit(3);
  for (const d of devidos ?? []) await publicarInstagram(d.id);
  const semanas = await runSemanaQueue();

  // Confirmado cuja gravação terminou há mais de 3 h vira realizado. O gravado
  // só estreia se o vídeo subiu: sem ele, fica confirmado e a tela pede para reagendar.
  const { data: passados } = await db()
    .from("agenda_episodios")
    .select("id, quadro, inicio, duracao_min, gravado, video_drive_id, video_arquivo_id, yt_video_id")
    .eq("status", "confirmado")
    .lt("inicio", agora);
  let realizados = 0;
  for (const p of passados ?? []) {
    const fim = new Date(p.inicio).getTime() + (p.duracao_min + 180) * 60_000;
    if (fim > Date.now()) continue;
    if (naoEstreou(p)) continue;
    await updateEpisodio(p.id, { status: "realizado" });
    await logAgenda(p.id, AUTOMACAO, "marcou como realizado");
    realizados++;
  }
  return { instagram: (devidos ?? []).length, semanas, realizados };
}
