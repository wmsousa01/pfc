import type { Metadata } from "next";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { site, whatsapp } from "@/lib/config";

export const metadata: Metadata = {
  title: "Termos de uso | Fora da Caixa",
  description:
    "Regras de uso do site do Fora da Caixa, do painel interno e da integração com o YouTube.",
};

/**
 * Termos de uso. A auditoria de cota da API do YouTube (19/12/2026) exige um
 * documento de termos além da política de privacidade; a seção #youtube cobre
 * o que as políticas da API pedem (Termos do YouTube, Política do Google,
 * revogação). Mudou a regra, muda aqui e a data de atualização.
 */
const ATUALIZADA = "19 de dezembro de 2026";

const LINK = "text-white underline underline-offset-2 hover:text-white/80";
const ext = (href: string, texto: string) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
    {texto}
  </a>
);

const secoes: { titulo: string; id?: string; itens: React.ReactNode[] }[] = [
  {
    titulo: "Quem somos e o que estes termos cobrem",
    itens: [
      `O ${site.brand} é um podcast e veículo de mídia local de ${site.location}. Estes termos valem para o site pfctv.com.br, para as páginas de parceiros e para o painel interno da equipe (/admin).`,
      "Ao usar o site, você concorda com estes termos. Se não concordar, não use os recursos do site.",
    ],
  },
  {
    titulo: "Uso do site",
    itens: [
      "O conteúdo do site (episódios, textos, marcas e imagens) é do Fora da Caixa ou dos parceiros que o cederam. Você pode assistir e compartilhar os links, mas não pode copiar, revender ou republicar o conteúdo como se fosse seu.",
      "Os formulários de contato, agendamento e media kit devem ser preenchidos com informações verdadeiras e sobre você ou a sua empresa.",
      "Não é permitido usar o site para enviar spam, tentar acessar áreas restritas sem permissão ou atrapalhar o funcionamento do serviço.",
    ],
  },
  {
    titulo: "Painel interno",
    itens: [
      "O painel em /admin é uma ferramenta interna, de acesso restrito à equipe do Fora da Caixa. Ele não é oferecido, vendido nem licenciado a terceiros.",
      "Cada membro da equipe entra com login próprio e só vê as áreas do seu papel. O acesso é pessoal e não pode ser compartilhado.",
    ],
  },
  {
    titulo: "YouTube e serviços do Google",
    id: "youtube",
    itens: [
      <>
        O painel usa os Serviços de API do YouTube para publicar vídeos e Shorts nos canais do próprio Fora da
        Caixa (Papo Fora da Caixa e PFC Cortes), atualizar títulos, descrições e capas, organizar playlists,
        programar transmissões ao vivo e ler as estatísticas desses canais.
      </>,
      <>
        Ao usar esse recurso, você concorda com os{" "}
        {ext("https://www.youtube.com/t/terms", "Termos de Serviço do YouTube")}. Os dados tratados pelo Google seguem
        a {ext("https://policies.google.com/privacy", "Política de Privacidade do Google")}.
      </>,
      <>
        O que fazemos com esses dados está na nossa{" "}
        <a href="/privacidade#youtube" className={LINK}>
          política de privacidade
        </a>
        . O dono do canal pode revogar o acesso a qualquer momento nas{" "}
        {ext("https://security.google.com/settings/security/permissions", "permissões de terceiros da conta Google")}{" "}
        ou pelo botão Desconectar no painel.
      </>,
    ],
  },
  {
    titulo: "Parceiros, anunciantes e pagamentos",
    itens: [
      "Patrocínios, cotas e anúncios seguem a proposta ou o contrato aceito por cada parceiro, que prevalece sobre estes termos no que for específico.",
      "Pagamentos da loja e dos planos são processados pelo Mercado Pago, com as regras e taxas informadas no checkout.",
    ],
  },
  {
    titulo: "Responsabilidade e mudanças",
    itens: [
      "Fazemos o possível para manter o site no ar e as informações corretas, mas o serviço pode ter interrupções. As opiniões dos convidados são deles e não necessariamente do Fora da Caixa.",
      "Podemos atualizar estes termos. A data no topo mostra a última mudança, e o uso do site depois dela vale como aceite da nova versão.",
      "Estes termos seguem as leis do Brasil.",
    ],
  },
];

export default function TermosPage() {
  return (
    <main className="bg-dark-900 text-white overflow-x-hidden">
      <Navbar />

      <section className="pt-32 pb-16 lg:pt-40 lg:pb-24 bg-[#0a0a0a]">
        <div className="container-px max-w-3xl mx-auto flex flex-col gap-10">
          <header className="flex flex-col gap-4">
            <span className="section-tag">Termos</span>
            <h1 className="text-4xl sm:text-5xl font-black leading-[1.05] tracking-tight">Termos de uso</h1>
            <p className="text-white/65 leading-relaxed">
              As regras para usar o site do {site.brand}, o painel da equipe e a integração com o YouTube.
            </p>
            <p className="text-white/40 text-sm">Atualizados em {ATUALIZADA}.</p>
          </header>

          {secoes.map((s) => (
            <section key={s.titulo} id={s.id} className="flex flex-col gap-4 scroll-mt-28">
              <h2 className="text-2xl font-bold">{s.titulo}</h2>
              <ul className="flex flex-col gap-3 text-white/70 leading-relaxed list-disc pl-5">
                {s.itens.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </section>
          ))}

          <a
            href={whatsapp("Olá! Tenho uma dúvida sobre os termos de uso do Fora da Caixa.")}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary self-start px-8 py-4 rounded-xl text-base"
          >
            Falar pelo WhatsApp
          </a>
        </div>
      </section>

      <Footer />
    </main>
  );
}
