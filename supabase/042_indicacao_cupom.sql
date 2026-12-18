-- Indicação pelo cupom do parceiro digitado nos formulários de lead
-- (/papo-fit, /parcerias e Monte seu plano), além do link /r/{slug}.
alter table public.indicacoes drop constraint if exists indicacoes_origem_check;
alter table public.indicacoes
  add constraint indicacoes_origem_check check (origem in ('registro', 'link', 'cupom'));
