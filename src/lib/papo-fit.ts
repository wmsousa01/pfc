import { quadros, quadroSponsorship } from "@/lib/config";

/**
 * Oferta de lançamento do PFC Papo Fit (página /papo-fit): dois pacotes
 * diretos, com desconto só nos 3 primeiros meses (o contrato mínimo).
 *
 * Regras de preço (docs/precificacao.md): o desconto de 20% fica abaixo do
 * teto de 25% só sem a taxa do cartão, por isso o trimestre com desconto é
 * pago à vista (Pix ou boleto). Do 4º mês em diante vale a tabela.
 */
export const PAPO_FIT_SLUG = "pfc-papo-fit";

export const LANCAMENTO = {
  descontoPercent: 20,
  /** Meses com desconto = contrato mínimo. */
  meses: quadroSponsorship.minMonths,
};

export type PacoteId = "apoio" | "master";

export type Pacote = {
  id: PacoteId;
  nome: string;
  resumo: string;
  tabela: number;
  lancamento: number;
  entregas: string[];
  /** Só a cota master é exclusiva (1 marca por quadro). */
  exclusivo: boolean;
};

const comDesconto = (v: number) => Math.floor(v * (1 - LANCAMENTO.descontoPercent / 100));

const QUADRO = quadros.find((q) => q.slug === PAPO_FIT_SLUG);

export const PACOTES: Pacote[] = [
  {
    id: "apoio",
    nome: "Apoio",
    resumo: "Sua marca junto de quem fala de saúde, em todos os episódios.",
    tabela: quadroSponsorship.apoio.monthlyPrice,
    lancamento: comDesconto(quadroSponsorship.apoio.monthlyPrice),
    entregas: quadroSponsorship.apoio.features,
    exclusivo: false,
  },
  {
    id: "master",
    nome: "Apresentador oficial",
    resumo: "O quadro passa a ter o nome da sua marca. Uma só por vez.",
    tabela: quadroSponsorship.master.monthlyPrice,
    lancamento: comDesconto(quadroSponsorship.master.monthlyPrice),
    entregas: quadroSponsorship.master.features.map((f) =>
      f.replace("{quadro}", "PFC Papo Fit").replace("{marca}", "sua marca"),
    ),
    exclusivo: true,
  },
];

/** A cota master some da oferta quando for vendida (status em config.ts). */
export const masterLivre = () => QUADRO?.cota?.status !== "vendida";

export const brl = (v: number) => `R$ ${v.toLocaleString("pt-BR")}`;
