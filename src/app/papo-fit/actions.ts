"use server";

import { CUPOM_INVALIDO, MSG_CUPOM_INVALIDO, gravarLead } from "@/lib/indicacoes-store";
import { PACOTES, PAPO_FIT_SLUG } from "@/lib/papo-fit";

export type PapoFitFormState = {
  ok: boolean;
  error: string | null;
  /** Pacote escolhido, para a mensagem do WhatsApp depois do envio. */
  pacote?: string;
};

/** Lead da página /papo-fit: entra em `leads` com source "papo-fit". */
export async function enviarInteresse(
  _prev: PapoFitFormState,
  formData: FormData,
): Promise<PapoFitFormState> {
  // Honeypot: só robô preenche. Finge sucesso para não dar sinal.
  if (String(formData.get("site_url") ?? "").trim()) return { ok: true, error: null };

  const name = String(formData.get("name") ?? "").trim();
  const company = String(formData.get("company") ?? "").trim();
  const whatsappRaw = String(formData.get("whatsapp") ?? "").trim();
  const pacoteId = String(formData.get("pacote") ?? "");
  const pacote = PACOTES.find((p) => p.id === pacoteId)?.nome ?? "Ainda não sei";

  if (!name || !company || !whatsappRaw) {
    return { ok: false, error: "Preencha nome, empresa e WhatsApp." };
  }
  const digits = whatsappRaw.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13) {
    return { ok: false, error: "Informe um WhatsApp válido com DDD." };
  }

  const { error } = await gravarLead(
    {
      name: name.slice(0, 120),
      company: company.slice(0, 120),
      segment: "Saúde / Clínica / Estética",
      whatsapp: digits,
      message: `PFC Papo Fit · pacote: ${pacote} (oferta de lançamento)`,
      source: "papo-fit",
    },
    { interesse: `PFC Papo Fit · ${pacote}`, quadro: PAPO_FIT_SLUG, cupom: String(formData.get("cupom") ?? "") },
  );

  if (error === CUPOM_INVALIDO) return { ok: false, error: MSG_CUPOM_INVALIDO };
  if (error) {
    return { ok: false, error: "Não foi possível enviar agora. Fale direto no WhatsApp." };
  }
  return { ok: true, error: null, pacote };
}
