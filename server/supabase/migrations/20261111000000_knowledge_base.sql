-- ScamShield knowledge base: one row per chunk of an ingested source (Developer story 6).
-- Run once per Supabase project: paste into Dashboard > SQL Editor and click Run,
-- or with the Supabase CLI: `supabase db push` from the server/ folder.
-- Safe to run again.

create schema if not exists extensions;
create extension if not exists vector with schema extensions;

create table if not exists public.knowledge_chunks (
  id          text primary key,                  -- stable hash of source + page + position (pipeline.js)
  source_key  text not null,                     -- 'file:money_smart.pdf' or 'url:https://...'
  source      text not null,                     -- title shown to users when the chatbot cites it
  source_type text not null,                     -- 'file_upload' or 'web_scrape'
  content     text not null,                     -- the chunk's text
  metadata    jsonb not null default '{}'::jsonb, -- page, url, fileName, scrapedAt, chunk
  embedding   extensions.vector(384) not null,   -- all-MiniLM-L6-v2 (see embedder.js)
  ingested_at timestamptz not null default now()
);

create index if not exists knowledge_chunks_source_key_idx
  on public.knowledge_chunks (source_key, ingested_at);

-- Approximate nearest-neighbour index for similarity search (cosine distance)
create index if not exists knowledge_chunks_embedding_idx
  on public.knowledge_chunks using hnsw (embedding extensions.vector_cosine_ops);

-- Row level security with no policies: the browser keys (anon/publishable) can't read or
-- write anything. Only the server's secret key, which bypasses RLS, can.
alter table public.knowledge_chunks enable row level security;

-- One row per source, for the Add Knowledge page.
-- security_invoker makes the view obey the table's RLS instead of its owner's rights.
create or replace view public.knowledge_sources with (security_invoker = true) as
select
  source_key,
  min(source)               as source,
  min(source_type)          as source_type,
  min(metadata ->> 'url')      as url,
  min(metadata ->> 'fileName') as file_name,
  count(*)::int             as chunks,
  max(ingested_at)          as ingested_at
from public.knowledge_chunks
group by source_key;

-- Similarity search for the chatbot: the chunks closest in meaning to a question's embedding.
-- Called from knowledgeStore.searchChunks() via supabase.rpc('match_knowledge_chunks', ...).
create or replace function public.match_knowledge_chunks(
  query_embedding extensions.vector(384),
  match_count int default 5
)
returns table (
  id text,
  source text,
  source_key text,
  content text,
  metadata jsonb,
  similarity double precision
)
language sql
stable
set search_path = ''
as $$
  select c.id, c.source, c.source_key, c.content, c.metadata,
         1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
  from public.knowledge_chunks c
  order by c.embedding operator(extensions.<=>) query_embedding
  limit least(match_count, 50);
$$;

revoke execute on function public.match_knowledge_chunks(extensions.vector, int) from public, anon, authenticated;
grant execute on function public.match_knowledge_chunks(extensions.vector, int) to service_role;
