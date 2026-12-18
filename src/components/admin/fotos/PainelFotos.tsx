"use client";

import { useEffect, useRef, useState, useTransition, type Dispatch, type SetStateAction } from "react";
import { salvarPromptAction } from "@/app/admin/fotos/actions";
import { PROMPT_MAX } from "@/lib/fotos/prompt";
import type { FotoTratada } from "@/lib/posts/tipos";

export type PromptQuadro = { texto: string; proprio: boolean };

type Versao = "fiel" | "ia";

export type FotoIA = {
  id: string;
  nome: string;
  arquivo: File;
  original: string;
  estado: "nova" | "tratando" | "pronta" | "erro";
  erro?: string;
  /** Quadro do prompt usado na última vez. */
  quadro?: string;
  fiel?: FotoTratada;
  ia?: FotoTratada;
  versao: Versao;
  usar: boolean;
};

/** A versão escolhida da foto, se já foi tratada. */
export const versaoAtual = (f: FotoIA): FotoTratada | null => (f.estado === "tratando" ? null : (f.versao === "ia" ? f.ia : f.fiel) ?? null);

/** Quantas fotos a IA trata ao mesmo tempo. */
const EM_PARALELO = 3;

function Botao({ ativa, onClick, children }: { ativa: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={ativa}
      className={`px-2 py-1 rounded-md text-[11px] font-medium ${ativa ? "bg-gold-500/15 text-gold-400" : "text-white/60 hover:text-white"}`}
    >
      {children}
    </button>
  );
}

/** Passo 2 do fluxo: subir as fotos, aplicar o prompt do quadro e escolher as que vão para o post. */
export default function PainelFotos({
  quadro,
  nomeQuadro,
  prompts,
  fotos,
  setFotos,
  tratando,
  setTratando,
  preparar,
  onConcluir,
}: {
  quadro: string;
  nomeQuadro: string;
  prompts: Record<string, PromptQuadro>;
  fotos: FotoIA[];
  setFotos: Dispatch<SetStateAction<FotoIA[]>>;
  tratando: boolean;
  setTratando: (v: boolean) => void;
  /** Tira as faixas de luz no navegador e envia a foto; devolve o caminho no armazenamento. */
  preparar: (arquivo: File) => Promise<{ path: string; previa: string }>;
  onConcluir: (fotos: FotoIA[]) => void;
}) {
  const [salvos, setSalvos] = useState(prompts);
  const [rascunho, setRascunho] = useState<string | null>(null);
  const [salvando, iniciarSalvar] = useTransition();
  const [aviso, setAviso] = useState<string | null>(null);
  const [vendoOriginal, setVendoOriginal] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fotosRef = useRef(fotos);
  fotosRef.current = fotos;

  // O rascunho é de um quadro só: trocar de quadro mostra o prompt do novo.
  useEffect(() => {
    setRascunho(null);
    setAviso(null);
  }, [quadro]);

  useEffect(() => () => fotosRef.current.forEach((f) => URL.revokeObjectURL(f.original)), []);

  const prompt = salvos[quadro] ?? { texto: "", proprio: false };
  const texto = rascunho ?? prompt.texto;
  const alterado = rascunho !== null && rascunho.trim() !== prompt.texto;
  const pendentes = fotos.filter((f) => !f.fiel || f.quadro !== quadro);

  const mudar = (id: string, m: Partial<FotoIA>) => setFotos((l) => l.map((f) => (f.id === id ? { ...f, ...m } : f)));

  function adicionar(lista: FileList | File[]) {
    const novas = Array.from(lista)
      .filter((a) => /^image\/(jpeg|png|webp)$/.test(a.type))
      .map(
        (arquivo): FotoIA => ({
          id: crypto.randomUUID(),
          nome: arquivo.name,
          arquivo,
          original: URL.createObjectURL(arquivo),
          estado: "nova",
          versao: "fiel",
          usar: true,
        })
      );
    setAviso(novas.length < Array.from(lista).length ? "Só entram fotos JPG, PNG ou WebP. As outras ficaram de fora." : null);
    setFotos((l) => [...l, ...novas]);
  }

  function remover(f: FotoIA) {
    URL.revokeObjectURL(f.original);
    setFotos((l) => l.filter((x) => x.id !== f.id));
  }

  function mover(i: number, passo: -1 | 1) {
    setFotos((l) => {
      const j = i + passo;
      if (j < 0 || j >= l.length) return l;
      const n = [...l];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  }

  async function tratarUma(f: FotoIA): Promise<FotoIA> {
    mudar(f.id, { estado: "tratando", erro: undefined });
    let fim: Partial<FotoIA>;
    try {
      const { path, previa } = await preparar(f.arquivo);
      URL.revokeObjectURL(previa);
      const r = await fetch("/api/fotos/tratar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path, quadro }),
      });
      const json = (await r.json().catch(() => null)) as { erro?: string; fiel?: FotoTratada; ia?: FotoTratada } | null;
      if (!r.ok || !json?.fiel || !json.ia) throw new Error(json?.erro ?? `A IA não respondeu (${r.status}). Tente de novo.`);
      fim = { estado: "pronta", fiel: json.fiel, ia: json.ia, quadro };
    } catch (e) {
      fim = { estado: "erro", erro: e instanceof Error ? e.message : "Não consegui tratar a foto." };
    }
    mudar(f.id, fim);
    return { ...f, ...fim };
  }

  async function tratar(lista: FotoIA[]) {
    if (!lista.length || tratando) return;
    setTratando(true);
    const prontas = new Map<string, FotoIA>();
    const fila = [...lista];
    const trabalhar = async () => {
      for (let f = fila.shift(); f; f = fila.shift()) prontas.set(f.id, await tratarUma(f));
    };
    try {
      await Promise.all(Array.from({ length: Math.min(EM_PARALELO, lista.length) }, trabalhar));
    } finally {
      setTratando(false);
    }
    // Só as que ainda estão na galeria, na ordem dela.
    onConcluir(fotosRef.current.map((f) => prontas.get(f.id) ?? f));
  }

  function salvarPrompt(valor: string) {
    setAviso(null);
    iniciarSalvar(async () => {
      const r = await salvarPromptAction(quadro, valor);
      if (!r.ok || r.texto === undefined) return setAviso(r.erro ?? "Não consegui salvar o prompt.");
      setSalvos((s) => ({ ...s, [quadro]: { texto: r.texto!, proprio: !!r.proprio } }));
      setRascunho(null);
      setAviso(r.proprio ? `Prompt do ${nomeQuadro} salvo para toda a equipe.` : `O ${nomeQuadro} está usando o prompt padrão.`);
    });
  }

  async function baixar(f: FotoIA) {
    const v = versaoAtual(f);
    if (!v) return;
    try {
      const url = URL.createObjectURL(await (await fetch(v.url)).blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${f.nome.replace(/\.[^.]+$/, "")}-pfc.jpg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      window.open(v.url, "_blank", "noopener");
    }
  }

  return (
    <section
      className={`rounded-xl border bg-[#111] p-4 space-y-3 ${arrastando ? "border-gold-500" : "border-[#1f1f1f]"}`}
      onDragOver={(e) => {
        e.preventDefault();
        setArrastando(true);
      }}
      onDragLeave={() => setArrastando(false)}
      onDrop={(e) => {
        e.preventDefault();
        setArrastando(false);
        adicionar(e.dataTransfer.files);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) adicionar(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-white text-sm font-semibold">2. Fotos</h2>
          <p className="text-white/50 text-xs mt-0.5">Suba as fotos e aplique o prompt do quadro. As fotos são enviadas ao Gemini (Google).</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => inputRef.current?.click()} className="btn-outline rounded-lg px-4 py-2 text-sm font-semibold">
            {fotos.length ? "Adicionar fotos" : "Escolher fotos"}
          </button>
          {fotos.length > 0 && (
            <button
              type="button"
              disabled={tratando || !pendentes.length || alterado}
              onClick={() => tratar(pendentes)}
              className="btn-primary rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {tratando
                ? "Aplicando o prompt…"
                : pendentes.length
                  ? `Aplicar prompt do ${nomeQuadro} (${pendentes.length})`
                  : "Todas tratadas"}
            </button>
          )}
        </div>
      </div>

      {alterado && <p className="text-yellow-300/80 text-xs">Salve ou desfaça a mudança no prompt antes de aplicar.</p>}
      {aviso && (
        <p role="status" className="text-xs text-white/70">
          {aviso}
        </p>
      )}

      {fotos.length === 0 ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="w-full rounded-xl border-2 border-dashed border-[#2a2a2a] hover:border-white/25 px-6 py-12 text-center"
        >
          <span className="block text-white font-semibold">Arraste as fotos aqui</span>
          <span className="block text-white/55 text-sm mt-1">ou clique para escolher. JPG, PNG ou WebP.</span>
        </button>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {fotos.map((f, i) => {
            const v = versaoAtual(f);
            const mostrandoOriginal = !v || vendoOriginal === f.id;
            return (
              <figure key={f.id} className={`rounded-lg border bg-[#0a0a0a] overflow-hidden ${v && f.usar ? "border-gold-500/60" : "border-[#2a2a2a]"}`}>
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={mostrandoOriginal ? f.original : v!.url} alt={f.nome} className="w-full h-60 object-contain bg-black" />
                  {f.estado === "tratando" && (
                    <span role="status" className="absolute inset-0 flex items-center justify-center bg-black/60 text-white/90 text-sm">
                      Aplicando o prompt… até 1 minuto
                    </span>
                  )}
                  {v && (
                    <span className="absolute top-2 left-2 text-[11px] font-semibold bg-black/70 text-white px-2 py-1 rounded">
                      {mostrandoOriginal ? "Original" : f.versao === "ia" ? "IA completa" : "Fiel"}
                    </span>
                  )}
                </div>
                <figcaption className="p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-white/60 text-xs truncate" title={f.nome}>
                      {f.nome}
                    </span>
                    <span className="shrink-0 flex">
                      <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Mover para antes" className="px-1.5 text-white/60 hover:text-white disabled:opacity-30">
                        ←
                      </button>
                      <button type="button" onClick={() => mover(i, 1)} disabled={i === fotos.length - 1} aria-label="Mover para depois" className="px-1.5 text-white/60 hover:text-white disabled:opacity-30">
                        →
                      </button>
                      <button type="button" onClick={() => remover(f)} disabled={f.estado === "tratando"} aria-label={`Remover ${f.nome}`} className="px-1.5 text-white/60 hover:text-white disabled:opacity-30">
                        ×
                      </button>
                    </span>
                  </div>
                  {f.estado === "erro" && <p role="alert" className="text-red-300 text-xs">{f.erro}</p>}
                  {v && (
                    <>
                      <div className="flex flex-wrap items-center gap-1">
                        <Botao
                          ativa={f.versao === "fiel" && !mostrandoOriginal}
                          onClick={() => {
                            setVendoOriginal(null);
                            mudar(f.id, { versao: "fiel" });
                          }}
                        >
                          Fiel
                        </Botao>
                        <Botao
                          ativa={f.versao === "ia" && !mostrandoOriginal}
                          onClick={() => {
                            setVendoOriginal(null);
                            mudar(f.id, { versao: "ia" });
                          }}
                        >
                          IA completa
                        </Botao>
                        <Botao ativa={mostrandoOriginal} onClick={() => setVendoOriginal(mostrandoOriginal ? null : f.id)}>
                          Ver original
                        </Botao>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <label className="flex items-center gap-1.5 text-white/80 cursor-pointer">
                          <input type="checkbox" checked={f.usar} onChange={(e) => mudar(f.id, { usar: e.target.checked })} className="accent-[#FFD700]" />
                          Usar no post
                        </label>
                        <span className="flex gap-2">
                          <button type="button" disabled={tratando || alterado} onClick={() => tratar([f])} className="text-white/60 hover:text-white disabled:opacity-40">
                            Refazer
                          </button>
                          <button type="button" onClick={() => baixar(f)} className="text-gold-400 hover:text-gold-300">
                            Baixar
                          </button>
                        </span>
                      </div>
                      {f.quadro !== quadro && <p className="text-yellow-300/80 text-[11px]">Tratada com o prompt de outro quadro.</p>}
                    </>
                  )}
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}

      {fotos.some((f) => f.fiel) && (
        <p className="text-white/45 text-xs">
          Fiel: a luz e a cor da IA aplicadas na foto original, sem redesenhar ninguém. IA completa: a imagem como o Gemini devolveu; confira o rosto e as mãos antes de publicar.
        </p>
      )}

      <details className="rounded-lg border border-[#2a2a2a]">
        <summary className="cursor-pointer px-3 py-2 text-xs text-white/70">
          Prompt do {nomeQuadro} ({prompt.proprio ? "editado pela equipe" : "padrão"})
        </summary>
        <div className="p-3 pt-0 space-y-2">
          <textarea
            className="admin-input min-h-[260px] text-xs font-mono"
            value={texto}
            maxLength={PROMPT_MAX}
            onChange={(e) => setRascunho(e.target.value)}
            aria-label={`Prompt de tratamento do ${nomeQuadro}`}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!alterado || salvando}
              onClick={() => salvarPrompt(texto)}
              className="min-h-9 px-3 rounded-lg bg-gold-500 text-black text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {salvando ? "Salvando…" : `Salvar prompt do ${nomeQuadro}`}
            </button>
            {alterado && (
              <button type="button" onClick={() => setRascunho(null)} className="min-h-9 px-2 text-xs text-white/65 hover:text-white">
                Desfazer
              </button>
            )}
            {prompt.proprio && !alterado && (
              <button type="button" disabled={salvando} onClick={() => salvarPrompt("")} className="min-h-9 px-2 text-xs text-white/65 hover:text-white">
                Voltar ao padrão
              </button>
            )}
          </div>
        </div>
      </details>
    </section>
  );
}
