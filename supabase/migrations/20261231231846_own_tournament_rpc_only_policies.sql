-- Direct table access stays denied. Only the authenticated, checked RPCs are used.
create policy own_rpc_only on seh_native.competitions for all to anon,authenticated using(false) with check(false);
create policy own_rpc_only on seh_native.teams for all to anon,authenticated using(false) with check(false);
create policy own_rpc_only on seh_native.entries for all to anon,authenticated using(false) with check(false);
create policy own_rpc_only on seh_native.rosters for all to anon,authenticated using(false) with check(false);
create policy own_rpc_only on seh_native.ea_links for all to anon,authenticated using(false) with check(false);
create policy own_rpc_only on seh_native.new_player_details for all to anon,authenticated using(false) with check(false);
create policy own_rpc_only on seh_native.audit for all to anon,authenticated using(false) with check(false);
create policy own_rpc_only on seh_native.requests for all to anon,authenticated using(false) with check(false);
