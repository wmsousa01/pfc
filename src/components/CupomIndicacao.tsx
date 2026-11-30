"use client";

import { useEffect, useState } from "react";

/**
 * Campo opcional "cupom de quem indicou" dos formulários de lead. O cupom é o
 * código do parceiro (o slug em maiúsculas, o mesmo da loja). Quem chegou
 * pelo link /r/{slug} já vê o cupom preenchido, lido do cookie `pfc_ref`.
 * A validação e a atribuição ficam em `gravarLead`.
 */
export default function CupomIndicacao({ className = "" }: { className?: string }) {
  const [valor, setValor] = useState("");

  useEffect(() => {
    const ref = document.cookie.match(/(?:^|;\s*)pfc_ref=([^;]+)/)?.[1];
    if (ref) setValor((v) => v || decodeURIComponent(ref).toUpperCase());
  }, []);

  return (
    <input
      name="cupom"
      value={valor}
      onChange={(e) => setValor(e.target.value.toUpperCase())}
      placeholder="Cupom de quem indicou (opcional)"
      autoComplete="off"
      maxLength={60}
      className={`${className} uppercase placeholder:normal-case`}
    />
  );
}
