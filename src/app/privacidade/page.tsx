import type { Metadata } from "next";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { site, whatsapp } from "@/lib/config";

export const metadata: Metadata = {
  title: "Política de privacidade | Fora da Caixa",
  description:
    "Quais dados o Fora da Caixa coleta no site, para que usa, com quem compartilha e como pedir acesso ou exclusão.",
};

/**
 * Política de privacidade (LGPD). É também a URL que o app da Meta exige para
 * sair do modo de desenvolvimento, e a seção #exclusao serve de "instruções de
 * exclusão de dados" no mesmo cadastro. Mudou o que o site coleta, muda aqui e
 * a data de atualização.
 *
 * A seção #youtube atende às políticas da API do YouTube (auditoria de cota,
 * 19/12/2026): link dos Termos do YouTube, da Política do Google e de como
 * revogar o acesso.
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
    titulo: "Quais dados coletamos",
    itens: [
      "Formulários de contato e media kit (/parcerias e páginas de parceiros): nome, empresa, segmento, WhatsApp e a mensagem que você escrever.",
      "Agendamento de convidados: nome, contato e as informações que você enviar para a gravação.",
      "Links rastreados e QR codes de parceiros: data e hora do acesso, de onde veio o clique e o tipo de navegador. Não guardamos seu nome nem seu contato nesse registro.",
      "Área de parceiros, revendedores e clientes: e-mail de login e, no aceite de termos, data, IP e navegador, como registro do aceite.",
      "Loja: o pagamento é processado pelo Mercado Pago. Não recebemos nem guardamos dados de cartão.",
    ],
  },
  {
    titulo: "Para que usamos",
    itens: [
      "Responder o seu contato e enviar propostas que você pediu.",
      "Organizar gravações e publicar o episódio do qual você participou.",
      "Medir quantas pessoas chegaram pelo QR ou link de um parceiro e mostrar esse número no relatório dele.",
      "Divulgar o próprio Fora da Caixa em redes sociais e anúncios (Meta e Google). Essas integrações usam apenas as contas do Fora da Caixa e não coletam dados de quem vê os anúncios além do que as próprias plataformas informam de forma agregada.",
    ],
  },
  {
    titulo: "Com quem compartilhamos",
    itens: [
      "Não vendemos nem alugamos seus dados.",
      "Usamos fornecedores que guardam ou processam dados em nosso nome: Supabase (banco de dados e login), Vercel (hospedagem), Resend (e-mails do sistema), Google (YouTube, Agenda e IA para análise de vídeos do canal), Meta (Facebook e Instagram) e Mercado Pago (pagamentos).",
      "Um parceiro vê o total de acessos e contatos gerados pela página dele. Quando você pede contato a um parceiro, ele recebe os dados que você preencheu para isso.",
    ],
  },
  {
    titulo: "YouTube e serviços do Google",
    id: "youtube",
    itens: [
      <>
        O painel interno do Fora da Caixa usa os Serviços de API do YouTube para publicar vídeos e Shorts nos
        nossos próprios canais (Papo Fora da Caixa e PFC Cortes), atualizar títulos, descrições e capas, programar
        transmissões ao vivo e ler as estatísticas desses canais. Quem autoriza um canal nesse recurso concorda com
        os {ext("https://www.youtube.com/t/terms", "Termos de Serviço do YouTube")}.
      </>,
      <>
        Os dados tratados pelo Google seguem a{" "}
        {ext("https://policies.google.com/privacy", "Política de Privacidade do Google")}.
      </>,
      "O que acessamos: o nome e o ID do canal autorizado, os vídeos, playlists, transmissões e legendas desse canal, e as métricas agregadas do YouTube Analytics (visualizações, tempo assistido e inscritos). Não acessamos dados pessoais de quem assiste aos vídeos.",
      "Como guardamos: o token de autorização fica no nosso banco de dados (Supabase), com acesso restrito à equipe. Os IDs dos vídeos publicados e as métricas ficam no mesmo banco, para os relatórios internos. Não vendemos nem compartilhamos esses dados com terceiros e não os usamos para anúncios.",
      "Cookies: o painel usa cookies apenas para manter a sessão de login da equipe. A integração com o YouTube não grava cookies nem identificadores no aparelho de quem visita o site.",
      <>
        Para revogar: o dono do canal pode remover o acesso a qualquer momento nas{" "}
        {ext("https://security.google.com/settings/security/permissions", "permissões de terceiros da conta Google")}{" "}
        ou pelo botão Desconectar no painel. O token é apagado na hora, e os demais dados obtidos pela API são
        apagados em até 30 dias, ou antes, se você pedir pelo WhatsApp.
      </>,
    ],
  },
  {
    titulo: "Por quanto tempo guardamos",
    itens: [
      "Contatos e leads: enquanto houver conversa comercial e por até 2 anos depois do último contato.",
      "Registros de acesso de links e QR: até 2 anos, para os relatórios dos parceiros.",
      "Registros de aceite de termos: pelo tempo do contrato e pelo prazo legal depois dele.",
    ],
  },
  {
    titulo: "Seus direitos e exclusão de dados",
    id: "exclusao",
    itens: [
      "Pela LGPD, você pode pedir para ver, corrigir ou apagar seus dados, e revogar um consentimento que tenha dado.",
      "Para pedir a exclusão, mande uma mensagem no WhatsApp do Fora da Caixa com o seu nome e o contato que você usou (WhatsApp ou e-mail). Respondemos em até 15 dias e confirmamos quando os dados forem apagados.",
      "Se você entrou com Facebook ou Instagram em algum recurso nosso, também pode remover o acesso do app nas configurações da sua conta, em Apps e sites. Depois disso, peça a exclusão pelo WhatsApp para apagarmos o que já foi guardado.",
    ],
  },
];

export default function PrivacidadePage() {
  return (
    <main className="bg-dark-900 text-white overflow-x-hidden">
      <Navbar />

      <section className="pt-32 pb-16 lg:pt-40 lg:pb-24 bg-[#0a0a0a]">
        <div className="container-px max-w-3xl mx-auto flex flex-col gap-10">
          <header className="flex flex-col gap-4">
            <span className="section-tag">Privacidade</span>
            <h1 className="text-4xl sm:text-5xl font-black leading-[1.05] tracking-tight">
              Política de privacidade
            </h1>
            <p className="text-white/65 leading-relaxed">
              O {site.brand} ({site.location}) é o responsável pelos dados coletados em{" "}
              <span className="text-white/85">pfctv.com.br</span>. Aqui está o que coletamos, por que
              e como você pede para apagar.
            </p>
            <p className="text-white/40 text-sm">Atualizada em {ATUALIZADA}.</p>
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
            href={whatsapp("Olá! Quero pedir acesso ou exclusão dos meus dados no Fora da Caixa.")}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary self-start px-8 py-4 rounded-xl text-base"
          >
            Pedir pelo WhatsApp
          </a>
        </div>
      </section>

      <Footer />
    </main>
  );
}
