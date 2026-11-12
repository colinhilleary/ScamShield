-- ScamShield dataset manager: Supabase setup.
--
-- Run this once in the Supabase SQL Editor of a NEW project (see README, "Supabase").
-- It creates the document catalog table and the two functions the server calls.
-- The private PDF storage bucket is created automatically on the first upload.
--
-- NOTE: this file was reconstructed from how server/src/services/dataset.js and
-- client/src/components/DatasetManager.jsx use the database. If you already have a
-- Supabase project that works, do not re-run this on it ("create or replace" would
-- overwrite your functions): compare it with your project and fix whichever is wrong.

create table if not exists public.scamshield_dataset_documents (
  id                bigint generated always as identity primary key,
  title             text    not null check (char_length(btrim(title)) between 1 and 200),
  source_url        text    not null default '' check (char_length(source_url) <= 2000),
  category          text    not null default '' check (char_length(category) <= 80),
  description       text    not null default '' check (char_length(description) <= 2000),
  enabled           boolean not null default true,  -- included in the chatbot's dataset?
  revision          integer not null default 1,     -- bumped on every change; guards against lost updates
  file_version      integer not null default 0,     -- bumped on every PDF upload; 0 = no PDF yet
  storage_path      text,                           -- object path inside the private PDF bucket
  original_filename text,
  file_size         bigint  check (file_size is null or file_size > 0),
  sha256            text    check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Only the server (service role) touches this table. Row level security with no
-- policies, plus revoked grants, keeps the browser-facing roles out entirely.
alter table public.scamshield_dataset_documents enable row level security;
revoke all on table public.scamshield_dataset_documents from anon, authenticated;

-- Create a document (p_id null) or edit one. Editing needs the revision the caller last saw:
--   no such document      -> HTTP 404 (PT404)
--   revision has changed  -> HTTP 409 (PT409)
create or replace function public.scamshield_save_dataset_source(
  p_id bigint,
  p_expected_revision integer,
  p_metadata jsonb
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  doc public.scamshield_dataset_documents;
begin
  if p_id is null then
    insert into public.scamshield_dataset_documents (title, source_url, category, description, enabled)
    values (
      p_metadata->>'title',
      coalesce(p_metadata->>'source_url', ''),
      coalesce(p_metadata->>'category', ''),
      coalesce(p_metadata->>'description', ''),
      coalesce((p_metadata->>'enabled')::boolean, true)
    )
    returning * into doc;
    return to_jsonb(doc);
  end if;

  select * into doc from public.scamshield_dataset_documents where id = p_id for update;
  if not found then
    raise exception 'Document not found' using errcode = 'PT404';
  end if;
  if doc.revision is distinct from p_expected_revision then
    raise exception 'Document changed' using errcode = 'PT409';
  end if;

  update public.scamshield_dataset_documents set
    title       = p_metadata->>'title',
    source_url  = coalesce(p_metadata->>'source_url', ''),
    category    = coalesce(p_metadata->>'category', ''),
    description = coalesce(p_metadata->>'description', ''),
    enabled     = coalesce((p_metadata->>'enabled')::boolean, true),
    revision    = revision + 1,
    updated_at  = now()
  where id = p_id
  returning * into doc;
  return to_jsonb(doc);
end;
$$;

-- Record an uploaded PDF (already stored in the bucket) against a document.
-- p_file: { storage_path, original_filename, file_size, sha256 }. Same 404 / 409 rules.
create or replace function public.scamshield_attach_dataset_pdf(
  p_id bigint,
  p_expected_revision integer,
  p_file jsonb
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  doc public.scamshield_dataset_documents;
begin
  select * into doc from public.scamshield_dataset_documents where id = p_id for update;
  if not found then
    raise exception 'Document not found' using errcode = 'PT404';
  end if;
  if doc.revision is distinct from p_expected_revision then
    raise exception 'Document changed' using errcode = 'PT409';
  end if;

  update public.scamshield_dataset_documents set
    storage_path      = p_file->>'storage_path',
    original_filename = p_file->>'original_filename',
    file_size         = (p_file->>'file_size')::bigint,
    sha256            = p_file->>'sha256',
    file_version      = file_version + 1,
    revision          = revision + 1,
    updated_at        = now()
  where id = p_id
  returning * into doc;
  return to_jsonb(doc);
end;
$$;

-- Only the server's service role may call these.
revoke all on function public.scamshield_save_dataset_source(bigint, integer, jsonb) from public, anon, authenticated;
revoke all on function public.scamshield_attach_dataset_pdf(bigint, integer, jsonb) from public, anon, authenticated;
grant execute on function public.scamshield_save_dataset_source(bigint, integer, jsonb) to service_role;
grant execute on function public.scamshield_attach_dataset_pdf(bigint, integer, jsonb) to service_role;
