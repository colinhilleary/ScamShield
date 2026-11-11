-- Private Storage bucket for the original files behind uploaded sources, so an
-- Administrator can reload the knowledge base from them (Administrator story 11).
-- Run after 20261111000000_knowledge_base.sql. Safe to run again.
--
-- Private + no storage policies: only the server's secret key can read or write it.

insert into storage.buckets (id, name, public, file_size_limit)
values ('knowledge-files', 'knowledge-files', false, 26214400) -- 25 MB, the upload limit
on conflict (id) do nothing;
