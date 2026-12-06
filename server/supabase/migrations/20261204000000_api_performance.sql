-- Server-side API performance measurements and the administrator dashboard summary.
create table if not exists public.scamshield_api_performance (
  id bigint generated always as identity primary key,
  completed_at timestamptz not null,
  area text not null check (area in ('auth', 'chat', 'scan', 'quiz', 'dev', 'dashboard', 'documents', 'sources', 'other')),
  response_ms integer not null check (response_ms >= 0),
  http_status integer not null check (http_status between 100 and 599),
  retrieval_unavailable boolean not null,
  legacy_key text unique
);

create index if not exists scamshield_api_performance_completed_at_idx
  on public.scamshield_api_performance (completed_at desc, id desc);

alter table public.scamshield_api_performance enable row level security;
revoke all on public.scamshield_api_performance from public, anon, authenticated;
grant select, insert, delete on public.scamshield_api_performance to service_role;

-- Aggregate in Postgres so request counts and percentiles cover the whole window.
create or replace function public.scamshield_performance_summary(p_since timestamptz, p_as_of timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with samples as (
    select *, http_status between 500 and 599 as failed
    from public.scamshield_api_performance
    where completed_at between p_since and p_as_of
  ),
  by_area as (
    select area, count(*) as requests, round(avg(response_ms)) as "avgMs",
           count(*) filter (where failed) as failures
    from samples
    group by area
  ),
  recent_failures as (
    select id, (extract(epoch from completed_at) * 1000)::bigint as "completedAt",
           area, response_ms as "responseMs", http_status as status
    from samples
    where failed
    order by completed_at desc, id desc limit 20
  )
  select jsonb_build_object(
    'summary', jsonb_build_object(
      'requests', count(*),
      'avgMs', round(avg(response_ms)),
      'p95Ms', percentile_disc(0.95) within group (order by response_ms),
      'failures', count(*) filter (where failed),
      'retrievalFallbacks', count(*) filter (where retrieval_unavailable)
    ),
    'byArea', coalesce((select jsonb_agg(by_area order by failures desc, requests desc, area) from by_area), '[]'::jsonb),
    'recentFailures', coalesce((select jsonb_agg(recent_failures order by "completedAt" desc, id desc) from recent_failures), '[]'::jsonb)
  )
  from samples;
$$;

revoke execute on function public.scamshield_performance_summary(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.scamshield_performance_summary(timestamptz, timestamptz) to service_role;
