-- Episódio gravado antes (ex.: recesso de fim de ano) vai ao ar como estreia no
-- YouTube, sem live: o vídeo sobe pela central de arquivos e fica agendado.
-- PFC Visita e episódio com vídeo ligado já eram tratados assim.
alter table public.agenda_episodios
  add column if not exists gravado boolean not null default false;

update public.agenda_episodios
set gravado = true
where not gravado
  and (quadro = 'pfc-visita' or video_drive_id is not null or video_arquivo_id is not null);
