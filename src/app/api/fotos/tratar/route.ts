import { NextResponse } from "next/server";
import { getSessionRole, pode } from "@/lib/auth";
import { tratarComIA } from "@/lib/fotos/ia";
import { AVULSA } from "@/lib/fotos/preset";
import { caminhoFotoValido } from "@/lib/posts/tipos";
import { isGeminiConfigured } from "@/lib/producao/gemini";
import { isQuadroId } from "@/lib/producao/quadros";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Rota (e não server action) para tratar várias fotos ao mesmo tempo: o Next enfileira as actions. */
export async function POST(req: Request) {
  if (!pode(await getSessionRole(), "fotos.editar")) {
    return NextResponse.json({ erro: "Seu acesso não permite esta ação. Fale com o administrador." }, { status: 403 });
  }
  const { path, quadro } = ((await req.json().catch(() => null)) ?? {}) as { path?: unknown; quadro?: unknown };
  if (!caminhoFotoValido(path)) return NextResponse.json({ erro: "Foto inválida." }, { status: 400 });
  if (typeof quadro !== "string" || (quadro !== AVULSA && !isQuadroId(quadro))) {
    return NextResponse.json({ erro: "Quadro desconhecido." }, { status: 400 });
  }
  if (!isGeminiConfigured()) return NextResponse.json({ erro: "A IA não está configurada no servidor (GOOGLE_AI_API_KEY)." }, { status: 503 });
  try {
    return NextResponse.json(await tratarComIA(path, quadro));
  } catch (e) {
    console.error("[fotos/tratar]", e);
    return NextResponse.json({ erro: e instanceof Error ? e.message : "A IA não conseguiu tratar a foto." }, { status: 502 });
  }
}
