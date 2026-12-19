-- =====================================================================
-- CANAL DE CORTES NO YOUTUBE (21/11/2026).
--
-- A auditoria de 21/11 mostrou dois públicos no mesmo canal: o nacional, que
-- passa pelos Shorts virais, e o da região, que assiste às lives (~20% do
-- tempo assistido com ~1% das views). O canal principal fica local, e os
-- Shorts de alcance nacional vão para um canal só de cortes.
--
-- social_posts.canal: para qual canal do YouTube o post vai (null = principal).
-- Só vale para platform = 'youtube'. O token do canal fica em producao_config
-- (yt_refresh_token_cortes / yt_channel_cortes).
-- =====================================================================

alter table public.social_posts
  add column if not exists canal text
  check (canal is null or canal = 'cortes');

-- O índice continua impedindo o mesmo corte duas vezes no mesmo canal.
-- (A automação também não manda o mesmo corte para os dois canais.)
drop index if exists public.social_posts_unico_idx;
create unique index if not exists social_posts_unico_idx
  on public.social_posts (platform, contenta_job_id, cut_file, coalesce(perfil_id, 0), coalesce(canal, ''))
  where status <> 'cancelado';
