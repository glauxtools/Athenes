-- SPDX-License-Identifier: GPL-3.0-or-later
-- Migração 005 do Athenes = migração 005 do Mini PC (Cronos/deploy/minipc/migrations): link para IA (idempotente).
--
-- O dono de um documento cria um link secreto (chave aleatória gerada no aparelho). O banco guarda só o HASH da chave
-- (sha256), nunca a chave. Com a chave, uma IA lê o documento e deixa propostas de mudança; quem edita o documento
-- recebe essas propostas como sugestões/comentários para aceitar ou recusar. Nada é alterado direto no texto.
-- As duas funções abaixo são o único caminho de quem não tem conta: SECURITY DEFINER, só pela chave, sem listar nada.

create table if not exists public.ia_acessos_athenes (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  doc_id text not null references public.documentos_athenes(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  criado_em timestamptz not null default now(),
  usado_em timestamptz
);
create index if not exists ia_acessos_athenes_doc_idx on public.ia_acessos_athenes (doc_id);

create table if not exists public.ia_propostas_athenes (
  id bigserial primary key,
  doc_id text not null references public.documentos_athenes(id) on delete cascade,
  proposta jsonb not null,
  criado_em timestamptz not null default now()
);
create index if not exists ia_propostas_athenes_doc_idx on public.ia_propostas_athenes (doc_id);

alter table public.ia_acessos_athenes enable row level security;
alter table public.ia_propostas_athenes enable row level security;

do $$
begin
  -- link: só o dono do documento cria, vê e apaga os links dele
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ia_acessos_athenes' and policyname = 'Dono do documento') then
    create policy "Dono do documento" on public.ia_acessos_athenes for all to authenticated
      using (user_id = auth.uid())
      with check (user_id = auth.uid() and exists (
        select 1 from public.documentos_athenes d where d.id = doc_id and d.user_id = auth.uid()));
  end if;
  -- propostas: quem enxerga o documento (as regras do próprio documento decidem) lê e apaga as pendentes
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ia_propostas_athenes' and policyname = 'Quem enxerga o documento') then
    create policy "Quem enxerga o documento" on public.ia_propostas_athenes for select to authenticated
      using (exists (select 1 from public.documentos_athenes d where d.id = doc_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ia_propostas_athenes' and policyname = 'Quem enxerga o documento apaga') then
    create policy "Quem enxerga o documento apaga" on public.ia_propostas_athenes for delete to authenticated
      using (exists (select 1 from public.documentos_athenes d where d.id = doc_id));
  end if;
end $$;

revoke all on public.ia_acessos_athenes from anon;
revoke all on public.ia_propostas_athenes from anon;
grant select, insert, delete on public.ia_acessos_athenes to authenticated;
grant select, delete on public.ia_propostas_athenes to authenticated;

create or replace function public.athenes_ia_hash(p_chave text) returns text
language sql immutable as $$ select encode(sha256(convert_to(coalesce(p_chave, ''), 'UTF8')), 'hex') $$;

-- Lê o documento pela chave do link (null se a chave não existe ou o link foi desligado).
create or replace function public.athenes_ia_ler(p_chave text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_doc text;
  v_res json;
begin
  if p_chave is null or length(p_chave) < 32 or length(p_chave) > 128 then return null; end if;
  update public.ia_acessos_athenes set usado_em = now()
   where token_hash = public.athenes_ia_hash(p_chave)
  returning doc_id into v_doc;
  if v_doc is null then return null; end if;
  select json_build_object('id', d.id, 'titulo', d.titulo, 'autor', d.autor, 'conteudo', d.conteudo_json, 'atualizado_em', d.atualizado_em)
    into v_res
    from public.documentos_athenes d where d.id = v_doc;
  return v_res;
end $$;

-- Guarda propostas da IA (no máximo 40 por envio e 300 pendentes por documento).
create or replace function public.athenes_ia_propor(p_chave text, p_propostas jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_doc text;
  v_pendentes int;
  v_qtd int;
begin
  if p_chave is null or length(p_chave) < 32 or length(p_chave) > 128 then return null; end if;
  select doc_id into v_doc from public.ia_acessos_athenes where token_hash = public.athenes_ia_hash(p_chave);
  if v_doc is null then return null; end if;
  if jsonb_typeof(p_propostas) <> 'array' then return json_build_object('erro', 'propostas deve ser uma lista'); end if;
  v_qtd := jsonb_array_length(p_propostas);
  if v_qtd = 0 or v_qtd > 40 then return json_build_object('erro', 'envie de 1 a 40 propostas'); end if;
  if length(p_propostas::text) > 200000 then return json_build_object('erro', 'propostas grandes demais'); end if;
  select count(*) into v_pendentes from public.ia_propostas_athenes where doc_id = v_doc;
  if v_pendentes + v_qtd > 300 then return json_build_object('erro', 'muitas propostas pendentes; espere o autor revisar'); end if;
  insert into public.ia_propostas_athenes (doc_id, proposta)
    select v_doc, x from jsonb_array_elements(p_propostas) as x;
  update public.ia_acessos_athenes set usado_em = now() where token_hash = public.athenes_ia_hash(p_chave);
  return json_build_object('doc_id', v_doc, 'recebidas', v_qtd);
end $$;

revoke all on function public.athenes_ia_ler(text) from public;
revoke all on function public.athenes_ia_propor(text, jsonb) from public;
grant execute on function public.athenes_ia_ler(text) to anon, authenticated;
grant execute on function public.athenes_ia_propor(text, jsonb) to anon, authenticated;
grant execute on function public.athenes_ia_hash(text) to anon, authenticated;

notify pgrst, 'reload schema';
