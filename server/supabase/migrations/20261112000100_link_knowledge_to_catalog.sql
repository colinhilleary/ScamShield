-- Link the knowledge base to the dataset catalog: every chunk belongs to a catalog document,
-- and the chatbot's search only sees chunks of documents that are switched on ("enabled").
--
-- Run after 20261112000000_dataset_catalog.sql. Safe to run again.

alter table public.knowledge_chunks
  add column if not exists document_id bigint
    references public.scamshield_dataset_documents (id) on delete cascade;

-- Sources ingested before the catalog existed get a catalog row of their own. Their original
-- files (if any were saved) are not linked: re-upload a file to make it reloadable again.
insert into public.scamshield_dataset_documents
  (title, source_url, source_type, source_key, enabled, processed_at, chunk_count)
select
  left(coalesce(nullif(btrim(min(c.source)), ''), c.source_key), 200),
  left(coalesce(min(c.metadata ->> 'url'), ''), 2000),
  case when min(c.source_type) = 'web_scrape' then 'url' else 'file' end,
  c.source_key,
  true,
  max(c.ingested_at),
  count(*)::int
from public.knowledge_chunks c
where c.document_id is null
group by c.source_key
on conflict (source_key) do nothing;

update public.knowledge_chunks c
set document_id = d.id
from public.scamshield_dataset_documents d
where c.document_id is null
  and d.source_key = c.source_key;

alter table public.knowledge_chunks alter column document_id set not null;

create index if not exists knowledge_chunks_document_idx
  on public.knowledge_chunks (document_id, ingested_at);

-- The catalog is now the list of sources (it also shows documents that have no chunks yet).
drop view if exists public.knowledge_sources;

-- Similarity search for the chatbot: the chunks closest in meaning to a question's embedding,
-- limited to enabled documents. The title and web address come from the catalog, so renaming a
-- document changes its citations at once. (With the HNSW index, a search that skips many disabled
-- documents can return fewer than match_count rows; that is fine at this size.)
-- Called from knowledgeStore.searchChunks() via supabase.rpc('match_knowledge_chunks', ...).
drop function if exists public.match_knowledge_chunks(extensions.vector, int);

create function public.match_knowledge_chunks(
  query_embedding extensions.vector(384),
  match_count int default 5
)
returns table (
  id text,
  document_id bigint,
  source text,
  source_key text,
  source_url text,
  content text,
  metadata jsonb,
  similarity double precision
)
language sql
stable
set search_path = ''
as $$
  select c.id, c.document_id, d.title, c.source_key, d.source_url, c.content, c.metadata,
         1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
  from public.knowledge_chunks c
  join public.scamshield_dataset_documents d on d.id = c.document_id
  where d.enabled
  order by c.embedding operator(extensions.<=>) query_embedding
  limit least(match_count, 50);
$$;

revoke execute on function public.match_knowledge_chunks(extensions.vector, int) from public, anon, authenticated;
grant execute on function public.match_knowledge_chunks(extensions.vector, int) to service_role;
