-- Own competitions are preparation only. No ECL tables, settings, jobs or results are modified.
create schema seh_native;
revoke all on schema seh_native from public, anon, authenticated;
grant usage on schema seh_native to anon, authenticated;

create table seh_native.competitions (
 id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 2 and 100),
 season text not null check(length(season) between 1 and 80), starts_at timestamptz not null, ends_at timestamptz not null,
 registration_closes_at timestamptz not null, roster_locks_at timestamptz not null,
 min_roster int not null default 6 check(min_roster between 1 and 30), max_roster int not null default 15 check(max_roster between min_roster and 40),
 status text not null default 'draft' check(status in ('draft','registration_open','registration_closed','archived')),
 source_mode text not null default 'own-ea' check(source_mode='own-ea'), sync_enabled boolean not null default false check(not sync_enabled),
 revision int not null default 0, created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 check(ends_at>starts_at), check(registration_closes_at<=roster_locks_at), check(roster_locks_at<=ends_at)
);
create table seh_native.teams (
 id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 2 and 100),
 ea_club_id text not null check(ea_club_id ~ '^[1-9][0-9]{0,19}$'), platform text not null default 'common-gen5' check(platform='common-gen5'),
 owner_uid uuid not null references auth.users(id), revision int not null default 0, created_at timestamptz not null default now(),
 unique(owner_uid,ea_club_id,platform)
);
create table seh_native.entries (
 id uuid primary key default gen_random_uuid(), competition_id uuid not null references seh_native.competitions,
 team_id uuid not null references seh_native.teams, ea_club_id text not null,
 status text not null default 'draft' check(status in ('draft','submitted','approved','rejected')),
 revision int not null default 0, submitted_at timestamptz, reviewed_at timestamptz, review_note text,
 unique(competition_id,team_id)
);
create table seh_native.rosters (
 id uuid primary key default gen_random_uuid(), entry_id uuid not null references seh_native.entries,
 player_id bigint not null references public.ehockey_players,
 position text not null check(position in ('LW','C','RW','LD','RD','G')),
 valid_from timestamptz not null, valid_until timestamptz not null, created_at timestamptz not null default now(),
 check(valid_until>valid_from)
);
-- A captain's unreviewed club claim must not permanently capture a team globally.
create unique index own_one_competition_club on seh_native.entries(competition_id,ea_club_id) where status in ('submitted','approved');
create index on seh_native.rosters(player_id,valid_from,valid_until);
create table seh_native.ea_links (
 id uuid primary key default gen_random_uuid(), player_id bigint not null references public.ehockey_players,
 ea_player_id text not null check(ea_player_id ~ '^[1-9][0-9]{0,24}$'), platform text not null check(platform in ('ps5','xbsx')),
 status text not null default 'pending' check(status in ('pending','confirmed','rejected')),
 requested_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id), reviewed_at timestamptz, review_note text,
 unique(player_id,ea_player_id,platform)
);
create unique index own_ea_confirmed_identity on seh_native.ea_links(ea_player_id,platform) where status='confirmed';
create table seh_native.new_player_details (
 player_id bigint primary key references public.ehockey_players, created_by uuid not null references auth.users(id),
 country text check(country ~ '^[A-Z]{2}$'), created_at timestamptz not null default now()
);
create table seh_native.audit (
 id bigint generated always as identity primary key, actor uuid not null, op text not null,
 entry_id uuid, record_id text, before_value jsonb, after_value jsonb, reason text, created_at timestamptz not null default now()
);
create table seh_native.requests (
 actor uuid not null, request_id uuid not null, fingerprint text not null, result jsonb not null,
 created_at timestamptz not null default now(), primary key(actor,request_id)
);
alter table seh_native.competitions enable row level security;
alter table seh_native.teams enable row level security;
alter table seh_native.entries enable row level security;
alter table seh_native.rosters enable row level security;
alter table seh_native.ea_links enable row level security;
alter table seh_native.new_player_details enable row level security;
alter table seh_native.audit enable row level security;
alter table seh_native.requests enable row level security;
revoke all on all tables in schema seh_native from public,anon,authenticated;
revoke all on all sequences in schema seh_native from public,anon,authenticated;

create function seh_native.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.seh_current_writer() w where lower(w.role)='admin')
$$;
create function seh_native.require_user() returns uuid language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); begin
 if u is null then raise exception 'Logga in först.' using errcode='42501'; end if;
 if not seh_native.is_admin() and not exists(select 1 from auth.identities i where i.user_id=u and i.provider='discord') then
  raise exception 'Logga in med Discord för att anmäla laget.' using errcode='42501';
 end if; return u;
end $$;

create function seh_native.public_competitions() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'season',c.season,'starts_at',c.starts_at,'ends_at',c.ends_at,
 'registration_closes_at',c.registration_closes_at,'roster_locks_at',c.roster_locks_at,'min_roster',c.min_roster,'max_roster',c.max_roster,'status',c.status)
 order by c.starts_at), '[]'::jsonb) from seh_native.competitions c where c.status in ('registration_open','registration_closed')
$$;
create function public.seh_own_competitions() returns jsonb language sql stable set search_path='' as $$select seh_native.public_competitions()$$;

create function seh_native.state() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=seh_native.require_user(); a boolean:=seh_native.is_admin(); result jsonb; begin
 select jsonb_build_object('admin',a,'competitions',coalesce((select jsonb_agg(to_jsonb(c) order by c.starts_at) from seh_native.competitions c where a or c.status in ('registration_open','registration_closed') or exists(select 1 from seh_native.entries e join seh_native.teams t on t.id=e.team_id where e.competition_id=c.id and t.owner_uid=u)),'[]'),
 'teams',coalesce((select jsonb_agg(to_jsonb(t) order by t.name) from seh_native.teams t where a or t.owner_uid=u),'[]'),
 'entries',coalesce((select jsonb_agg(to_jsonb(e)) from seh_native.entries e join seh_native.teams t on t.id=e.team_id where a or t.owner_uid=u),'[]'),
 'rosters',coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object('gamertag',p.display_gamertag)) from seh_native.rosters r join public.ehockey_players p on p.id=r.player_id join seh_native.entries e on e.id=r.entry_id join seh_native.teams t on t.id=e.team_id where a or t.owner_uid=u),'[]'),
 'ea_links',coalesce((select jsonb_agg(to_jsonb(l)) from seh_native.ea_links l where a or exists(select 1 from seh_native.rosters r join seh_native.entries e on e.id=r.entry_id join seh_native.teams t on t.id=e.team_id where r.player_id=l.player_id and t.owner_uid=u)),'[]'),
 'audit',case when a then coalesce((select jsonb_agg(x) from (select * from seh_native.audit order by id desc limit 100) x),'[]') else '[]'::jsonb end) into result;
 return result;
end $$;
create function public.seh_own_state() returns jsonb language sql stable set search_path='' as $$select seh_native.state()$$;

create function seh_native.search_players(p_query text) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform seh_native.require_user();
 if length(trim(coalesce(p_query,''))) not between 2 and 80 then return '[]'::jsonb; end if;
 return coalesce((select jsonb_agg(x) from (select p.id,p.display_gamertag,p.canonical_key,
 exists(select 1 from seh_native.new_player_details n where n.player_id=p.id) as native_player
 from public.ehockey_players p where p.status in ('active','unresolved') and
 (position(lower(trim(p_query)) in lower(p.display_gamertag))>0 or exists(select 1 from public.ehockey_player_identities i where i.player_id=p.id and position(lower(trim(p_query)) in lower(coalesce(i.gamertag,'')))>0)
 or exists(select 1 from seh_native.ea_links l where l.player_id=p.id and l.status='confirmed' and l.ea_player_id=trim(p_query))) order by lower(p.display_gamertag),p.id limit 30) x),'[]'::jsonb);
end $$;
create function public.seh_own_search_players(p_query text) returns jsonb language sql stable set search_path='' as $$select seh_native.search_players(p_query)$$;

create function seh_native.command(p_op text,p_data jsonb,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=seh_native.require_user(); a boolean:=seh_native.is_admin(); c seh_native.competitions; t seh_native.teams; e seh_native.entries;
 r seh_native.rosters; l seh_native.ea_links; target seh_native.entries; v_id uuid; v_player bigint; v_name text;
 v_from timestamptz; v_until timestamptz; v_at timestamptz; v_result jsonb; v_before jsonb; v_fp text; v_prev seh_native.requests; v_reason text; v_count int;
begin
 if p_request_id is null or p_op is null or p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>16000 then raise exception 'Ogiltig begäran.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,312026));
 v_fp:=md5(p_op||p_data::text); select * into v_prev from seh_native.requests where actor=u and request_id=p_request_id;
 if found then if v_prev.fingerprint<>v_fp then raise exception 'Begärans ID har redan använts för en annan ändring.'; end if; return v_prev.result; end if;
 if (select count(*) from seh_native.requests where actor=u and created_at>now()-interval '1 hour')>=200 and not a then raise exception 'För många ändringar. Försök igen senare.'; end if;
 v_reason:=nullif(trim(p_data->>'reason'),'');
 if length(coalesce(v_reason,''))>1000 then raise exception 'Motiveringen är för lång.'; end if;

 if p_op='competition_save' then
  if not a then raise exception 'Endast administratören kan skapa turneringar.' using errcode='42501'; end if;
  if nullif(p_data->>'id','') is not null then
   if coalesce(p_data->>'revision','') !~ '^[0-9]+$' then raise exception 'Turneringens version saknas. Ladda om.'; end if;
   select * into c from seh_native.competitions where id=(p_data->>'id')::uuid for update;
   if not found or c.revision<>(p_data->>'revision')::int then raise exception 'Turneringen har ändrats. Ladda om.'; end if;
   if exists(select 1 from seh_native.entries where competition_id=c.id) and
    (c.starts_at<>(p_data->>'starts_at')::timestamptz or c.ends_at<>(p_data->>'ends_at')::timestamptz or c.min_roster<>(p_data->>'min_roster')::int or c.max_roster<>(p_data->>'max_roster')::int) then
     raise exception 'Datum och truppstorlek låses när lag har anmält sig. Skapa en ny turnering för ändrade villkor.';
   end if;
   v_before:=to_jsonb(c);
   update seh_native.competitions set name=trim(p_data->>'name'),season=trim(p_data->>'season'),starts_at=(p_data->>'starts_at')::timestamptz,ends_at=(p_data->>'ends_at')::timestamptz,
    registration_closes_at=(p_data->>'registration_closes_at')::timestamptz,roster_locks_at=(p_data->>'roster_locks_at')::timestamptz,
    min_roster=(p_data->>'min_roster')::int,max_roster=(p_data->>'max_roster')::int,status=p_data->>'status',revision=revision+1 where id=c.id returning id into v_id;
  else
   insert into seh_native.competitions(name,season,starts_at,ends_at,registration_closes_at,roster_locks_at,min_roster,max_roster,created_by)
   values(trim(p_data->>'name'),trim(p_data->>'season'),(p_data->>'starts_at')::timestamptz,(p_data->>'ends_at')::timestamptz,
    (p_data->>'registration_closes_at')::timestamptz,(p_data->>'roster_locks_at')::timestamptz,(p_data->>'min_roster')::int,(p_data->>'max_roster')::int,u) returning id into v_id;
  end if;
  v_result:=jsonb_build_object('id',v_id);
 elsif p_op='team_create' then
  insert into seh_native.teams(name,ea_club_id,owner_uid) values(trim(p_data->>'name'),trim(p_data->>'ea_club_id'),u) returning id into v_id;
  v_result:=jsonb_build_object('id',v_id);
 elsif p_op='entry_create' then
  select * into c from seh_native.competitions where id=(p_data->>'competition_id')::uuid for update;
  if not found or c.status<>'registration_open' or now()>=c.registration_closes_at then raise exception 'Anmälan är inte öppen.'; end if;
  select * into t from seh_native.teams where id=(p_data->>'team_id')::uuid;
  if not found or (t.owner_uid<>u and not a) then raise exception 'Du kan bara anmäla lag du ansvarar för.' using errcode='42501'; end if;
  insert into seh_native.entries(competition_id,team_id,ea_club_id) values(c.id,t.id,t.ea_club_id) returning id into v_id;
  v_result:=jsonb_build_object('id',v_id);
 elsif p_op in ('player_add','roster_end','entry_submit','entry_review','transfer') then
  if coalesce(p_data->>'revision','') !~ '^[0-9]+$' then raise exception 'Truppens version saknas. Ladda om.'; end if;
  select * into e from seh_native.entries where id=(p_data->>'entry_id')::uuid;
  if not found then raise exception 'Anmälan finns inte.'; end if;
  select * into t from seh_native.teams where id=e.team_id;
  select * into c from seh_native.competitions where id=e.competition_id for update;
  select * into e from seh_native.entries where id=e.id for update;
  if t.owner_uid<>u and not a then raise exception 'Du kan bara ändra din egen anmälan.' using errcode='42501'; end if;
  if e.revision<>(p_data->>'revision')::int then raise exception 'Truppen har ändrats. Ladda om innan du sparar.'; end if;
  if not a and (now()>=c.roster_locks_at or e.status in ('approved','rejected') or c.status<>'registration_open') then raise exception 'Truppen är låst. Kontakta administratören.'; end if;
  if a and p_op in ('player_add','roster_end') and (e.status='approved' or now()>=c.roster_locks_at) and length(coalesce(v_reason,''))<3 then raise exception 'Ange en motivering för ändringen av den låsta truppen.'; end if;
  v_before:=to_jsonb(e); v_id:=e.id;
  if p_op='player_add' then
   v_from:=(p_data->>'valid_from')::timestamptz; v_until:=c.ends_at;
   if v_from is null or v_from<c.starts_at or v_from>=v_until then raise exception 'Välj ett startdatum inom turneringen.'; end if;
   if nullif(p_data->>'player_id','') is not null then
    select id into v_player from public.ehockey_players where id=(p_data->>'player_id')::bigint and status in ('active','unresolved');
    if not found then raise exception 'Välj en befintlig spelare.'; end if;
   else
    v_name:=trim(p_data->>'gamertag');
    if v_name is null or length(v_name) not between 2 and 100 then raise exception 'Ange spelarens gamertag (2–100 tecken).'; end if;
    perform pg_advisory_xact_lock(hashtextextended(lower(v_name),312027));
    if exists(select 1 from public.ehockey_players where lower(trim(display_gamertag))=lower(v_name) and status in ('active','unresolved')) then raise exception 'Namnet finns redan i spelarregistret. Sök och välj rätt spelare; be admin granska om två personer har samma namn.'; end if;
    if (select count(*) from seh_native.new_player_details where created_by=u and created_at>now()-interval '1 day')>=30 and not a then raise exception 'För många nya spelare. Kontakta administratören.'; end if;
    insert into public.ehockey_players(canonical_key,display_gamertag,normalized_gamertag,status)
     values('SEH:'||gen_random_uuid()::text,v_name,lower(v_name),'unresolved') returning id into v_player;
    insert into seh_native.new_player_details(player_id,created_by,country) values(v_player,u,nullif(upper(trim(p_data->>'country')),''));
   end if;
   perform pg_advisory_xact_lock(hashtextextended(c.id::text||':'||v_player::text,312028));
   if exists(select 1 from seh_native.rosters rr join seh_native.entries en on en.id=rr.entry_id where en.competition_id=c.id and rr.player_id=v_player and tstzrange(rr.valid_from,rr.valid_until,'[)') && tstzrange(v_from,v_until,'[)')) then raise exception 'Spelaren finns redan i en överlappande trupp i turneringen.'; end if;
   if (select count(*) from seh_native.rosters where entry_id=e.id and valid_until>v_from)>=c.max_roster then raise exception 'Truppen är full.'; end if;
   insert into seh_native.rosters(entry_id,player_id,position,valid_from,valid_until) values(e.id,v_player,p_data->>'position',v_from,v_until);
   update seh_native.entries set revision=revision+1,status=case when status='submitted' then 'draft' else status end where id=e.id;
   v_result:=jsonb_build_object('id',e.id,'player_id',v_player);
  elsif p_op='roster_end' then
   select * into r from seh_native.rosters where id=(p_data->>'roster_id')::uuid and entry_id=e.id for update;
   v_at:=(p_data->>'valid_until')::timestamptz;
   if not found or v_at is null or v_at<=r.valid_from or v_at>=r.valid_until then raise exception 'Välj ett slutdatum inom spelarens registrering.'; end if;
   if not a and v_at<now() then raise exception 'Bakdaterade ändringar kräver administratören.'; end if;
   v_before:=to_jsonb(r);update seh_native.rosters set valid_until=v_at where id=r.id;
   update seh_native.entries set revision=revision+1,status=case when status='submitted' then 'draft' else status end where id=e.id;
   v_result:=jsonb_build_object('id',e.id);
  elsif p_op='entry_submit' then
   if e.status<>'draft' then raise exception 'Bara en utkastanmälan kan skickas in.'; end if;
   if c.status<>'registration_open' or now()>=c.registration_closes_at then raise exception 'Anmälningstiden är slut.'; end if;
   select count(*) into v_count from seh_native.rosters where entry_id=e.id and valid_from<=c.starts_at and valid_until>c.starts_at;
   if v_count<c.min_roster or v_count>c.max_roster then raise exception 'Truppen måste ha %–% spelare vid turneringsstart.',c.min_roster,c.max_roster; end if;
   update seh_native.entries set status='submitted',submitted_at=now(),revision=revision+1 where id=e.id;
   v_result:=jsonb_build_object('id',e.id);
  elsif p_op='entry_review' then
   if not a then raise exception 'Endast administratören får godkänna anmälningar.' using errcode='42501'; end if;
   if e.status<>'submitted' or p_data->>'status' not in ('approved','rejected') or length(coalesce(v_reason,''))<3 then raise exception 'Välj en inskickad anmälan och ange ett beslut med motivering.'; end if;
   if p_data->>'status'='approved' then
    select count(*) into v_count from seh_native.rosters where entry_id=e.id and valid_from<=c.starts_at and valid_until>c.starts_at;
    if v_count<c.min_roster or v_count>c.max_roster then raise exception 'Fel truppstorlek vid turneringsstart.'; end if;
    if exists(select 1 from seh_native.rosters rr where rr.entry_id=e.id and rr.valid_until>c.starts_at and not exists(select 1 from seh_native.ea_links ln where ln.player_id=rr.player_id and ln.status='confirmed')) then raise exception 'Bekräfta först spelarnas EA-kopplingar.'; end if;
   end if;
   update seh_native.entries set status=p_data->>'status',review_note=v_reason,reviewed_at=now(),revision=revision+1 where id=e.id;
   v_result:=jsonb_build_object('id',e.id);
  elsif p_op='transfer' then
   if not a or length(coalesce(v_reason,''))<3 then raise exception 'Lagbyten kräver admin och motivering.' using errcode='42501'; end if;
   select * into target from seh_native.entries where id=(p_data->>'target_entry_id')::uuid for update;
   if not found or target.competition_id<>e.competition_id or target.id=e.id or target.status<>'approved' or e.status<>'approved' then raise exception 'Välj två godkända lag i samma turnering.'; end if;
   v_at:=(p_data->>'valid_from')::timestamptz;
   select * into r from seh_native.rosters where id=(p_data->>'roster_id')::uuid and entry_id=e.id for update;
   if not found or v_at is null or v_at<=r.valid_from or v_at>=r.valid_until then raise exception 'Välj en tid inom spelarens registrering.'; end if;
   perform pg_advisory_xact_lock(hashtextextended(c.id::text||':'||r.player_id::text,312028));
   if (select count(*) from seh_native.rosters where entry_id=target.id and valid_from<=v_at and valid_until>v_at)>=c.max_roster then raise exception 'Mottagande trupp är full.'; end if;
   v_before:=to_jsonb(r);update seh_native.rosters set valid_until=v_at where id=r.id;
   insert into seh_native.rosters(entry_id,player_id,position,valid_from,valid_until) values(target.id,r.player_id,r.position,v_at,r.valid_until);
   update seh_native.entries set revision=revision+1 where id in (e.id,target.id);
   v_result:=jsonb_build_object('id',e.id,'target_entry_id',target.id);
  end if;
 elsif p_op='ea_link_request' then
  v_player:=(p_data->>'player_id')::bigint;
  if not a and not exists(select 1 from seh_native.rosters rr join seh_native.entries en on en.id=rr.entry_id join seh_native.teams tm on tm.id=en.team_id where rr.player_id=v_player and tm.owner_uid=u) then raise exception 'Välj en spelare i din trupp.' using errcode='42501'; end if;
  if exists(select 1 from seh_native.ea_links where ea_player_id=p_data->>'ea_player_id' and platform=p_data->>'platform' and player_id<>v_player and status='confirmed') then raise exception 'EA-identiteten är redan kopplad till en annan spelare.'; end if;
  insert into seh_native.ea_links(player_id,ea_player_id,platform,requested_by) values(v_player,trim(p_data->>'ea_player_id'),p_data->>'platform',u) returning id into v_id;
  v_result:=jsonb_build_object('id',v_id,'status','pending');
 elsif p_op='ea_link_review' then
  if not a then raise exception 'Endast administratören får bekräfta EA-kopplingar.' using errcode='42501'; end if;
  select * into l from seh_native.ea_links where id=(p_data->>'id')::uuid for update;
  if not found or l.status<>'pending' or p_data->>'status' not in ('confirmed','rejected') or length(coalesce(v_reason,''))<3 then raise exception 'Välj en väntande EA-koppling och ange granskningsunderlag.'; end if;
  v_before:=to_jsonb(l);v_id:=l.id;
  update seh_native.ea_links set status=p_data->>'status',reviewed_by=u,reviewed_at=now(),review_note=v_reason where id=l.id;
  v_result:=jsonb_build_object('id',l.id);
 else raise exception 'Okänd åtgärd.';
 end if;
 insert into seh_native.audit(actor,op,entry_id,record_id,before_value,after_value,reason) values(u,p_op,e.id,v_id::text,v_before,v_result||jsonb_build_object('input',p_data),v_reason);
 insert into seh_native.requests(actor,request_id,fingerprint,result) values(u,p_request_id,v_fp,v_result);
 return v_result;
end $$;
create function public.seh_own_command(p_op text,p_data jsonb,p_request_id uuid) returns jsonb language sql set search_path='' as $$select seh_native.command(p_op,p_data,p_request_id)$$;

-- Historical eligibility uses immutable player IDs + confirmed EA IDs, never a name match.
create function seh_native.check_roster(p_entry_id uuid,p_played_at timestamptz,p_members jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; begin
 perform seh_native.require_user();
 if not seh_native.is_admin() then raise exception 'Adminbehörighet krävs.' using errcode='42501'; end if;
 if p_played_at is null or p_members is null or jsonb_typeof(p_members)<>'array' or jsonb_array_length(p_members) not between 1 and 20 then raise exception 'Ogiltig matchuppställning.'; end if;
 if exists(select 1 from jsonb_array_elements(p_members) x where coalesce(x->>'ea_player_id','') !~ '^[1-9][0-9]{0,24}$' or coalesce(x->>'platform','') not in ('ps5','xbsx')) or
 (select count(distinct (x->>'ea_player_id',x->>'platform')) from jsonb_array_elements(p_members) x)<>jsonb_array_length(p_members) then raise exception 'Matchuppställningen har saknade eller dubbla EA-identiteter.'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('ea_player_id',m->>'ea_player_id','platform',m->>'platform','eligible',exists(
  select 1 from seh_native.ea_links l join seh_native.rosters r on r.player_id=l.player_id join seh_native.entries e on e.id=r.entry_id where r.entry_id=p_entry_id and e.status='approved' and l.status='confirmed' and
  l.ea_player_id=m->>'ea_player_id' and l.platform=m->>'platform' and r.valid_from<=p_played_at and r.valid_until>p_played_at
 ))),'[]'::jsonb) into result from jsonb_array_elements(p_members) m;
 return result;
end $$;
create function public.seh_own_check_roster(p_entry_id uuid,p_played_at timestamptz,p_members jsonb) returns jsonb language sql stable set search_path='' as $$select seh_native.check_roster(p_entry_id,p_played_at,p_members)$$;

revoke all on all functions in schema seh_native from public,anon,authenticated;
grant execute on function seh_native.public_competitions() to anon,authenticated;
grant execute on function seh_native.state(),seh_native.search_players(text),seh_native.command(text,jsonb,uuid),seh_native.check_roster(uuid,timestamptz,jsonb) to authenticated;
revoke all on function public.seh_own_competitions(),public.seh_own_state(),public.seh_own_search_players(text),public.seh_own_command(text,jsonb,uuid),public.seh_own_check_roster(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.seh_own_competitions() to anon,authenticated;
grant execute on function public.seh_own_state(),public.seh_own_search_players(text),public.seh_own_command(text,jsonb,uuid),public.seh_own_check_roster(uuid,timestamptz,jsonb) to authenticated;
