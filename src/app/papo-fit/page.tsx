import type { Metadata } from "next";
import Image from "next/image";
import { Barlow_Condensed } from "next/font/google";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { whatsapp } from "@/lib/config";
import { getChannelStats } from "@/lib/channel-stats";
import { WhatsAppIcon, ArrowRight } from "@/components/icons";
import { LANCAMENTO, PACOTES, brl, masterLivre } from "@/lib/papo-fit";
import InteresseForm from "./InteresseForm";

export const metadata: Metadata = {
  title: "Apoie o PFC Papo Fit: saúde e performance | Fora da Caixa",
  description: `Coloque sua marca no PFC Papo Fit, o quadro de saúde e performance do Papo Fora da Caixa. Lançamento: ${LANCAMENTO.descontoPercent}% de desconto nos ${LANCAMENTO.meses} primeiros meses.`,
};

/** Os números do canal (lib/channel-stats) se renovam de hora em hora. */
export const revalidate = 3600;

/**
 * Página de captação de apoiadores do PFC Papo Fit. Pedido do usuário em
 * 30/11/2026: simples, dois pacotes diretos e desconto de entrada. Visual pelo
 * brand board V1.0 (preto #090909, amarelo #FFCC00, grafite #242424, cinza
 * #A6A6A6; Barlow Condensed nos títulos). Não promete audiência do quadro,
 * que é novo: a venda se apoia nos números do canal e no público do tema.
 */
const barlow = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  style: ["normal", "italic"],
  display: "swap",
});

const H = `${barlow.className} uppercase leading-[0.95] tracking-tight`;

const CTA_MSG = "Vi a página do PFC Papo Fit e quero apoiar o quadro com o desconto de lançamento";

const temas = [
  { eixo: "Saúde", itens: ["Nutrição", "Fisioterapia", "Qualidade de vida", "Longevidade"] },
  { eixo: "Performance", itens: ["Corrida e musculação", "CrossFit e HYROX", "Preparação física", "Ciência do esporte"] },
];

const paraQuem = [
  "Clínicas de fisioterapia, nutrição e ortopedia",
  "Academias, estúdios e boxes",
  "Farmácias, suplementos e alimentação saudável",
  "Planos de saúde e laboratórios",
  "Lojas de artigos esportivos",
];

export default async function PapoFitPage() {
  const stats = await getChannelStats();
  const cta = whatsapp(CTA_MSG);
  const pacotes = PACOTES.filter((p) => p.id !== "master" || masterLivre());
  const { descontoPercent, meses } = LANCAMENTO;

  return (
    <main className="bg-[#090909] text-white overflow-x-hidden pb-20 lg:pb-0">
      <Navbar />

      {/* Hero */}
      <section className="relative pt-28 pb-16 lg:pt-36 lg:pb-24 overflow-hidden">
        {/* Diagonal do brand board: movimento, sem brilho */}
        <div
          aria-hidden
          className="absolute -right-32 top-0 h-full w-[55%] bg-[#242424] -skew-x-12 origin-top pointer-events-none hidden lg:block"
        />
        <div
          aria-hidden
          className="absolute right-[42%] top-0 h-full w-2 bg-[#FFCC00] -skew-x-12 origin-top pointer-events-none hidden lg:block"
        />
        <div className="container-px relative max-w-6xl mx-auto grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <div className="flex flex-col gap-6 items-start">
            <span className="text-[#FFCC00] text-xs font-bold uppercase tracking-[0.2em]">
              Novo quadro · cotas de lançamento
            </span>
            <h1 className={`${H} italic font-extrabold text-5xl sm:text-6xl lg:text-7xl`}>
              Sua marca no papo <span className="text-[#FFCC00]">sobre saúde</span> da região.
            </h1>
            <p className="text-lg text-white/70 leading-relaxed max-w-xl">
              O PFC Papo Fit traz nutricionistas, fisioterapeutas, treinadores e atletas para conversar sobre saúde e
              performance. Quem apoia aparece ao lado de quem entende do assunto.
            </p>
            <div className="inline-flex items-center gap-3 bg-[#FFCC00] text-[#090909] rounded-xl px-4 py-3">
              <span className={`${barlow.className} font-extrabold italic text-3xl leading-none`}>
                -{descontoPercent}%
              </span>
              <span className="text-sm font-semibold leading-tight">
                nos {meses} primeiros meses
                <br />
                para quem entrar agora
              </span>
            </div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
              <a
                href="#pacotes"
                className="px-8 py-4 rounded-xl bg-white text-[#090909] font-black uppercase tracking-wide flex items-center gap-2 hover:bg-[#FFCC00] transition-colors"
              >
                Ver os pacotes
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href={cta}
                target="_blank"
                rel="noopener noreferrer"
                className="px-6 py-4 rounded-xl font-bold text-white/75 hover:text-white flex items-center gap-2"
              >
                <WhatsAppIcon className="w-5 h-5" />
                Falar no WhatsApp
              </a>
            </div>
          </div>
          <div className="relative">
            <Image
              src="/quadros/papo-fit.webp"
              alt="PFC Papo Fit — Saúde e Performance"
              width={960}
              height={640}
              priority
              sizes="(min-width: 1024px) 560px, 100vw"
              className="w-full h-auto"
            />
          </div>
        </div>
      </section>

      {/* Números do canal */}
      <section className="border-y border-[#242424]">
        <div className="container-px max-w-5xl mx-auto grid grid-cols-3 divide-x divide-[#242424] py-8">
          {[
            { v: stats.views12m, l: "visualizações do canal em 12 meses" },
            { v: stats.weeklyContent, l: "conteúdos por semana" },
            { v: "Ao vivo", l: "episódios no YouTube, cortes no Instagram" },
          ].map((s) => (
            <div key={s.l} className="text-center px-2">
              <div className={`${barlow.className} font-extrabold italic text-3xl sm:text-4xl text-[#FFCC00]`}>{s.v}</div>
              <div className="text-[#A6A6A6] text-xs sm:text-sm mt-1 leading-snug">{s.l}</div>
            </div>
          ))}
        </div>
      </section>

      {/* O quadro */}
      <section className="section-py">
        <div className="container-px max-w-6xl mx-auto grid lg:grid-cols-2 gap-12">
          <div className="flex flex-col gap-5">
            <span className="text-[#FFCC00] text-xs font-bold uppercase tracking-[0.2em]">O quadro</span>
            <h2 className={`${H} font-extrabold text-4xl sm:text-5xl`}>Conversas que movimentam</h2>
            <p className="text-white/65 leading-relaxed">
              Para quem nunca treinou e para quem compete. Direto, com base em evidência e sem promessa milagrosa. É um
              programa sobre saúde, não uma propaganda de academia — e é por isso que a sua marca ganha confiança ao
              aparecer nele.
            </p>
            <div className="grid sm:grid-cols-2 gap-4 mt-2">
              {temas.map((t) => (
                <div key={t.eixo} className="border-l-4 border-[#FFCC00] bg-[#242424]/40 rounded-r-xl p-5">
                  <div className={`${barlow.className} font-bold uppercase text-2xl`}>{t.eixo}</div>
                  <ul className="mt-2 flex flex-col gap-1 text-[#A6A6A6] text-sm">
                    {t.itens.map((i) => (
                      <li key={i}>{i}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-5 lg:pt-12">
            <h3 className={`${barlow.className} font-bold uppercase text-2xl`}>Combina com a sua marca se você é</h3>
            <ul className="flex flex-col gap-3">
              {paraQuem.map((p) => (
                <li key={p} className="flex items-start gap-3 text-white/80">
                  <span className="mt-2 w-3 h-[3px] bg-[#FFCC00] -skew-x-12 flex-shrink-0" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Pacotes */}
      <section id="pacotes" className="section-py bg-[#242424]/30 border-y border-[#242424] scroll-mt-20">
        <div className="container-px max-w-5xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <span className="text-[#FFCC00] text-xs font-bold uppercase tracking-[0.2em]">Pacotes</span>
            <h2 className={`${H} font-extrabold italic text-4xl sm:text-5xl mt-3`}>
              {pacotes.length === 1 ? "Um pacote" : "Dois pacotes"}. Sem complicação.
            </h2>
            <p className="text-white/60 mt-4 leading-relaxed">
              Contrato de {meses} meses com {descontoPercent}% de desconto. Depois, segue no preço normal se quiser
              continuar.
            </p>
          </div>

          <div className={`grid gap-5 ${pacotes.length > 1 ? "md:grid-cols-2" : "max-w-md mx-auto"}`}>
            {pacotes.map((p) => (
              <div
                key={p.id}
                className={`relative rounded-2xl p-8 flex flex-col ${
                  p.exclusivo ? "border-2 border-[#FFCC00] bg-[#090909]" : "border border-[#242424] bg-[#090909]"
                }`}
              >
                {p.exclusivo && (
                  <span className="absolute -top-3.5 left-8 bg-[#FFCC00] text-[#090909] text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full">
                    1 vaga · exclusivo
                  </span>
                )}
                <div className={`${barlow.className} font-bold uppercase text-3xl`}>{p.nome}</div>
                <p className="text-[#A6A6A6] text-sm mt-1">{p.resumo}</p>
                <div className="flex items-baseline gap-3 mt-6">
                  <span className={`${barlow.className} font-extrabold italic text-5xl text-[#FFCC00]`}>
                    {brl(p.lancamento)}
                  </span>
                  <span className="text-white/50 text-sm">/mês</span>
                  <span className="text-white/35 line-through text-sm">{brl(p.tabela)}</span>
                </div>
                <p className="text-white/55 text-xs mt-2 leading-relaxed">
                  Nos {meses} primeiros meses: {brl(p.lancamento * meses)} à vista no Pix ou boleto. Depois,{" "}
                  {brl(p.tabela)}/mês.
                </p>
                <ul className="mt-6 flex flex-col gap-2.5 flex-1">
                  {p.entregas.map((e) => (
                    <li key={e} className="flex items-start gap-3 text-sm text-white/80">
                      <span className="mt-1.5 w-2 h-2 bg-[#FFCC00] -skew-x-12 flex-shrink-0" />
                      {e}
                    </li>
                  ))}
                </ul>
                <a
                  href="#quero"
                  className={`mt-8 py-3.5 rounded-xl font-black uppercase tracking-wide text-center transition-colors ${
                    p.exclusivo
                      ? "bg-[#FFCC00] text-[#090909] hover:bg-[#ffd633]"
                      : "border border-white/20 text-white hover:border-[#FFCC00]"
                  }`}
                >
                  Quero este
                </a>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Formulário */}
      <section id="quero" className="section-py scroll-mt-20">
        <div className="container-px max-w-5xl mx-auto grid lg:grid-cols-2 gap-10 items-center">
          <div className="flex flex-col gap-5">
            <span className="text-[#FFCC00] text-xs font-bold uppercase tracking-[0.2em]">Garanta o desconto</span>
            <h2 className={`${H} font-extrabold italic text-4xl sm:text-5xl`}>
              Deixa o contato. <span className="text-[#FFCC00]">A gente fecha no WhatsApp.</span>
            </h2>
            <p className="text-white/65 leading-relaxed">
              Em uma conversa curta a gente confirma o pacote, recebe a sua logo e já coloca a sua marca nos próximos
              episódios.
            </p>
            <a
              href={cta}
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/70 hover:text-white font-semibold flex items-center gap-2 text-sm"
            >
              <WhatsAppIcon className="w-4 h-4" />
              Prefere falar agora? Chama no WhatsApp
            </a>
          </div>
          <InteresseForm
            pacotes={pacotes.map((p) => ({ id: p.id, nome: p.nome, preco: `${brl(p.lancamento)}/mês` }))}
          />
        </div>
      </section>

      {/* Dúvidas */}
      <section className="section-py bg-[#242424]/30 border-t border-[#242424]">
        <div className="container-px max-w-3xl mx-auto flex flex-col gap-4">
          <h2 className={`${H} font-extrabold text-4xl text-center mb-6`}>Dúvidas rápidas</h2>
          {[
            {
              q: "Quantas pessoas vão ver?",
              a: `O quadro é novo, então não prometemos número por episódio. O canal somou ${stats.views12m} visualizações nos últimos 12 meses, e todo apoiador recebe o relatório do que a sua marca gerou.`,
            },
            {
              q: "Por que o desconto só nos primeiros meses?",
              a: `É a condição de lançamento: quem entra agora ajuda a construir o quadro e paga ${descontoPercent}% menos no contrato inicial de ${meses} meses.`,
            },
            {
              q: "Minha marca precisa ser da área da saúde?",
              a: "Não, mas rende mais se combinar com o tema. Falamos com você antes para ver se o quadro é a melhor vitrine para o seu negócio.",
            },
            {
              q: "Posso ser convidado do quadro?",
              a: "Se você é profissional da área, pode. A escolha de convidado é editorial, não faz parte do pacote — e é isso que mantém a credibilidade do programa.",
            },
          ].map((o) => (
            <div key={o.q} className="bg-[#090909] border border-[#242424] rounded-2xl p-6">
              <div className="text-white font-bold">{o.q}</div>
              <p className="text-[#A6A6A6] text-sm leading-relaxed mt-2">{o.a}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="py-16 text-center">
        <p className={`${barlow.className} font-extrabold italic uppercase text-2xl sm:text-3xl text-white/90`}>
          Mais que treino. Mais que esporte. <span className="text-[#FFCC00]">Conversas que movimentam.</span>
        </p>
      </section>

      <Footer />

      {/* Barra fixa no celular */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#090909]/95 backdrop-blur border-t border-[#242424] px-4 py-3 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-white font-black text-sm leading-tight">PFC Papo Fit</div>
          <div className="text-[#A6A6A6] text-xs">
            -{descontoPercent}% nos {meses} primeiros meses
          </div>
        </div>
        <a
          href="#quero"
          className="px-5 py-3 rounded-xl bg-[#FFCC00] text-[#090909] text-sm font-black uppercase flex-shrink-0"
        >
          Quero apoiar
        </a>
      </div>
    </main>
  );
}
