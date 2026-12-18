import AdminHeader from "@/components/admin/AdminHeader";
import { EspacoHeader } from "@/components/admin/Espaco";
import EditorFotos, { type QuadroFoto } from "@/components/admin/fotos/EditorFotos";
import EditorPosts from "@/components/admin/fotos/EditorPosts";
import type { PromptQuadro } from "@/components/admin/fotos/PainelFotos";
import { requireAcesso } from "@/lib/auth";
import { AVULSA, chavePreset, limparPreset, type Preset } from "@/lib/fotos/preset";
import { chavePrompt, promptPadrao } from "@/lib/fotos/prompt";
import { perfisInstagram } from "@/lib/posts/publicar";
import { db } from "@/lib/producao/store";
import { QUADROS, QUADRO_IDS } from "@/lib/producao/quadros";

export const dynamic = "force-dynamic";
/** Publicar um carrossel espera a Meta processar cada imagem. */
export const maxDuration = 300;

async function carregarPresets(): Promise<Record<string, Preset>> {
  const { data } = await db().from("producao_config").select("key,value").like("key", chavePreset("%"));
  const presets: Record<string, Preset> = {};
  for (const linha of data ?? []) {
    try {
      presets[String(linha.key).slice(chavePreset("").length)] = limparPreset(JSON.parse(linha.value));
    } catch {
      // Valor quebrado: o quadro volta para o padrão.
    }
  }
  return presets;
}

/** Prompt de cada quadro: o salvo pela equipe ou o padrão. */
async function carregarPrompts(ids: string[]): Promise<Record<string, PromptQuadro>> {
  const { data } = await db().from("producao_config").select("key,value").like("key", chavePrompt("%"));
  const salvos = new Map((data ?? []).map((l) => [String(l.key).slice(chavePrompt("").length), String(l.value ?? "").trim()]));
  return Object.fromEntries(ids.map((id) => [id, { texto: salvos.get(id) || promptPadrao(id), proprio: !!salvos.get(id) }]));
}

export default async function FotosPage({ searchParams }: { searchParams: { aba?: string } }) {
  await requireAcesso("fotos.ver");
  const aba = searchParams.aba === "ajuste" ? "ajuste" : "posts";
  const presets = await carregarPresets();
  const quadros: QuadroFoto[] = [
    ...QUADRO_IDS.map((id) => ({ id, nome: QUADROS[id].name, cor: QUADROS[id].accent[1] })),
    { id: AVULSA, nome: "Outras fotos", cor: "#9ca3af" },
  ];

  return (
    <div className="min-h-screen bg-[#0a0a0a] pb-20">
      <AdminHeader />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6">
        <EspacoHeader
          area="Fotos"
          titulo={aba === "posts" ? "Fotos e posts" : "Ajuste manual"}
          abas={[
            { href: "/admin/fotos", label: "Fotos e posts", ativa: aba === "posts" },
            { href: "/admin/fotos?aba=ajuste", label: "Ajuste manual", ativa: aba === "ajuste" },
          ]}
        />
        {aba === "posts" ? (
          <EditorPosts quadros={quadros} presets={presets} prompts={await carregarPrompts(quadros.map((q) => q.id))} perfis={await perfisInstagram()} />
        ) : (
          <EditorFotos quadros={quadros} presets={presets} />
        )}
      </div>
    </div>
  );
}
