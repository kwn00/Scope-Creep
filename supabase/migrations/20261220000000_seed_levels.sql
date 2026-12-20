-- Campaign levels accepted by sc_submit_run. min_time_ms is an anti-cheat floor
-- (~30% of the scripted e2e solution time, never below 4 s).
insert into scope_creep.levels (id, min_time_ms) values
  ('sc-101', 8000),
  ('sc-102', 7000),
  ('sc-103', 5000),
  ('sc-104', 4000),
  ('sc-105', 7000),
  ('sc-106', 6500),
  ('sc-107', 5000),
  ('sc-108', 6000),
  ('sc-109', 7500),
  ('sc-110', 18000)
on conflict (id) do update set min_time_ms = excluded.min_time_ms;
