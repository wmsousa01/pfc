-- Quadro PFC Papo Fit (saúde e performance): pasta própria na central de arquivos,
-- como as dos outros quadros criadas em 035.
insert into public.arquivos_pastas (nome, created_by)
select 'PFC Papo Fit', 'sistema'
where not exists (select 1 from public.arquivos_pastas p where p.parent_id is null and p.nome = 'PFC Papo Fit');
