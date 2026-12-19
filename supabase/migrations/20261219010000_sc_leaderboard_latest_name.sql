-- Leaderboard rows show each player's MOST RECENT name.
-- Ranking is unchanged (best time per client; the earliest run with that time breaks ties), but the
-- displayed name is the latest one the client submitted under, so a player who renames and submits
-- again (the level-complete card allows it) sees their new name instead of the first one they used.
create or replace function public.sc_leaderboard(p_level text, p_limit integer default 10, p_client uuid default null)
returns table (rank bigint, player_name text, time_ms integer, is_you boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with best as (
    select distinct on (r.client_id) r.client_id, r.time_ms, r.created_at
      from scope_creep.runs r
     where r.level_id = p_level
     order by r.client_id, r.time_ms asc, r.created_at asc
  ),
  top as (
    select b.client_id, b.time_ms, row_number() over (order by b.time_ms, b.created_at) as rnk
      from best b
     order by b.time_ms, b.created_at
     limit least(greatest(coalesce(p_limit, 10), 1), 50)
  )
  select t.rnk as rank,
         coalesce(
           (select r2.player_name
              from scope_creep.runs r2
             where r2.client_id = t.client_id
             order by r2.created_at desc, r2.id desc
             limit 1),
           '???') as player_name,
         t.time_ms,
         (p_client is not null and t.client_id = p_client) as is_you
    from top t
   order by t.rnk;
$$;

revoke all on function public.sc_leaderboard(text, integer, uuid) from public;
grant execute on function public.sc_leaderboard(text, integer, uuid) to anon, authenticated;
