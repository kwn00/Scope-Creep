-- Scope Creep leaderboard.
-- Data lives in a private schema (not exposed by the Data API). The browser only reaches it through
-- the three public `sc_*` RPC functions below, which validate input and rate-limit per client id.

create schema if not exists scope_creep;
revoke all on schema scope_creep from public, anon, authenticated;

create table if not exists scope_creep.levels (
  id          text primary key check (id ~ '^[a-z0-9-]{1,32}$'),
  min_time_ms integer not null default 3000 check (min_time_ms > 0)
);

create table if not exists scope_creep.runs (
  id          bigint generated always as identity primary key,
  level_id    text not null references scope_creep.levels(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 1 and 16),
  client_id   uuid not null,
  time_ms     integer not null check (time_ms > 0 and time_ms <= 3600000),
  created_at  timestamptz not null default now()
);

create index if not exists runs_level_time_idx on scope_creep.runs (level_id, time_ms, created_at);
create index if not exists runs_client_created_idx on scope_creep.runs (client_id, created_at);
create index if not exists runs_level_client_idx on scope_creep.runs (level_id, client_id, time_ms);

alter table scope_creep.levels enable row level security;
alter table scope_creep.runs enable row level security;
-- No policies on purpose: no direct table access for anon/authenticated.

-- ───────────────────────── submit a run ─────────────────────────
create or replace function public.sc_submit_run(p_level text, p_name text, p_time_ms integer, p_client uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_min    integer;
  v_recent integer;
  v_best   integer;
  v_rank   integer;
  v_name   text;
begin
  if p_client is null then
    return json_build_object('ok', false, 'reason', 'bad_client');
  end if;

  v_name := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  if char_length(v_name) < 1 or char_length(v_name) > 16 then
    return json_build_object('ok', false, 'reason', 'bad_name');
  end if;

  select l.min_time_ms into v_min from scope_creep.levels l where l.id = p_level;
  if not found then
    return json_build_object('ok', false, 'reason', 'unknown_level');
  end if;

  if p_time_ms is null or p_time_ms < v_min or p_time_ms > 3600000 then
    return json_build_object('ok', false, 'reason', 'bad_time');
  end if;

  select count(*) into v_recent
    from scope_creep.runs r
   where r.client_id = p_client and r.created_at > now() - interval '1 hour';
  if v_recent >= 60 then
    return json_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  insert into scope_creep.runs (level_id, player_name, client_id, time_ms)
  values (p_level, v_name, p_client, p_time_ms);

  select min(r.time_ms) into v_best
    from scope_creep.runs r
   where r.level_id = p_level and r.client_id = p_client;

  select count(*) + 1 into v_rank
    from (
      select r.client_id, min(r.time_ms) as best
        from scope_creep.runs r
       where r.level_id = p_level
       group by r.client_id
    ) b
   where b.best < v_best;

  return json_build_object('ok', true, 'rank', v_rank, 'best_ms', v_best);
end;
$$;

-- ───────────────────────── top times (best per client) ─────────────────────────
create or replace function public.sc_leaderboard(p_level text, p_limit integer default 10, p_client uuid default null)
returns table (rank bigint, player_name text, time_ms integer, is_you boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with best as (
    select distinct on (r.client_id) r.client_id, r.player_name, r.time_ms, r.created_at
      from scope_creep.runs r
     where r.level_id = p_level
     order by r.client_id, r.time_ms asc, r.created_at asc
  )
  select row_number() over (order by b.time_ms, b.created_at) as rank,
         b.player_name,
         b.time_ms,
         (p_client is not null and b.client_id = p_client) as is_you
    from best b
   order by b.time_ms, b.created_at
   limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

-- ───────────────────────── completion counts per level ─────────────────────────
create or replace function public.sc_stats()
returns table (level_id text, completions bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, count(r.id)
    from scope_creep.levels l
    left join scope_creep.runs r on r.level_id = l.id
   group by l.id
   order by l.id;
$$;

revoke all on function public.sc_submit_run(text, text, integer, uuid) from public;
revoke all on function public.sc_leaderboard(text, integer, uuid) from public;
revoke all on function public.sc_stats() from public;
grant execute on function public.sc_submit_run(text, text, integer, uuid) to anon, authenticated;
grant execute on function public.sc_leaderboard(text, integer, uuid) to anon, authenticated;
grant execute on function public.sc_stats() to anon, authenticated;
