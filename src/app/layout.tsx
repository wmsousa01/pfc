import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { site } from "@/lib/config";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Fora da Caixa | O hub do podcast de Mogi Guaçu",
  description:
    "O ecossistema de conteúdo regional de Mogi Guaçu: lives semanais, quadros especializados e Shorts diários. Assista aos episódios, conheça os quadros e conecte sua marca à conversa da cidade.",
  keywords:
    "Fora da Caixa, Papo Fora da Caixa, podcast Mogi Guaçu, PFC, lives, quadros, PFC News, PFC Visita, Lado A Lado B, Tateios Escolares, PFC Esporte Clube, PFC Papo Fit, patrocínio podcast, parceria local",
  authors: [{ name: "Fora da Caixa" }],
  // Mesmo host que robots.ts e sitemap.ts anunciam. Se aqui dissesse outro
  // domínio, as URLs absolutas do OG apontariam para um site e o sitemap para
  // outro — e os dois passariam a competir como conteúdo duplicado.
  metadataBase: new URL(site.url),
  openGraph: {
    title: "Fora da Caixa | O hub do podcast de Mogi Guaçu",
    description:
      "Lives semanais, quadros especializados e Shorts diários. Assista, ouça e conecte sua marca à conversa da cidade.",
    type: "website",
    locale: "pt_BR",
    siteName: "Fora da Caixa",
  },
  twitter: {
    card: "summary_large_image",
    title: "Fora da Caixa | O hub do podcast de Mogi Guaçu",
    description:
      "Lives semanais, quadros especializados e Shorts diários. Assista, ouça e conecte sua marca à conversa da cidade.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR" className={inter.variable}>
      <head>
        <link rel="icon" href="/favicon.ico" sizes="any" />
      </head>
      <body>{children}</body>
    </html>
  );
}
