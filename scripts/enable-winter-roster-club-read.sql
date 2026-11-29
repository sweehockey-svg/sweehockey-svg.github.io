-- Public game-handle roster projection only. No grants to personal fields,
-- full table SELECT, writes, authentication data or historical private data.
grant select (sports_gamer_league_id,official_league_name,sports_gamer_team_id,
  team_name_in_league,sports_gamer_player_id,display_gamertag,listed_in_roster,game_mode_id)
  on public.sportsgamer_team_player_stats to anon, authenticated;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public'
    and tablename='sportsgamer_team_player_stats' and policyname='winter_27_public_roster_read') then
    create policy winter_27_public_roster_read on public.sportsgamer_team_player_stats
      for select to anon, authenticated
      using (sports_gamer_league_id in (536,537,538,539,540,541,542,543,544)
        and listed_in_roster=1 and game_mode_id=3);
  end if;
end $$;
