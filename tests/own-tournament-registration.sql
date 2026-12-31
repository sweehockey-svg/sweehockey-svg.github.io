-- Executed after the migration inside BEGIN ... ROLLBACK. No test data is committed.
BEGIN;
create temporary table own_test_context(admin_uid uuid,captain_uid uuid,other_uid uuid);
insert into own_test_context
select w.auth_uid,(select user_id from auth.identities where provider='discord' and user_id<>w.auth_uid order by user_id limit 1),
 (select user_id from auth.identities where provider='discord' and user_id<>w.auth_uid order by user_id offset 1 limit 1)
from public.seh_news_code_writers w where w.active and lower(w.role)='admin' and w.auth_uid is not null limit 1;
grant select on own_test_context to authenticated;
set local role anon;
select public.seh_own_competitions();
do $$declare blocked boolean:=false;begin
 begin perform public.seh_own_state();exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'Anonymous state access was allowed';end if;
end$$;
reset role;
set local role authenticated;
do $$
declare ctx record;c jsonb;cid uuid;t1 uuid;t2 uuid;e1 uuid;e2 uuid;p1 bigint;p2 bigint;link1 uuid;link2 uuid;rid uuid;
 now1 timestamptz:=now()+interval '2 days';end1 timestamptz:=now()+interval '30 days';transfer_at timestamptz:=now()+interval '10 days';
 result jsonb;s jsonb;request uuid:=gen_random_uuid();request_data jsonb;blocked boolean;checks int:=0;
begin
 select * into ctx from pg_temp.own_test_context;
 if ctx.admin_uid is null or ctx.captain_uid is null or ctx.other_uid is null then raise exception 'Missing pre-existing test identities';end if;
 perform set_config('request.jwt.claim.sub',ctx.admin_uid::text,true);
 c:=jsonb_build_object('name','__Native transactional test','season','Preparation','starts_at',now1,'ends_at',end1,'registration_closes_at',now()+interval '1 day','roster_locks_at',now()+interval '1 day','min_roster',1,'max_roster',2,'sync_enabled',true);
 result:=public.seh_own_command('competition_save',c,gen_random_uuid());cid:=(result->>'id')::uuid;
 s:=public.seh_own_state();c:=s->'competitions'->0;
 if (c->>'sync_enabled')::boolean or c->>'source_mode'<>'own-ea' or c->>'status'<>'draft' then raise exception 'Unsafe tournament defaults';end if;checks:=checks+1;
 perform public.seh_own_command('competition_save',c||jsonb_build_object('status','registration_open'),gen_random_uuid());

 perform set_config('request.jwt.claim.sub',ctx.captain_uid::text,true);
 blocked:=false;begin perform public.seh_own_command('competition_save',c,gen_random_uuid());exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'Captain created tournament';end if;checks:=checks+1;
 result:=public.seh_own_command('team_create','{"name":"Transactional team A","ea_club_id":"999000000000001"}',gen_random_uuid());t1:=(result->>'id')::uuid;
 result:=public.seh_own_command('entry_create',jsonb_build_object('competition_id',cid,'team_id',t1),gen_random_uuid());e1:=(result->>'id')::uuid;
 request_data:=jsonb_build_object('entry_id',e1,'revision',0,'gamertag','Native test '||gen_random_uuid(),'country','SE','position','C','valid_from',now1);
 result:=public.seh_own_command('player_add',request_data,request);p1:=(result->>'player_id')::bigint;
 if public.seh_own_command('player_add',request_data,request)<>result then raise exception 'Idempotent response differs';end if;
 s:=public.seh_own_state();if jsonb_array_length(s->'rosters')<>1 then raise exception 'Duplicate roster on retry';end if;checks:=checks+1;
 result:=public.seh_own_search_players(request_data->>'gamertag');
 if result->0->>'id'<>p1::text or not (result->0->>'native_player')::boolean then raise exception 'New player was not searchable in canonical database';end if;checks:=checks+1;
 blocked:=false;begin perform public.seh_own_command('player_add',request_data||'{"revision":0}',gen_random_uuid());exception when others then blocked:=true;end;
 if not blocked then raise exception 'Stale revision accepted';end if;checks:=checks+1;
 result:=public.seh_own_command('ea_link_request',jsonb_build_object('player_id',p1,'ea_player_id','999000000000001','platform','ps5'),gen_random_uuid());link1:=(result->>'id')::uuid;
 if result->>'status'<>'pending' then raise exception 'User claim silently verified';end if;checks:=checks+1;
 perform public.seh_own_command('entry_submit',jsonb_build_object('entry_id',e1,'revision',1),gen_random_uuid());

 perform set_config('request.jwt.claim.sub',ctx.other_uid::text,true);
 s:=public.seh_own_state();if jsonb_array_length(s->'entries')<>0 or jsonb_array_length(s->'ea_links')<>0 then raise exception 'Other captain saw private registration';end if;checks:=checks+1;
 blocked:=false;begin perform public.seh_own_command('player_add',request_data||jsonb_build_object('revision',2),gen_random_uuid());exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'Other captain modified registration';end if;checks:=checks+1;
 result:=public.seh_own_command('team_create','{"name":"Transactional team B","ea_club_id":"999000000000002"}',gen_random_uuid());t2:=(result->>'id')::uuid;
 result:=public.seh_own_command('entry_create',jsonb_build_object('competition_id',cid,'team_id',t2),gen_random_uuid());e2:=(result->>'id')::uuid;
 blocked:=false;begin perform public.seh_own_command('player_add',jsonb_build_object('entry_id',e2,'revision',0,'player_id',p1,'position','C','valid_from',now1),gen_random_uuid());exception when others then blocked:=true;end;
 if not blocked then raise exception 'Overlapping cross-team registration accepted';end if;checks:=checks+1;
 result:=public.seh_own_command('player_add',jsonb_build_object('entry_id',e2,'revision',0,'gamertag','Native test '||gen_random_uuid(),'position','G','valid_from',now1),gen_random_uuid());p2:=(result->>'player_id')::bigint;
 result:=public.seh_own_command('ea_link_request',jsonb_build_object('player_id',p2,'ea_player_id','999000000000002','platform','xbsx'),gen_random_uuid());link2:=(result->>'id')::uuid;
 perform public.seh_own_command('entry_submit',jsonb_build_object('entry_id',e2,'revision',1),gen_random_uuid());

 perform set_config('request.jwt.claim.sub',ctx.admin_uid::text,true);
 blocked:=false;begin perform public.seh_own_command('entry_review',jsonb_build_object('entry_id',e1,'revision',2,'status','approved','reason','Transactional check'),gen_random_uuid());exception when others then blocked:=true;end;
 if not blocked then raise exception 'Registration accepted without confirmed EA identity';end if;checks:=checks+1;
 perform public.seh_own_command('ea_link_review',jsonb_build_object('id',link1,'status','confirmed','reason','Manual test basis, not an EA fetch'),gen_random_uuid());
 perform public.seh_own_command('ea_link_review',jsonb_build_object('id',link2,'status','confirmed','reason','Manual test basis, not an EA fetch'),gen_random_uuid());
 perform public.seh_own_command('entry_review',jsonb_build_object('entry_id',e1,'revision',2,'status','approved','reason','Transactional check'),gen_random_uuid());
 perform public.seh_own_command('entry_review',jsonb_build_object('entry_id',e2,'revision',2,'status','approved','reason','Transactional check'),gen_random_uuid());
 result:=public.seh_own_check_roster(e1,now1,'[{"ea_player_id":"999000000000001","platform":"ps5"}]');
 if not (result->0->>'eligible')::boolean then raise exception 'Registered EA identity was not eligible';end if;checks:=checks+1;
 result:=public.seh_own_check_roster(e1,now1,'[{"ea_player_id":"999000000000001","platform":"xbsx"}]');
 if (result->0->>'eligible')::boolean then raise exception 'Wrong platform identity was eligible';end if;checks:=checks+1;
 s:=public.seh_own_state();select (x->>'id')::uuid into rid from jsonb_array_elements(s->'rosters') x where x->>'entry_id'=e1::text;
 -- A future arrival can fill the target later even if the transfer day has room.
 begin
  perform public.seh_own_command('player_add',jsonb_build_object('entry_id',e2,'revision',3,'gamertag','Future capacity '||gen_random_uuid(),'position','C','valid_from',now()+interval '20 days','reason','Future capacity fixture'),gen_random_uuid());
  blocked:=false;begin perform public.seh_own_command('transfer',jsonb_build_object('entry_id',e1,'revision',3,'roster_id',rid,'target_entry_id',e2,'valid_from',transfer_at,'reason','Future capacity fixture'),gen_random_uuid());exception when others then blocked:=true;end;
  if not blocked then raise exception 'Future roster capacity was exceeded';end if;
  raise sqlstate 'PZ001' using message='Roll back this fixture only';
 exception when sqlstate 'PZ001' then null;
 end;checks:=checks+1;
 perform public.seh_own_command('transfer',jsonb_build_object('entry_id',e1,'revision',3,'roster_id',rid,'target_entry_id',e2,'valid_from',transfer_at,'reason','Transactional dated transfer'),gen_random_uuid());
 result:=public.seh_own_check_roster(e1,transfer_at-interval '1 second','[{"ea_player_id":"999000000000001","platform":"ps5"}]');
 if not (result->0->>'eligible')::boolean then raise exception 'Transfer destroyed earlier eligibility';end if;checks:=checks+1;
 result:=public.seh_own_check_roster(e1,transfer_at,'[{"ea_player_id":"999000000000001","platform":"ps5"}]');
 if (result->0->>'eligible')::boolean then raise exception 'Old team remained eligible at transfer boundary';end if;
 result:=public.seh_own_check_roster(e2,transfer_at,'[{"ea_player_id":"999000000000001","platform":"ps5"}]');
 if not (result->0->>'eligible')::boolean then raise exception 'New team not eligible at transfer boundary';end if;checks:=checks+1;
 s:=public.seh_own_state();if jsonb_array_length(s->'rosters')<>3 or jsonb_array_length(s->'audit')<10 then raise exception 'History or audit missing';end if;checks:=checks+1;
 perform set_config('request.jwt.claim.sub',ctx.captain_uid::text,true);
 blocked:=false;begin perform public.seh_own_command('player_add',request_data||jsonb_build_object('revision',4),gen_random_uuid());exception when others then blocked:=true;end;
 if not blocked then raise exception 'Captain changed approved roster';end if;checks:=checks+1;
 raise notice 'Passed % own tournament checks under authenticated role',checks;
end$$;
reset role;
select 'transactional own tournament tests passed' as result;
ROLLBACK;
