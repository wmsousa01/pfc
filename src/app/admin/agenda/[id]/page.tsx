import { notFound } from "next/navigation";
import QuadroLogo from "@/components/QuadroLogo";
import AdminHeader from "@/components/admin/AdminHeader";
import CopyButton from "@/components/CopyButton";
import ProducaoForm from "@/components/admin/ProducaoForm";
import Diferenca from "@/components/agenda/Diferenca";
import MaterialUploader from "@/components/agenda/MaterialUploader";
import { requireAcesso } from "@/lib/auth";
import { pautaTexto } from "@/lib/agenda/briefing";
import { blocosDoEspelho, linkEspelho, linkRevisao } from "@/lib/agenda/espelho";
import { CAMPOS, sugestoesDe, valorDoCampo } from "@/lib/agenda/sugestoes";
import { REAGENDOU, youtubeUrl } from "@/lib/agenda/fluxo";
import { calendarAccount } from "@/lib/agenda/gcal";
import { listarPasta, pastaDrive, type ArquivoDrive } from "@/lib/agenda/video";
import { tamanhoLegivel, type Arquivo, type Pasta } from "@/lib/arquivos/store";
import {
  MATERIAL_TIPOS,
  TZ,
  apresentadoresDo,
  brtDate,
  convidadosDe,
  db,
  getEpisodio,
  linkConvidado,
  materiaisDe,
  ehGravado,
  naoEstreou,
  quandoLongo,
  type Arte,
  type Evento,
  type MaterialTipo,
} from "@/lib/agenda/store";
import { QUADROS, isQuadroId } from "@/lib/producao/quadros";
import { signedUrls } from "@/lib/producao/store";
import { activeConnection } from "@/lib/social/store";
import {
  addConvidadoAction,
  agendaSyncAction,
  apresentadoresEpisodioAction,
  atualizarVideoAction,
  enviarVideoAction,
  framesAction,
  liberarEnvioAction,
  ligarVideoAction,
  cargoConvidadoAction,
  espelhoAction,
  importarRoteiroAction,
  materialAction,
  materialRemoverAction,
  pedirUploadAction,
  registrarMaterialAction,
  aprovarArteAction,
  cancelarAction,
  confirmarAction,
  fotoConvidadoAction,
  gerarArteAction,
  gerarBriefingAction,
  instagramAction,
  instagramResetAction,
  liveAction,
  observacoesAction,
  pautaNewsAction,
  perfilIgAction,
  realizadoAction,
  reagendarAction,
  removerConvidadoAction,
  salvarBriefingAction,
  tirarRoteiroAction,
  extraAction,
  removerExtraAction,
  sugestaoAction,
  gravadoAction,
} from "../actions";
import { STATUS_EP } from "../shared";

export const dynamic = "force-dynamic";
// Artes (Gemini + recorte) e briefing rodam dentro das actions desta página.
export const maxDuration = 300;

const input =
  "bg-[#0a0a0a] border border-[#2a2a2a] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-white/25 focus:outline-none focus:border-gold-500/50";
const area = `${input} w-full leading-relaxed`;
const card = "bg-[#111] border border-[#222] rounded-2xl p-6";
const btn2 = "text-xs border border-[#2a2a2a] hover:border-gold-500/50 text-white/70 hover:text-white rounded-lg px-3 py-1.5";

function quando(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** datetime-local no horário de Brasília. */
function localInput(iso: string): string {
  const d = new Date(iso);
  return `${brtDate(d)}T${d.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}`;
}

export default async function EpisodioPage({ params }: { params: { id: string } }) {
  await requireAcesso("agenda.ver");
  const ep = await getEpisodio(params.id);
  if (!ep) notFound();
  const t = isQuadroId(ep.quadro) ? QUADROS[ep.quadro] : null;

  const [convidados, { data: arteRows }, { data: evRows }, gcal, ig, hosts, materiais, sugestoes] = await Promise.all([
    convidadosDe(ep.id),
    db().from("agenda_artes").select("*").eq("episodio_id", ep.id).order("created_at", { ascending: false }).limit(12),
    db().from("agenda_eventos").select("*").eq("episodio_id", ep.id).order("created_at", { ascending: false }).limit(40),
    calendarAccount(),
    activeConnection("instagram").catch(() => null),
    apresentadoresDo(ep.quadro, false),
    materiaisDe(ep.id),
    sugestoesDe(ep.id),
  ]);
  // Sem escolha no episódio, entram todos os ativos do quadro.
  const noEpisodio = (id: string) => (ep.apresentadores ? ep.apresentadores.includes(id) : hosts.find((h) => h.id === id)?.ativo);
  const artes = (arteRows ?? []) as Arte[];
  const eventos = (evRows ?? []) as Evento[];
  const urls = await signedUrls([
    ...artes.flatMap((a) => [a.thumb_path, a.feed_path, a.story_path]),
    ...convidados.map((c) => c.foto_path).filter((p): p is string => !!p),
    ...hosts.map((h) => h.foto_path).filter((p): p is string => !!p),
    ...materiais.map((m) => m.path),
  ]);
  const alvos = [
    ...convidados.map((c) => ({ value: `c:${c.id}`, label: c.nome })),
    ...hosts.map((h) => ({ value: `a:${h.id}`, label: `${h.nome} (apresentador)` })),
    { value: "", label: "Do episódio (sem pessoa)" },
  ];
  const nomeAlvo = (convidadoId: string | null, apresentadorId: string | null) =>
    convidados.find((c) => c.id === convidadoId)?.nome ?? hosts.find((h) => h.id === apresentadorId)?.nome ?? null;
  const aprovada = artes.find((a) => a.id === ep.arte_id) ?? null;
  // O que a arte usa dos materiais (o resto fica de fora); o primeiro frame é a foto base.
  const naArte = materiais.filter((m) => m.usar_na_arte);
  const framesNaArte = naArte.filter((m) => m.tipo === "frame");
  // Episódio gravado: o PFC Visita, o marcado como gravado ou qualquer um que já tenha vídeo ligado.
  const temVideo = !!(ep.video_drive_id || ep.video_arquivo_id);
  const gravado = ehGravado(ep);
  // Dá para alternar entre ao vivo e estreia enquanto não há vídeo ligado.
  const podeAlternar = ep.status !== "cancelado" && ep.status !== "realizado" && ep.quadro !== "pfc-visita" && !temVideo;
  // O roteiro escrito antes de marcar como gravado ainda fala em "ao vivo".
  const b = ep.briefing;
  const marcouGravado = eventos.find((e) => e.action === "marcou como gravado: vai ao ar como estreia");
  const roteiroAoVivo = gravado && !!marcouGravado && !!b && /ao vivo|\blive\b/i.test(`${b.legenda_ig} ${b.descricao_yt}`);
  let arquivos: ArquivoDrive[] = [];
  let erroPasta: string | null = null;
  // Vídeos da central de arquivos (R2): os da pasta com o nome do quadro vêm primeiro.
  let centralDoQuadro: { id: string; label: string }[] = [];
  let centralOutros: { id: string; label: string }[] = [];
  let pastaDoVideo: string | null = null;
  if (gravado && !temVideo) {
    const [drive, { data: pastaRows }, { data: videoRows }, { data: usados }] = await Promise.all([
      pastaDrive()
        .then(listarPasta)
        .catch((e) => {
          erroPasta = e instanceof Error ? e.message : String(e);
          return [] as ArquivoDrive[];
        }),
      db().from("arquivos_pastas").select("*"),
      db().from("arquivos").select("*").eq("status", "pronto").like("mime", "video/%").order("created_at", { ascending: false }).limit(300),
      db().from("agenda_episodios").select("video_drive_id, video_arquivo_id").neq("status", "cancelado"),
    ]);
    const ja = new Set((usados ?? []).flatMap((u) => [u.video_drive_id, u.video_arquivo_id]).filter(Boolean) as string[]);
    arquivos = drive.filter((a) => !ja.has(a.id));

    const pastas = new Map(((pastaRows ?? []) as Pasta[]).map((x) => [x.id, x]));
    const trilha = (id: string) => {
      const nomes: string[] = [];
      for (let x = pastas.get(id); x && nomes.length < 10; x = x.parent_id ? pastas.get(x.parent_id) : undefined) nomes.unshift(x.nome);
      return nomes;
    };
    const norm = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const nomeQuadro = norm(t?.name ?? ep.quadro);
    for (const a of (videoRows ?? []) as Arquivo[]) {
      if (ja.has(a.id)) continue;
      const caminho = trilha(a.pasta_id);
      const item = { id: a.id, label: `${a.nome} · ${caminho.join(" / ")} · ${tamanhoLegivel(a.tamanho)}` };
      if (caminho[0] && norm(caminho[0]) === nomeQuadro) centralDoQuadro.push(item);
      else centralOutros.push(item);
    }
  }
  if (ep.video_arquivo_id) {
    const { data } = await db().from("arquivos").select("pasta_id").eq("id", ep.video_arquivo_id).maybeSingle();
    pastaDoVideo = (data?.pasta_id as string | undefined) ?? null;
  }
  const up = ep.yt_upload;
  const pct = up ? Math.floor((up.offset / up.total) * 100) : 0;
  const gb = (n: number | null) => (n ? `${(n / 1e9).toFixed(1)} GB` : "");
  const min = (s: number | null) => (s ? `${Math.floor(s / 60)} min` : "");
  const live = youtubeUrl(ep);
  const ativo = ep.status === "solicitado" || ep.status === "confirmado";
  const handles = convidados.filter((c) => c.instagram).map((c) => `@${c.instagram}`);
  const st = STATUS_EP[ep.status];
  const passou = new Date(ep.inicio) < new Date();
  // Gravado cuja data passou sem o vídeo subir: não foi ao ar (mesmo se ficou marcado como gravado).
  const naoFoiAoAr = passou && (ep.status === "confirmado" || ep.status === "realizado") && naoEstreou(ep);
  // Vídeo que já estreou não muda de data (o YouTube o tiraria do ar).
  const podeReagendar = ep.status !== "cancelado" && !(ep.yt_video_id && passou);
  // Depois de reagendar, o que ainda mostra a data antiga ou precisa ser feito de novo.
  const reag = !passou && ep.status !== "cancelado" ? eventos.find((e) => e.action === REAGENDOU) : undefined;
  const postsVelhos = reag
    ? eventos.find((e) => e.action === "deixou no perfil os posts com a data antiga" && e.created_at >= reag.created_at)
    : undefined;
  const pendReag: { texto: string; href?: string; links?: string[] }[] = [];
  if (reag) {
    if (!aprovada) pendReag.push({ texto: "Gere e escolha a arte com a data nova.", href: "#arte" });
    else if (aprovada.created_at < reag.created_at)
      pendReag.push({ texto: "A arte escolhida ainda mostra a data antiga: gere de novo e escolha a nova.", href: "#arte" });
    if (ep.ig_status === "nenhum") {
      pendReag.push({
        texto: "Confira a legenda (a data foi trocada sozinha; “hoje” e “amanhã” não) e programe o Instagram de novo.",
        href: "#instagram",
      });
    }
    if (postsVelhos?.detail) {
      pendReag.push({ texto: "Os posts com a data antiga continuam no perfil: apague pelo app.", links: postsVelhos.detail.split(" ") });
    }
    if (gravado && ep.yt_status === "nenhum" && ep.status === "confirmado") {
      pendReag.push({ texto: "Envie o vídeo ao YouTube: ele fica agendado para estrear na data nova.", href: "#video" });
    }
  }
  const blocos = blocosDoEspelho(b, ep.roteiro).map((x, i) => ({ value: String(i), label: `Espelho ${i + 1}: ${x.titulo}`.slice(0, 60) }));
  const espelho = ep.espelho_token ? linkEspelho(ep.espelho_token) : null;
  const noEspelho = materiais.filter((m) => m.bloco != null).length;
  // O roteiro pode existir só guardando as notícias extras, antes da pauta.
  const temRoteiro = (ep.roteiro?.materias.length ?? 0) > 0;
  const extras = ep.roteiro?.extras ?? [];
  const revisao = ep.espelho_token ? linkRevisao(ep.espelho_token) : null;
  const abertas = sugestoes.filter((s) => s.status === "aberta");
  const decididas = sugestoes.filter((s) => s.status !== "aberta").reverse();
  // O texto atual da parte, para avisar quando mudou depois da sugestão.
  const atual = (materia: string, campo: (typeof sugestoes)[number]["campo"]) => {
    const m = ep.roteiro?.materias.find((x) => x.titulo === materia);
    return m ? valorDoCampo(m, campo) : undefined;
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] pb-20">
      <AdminHeader />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div>
          <a href="/admin/agenda" className="text-white/40 hover:text-white text-sm">← Agenda</a>
          <div className="flex flex-wrap items-center gap-3 mt-3">
            {t && <QuadroLogo quadro={t.id} nome={t.name} className="w-9 h-9" />}
            {t && (
              <span
                className="text-xs font-black px-2.5 py-1 rounded-md"
                style={{ color: t.selo.text, background: t.selo.bg2 ? `linear-gradient(90deg, ${t.selo.bg} 50%, ${t.selo.bg2} 50%)` : t.selo.bg }}
              >
                {t.name.toUpperCase()}
              </span>
            )}
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${st.cls}`}>{st.label}</span>
            {gravado && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border border-red-500/40 bg-red-500/10 text-red-300">
                ▶ Estreia (gravado)
              </span>
            )}
          </div>
          <h1 className="text-2xl font-bold text-white mt-2 capitalize">{quandoLongo(ep.inicio)}</h1>
          <p className="text-white/50 text-sm">
            {convidados.map((c) => c.nome).join(", ") || "Sem convidado"} · {ep.duracao_min} min
            {ep.tema && <> · {ep.tema}</>}
          </p>

          <div className="flex flex-wrap items-start gap-2 mt-4">
            {ep.status === "solicitado" && (
              <ProducaoForm action={confirmarAction} label="Confirmar" pending="Confirmando (gera o roteiro)...">
                <input type="hidden" name="id" value={ep.id} />
              </ProducaoForm>
            )}
            {ep.status === "confirmado" && new Date(ep.inicio) < new Date() && (
              <form action={realizadoAction}>
                <input type="hidden" name="id" value={ep.id} />
                <button className={btn2}>{gravado ? "Marcar como exibido" : "Marcar como gravado"}</button>
              </form>
            )}
            {podeReagendar && (
              <details className="relative" open={naoFoiAoAr}>
                <summary className={`${btn2} cursor-pointer list-none`}>
                  {ep.status === "realizado" ? "Não foi ao ar? Reagendar" : "Reagendar"}
                </summary>
                <ProducaoForm
                  action={reagendarAction}
                  label="Reagendar"
                  pending="Reagendando..."
                  okMessage="Reagendado. Veja abaixo o que falta refazer."
                  className="mt-2 flex flex-wrap gap-2 items-start"
                  buttonClassName={btn2}
                >
                  <input type="hidden" name="id" value={ep.id} />
                  <input type="date" name="data" required defaultValue={passou ? undefined : brtDate(ep.inicio)} className={input} />
                  <input type="time" name="hora" required defaultValue={localInput(ep.inicio).slice(11)} className={input} />
                  <input type="number" name="duracao" defaultValue={ep.duracao_min} min={15} step={15} className={`${input} w-20`} title="Duração (min)" />
                  <input name="motivo" placeholder="Motivo (ex.: pendências na arte)" maxLength={200} className={`${input} w-64`} />
                </ProducaoForm>
                <p className="text-white/30 text-xs mt-1 max-w-xl">
                  Move o convite da agenda, a live e o vídeo agendado no YouTube, troca a data na legenda e nos textos e libera o
                  Instagram para postar de novo. A arte tem a data desenhada: gere outra depois.
                </p>
              </details>
            )}
            {podeAlternar && (
              <ProducaoForm
                action={gravadoAction}
                label={gravado ? "Voltar para ao vivo" : "Já gravado? Vai ao ar como estreia"}
                pending="Salvando..."
                buttonClassName={btn2}
              >
                <input type="hidden" name="id" value={ep.id} />
                <input type="hidden" name="gravado" value={gravado ? "0" : "1"} />
              </ProducaoForm>
            )}
            {ativo && (
              <details>
                <summary className={`${btn2} cursor-pointer list-none hover:!border-red-500/50 hover:!text-red-400`}>Cancelar</summary>
                <ProducaoForm
                  action={cancelarAction}
                  label="Cancelar episódio"
                  pending="Cancelando..."
                  className="mt-2 flex flex-wrap gap-2 items-start"
                  buttonClassName="text-xs border border-red-500/40 text-red-400 hover:bg-red-500/10 rounded-lg px-3 py-1.5"
                >
                  <input type="hidden" name="id" value={ep.id} />
                  <input name="motivo" placeholder="Motivo (opcional)" className={`${input} w-64`} />
                </ProducaoForm>
                <p className="text-white/30 text-xs mt-1">Apaga o evento da agenda (o convidado é avisado) e a live agendada.</p>
              </details>
            )}
          </div>
        </div>

        {naoFoiAoAr && (
          <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
            <strong className="text-red-300">Não foi ao ar.</strong> A data ({quandoLongo(ep.inicio)}) passou e o vídeo não
            subiu ao YouTube{ep.status === "realizado" ? ", mas o episódio ficou marcado como gravado" : ""}. Use{" "}
            <strong>Reagendar</strong> acima para escolher a nova data.
          </div>
        )}
        {pendReag.length > 0 && reag && (
          <div className="rounded-2xl border border-yellow-500/40 bg-yellow-500/10 p-4 text-sm text-yellow-100">
            <p>
              <strong className="text-yellow-300">Reagendado</strong>
              {reag.detail && <span className="text-yellow-100/70"> ({reag.detail})</span>}. Falta refazer:
            </p>
            <ul className="mt-2 space-y-1 list-disc pl-5">
              {pendReag.map((x) => (
                <li key={x.texto}>
                  {x.href ? <a href={x.href} className="underline hover:text-white">{x.texto}</a> : x.texto}
                  {x.links
                    ?.filter((u) => u.startsWith("http"))
                    .map((u) => (
                      <a key={u} href={u} target="_blank" className="ml-2 text-yellow-300 underline">ver post ↗</a>
                    ))}
                </li>
              ))}
            </ul>
            <p className="text-yellow-100/50 text-xs mt-2">
              O convite do Google Calendar{ep.yt_broadcast_id ? ", a live" : ""}
              {ep.yt_video_id ? " e a estreia do vídeo" : ""} já foram para a data nova. Se a agenda da semana já tinha sido
              postada, refaça em <a href="/admin/agenda/semana" className="underline">Agenda da semana</a>.
            </p>
          </div>
        )}

        {/* ---- Convidados ---- */}
        <section className={card}>
          <h2 className="text-white font-bold">Convidados</h2>
          {convidados.length === 0 && (
            <p className="text-white/40 text-sm mt-1">Sem convidado: a arte sai só com o apresentador e o tema da semana.</p>
          )}
          <div className="mt-4 space-y-5">
            {convidados.map((c) => {
              const foto = (c.foto_path && urls.get(c.foto_path)) || c.ig_perfil?.picture || null;
              const p = c.ig_perfil;
              const link = linkConvidado(c.token);
              const wa = c.whatsapp
                ? `https://wa.me/${c.whatsapp}?text=${encodeURIComponent(
                    `Oi, ${c.nome.split(" ")[0]}! Aqui é da produção do ${t?.name ?? "Fora da Caixa"}. Sua participação é ${quandoLongo(ep.inicio)}. Por este link você completa o briefing e manda sua foto: ${link}`
                  )}`
                : null;
              return (
                <div key={c.id} className="flex flex-wrap gap-4 border-t border-[#1c1c1c] pt-4 first:border-0 first:pt-0">
                  {foto ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={foto} alt="" className="w-24 h-24 object-cover rounded-xl bg-black shrink-0" />
                  ) : (
                    <div className="w-24 h-24 rounded-xl bg-[#0a0a0a] border border-dashed border-[#333] text-white/30 text-xs flex items-center justify-center text-center shrink-0">
                      sem foto
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-white font-semibold">{c.nome}</span>
                      {c.instagram && (
                        <a href={`https://instagram.com/${c.instagram}`} target="_blank" className="text-gold-400 hover:underline">
                          @{c.instagram}
                        </a>
                      )}
                      {p?.followers != null && <span className="text-white/40 text-xs">{p.followers.toLocaleString("pt-BR")} seguidores</span>}
                      {wa && <a href={wa} target="_blank" className="text-emerald-400 text-xs hover:underline">WhatsApp ↗</a>}
                      {c.email && <span className="text-white/40 text-xs">{c.email}</span>}
                    </div>
                    {p?.erro && <p className="text-yellow-300/80 text-xs">Instagram: {p.erro}</p>}
                    {p?.biography && <p className="text-white/45 text-xs whitespace-pre-line">IG: {p.biography}</p>}
                    {c.bio && <p className="text-white/70"><span className="text-white/35">Quem é:</span> {c.bio}</p>}
                    {c.temas && <p className="text-white/70"><span className="text-white/35">Temas:</span> {c.temas}</p>}
                    {c.divulgar && <p className="text-white/70"><span className="text-white/35">Divulgar:</span> {c.divulgar}</p>}
                    {c.links && <p className="text-white/70 break-all"><span className="text-white/35">Links:</span> {c.links}</p>}
                    <ProducaoForm action={cargoConvidadoAction} label="Salvar" pending="..." okMessage="Salvo." className="flex flex-wrap items-center gap-2" buttonClassName={btn2}>
                      <input type="hidden" name="convidado" value={c.id} />
                      <input name="cargo" defaultValue={c.cargo ?? ""} placeholder="Na arte, embaixo do nome (ex.: EMPRESÁRIO)" className={`${input} w-72`} />
                    </ProducaoForm>
                    <p className="text-xs text-white/35">
                      {c.briefing_em ? `Briefing salvo em ${quando(c.briefing_em)}` : "Ainda não preencheu o briefing"}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <CopyButton value={link} label="Copiar link do convidado" />
                      {c.instagram && (
                        <form action={perfilIgAction}>
                          <input type="hidden" name="convidado" value={c.id} />
                          <button className={btn2}>Ler perfil do Instagram</button>
                        </form>
                      )}
                      <ProducaoForm action={fotoConvidadoAction} label="Enviar foto" pending="Enviando..." className="flex items-center gap-2" buttonClassName={btn2}>
                        <input type="hidden" name="convidado" value={c.id} />
                        <input type="file" name="foto" accept="image/*" className="text-xs text-white/50 w-48" />
                      </ProducaoForm>
                      {convidados.length > 1 && (
                        <form action={removerConvidadoAction}>
                          <input type="hidden" name="convidado" value={c.id} />
                          <button className="text-xs text-white/30 hover:text-red-400">Remover</button>
                        </form>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {ativo && (
            <details className="mt-5">
              <summary className="text-xs text-white/50 hover:text-white cursor-pointer">+ Adicionar convidado</summary>
              <ProducaoForm action={addConvidadoAction} label="Adicionar" pending="Adicionando..." className="mt-2 flex flex-wrap gap-2 items-start" buttonClassName={btn2}>
                <input type="hidden" name="id" value={ep.id} />
                <input name="nome" required placeholder="Nome" className={`${input} w-48`} />
                <input name="instagram" placeholder="@instagram" className={`${input} w-36`} />
                <input name="whatsapp" placeholder="WhatsApp" className={`${input} w-36`} />
                <input name="email" type="email" placeholder="E-mail" className={`${input} w-48`} />
                <input name="cargo" placeholder="Cargo na arte" className={`${input} w-44`} />
              </ProducaoForm>
            </details>
          )}
        </section>

        {/* ---- Apresentadores ---- */}
        <section className={card}>
          <h2 className="text-white font-bold">Apresentadores na arte</h2>
          {hosts.length === 0 ? (
            <p className="text-white/40 text-sm mt-1">
              Nenhum apresentador cadastrado para este quadro. <a href="/admin/agenda/config" className="text-gold-400 underline">Cadastrar</a>
            </p>
          ) : (
            <>
              <p className="text-white/40 text-sm mt-1">
                Quem entra na arte deste episódio. Para usar outra foto só nesta semana, mande em Materiais como “Foto do
                apresentador”.
              </p>
              <ProducaoForm action={apresentadoresEpisodioAction} label="Salvar" pending="Salvando..." okMessage="Salvo." className="mt-3 flex flex-wrap items-center gap-4" buttonClassName={btn2}>
                <input type="hidden" name="id" value={ep.id} />
                {hosts.map((h) => {
                  const extra = materiais.find((m) => m.tipo === "apresentador" && m.apresentador_id === h.id && m.usar_na_arte);
                  const u = urls.get(extra?.path ?? h.foto_path ?? "");
                  return (
                    <label key={h.id} className="flex items-center gap-2 text-sm text-white/80">
                      <input type="checkbox" name="apresentador" value={h.id} defaultChecked={!!noEpisodio(h.id)} />
                      {u ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={u} alt="" className="w-10 h-10 rounded-lg object-cover bg-black" />
                      ) : (
                        <span className="w-10 h-10 rounded-lg border border-dashed border-[#333] text-[9px] text-white/30 flex items-center justify-center">sem foto</span>
                      )}
                      <span>
                        {h.nome} <span className="text-white/35 text-xs">{h.papel}{extra ? " · foto da semana" : ""}</span>
                      </span>
                    </label>
                  );
                })}
              </ProducaoForm>
            </>
          )}
        </section>

        {/* ---- Materiais ---- */}
        <section className={card}>
          <h2 className="text-white font-bold">Materiais</h2>
          <p className="text-white/40 text-sm mt-1">
            O que o convidado mandou pelo link e o que a equipe subir aqui. Na arte por IA entram as fotos marcadas, até 4
            logos/referências (ex.: o cão, a viatura, o produto) e a foto da semana do apresentador.
          </p>
          <div className="mt-4">
            <MaterialUploader
              pedir={pedirUploadAction.bind(null, ep.id)}
              registrar={registrarMaterialAction.bind(null, ep.id)}
              tipos={(Object.keys(MATERIAL_TIPOS) as MaterialTipo[]).map((v) => ({ value: v, label: MATERIAL_TIPOS[v] }))}
              alvos={alvos}
              blocos={blocos}
              tipoInicial={ep.quadro === "pfc-news" ? "outro" : undefined}
              inputCls={input}
              buttonCls={btn2}
            />
          </div>
          {materiais.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5">
              {materiais.map((m) => {
                const u = urls.get(m.path);
                const quem = nomeAlvo(m.convidado_id, m.apresentador_id);
                return (
                  <div key={m.id} className={`text-xs rounded-lg p-2 border ${m.usar_na_arte ? "border-emerald-500 ring-1 ring-emerald-500/40 bg-emerald-500/5" : "border-[#222]"}`}>
                    <a href={u} target="_blank" download className="block">
                      {m.mime.startsWith("image/") && u ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={u} alt={m.nome} className="w-full aspect-square object-cover rounded-md bg-black" />
                      ) : (
                        <div className="w-full aspect-square rounded-md bg-[#0a0a0a] border border-[#2a2a2a] flex items-center justify-center text-white/40 p-2 text-center break-all">
                          {m.mime.split("/")[0]} · {m.nome}
                        </div>
                      )}
                    </a>
                    <p className="text-white/40 truncate mt-1" title={m.nome}>
                      {quem ? `${quem} · ` : ""}{m.enviado_por === "convidado" ? "convidado" : m.enviado_por.split("@")[0]}
                    </p>
                    <ProducaoForm action={materialAction} label="Salvar" pending="..." autoSave className="mt-1 space-y-1">
                      <input type="hidden" name="material" value={m.id} />
                      <input type="hidden" name="convidado" value={m.convidado_id ?? ""} />
                      <select name="tipo" defaultValue={m.tipo} className={`${input} w-full`}>
                        {(Object.keys(MATERIAL_TIPOS) as MaterialTipo[]).map((v) => (
                          <option key={v} value={v}>{MATERIAL_TIPOS[v]}</option>
                        ))}
                      </select>
                      <select name="apresentador" defaultValue={m.apresentador_id ?? ""} className={`${input} w-full`}>
                        <option value="">— apresentador (se for foto dele)</option>
                        {hosts.map((h) => <option key={h.id} value={h.id}>{h.nome}</option>)}
                      </select>
                      {blocos.length > 0 && (
                        <select name="bloco" defaultValue={m.bloco ?? ""} className={`${input} w-full`}>
                          <option value="">— fora do espelho</option>
                          {blocos.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                        </select>
                      )}
                      <label className="flex items-center gap-1 text-white/60">
                        <input type="checkbox" name="usar" value="1" defaultChecked={m.usar_na_arte} /> usar na arte
                      </label>
                    </ProducaoForm>
                    {m.mime === "application/pdf" && (
                      <ProducaoForm action={importarRoteiroAction} label="Usar como roteiro do espelho" pending="Lendo o roteiro (~1 min)..." className="mt-1" buttonClassName="text-[11px] text-gold-400 hover:text-gold-300 text-left">
                        <input type="hidden" name="id" value={ep.id} />
                        <input type="hidden" name="material" value={m.id} />
                      </ProducaoForm>
                    )}
                    <form action={materialRemoverAction}>
                      <input type="hidden" name="material" value={m.id} />
                      <button className="text-[11px] text-white/30 hover:text-red-400">apagar</button>
                    </form>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ---- Roteiro ---- */}
        <section id="roteiro" className={`${card} scroll-mt-6`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-white font-bold">Roteiro do apresentador</h2>
            <ProducaoForm
              action={gerarBriefingAction}
              label={b ? "Gerar de novo com IA" : "Gerar com IA"}
              pending="Gerando (~15 s)..."
              buttonClassName={b ? btn2 : "btn-primary px-4 py-2 rounded-lg text-sm font-bold"}
            >
              <input type="hidden" name="id" value={ep.id} />
            </ProducaoForm>
          </div>
          <p className="text-white/40 text-sm mt-1">
            A IA monta resumo, pauta, título e descrição da live e a legenda do Instagram a partir do briefing do
            convidado. Revise: ela não conhece o convidado além disso.
          </p>
          {ep.quadro === "pfc-news" && (
            <div className="mt-4 rounded-xl border border-gold-500/20 bg-gold-500/5 p-4">
              <p className="text-white/70 text-sm">
                <strong className="text-white">Notícias da semana:</strong> lê os posts dos perfis de notícia e das prefeituras
                no Instagram e as notícias dos sites das prefeituras (listas em{" "}
                <a href="/admin/agenda/config" className="text-gold-400 underline">Configurar</a>), mais as notícias de outras
                fontes abaixo, e escreve o roteiro no formato do apresentador, com a fonte e a foto de cada matéria.
              </p>
              <ProducaoForm action={pautaNewsAction} label="Buscar notícias e gerar roteiro" pending="Lendo as fontes e escrevendo o roteiro (~1 min)..." className="mt-3 flex flex-wrap items-center gap-2" buttonClassName="btn-primary px-4 py-2 rounded-lg text-sm font-bold">
                <input type="hidden" name="id" value={ep.id} />
                <label className="text-xs text-white/60">
                  dos últimos
                  <select name="dias" defaultValue="7" className={`${input} mx-1`}>
                    {[3, 5, 7, 10, 14].map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  dias
                </label>
              </ProducaoForm>
              {b?.noticias && b.noticias.length > 0 && (
                <ol className="mt-4 space-y-3 list-decimal list-inside">
                  {b.noticias.map((n, i) => (
                    <li key={i} className="text-sm text-white/80">
                      <strong className="text-white">{n.titulo}</strong>
                      <p className="text-white/55 ml-5">{n.resumo}</p>
                      <p className="ml-5 text-xs flex flex-wrap gap-x-3">
                        {n.fontes.map((f) => (
                          f.url ? (
                            <a key={f.url} href={f.url} target="_blank" className="text-gold-400 hover:underline">{f.rotulo ?? (f.handle.includes(".") ? f.handle : `@${f.handle}`)} ↗</a>
                          ) : (
                            <span key={f.handle} className="text-white/50">{f.rotulo ?? f.handle}</span>
                          )
                        ))}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
              <div className="mt-4 border-t border-gold-500/20 pt-4">
                <p className="text-sm text-white font-bold">Notícias de outras fontes</p>
                <p className="text-white/50 text-xs mt-1">
                  Uma notícia que não veio dos perfis nem dos sites das prefeituras (um portal, a EPTV, um release do WhatsApp):
                  cole o link e/ou o texto e dê o nome da fonte para o GC.{" "}
                  {temRoteiro
                    ? "A IA escreve a matéria no formato do apresentador e ela entra no roteiro na posição escolhida, com a foto da página."
                    : "Ela fica guardada e entra no roteiro quando você clicar em \"Buscar notícias e gerar roteiro\"."}{" "}
                  Fica guardada também se a pauta for gerada de novo.
                </p>
                {extras.length > 0 && (
                  <ul className="mt-3 space-y-1">
                    {extras.map((x, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-2 text-xs text-white/70">
                        <span className="text-white">{x.materia}</span>
                        <span className="text-white/40">· {x.fonte}</span>
                        {x.url && <a href={x.url} target="_blank" className="text-gold-400 hover:underline">link ↗</a>}
                        <form action={removerExtraAction}>
                          <input type="hidden" name="id" value={ep.id} />
                          <input type="hidden" name="indice" value={i} />
                          <button className="text-white/30 hover:text-red-400">tirar</button>
                        </form>
                      </li>
                    ))}
                  </ul>
                )}
                <ProducaoForm
                  action={extraAction}
                  label={temRoteiro ? "Escrever e pôr no roteiro" : "Guardar para a pauta"}
                  pending={temRoteiro ? "Escrevendo a matéria (~30 s)..." : "Guardando..."}
                  okMessage={temRoteiro ? "Pronto: está no roteiro e no espelho." : "Guardada: entra quando gerar a pauta."}
                  className="mt-3 space-y-2"
                  buttonClassName={btn2}
                >
                  <input type="hidden" name="id" value={ep.id} />
                  <div className="flex flex-wrap gap-2">
                    <input name="url" type="url" placeholder="Link da notícia (opcional se colar o texto)" className={`${input} flex-1 min-w-[16rem]`} />
                    <input name="fonte" placeholder="Fonte no GC (ex.: EPTV)" className={`${input} w-44`} />
                  </div>
                  <textarea name="texto" rows={4} placeholder="Texto da notícia: cole quando o site não deixar ler ou quando ela veio pelo WhatsApp" className={area} />
                  {temRoteiro && (
                    <label className="block text-white/50 text-xs">
                      Entra
                      <select name="posicao" defaultValue="" className={`${input} ml-2`}>
                        <option value="">antes do encerramento</option>
                        {ep.roteiro!.materias.slice(0, -1).map((m, i) => (
                          <option key={i} value={i + 1}>depois de {i + 1}. {m.titulo.slice(0, 50)}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </ProducaoForm>
              </div>
              <p className="text-white/30 text-xs mt-3">
                Só entram perfis Business/Creator; perfil que não deu para ler aparece no histórico. Confira cada notícia no post
                original antes de falar no ar.
              </p>
            </div>
          )}
          {b && (
            <ProducaoForm action={salvarBriefingAction} label="Salvar roteiro" pending="Salvando..." okMessage="Salvo." className="mt-4 space-y-3">
              <input type="hidden" name="id" value={ep.id} />
              <label className="block text-white/50 text-xs">Resumo do convidado
                <textarea name="resumo" rows={4} defaultValue={b.resumo} className={area} />
              </label>
              <label className="block text-white/50 text-xs">Pauta (## bloco, - pergunta)
                <textarea name="pauta" rows={14} defaultValue={pautaTexto(b.pauta)} className={`${area} font-mono`} />
              </label>
              <label className="block text-white/50 text-xs">Cuidados
                <textarea name="cuidados" rows={2} defaultValue={b.cuidados} className={area} />
              </label>
              <label className="block text-white/50 text-xs">Título da live
                <input name="titulo_live" maxLength={100} defaultValue={b.titulo_live} className={`${input} w-full`} />
              </label>
              <label className="block text-white/50 text-xs">Descrição da live
                <textarea name="descricao_yt" rows={5} defaultValue={b.descricao_yt} className={area} />
              </label>
              <label className="block text-white/50 text-xs">Legenda do Instagram
                <textarea name="legenda_ig" rows={5} defaultValue={ep.ig_legenda ?? b.legenda_ig} className={area} />
              </label>
              <div className="text-white/50 text-xs">Headline da arte
                <div className="flex flex-wrap gap-2 mt-1">
                  <input name="l1" defaultValue={b.arte.l1} placeholder="Linha 1" className={`${input} w-56`} />
                  <input name="l2" defaultValue={b.arte.l2} placeholder="Linha 2 (destaque)" className={`${input} w-44`} />
                  <input name="l3" defaultValue={b.arte.l3 ?? ""} placeholder="Linha 3 (opcional)" className={`${input} w-44`} />
                </div>
              </div>
              <label className="block text-white/50 text-xs">Tópicos da arte (separados por •)
                <input name="topicos" defaultValue={b.arte.topicos ?? ""} placeholder="DISCIPLINA • TREINAMENTO • SEGURANÇA PÚBLICA" className={`${input} w-full`} />
              </label>
              <label className="block text-white/50 text-xs">Frase de apoio (opcional)
                <input name="sub" defaultValue={b.arte.sub ?? ""} placeholder="OS BASTIDORES DO CRESCIMENTO NO MERCADO JURÍDICO" className={`${input} w-full`} />
              </label>
              <label className="block text-white/50 text-xs">Cenário da arte por IA
                <textarea name="cena" rows={2} defaultValue={b.arte.cena ?? ""} placeholder="Elementos do fundo que combinam com o tema, sem pessoas nem texto" className={area} />
              </label>
            </ProducaoForm>
          )}
        </section>

        {/* ---- Revisão do roteiro ---- */}
        {temRoteiro && (
          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-white font-bold">
                Revisão do roteiro
                {abertas.length > 0 && <span className="ml-2 text-xs font-bold px-2 py-0.5 rounded-full bg-gold-500/15 text-gold-300">{abertas.length} em aberto</span>}
              </h2>
            </div>
            <p className="text-white/40 text-sm mt-1">
              Mande o link para o apresentador, os comentaristas e a régie: eles leem o roteiro e sugerem edição em cada parte
              (manchete, leitura, comentário, H, reflexão, serviço) ou comentam a matéria. Aceita, a edição entra no roteiro e no
              espelho na hora; o roteiro ajustado não é apagado se a pauta for gerada de novo.
            </p>
            {revisao ? (
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <code className="text-xs text-gold-300 bg-black/40 border border-[#2a2a2a] rounded-lg px-2.5 py-1.5 break-all">{revisao}</code>
                <CopyButton value={revisao} className={btn2} />
                <a href={revisao} target="_blank" className={btn2}>Abrir ↗</a>
              </div>
            ) : (
              <ProducaoForm action={espelhoAction} label="Criar link de revisão" pending="Criando..." className="mt-3" buttonClassName="btn-primary px-4 py-2 rounded-lg text-sm font-bold">
                <input type="hidden" name="id" value={ep.id} />
                <p className="text-white/30 text-xs mb-2">Usa o mesmo link do espelho da transmissão, com /roteiro no lugar de /espelho.</p>
              </ProducaoForm>
            )}
            {abertas.length > 0 && (
              <div className="mt-5 space-y-3">
                {abertas.map((s) => {
                  const agora = atual(s.materia, s.campo);
                  const mudou = s.campo !== "geral" && agora !== undefined && (agora ?? "").trim() !== (s.original ?? "").trim();
                  return (
                    <div key={s.id} className="rounded-xl border border-[#2a2a2a] bg-black/30 p-4">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <strong className="text-white">{s.autor}</strong>
                        <span className="text-white/40">{quando(s.created_at)}</span>
                        <span className="text-white/60">· {s.materia} · {CAMPOS[s.campo]}</span>
                      </div>
                      {s.proposta !== null && <Diferenca antes={s.original ?? ""} depois={s.proposta} className="mt-2 text-sm text-white/80" />}
                      {s.comentario && <p className="mt-2 text-sm text-white/60 italic">“{s.comentario}”</p>}
                      {agora === undefined && <p className="mt-2 text-xs text-red-400">Essa matéria não está mais no roteiro (mudou de título ou saiu).</p>}
                      {mudou && <p className="mt-2 text-xs text-gold-400">O texto dessa parte mudou depois da sugestão: aceitar troca pelo texto sugerido inteiro.</p>}
                      <div className="flex gap-2 mt-3">
                        <ProducaoForm action={sugestaoAction} label={s.proposta !== null ? "Aceitar" : "Resolvido"} pending="..." buttonClassName="text-xs border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 rounded-lg px-3 py-1.5">
                          <input type="hidden" name="sugestao" value={s.id} />
                          <input type="hidden" name="aceitar" value="1" />
                        </ProducaoForm>
                        {s.proposta !== null && (
                          <ProducaoForm action={sugestaoAction} label="Recusar" pending="..." buttonClassName={btn2}>
                            <input type="hidden" name="sugestao" value={s.id} />
                            <input type="hidden" name="aceitar" value="0" />
                          </ProducaoForm>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {decididas.length > 0 && (
              <details className="mt-4">
                <summary className="text-xs text-white/40 hover:text-white/70 cursor-pointer">{decididas.length} já decididas</summary>
                <ul className="mt-2 space-y-1 text-xs text-white/50">
                  {decididas.map((s) => (
                    <li key={s.id}>
                      <span className={s.status === "aceita" ? "text-emerald-400" : "text-white/40"}>{s.status}</span> · {s.autor} · {s.materia} ·{" "}
                      {CAMPOS[s.campo]}
                      {s.decidida_por && <> · por {s.decidida_por.split("@")[0]}</>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}

        {/* ---- Espelho da transmissão ---- */}
        <section className={card}>
          <h2 className="text-white font-bold">Espelho da transmissão</h2>
          <p className="text-white/40 text-sm mt-1">
            O roteiro bloco a bloco com as imagens de cada bloco, num link sem login para a equipe técnica acompanhar o
            âncora e os comentaristas. Quem estiver com o link marca o bloco no ar (botões ou PageDown/PageUp) e as outras
            telas seguem em segundos. Para pôr uma imagem num bloco, escolha o bloco em Materiais.
          </p>
          <div className="mt-4 rounded-xl border border-[#2a2a2a] bg-black/30 p-4">
            {temRoteiro ? (
              <div className="flex flex-wrap items-center gap-3">
                {ep.roteiro!.origem === "editado" ? (
                  <p className="text-sm text-white/80 flex-1">
                    <strong className="text-white">Roteiro da IA ajustado na revisão</strong>: {ep.roteiro!.materias.length} blocos.
                    Gerar a pauta de novo não apaga os ajustes.
                  </p>
                ) : ep.roteiro!.origem === "ia" ? (
                  <p className="text-sm text-white/80 flex-1">
                    <strong className="text-white">Roteiro gerado pela IA no formato do apresentador</strong>:{" "}
                    {ep.roteiro!.materias.length} blocos, em {quando(ep.roteiro!.importado_em)}. Baixe em texto para ele ajustar no
                    Word/Docs e suba de volta como PDF ou texto: aí passa a valer o dele.
                  </p>
                ) : (
                  <p className="text-sm text-white/80 flex-1">
                    <strong className="text-white">Segue o roteiro do apresentador</strong>
                    {ep.roteiro!.arquivo && <> ({ep.roteiro!.arquivo})</>}: {ep.roteiro!.materias.length} blocos, lido em{" "}
                    {quando(ep.roteiro!.importado_em)}. Gerar a pauta de novo não apaga o roteiro dele.
                  </p>
                )}
                <a href={`/admin/agenda/${ep.id}/roteiro`} className={btn2}>Baixar em texto</a>
                {ep.roteiro!.origem !== "ia" && (
                  <form action={tirarRoteiroAction}>
                    <input type="hidden" name="id" value={ep.id} />
                    <button className={btn2}>Voltar para a pauta da IA</button>
                  </form>
                )}
              </div>
            ) : (
              <p className="text-sm text-white/60">
                <strong className="text-white">Roteiro do apresentador:</strong> suba o PDF dele em Materiais e clique em
                &quot;Usar como roteiro do espelho&quot;, ou cole o texto abaixo. O espelho passa a ter um bloco por matéria dele, com
                manchete (GC), leitura, comentário, a piada e a pergunta para reflexão, sem a IA mudar o texto.
              </p>
            )}
            <details className="mt-2">
              <summary className="text-xs text-white/40 hover:text-white/70 cursor-pointer">{temRoteiro ? "Trocar pelo texto colado" : "Colar o texto do roteiro"}</summary>
              <ProducaoForm action={importarRoteiroAction} label="Usar no espelho" pending="Lendo o roteiro (~1 min)..." className="mt-2 space-y-2" buttonClassName={btn2}>
                <input type="hidden" name="id" value={ep.id} />
                <textarea name="texto" rows={8} placeholder="Cole aqui o roteiro inteiro (do Word ou Docs)" className={area} />
              </ProducaoForm>
            </details>
          </div>
          {!b && !temRoteiro ? (
            <p className="text-white/50 text-sm mt-3">Gere o roteiro ou use o do apresentador primeiro: o espelho sai dos blocos.</p>
          ) : espelho ? (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <code className="text-xs text-gold-300 bg-black/40 border border-[#2a2a2a] rounded-lg px-2.5 py-1.5 break-all">{espelho}</code>
                <CopyButton value={espelho} className={btn2} />
                <a href={espelho} target="_blank" className={btn2}>Abrir ↗</a>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-white/50">
                <span>Tela para o OBS (fonte de navegador, 1920×1080), só com a imagem do bloco no ar:</span>
                <CopyButton value={`${espelho}/tela`} label="Copiar" className={btn2} />
                <CopyButton value={`${espelho}/tela?fundo=transparente`} label="Copiar com fundo transparente" className={btn2} />
              </div>
              {ep.quadro === "pfc-news" && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-white/50">
                  <span>Telejornal para o OBS (por cima da câmera), com a imagem ao lado do apresentador e o GC:</span>
                  <CopyButton value={`${espelho}/jornal?so=imagem`} label="Copiar só a imagem" className={btn2} />
                  <CopyButton value={`${espelho}/jornal?so=gc`} label="Copiar só o GC" className={btn2} />
                  <a href={`${espelho}/jornal?previa=2`} target="_blank" className={btn2}>Conferir ↗</a>
                </div>
              )}
              <p className="text-white/50 text-xs">
                {blocos.length} blocos · {noEspelho} {noEspelho === 1 ? "imagem" : "imagens"} no espelho
                {ep.espelho_atual != null && <> · no ar: bloco {ep.espelho_atual + 1}</>}
              </p>
              <details>
                <summary className="text-xs text-white/30 hover:text-white/60 cursor-pointer">Trocar o link</summary>
                <ProducaoForm action={espelhoAction} label="Gerar link novo" pending="Gerando..." className="mt-2" buttonClassName="text-xs border border-red-500/40 text-red-400 hover:bg-red-500/10 rounded-lg px-3 py-1.5">
                  <input type="hidden" name="id" value={ep.id} />
                  <input type="hidden" name="trocar" value="1" />
                  <p className="text-white/30 text-xs mb-2">O link atual para de abrir para quem já tem.</p>
                </ProducaoForm>
              </details>
            </div>
          ) : (
            <ProducaoForm action={espelhoAction} label="Criar link do espelho" pending="Criando..." className="mt-4" buttonClassName="btn-primary px-4 py-2 rounded-lg text-sm font-bold">
              <input type="hidden" name="id" value={ep.id} />
            </ProducaoForm>
          )}
        </section>

        {/* ---- Vídeo gravado (Drive → YouTube) ---- */}
        {gravado && (
          <section id="video" className={`${card} scroll-mt-6`}>
            <h2 className="text-white font-bold">Vídeo gravado</h2>
            <p className="text-white/40 text-sm mt-1">
              O episódio pronto fica na central de arquivos ou no Drive. O hub tira frames dele para a arte, sobe o vídeo
              para o YouTube em pedaços, direto do arquivo e agendado para estrear em {quandoLongo(ep.inicio)}, e manda
              cortar no Contenta depois da estreia.
            </p>
            {roteiroAoVivo && (
              <p className="text-yellow-300/80 text-xs mt-2">
                O roteiro foi escrito para live (fala em “ao vivo”): <a href="#roteiro" className="underline">gere de novo</a> para
                os textos falarem em estreia.
              </p>
            )}
            {!temVideo && (
              <p className="text-white/40 text-xs mt-2">
                Ainda não subiu? Envie o arquivo na <a href="/admin/arquivos" className="text-gold-400 underline">central de arquivos</a>,
                na pasta do quadro, e escolha aqui.
              </p>
            )}
            {!temVideo ? (
              <ProducaoForm action={ligarVideoAction} label="Ligar vídeo" pending="Lendo o vídeo..." className="mt-4 flex flex-wrap items-start gap-2" buttonClassName={btn2}>
                <input type="hidden" name="id" value={ep.id} />
                {centralDoQuadro.length + centralOutros.length + arquivos.length > 0 ? (
                  <select name="arquivo" defaultValue="" className={`${input} min-w-64 max-w-full`}>
                    <option value="">Escolha o vídeo...</option>
                    {centralDoQuadro.length > 0 && (
                      <optgroup label={`Central de arquivos: ${t?.name ?? "pasta do quadro"}`}>
                        {centralDoQuadro.map((a) => (
                          <option key={a.id} value={`r2:${a.id}`}>{a.label}</option>
                        ))}
                      </optgroup>
                    )}
                    {centralOutros.length > 0 && (
                      <optgroup label="Central de arquivos: outras pastas">
                        {centralOutros.map((a) => (
                          <option key={a.id} value={`r2:${a.id}`}>{a.label}</option>
                        ))}
                      </optgroup>
                    )}
                    {arquivos.length > 0 && (
                      <optgroup label="Pasta do Drive">
                        {arquivos.map((a) => (
                          <option key={a.id} value={`${a.id}|${a.nome}`}>{a.nome}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                ) : (
                  <p className="text-white/40 text-xs w-full">
                    Nenhum vídeo livre na <a href="/admin/arquivos" className="underline">central de arquivos</a> nem na pasta do Drive.
                  </p>
                )}
                <input name="link" placeholder="ou cole o link do arquivo no Drive" className={`${input} w-72`} />
                {erroPasta && <p className="text-yellow-300/80 text-xs w-full">Drive: {erroPasta}</p>}
              </ProducaoForm>
            ) : (
              <div className="mt-4 space-y-4 text-sm">
                <p className="text-white/80">
                  {ep.video_drive_id ? (
                    <a href={`https://drive.google.com/file/d/${ep.video_drive_id}/view`} target="_blank" className="text-gold-400 hover:underline">
                      {ep.video_nome ?? ep.video_drive_id}
                    </a>
                  ) : (
                    <a href={pastaDoVideo ? `/admin/arquivos?pasta=${pastaDoVideo}` : "/admin/arquivos"} className="text-gold-400 hover:underline">
                      {ep.video_nome ?? "Arquivo da central"}
                    </a>
                  )}{" "}
                  <span className="text-white/40">{[gb(ep.video_tamanho), min(ep.video_duracao_s)].filter(Boolean).join(" · ")}</span>
                </p>
                <ProducaoForm action={framesAction} label="Tirar frames para a arte" pending="Lendo o vídeo (~1 min)..." buttonClassName={btn2}>
                  <input type="hidden" name="id" value={ep.id} />
                </ProducaoForm>
                <p className="text-white/30 text-xs -mt-2">
                  Os frames aparecem em Materiais; o melhor já vai marcado para a arte. Quem não tiver foto própria a IA tira dos
                  frames.
                </p>

                <div className="border-t border-[#1c1c1c] pt-4">
                  <h3 className="text-white/80 font-semibold">YouTube</h3>
                  {ep.yt_status === "nenhum" &&
                    (ep.status === "confirmado" ? (
                      <ProducaoForm action={enviarVideoAction} label={`Enviar e agendar para ${quandoLongo(ep.inicio)}`} pending="Enviando a primeira parte..." className="mt-2">
                        <input type="hidden" name="id" value={ep.id} />
                      </ProducaoForm>
                    ) : (
                      <p className="text-white/40 mt-1">Confirme o episódio primeiro.</p>
                    ))}
                  {ep.yt_status === "nenhum" && !aprovada && ep.status === "confirmado" && (
                    <p className="text-yellow-300/80 text-xs mt-2">Sem arte escolhida o vídeo sobe sem thumb (dá para pôr depois em “Atualizar”).</p>
                  )}
                  {ep.yt_status === "enviando" && (
                    <div className="mt-2 space-y-1">
                      <div className="h-2 rounded-full bg-[#1c1c1c] overflow-hidden">
                        <div className="h-full bg-gold-500" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-white/50 text-xs">
                        {pct}% · {gb(up?.offset ?? 0)} de {gb(up?.total ?? 0)} · continua sozinho a cada 5 minutos, pode fechar a página.
                      </p>
                      {ep.yt_erro && <p className="text-yellow-300/80 text-xs break-words">Última falha (tenta de novo): {ep.yt_erro}</p>}
                    </div>
                  )}
                  {ep.yt_status === "erro" && (
                    <div className="mt-2 space-y-2">
                      <p className="text-red-400 text-xs break-words">Envio parado: {ep.yt_erro}</p>
                      <form action={liberarEnvioAction}>
                        <input type="hidden" name="id" value={ep.id} />
                        <button className={btn2}>Tentar de novo</button>
                      </form>
                    </div>
                  )}
                  {ep.yt_status === "enviado" && ep.yt_video_id && (
                    <div className="mt-2 space-y-2">
                      <p>
                        <a href={`https://www.youtube.com/watch?v=${ep.yt_video_id}`} target="_blank" className="text-gold-400 hover:underline">
                          youtube.com/watch?v={ep.yt_video_id}
                        </a>
                        <span className="text-white/30"> · </span>
                        <a href={`https://studio.youtube.com/video/${ep.yt_video_id}/edit`} target="_blank" className="text-white/50 hover:text-white">
                          Abrir no Studio ↗
                        </a>
                      </p>
                      <p className="text-white/40 text-xs">
                        Privado até {quandoLongo(ep.inicio)}, quando o YouTube publica sozinho. Remarcar o episódio muda a data.
                        {ep.cortes_live_id ? (
                          <> Cortes pedidos ao Contenta: acompanhe em <a href="/admin/producao" className="underline">Produção</a>.</>
                        ) : (
                          " Os cortes saem uns 20 minutos depois da estreia."
                        )}
                      </p>
                      <ProducaoForm action={atualizarVideoAction} label="Atualizar título, descrição, data e thumb" pending="Atualizando..." okMessage="Atualizado." buttonClassName={btn2}>
                        <input type="hidden" name="id" value={ep.id} />
                      </ProducaoForm>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* ---- Artes ---- */}
        <section id="arte" className={`${card} scroll-mt-6`}>
          <h2 className="text-white font-bold">Artes de divulgação</h2>
          <p className="text-white/40 text-sm mt-1">
            Feed 4:5 (post collab), 9:16 (Story, Reels e TikTok) e 16:9 (thumb da live), com o apresentador e o convidado.
            <strong className="text-white/60"> IA</strong>: o Gemini desenha a cena inteira a partir das fotos (cenário do
            tema, luz nos rostos), como as artes da equipe — confira os rostos e o texto antes de usar.
            <strong className="text-white/60"> Recorte</strong>: a foto real recortada com o texto por cima, rosto 100%
            fiel. A arte escolhida aparece para o convidado baixar no link dele.
          </p>
          {naArte.length > 0 ? (
            <p className="text-xs text-white/50 mt-3">
              <span className="text-emerald-400 font-semibold">Vai na arte:</span>{" "}
              {naArte.map((m, i) => (
                <span key={m.id}>
                  {i > 0 && " · "}
                  {m.nome}
                  {m.tipo === "frame" && framesNaArte[0]?.id === m.id && framesNaArte.length > 1 ? " (base)" : ""}
                </span>
              ))}
              {framesNaArte.length > 3 && <span className="text-yellow-300/80"> · só os 3 primeiros frames entram</span>}
            </p>
          ) : (
            <p className="text-xs text-white/40 mt-3">Nenhum material marcado para a arte: entram as fotos dos convidados e apresentadores.</p>
          )}
          <ProducaoForm
            action={gerarArteAction}
            label={artes.length ? "Gerar outra versão" : "Gerar artes"}
            pending="Gerando (até 2 min)..."
            className="mt-4 flex flex-wrap items-start gap-2"
            buttonClassName="px-3 py-1.5 rounded-lg text-xs font-bold border border-gold-500/40 text-gold-400 hover:bg-gold-500/10"
          >
            <input type="hidden" name="id" value={ep.id} />
            <select name="modo" defaultValue="ia" className={input}>
              <option value="ia">IA (cena completa)</option>
              <option value="recorte">Recorte (rosto fiel)</option>
            </select>
            <label className="flex items-center gap-1.5 text-xs text-white/60 py-1.5">
              <input type="checkbox" name="hoje" value="1" /> Chamada do dia (“HOJE”)
            </label>
            <input name="l1" placeholder={b?.arte.l1 || "Linha 1"} className={`${input} w-56`} />
            <input name="l2" placeholder={b?.arte.l2 || "Linha 2 (destaque)"} className={`${input} w-44`} />
            <input name="l3" placeholder={b?.arte.l3 || "Linha 3 (opcional)"} className={`${input} w-44`} />
          </ProducaoForm>
          <p className="text-white/30 text-xs mt-1">Campos vazios usam a headline do roteiro.</p>

          <div className="mt-5 space-y-5">
            {artes.map((a) => {
              const esc = a.id === ep.arte_id;
              return (
                <div key={a.id} className={`rounded-xl p-3 border ${esc ? "border-emerald-500/40 bg-emerald-500/5" : "border-[#222]"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="text-xs text-white/60">
                      <span className="text-white/40 uppercase text-[10px] font-bold mr-1">{a.modo === "ia" ? "IA" : "Recorte"}</span>
                      {[a.l1, a.l2, a.l3].filter(Boolean).join(" / ")} · {quando(a.created_at)}
                    </span>
                    {esc ? (
                      <span className="text-emerald-400 text-xs font-bold">✓ Escolhida</span>
                    ) : (
                      <form action={aprovarArteAction}>
                        <input type="hidden" name="id" value={ep.id} />
                        <input type="hidden" name="arte" value={a.id} />
                        <button className={btn2}>Usar esta</button>
                      </form>
                    )}
                  </div>
                  <div className="grid grid-cols-[2fr_1.2fr_1fr] gap-3 items-start">
                    {[
                      { p: a.thumb_path, l: "16:9 live" },
                      { p: a.feed_path, l: "4:5 feed" },
                      { p: a.story_path, l: "9:16 story/TikTok" },
                    ].map((x) => {
                      const u = urls.get(x.p);
                      return u ? (
                        <a key={x.p} href={u} target="_blank" download className="block">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={u} alt={x.l} className="w-full rounded-md bg-black" />
                          <span className="text-[11px] text-white/45">↓ {x.l}</span>
                        </a>
                      ) : null;
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ---- Instagram ---- */}
        <section id="instagram" className={`${card} scroll-mt-6`}>
          <h2 className="text-white font-bold">Instagram</h2>
          {!ig ? (
            <p className="text-yellow-300 text-sm mt-2">
              Instagram não conectado. Conecte em <a href="/admin/marketing" className="underline">Marketing</a>.
            </p>
          ) : (
            <>
              <p className="text-white/40 text-sm mt-1">
                Feed sai como collab com {handles.length ? handles.join(", ") : "o convidado (sem @ cadastrado)"}: o
                convite chega no Instagram dele e, aceito, o post aparece nos dois perfis. Story não aceita collab. TikTok:
                baixe a arte 9:16 acima e poste pelo app.
              </p>
              {ep.ig_status !== "nenhum" && (
                <div className="mt-3 text-sm">
                  {ep.ig_status === "agendado" && ep.ig_publicar_em && (
                    <p className="text-violet-300">Programado para {quando(ep.ig_publicar_em)} ({ep.ig_formatos.join(" + ")}).</p>
                  )}
                  {ep.ig_status === "publicando" && <p className="text-sky-400">Publicando...</p>}
                  {ep.ig_status === "erro" && <p className="text-red-400 break-words">Erro: {ep.ig_erro}</p>}
                  {ep.ig_status === "publicado" && ep.ig_erro && <p className="text-yellow-300 break-words">{ep.ig_erro}</p>}
                  {ep.ig_posts.map((p) => (
                    <p key={p.id} className="text-emerald-400">
                      ✓ {p.formato === "feed" ? "Feed" : "Story"} publicado{" "}
                      {p.url && <a href={p.url} target="_blank" className="underline">ver ↗</a>}
                    </p>
                  ))}
                  {(ep.ig_status === "agendado" || ep.ig_status === "erro") && (
                    <form action={instagramResetAction} className="mt-2">
                      <input type="hidden" name="id" value={ep.id} />
                      <button className={btn2}>{ep.ig_status === "erro" ? "Liberar para tentar de novo" : "Cancelar programação"}</button>
                    </form>
                  )}
                </div>
              )}
              {(ep.ig_status === "nenhum" || ep.ig_status === "publicado") && aprovada && ep.status !== "cancelado" && (
                <ProducaoForm
                  action={instagramAction}
                  label="Publicar / programar"
                  pending="Publicando..."
                  okMessage="Feito."
                  className="mt-4 space-y-3"
                >
                  <input type="hidden" name="id" value={ep.id} />
                  <div className="flex flex-wrap gap-4 text-sm text-white/70">
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" name="formato" value="feed" defaultChecked={!ep.ig_posts.some((p) => p.formato === "feed")} /> Feed (4:5)
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" name="formato" value="story" defaultChecked={!ep.ig_posts.some((p) => p.formato === "story")} /> Story (9:16)
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" name="collab" value="1" defaultChecked={ep.ig_collab} /> Convidar como collab
                    </label>
                  </div>
                  <textarea name="legenda" rows={6} defaultValue={ep.ig_legenda ?? b?.legenda_ig ?? ""} className={area} placeholder="Legenda do post" />
                  <label className="block text-white/50 text-xs">
                    Quando (vazio = agora)
                    <input type="datetime-local" name="quando" className={`${input} ml-2`} />
                  </label>
                </ProducaoForm>
              )}
              {!aprovada && <p className="text-white/40 text-sm mt-3">Gere e escolha a arte primeiro.</p>}
            </>
          )}
        </section>

        {/* ---- YouTube ---- */}
        {!gravado && (
        <section className={card}>
          <h2 className="text-white font-bold">Live no YouTube</h2>
          {live ? (
            <div className="mt-2 space-y-2 text-sm">
              <p>
                <a href={live} target="_blank" className="text-gold-400 hover:underline break-all">{live}</a>
                <span className="text-white/30"> · </span>
                <a href={`https://studio.youtube.com/video/${ep.yt_broadcast_id}/livestreaming`} target="_blank" className="text-white/50 hover:text-white">
                  Abrir no Studio ↗
                </a>
              </p>
              <ProducaoForm action={liveAction} label="Atualizar título, descrição e horário" pending="Atualizando..." okMessage="Live atualizada." buttonClassName={btn2}>
                <input type="hidden" name="id" value={ep.id} />
              </ProducaoForm>
            </div>
          ) : (
            <>
              <p className="text-white/40 text-sm mt-1">
                Cria a transmissão agendada, pública, com o título e a descrição do roteiro, a thumb 16:9 da arte
                escolhida, na playlist do quadro e ligada ao stream do estúdio (Configurar). O link entra no convite da
                agenda.
              </p>
              {ep.status === "confirmado" ? (
                <ProducaoForm action={liveAction} label="Criar live agendada" pending="Criando..." className="mt-3">
                  <input type="hidden" name="id" value={ep.id} />
                </ProducaoForm>
              ) : (
                <p className="text-white/40 text-sm mt-3">Confirme o episódio primeiro.</p>
              )}
              {!aprovada && ep.status === "confirmado" && <p className="text-yellow-300/80 text-xs mt-2">Sem arte escolhida a live sai sem thumb (dá para pôr depois).</p>}
            </>
          )}
        </section>
        )}

        {/* ---- Agenda e notas ---- */}
        <section className={`${card} grid md:grid-cols-2 gap-6`}>
          <div>
            <h2 className="text-white font-bold">Google Calendar</h2>
            {!gcal ? (
              <p className="text-white/40 text-sm mt-1">
                Não conectado. <a href="/admin/agenda/config" className="text-gold-400 underline">Conectar</a>
              </p>
            ) : (
              <>
                <p className="text-white/40 text-sm mt-1">
                  {ep.gcal_event_id ? "Evento criado; o convidado e a equipe receberam o convite." : "Ainda sem evento (sai ao confirmar)."}
                </p>
                {ep.status === "confirmado" && (
                  <ProducaoForm action={agendaSyncAction} label="Reenviar convite" pending="Sincronizando..." okMessage="Sincronizado." className="mt-3" buttonClassName={btn2}>
                    <input type="hidden" name="id" value={ep.id} />
                  </ProducaoForm>
                )}
              </>
            )}
          </div>
          <div>
            <h2 className="text-white font-bold">Notas da equipe</h2>
            <ProducaoForm action={observacoesAction} label="Salvar" pending="Salvando..." okMessage="Salvo." className="mt-2 space-y-2" buttonClassName={btn2}>
              <input type="hidden" name="id" value={ep.id} />
              <input name="tema" defaultValue={ep.tema ?? ""} placeholder="Tema do episódio" className={`${input} w-full`} />
              <textarea name="observacoes" rows={3} defaultValue={ep.observacoes ?? ""} placeholder="Notas internas" className={area} />
            </ProducaoForm>
          </div>
        </section>

        {eventos.length > 0 && (
          <section>
            <h2 className="text-white/60 font-bold text-sm mb-2">Histórico</h2>
            <ul className="space-y-0.5 text-[11px] text-white/35">
              {eventos.map((e) => (
                <li key={e.id}>
                  {quando(e.created_at)} · <span className="text-white/55">{e.actor.includes("@") ? e.actor.split("@")[0] : e.actor}</span> {e.action}
                  {e.detail && <span className="text-white/30"> — {e.detail}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
