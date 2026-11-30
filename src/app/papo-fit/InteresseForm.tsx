"use client";

import { useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { enviarInteresse, type PapoFitFormState } from "./actions";
import { whatsapp } from "@/lib/config";
import { WhatsAppIcon } from "@/components/icons";
import type { PacoteId } from "@/lib/papo-fit";
import CupomIndicacao from "@/components/CupomIndicacao";

const inicial: PapoFitFormState = { ok: false, error: null };

const inputCls =
  "w-full bg-[#090909] border border-[#242424] rounded-xl px-4 py-3 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-[#FFCC00]/70 transition-colors";

function Enviar() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full py-4 rounded-xl bg-[#FFCC00] text-[#090909] font-black uppercase tracking-wide hover:bg-[#ffd633] transition-colors disabled:opacity-60"
    >
      {pending ? "Enviando..." : "Quero apoiar o Papo Fit"}
    </button>
  );
}

export default function InteresseForm({
  pacotes,
}: {
  pacotes: { id: PacoteId; nome: string; preco: string }[];
}) {
  const [state, action] = useFormState(enviarInteresse, inicial);
  const [escolhido, setEscolhido] = useState<string>(pacotes[0]?.id ?? "");

  if (state.ok) {
    return (
      <div className="bg-[#242424]/40 border border-[#FFCC00]/40 rounded-2xl p-8 flex flex-col gap-4 text-center items-center">
        <div className="text-[#FFCC00] font-black text-2xl">Recebemos!</div>
        <p className="text-white/70 leading-relaxed">
          A gente chama você no WhatsApp para fechar. Se preferir adiantar, manda uma mensagem agora.
        </p>
        <a
          href={whatsapp(`Quero apoiar o PFC Papo Fit (${state.pacote ?? "pacote a definir"}) com o desconto de lançamento`)}
          target="_blank"
          rel="noopener noreferrer"
          className="px-6 py-3.5 rounded-xl bg-[#FFCC00] text-[#090909] font-bold flex items-center gap-2"
        >
          <WhatsAppIcon className="w-4 h-4" />
          Falar no WhatsApp
        </a>
      </div>
    );
  }

  return (
    <form action={action} className="bg-[#242424]/40 border border-[#242424] rounded-2xl p-6 sm:p-8 flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="text-white/60 text-xs font-bold uppercase tracking-widest mb-2">Pacote</legend>
        {[...pacotes, { id: "", nome: "Ainda não sei", preco: "" }].map((p) => (
          <label
            key={p.id || "nao-sei"}
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${
              escolhido === p.id ? "border-[#FFCC00] bg-[#FFCC00]/[0.06]" : "border-[#242424] hover:border-white/20"
            }`}
          >
            <span className="flex items-center gap-3">
              <input
                type="radio"
                name="pacote"
                value={p.id}
                checked={escolhido === p.id}
                onChange={() => setEscolhido(p.id)}
                className="accent-[#FFCC00]"
              />
              <span className="text-white font-semibold text-sm">{p.nome}</span>
            </span>
            {p.preco && <span className="text-[#A6A6A6] text-xs">{p.preco}</span>}
          </label>
        ))}
      </fieldset>
      <input name="name" placeholder="Seu nome" required className={inputCls} autoComplete="name" />
      <input name="company" placeholder="Empresa" required className={inputCls} autoComplete="organization" />
      <input
        name="whatsapp"
        placeholder="WhatsApp com DDD"
        required
        inputMode="tel"
        className={inputCls}
        autoComplete="tel"
      />
      <CupomIndicacao className={inputCls} />
      {/* Honeypot */}
      <input name="site_url" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      {state.error && <p className="text-red-400 text-sm">{state.error}</p>}
      <Enviar />
      <p className="text-white/35 text-xs text-center">Sem compromisso. A gente responde no mesmo dia útil.</p>
    </form>
  );
}
