"use client";

import { useFormState, useFormStatus } from "react-dom";
import type { ActionState } from "@/app/admin/producao/actions";

const initial: ActionState = { ok: false, error: null };

/** No auto-salvar não há botão: só o andamento e a confirmação. */
function Status({ ok }: { ok: boolean }) {
  const s = useFormStatus();
  if (s.pending) return <p className="text-[11px] text-white/40">salvando...</p>;
  return ok ? <p className="text-[11px] text-emerald-400">salvo ✓</p> : null;
}

function Submit({ label, pending, className }: { label: string; pending: string; className: string }) {
  const s = useFormStatus();
  return (
    <button disabled={s.pending} className={`${className} disabled:opacity-50 disabled:cursor-wait`}>
      {s.pending ? pending : label}
    </button>
  );
}

/**
 * Form de server action com botão que mostra o andamento e o erro na volta.
 * Gerar thumb leva ~30 s: sem o "Gerando..." a equipe clicaria de novo.
 */
export default function ProducaoForm({
  action,
  label,
  pending,
  okMessage,
  children,
  className = "",
  buttonClassName = "btn-primary px-4 py-2 rounded-lg text-sm font-bold",
  autoSave = false,
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  label: string;
  pending: string;
  okMessage?: string;
  children?: React.ReactNode;
  className?: string;
  buttonClassName?: string;
  /**
   * Salva a cada mudança (checkbox, select), sem botão. Um "Salvar" pequeno
   * por card fazia a marcação parecer feita sem estar salva, e o navegador
   * ainda repunha a marcação antiga ao recarregar.
   */
  autoSave?: boolean;
}) {
  const [state, formAction] = useFormState(action, initial);
  // A função caiu (falta de memória, tempo esgotado): sem estado de volta, a página não pode quebrar.
  const error = state ? state.error : "O servidor caiu no meio do pedido. Tente de novo; se repetir, avise a equipe.";
  return (
    <form
      action={formAction}
      className={className}
      autoComplete={autoSave ? "off" : undefined}
      onChange={autoSave ? (e) => e.currentTarget.requestSubmit() : undefined}
    >
      {children}
      {autoSave ? <Status ok={!!state?.ok} /> : <Submit label={label} pending={pending} className={buttonClassName} />}
      {error && <p className="text-red-400 text-xs mt-2 break-words">{error}</p>}
      {state?.ok && okMessage && <p className="text-emerald-400 text-xs mt-2">{okMessage}</p>}
    </form>
  );
}
