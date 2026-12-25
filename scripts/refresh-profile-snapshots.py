#!/usr/bin/env python3
"""Bounded read-only profile refresh, using existing stable identities."""
from __future__ import annotations
import argparse, collections, datetime as dt, json, os, re, subprocess, sys
from pathlib import Path
import math
import unicodedata
from zoneinfo import ZoneInfo

PBASE=Path("data/player-profiles-v1")
TBASE=Path("data/team-profiles-v1")
KEY=re.compile(r"[a-f0-9]{64}")
EMAIL=re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}",re.I)
SIGNED=re.compile(r"/storage/v1/object/sign/|[?&](?:access_token|token|signature|x-amz-signature|x-goog-signature)=",re.I)
WINTER={540,541,542,543,544}

def fields(s): return s.split(",")
PD=fields("divisions,club_count,club_names,player_key,latest_team,player_type,total_goals,career_games,competitions,total_points,latest_season,total_assists,player_country,display_gamertag,primary_position,tournament_count,total_goalie_games,total_goalie_saves,total_skater_games,last_appearance_date,sports_gamer_player_url,total_goalie_shots_against,total_goalie_save_percentage,player_image")
PH=fields("team_id,division,end_date,league_id,sort_date,player_key,start_date,league_name,player_type,season_year,total_goals,season_label,total_points,player_source,playoff_goals,regular_goals,season_number,season_period,total_assists,is_goalie_only,player_country,playoff_points,regular_points,chronology_date,playoff_assists,regular_assists,appearance_games,competition_code,competition_name,display_end_date,display_gamertag,primary_position,team_external_id,team_is_linkable,total_plus_minus,team_current_name,total_goalie_wins,display_start_date,external_league_id,total_goalie_games,total_goalie_saves,total_skater_games,chronology_end_date,playoff_goalie_wins,regular_goalie_wins,total_goalie_losses,playoff_goalie_games,playoff_goalie_saves,playoff_skater_games,regular_goalie_games,regular_goalie_saves,regular_skater_games,playoff_goalie_losses,regular_goalie_losses,total_goalie_shutouts,total_penalty_minutes,playoff_goalie_shutouts,playoff_penalty_minutes,regular_goalie_shutouts,regular_penalty_minutes,sports_gamer_player_url,team_name_in_tournament,total_goalie_goals_allowed,total_goalie_shots_against,playoff_goalie_goals_allowed,playoff_goalie_shots_against,regular_goalie_goals_allowed,regular_goalie_shots_against,total_goalie_overtime_losses,total_goalie_save_percentage,playoff_goalie_overtime_losses,regular_goalie_overtime_losses,effective_sports_gamer_player_id,total_goalie_goals_against_average,player_image,sports_gamer_player_id")
MERITS={
    "team":("ehockey_player_merits_cache_v1",fields("player_key,display_gamertag,sports_gamer_player_id,league_id,external_league_id,team_id,sports_gamer_team_id,competition_code,competition_name,season_label,season_number,season_year,season_period,league_name,division,division_key,team_name,placement,merit_type,placement_label,playoff_status_code,playoff_status,sort_date,merit_source,match_method")),
    "personal":("ehockey_player_personal_merits_cache_v1",fields("player_key,sports_gamer_player_id,display_gamertag,league_id,external_league_id,competition_code,competition_name,season_label,season_number,season_year,season_period,league_name,division,division_key,merit_code,merit_label,display_merit_label,merit_value,merit_value_unit,tied_winners,is_tied,tournament_label,merit_text,sort_date,merit_source")),
    "records":("ehockey_player_record_highlights_cache_v1",fields("player_key,competition_code,metric_code,metric_value,display_value,merit_text,sort_priority")),
    "dim":("ehockey_ecl_dim_leaders_cache_v1",fields("player_key,league_id,season_label,chronology_date,team_name,dim,match_share,is_tied")),
    "national":("v_ehockey_player_national_team_summary_v1",fields("player_key,display_gamertag,sports_gamer_player_url,team_external_id,country_code,country_name_sv,canonical_display_name,national_team_phrase_sv,matches,tournaments,first_tournament_label,latest_tournament_label")),
}
TD=fields("team_id,logo_url,logo_path,profile_url,current_name,historical_names,effective_country,last_registered_at,league_appearances,first_registered_at,names_used_in_leagues,sports_gamer_team_ids")
TT=fields("wins,losses,team_id,division,end_date,group_id,goal_diff,goals_for,league_id,sort_date,group_name,source_url,start_date,league_name,season_year,current_name,division_key,games_played,playoff_wins,regular_wins,season_label,table_points,division_rank,goals_against,overtime_wins,playoff_games,playoff_round,registered_at,regular_games,season_number,season_period,won_crossover,has_statistics,playoff_losses,playoff_status,regular_losses,table_position,chronology_date,final_placement,overtime_losses,competition_code,competition_name,display_end_date,has_manual_alias,played_crossover,statistics_stage,chronology_source,effective_country,playoff_goals_for,statistics_source,canonical_team_key,display_start_date,external_league_id,has_playoff_result,playoff_round_code,playoff_series_won,chronology_end_date,playoff_series_lost,playoff_status_code,regular_season_seed,catalog_display_name,final_team_game_wins,league_source_system,sports_gamer_team_id,tournament_team_name,playoff_goals_against,playoff_overtime_wins,playoff_series_played,registered_for_league,regular_overtime_wins,canonical_display_name,qualified_for_playoffs,name_used_in_tournament,playoff_overtime_losses,regular_overtime_losses,final_opponent_game_wins,sports_gamer_tournament_url")
TP=fields("team_id,divisions,player_key,player_type,total_goals,career_games,competitions,player_image,total_points,latest_season,total_assists,player_country,latest_division,display_gamertag,primary_position,total_plus_minus,tournament_count,competition_count,total_goalie_wins,total_goalie_games,total_goalie_saves,total_skater_games,total_goalie_losses,last_appearance_date,total_goalie_shutouts,total_penalty_minutes,sports_gamer_player_url,total_goalie_goals_allowed,total_goalie_shots_against,total_goalie_overtime_losses,total_goalie_save_percentage,total_goalie_goals_against_average")
TC=["league_id","player_count"]

class Review(ValueError): pass

def read(path): return json.loads(path.read_text(encoding="utf-8"))

def sqltext(s):
    # No interpolation of arbitrary user-provided strings as SQL syntax.
    return "convert_from(decode('"+str(s).encode("utf-8").hex()+"','hex'),'UTF8')"

def sqlrows(source, allowed, where="true"):
    # Project named public fields inside the database; no raw rows leave it.
    allowed_sql="ARRAY["+",".join("'"+f+"'" for f in allowed)+"]"
    return "(SELECT coalesce(jsonb_agg((SELECT coalesce(jsonb_object_agg(k,v),'{}'::jsonb) FROM jsonb_each(to_jsonb(r)) AS kv(k,v) WHERE k=ANY("+allowed_sql+"))),'[]'::jsonb) FROM "+source+" AS r WHERE "+where+")"

def sqlobject(parts):
    return "jsonb_build_object("+",".join(sqltext(k)+","+expr for k,expr in parts.items())+")"

def query(parts):
    secret=os.environ.get("PGURL")
    if not secret: raise RuntimeError("Missing existing database secret")
    sql="BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL statement_timeout='75s';\nSET LOCAL lock_timeout='5s';\nSET LOCAL ROLE anon;\nSELECT "+sqlobject(parts)+";\nCOMMIT;\n"
    try:
        p=subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1","--dbname",secret],input=sql,text=True,capture_output=True,timeout=90,check=True,env={**os.environ,"PGCONNECT_TIMEOUT":"15"})
        return json.loads(p.stdout)
    except (subprocess.SubprocessError,json.JSONDecodeError):
        raise RuntimeError("Bounded public profile query failed") from None

def clean_scalar(v):
    if isinstance(v,str): return "" if SIGNED.search(v) else EMAIL.sub("[utelämnat]",v)
    if isinstance(v,list): return [clean_scalar(x) for x in v]
    if v is None or isinstance(v,(bool,int,float)): return v
    raise Review("Unexpected nested public field")

def project(rows,allowed,required=()):
    if not isinstance(rows,list): raise Review("Missing dataset")
    out=[]
    for r in rows:
        if not isinstance(r,dict) or not set(required).issubset(r): raise Review("Public source shape changed")
        if "display_gamertag" in r and ("@" in str(r["display_gamertag"] or "") or not r["display_gamertag"]):
            raise Review("Non-public player identity")
        out.append({k:clean_scalar(v) for k,v in r.items() if k in allowed})
    return out

def sgid(row):
    link=str(row.get("sports_gamer_player_url") or "")
    m=re.search(r"^https?://(?:www\.)?sportsgamer\.gg/[^?#]*/players/(\d+)/?$",link)
    if not m: m=re.search(r"^https?://(?:www\.)?sportsgamer\.gg/players/(\d+)/?$",link)
    return int(m.group(1)) if m else None

def history_identity(r):
    # A stable tournament/team/role identity, not gamertag.
    return tuple(str(r.get(k) or "") for k in ("league_id","team_id","team_external_id","player_type","player_source"))

def tournament_identity(r):
    return tuple(str(r.get(k) or "") for k in ("league_id","sports_gamer_team_id","competition_code"))

def coverage(old,new,identity):
    before=collections.Counter(identity(r) for r in old)
    after=collections.Counter(identity(r) for r in new)
    if any(after[k]<count for k,count in before.items()):
        raise Review("Existing history identities missing; retain previous profile")

def require_fields(old,new,identity,ignore=()):
    previous={identity(r):r for r in old}
    for r in new:
        if identity(r) in previous:
            missing=set(previous[identity(r)])-set(r)-set(ignore)
            if missing: raise Review("Existing public history columns missing")

def stable_rows(rows):
    return sorted(rows,key=lambda r:(str(r.get("chronology_date") or r.get("sort_date") or ""),float(r.get("sort_priority") or r.get("career_games") or 0),json.dumps(r,sort_keys=True,ensure_ascii=False)),reverse=True)

def same_player(r,key,source_id):
    if r.get("player_key")==key: return True
    if not source_id: return False
    return any(str(r.get(f))==str(source_id) for f in ("effective_sports_gamer_player_id","sports_gamer_player_id")) or sgid(r)==source_id

def player_sql(old):
    k=old["player_key"]
    if not KEY.fullmatch(k): raise Review("Invalid saved ID")
    d=old["directory"][0]; sid=sgid(d)
    cond="r.player_key="+sqltext(k)
    # No name fallback: it can route two distinct people to one profile.
    rpc="public.get_ehockey_player_history_cache_v26(p_player_key => "+sqltext(k)+",p_sports_gamer_player_id => "+(str(sid) if sid else "NULL")+",p_display_gamertag => NULL)"
    parts={"directory":sqlrows("public.app_account_player_directory_cache",PD,cond+" AND r.player_country IN ('SE','NO','DK')"),"history":sqlrows(rpc,PH)}
    for name,(table,allowed) in MERITS.items():
        where=cond
        if name=="personal" and sid: where="r.sports_gamer_player_id="+str(sid)
        parts[name]=sqlrows("public."+table,allowed,where)
    return sqlobject(parts)

def refresh_player(old,raw,leagues,stamp):
    if set(raw)!={"directory","history",*MERITS}: raise Review("Incomplete profile export")
    k=old["player_key"]; previous=old["directory"][0]; sid=sgid(previous)
    directory=project(raw["directory"],PD,PD)
    if len(directory)!=1 or directory[0]["player_key"]!=k or directory[0]["player_country"] not in ("SE","NO","DK") or (sid and sgid(directory[0])!=sid):
        raise Review("Player directory identity changed")
    history=project(raw["history"],PH,("player_key","league_id","player_type","appearance_games","total_points","total_skater_games","total_goalie_games"))
    if not all(same_player(r,k,sid) for r in history): raise Review("Ambiguous player history")
    # Keep every existing history identity. Alias corrections require separate review.
    coverage(old["history"],history,history_identity)
    require_fields(old["history"],history,history_identity,("catalog_display_name","player_image"))
    for r in history:
        r["catalog_display_name"]=leagues.get(r["league_id"],"")
        r.setdefault("player_image",None)
    merits={}
    for name,(_,allowed) in MERITS.items():
        rows=project(raw[name],allowed,("player_key",))
        if not all(same_player(r,k,sid) for r in rows): raise Review("Ambiguous merit identity")
        if old["merits"].get(name) and not rows: raise Review("Previously saved merits missing")
        # A previously achieved recorded historical honour isn't silently removed.
        if name in ("team","personal","dim","national") and len(rows)<len(old["merits"].get(name,[])):
            raise Review("Previously saved merits reduced")
        merits[name]=stable_rows(rows)
    return {**old,"directory":directory,"history":stable_rows(history),"merits":merits,"exported_at":stamp}

def canonical(old):
    keys={r.get("canonical_team_key") for r in old["rows"]["tournaments"] if r.get("canonical_team_key")}
    if len(keys)!=1: raise Review("No unique saved canonical club identity")
    return next(iter(keys))

def fallback_key(name):
    s="".join(c for c in unicodedata.normalize("NFD",str(name).strip()) if not unicodedata.combining(c)).lower()
    return "name:"+re.sub("[^a-z0-9]+","-",s).strip("-")

def team_sql(old, canonical_override=None):
    i=old["team_id"]; key=canonical_override or canonical(old)
    if not isinstance(i,int) or i<=0: raise Review("Invalid team ID")
    return sqlobject({
        "team":sqlrows("public.v_local_team_list",TD,f"r.team_id={i} AND r.effective_country='SE'"),
        "aliases":sqlrows("public.ehockey_team_name_aliases",["alias_name","canonical_team_key"],"r.alias_name="+sqltext(old["rows"]["team"][0]["current_name"])),
        "tournaments":sqlrows("public.v_ehockey_team_tournaments_by_name_dedup",TT,"r.canonical_team_key="+sqltext(key)),
        "players":sqlrows("public.v_ehockey_team_all_time_players_chronological",TP,f"r.team_id={i} AND coalesce(r.display_gamertag,'') !~ '@'"),
        "counts":sqlrows("public.v_ehockey_team_tournament_player_counts_by_name",TC,"r.canonical_team_key="+sqltext(key)),
    })

def refresh_team(old,raw,leagues,stamp,canonical_override=None):
    if set(raw)!={"team","aliases","tournaments","players","counts"}: raise Review("Incomplete team export")
    key=canonical_override or canonical(old); i=old["team_id"]; orig=old["rows"]
    team=project(raw["team"],TD,TD)
    if len(team)!=1 or team[0]["team_id"]!=i or team[0]["effective_country"]!="SE": raise Review("Club identity changed")
    name=team[0]["current_name"]
    aliases=project(raw["aliases"],["alias_name","canonical_team_key"],["alias_name","canonical_team_key"])
    if (aliases and {r["canonical_team_key"] for r in aliases} != {key}) or (not aliases and fallback_key(name)!=key):
        raise Review("Canonical club mapping changed")
    if name!=orig["team"][0]["current_name"]: raise Review("Renamed club needs review")
    tournaments=project(raw["tournaments"],TT,("league_id","canonical_team_key","sports_gamer_team_id","games_played","goals_for","goals_against"))
    if not all(r["canonical_team_key"]==key for r in tournaments): raise Review("Wrong club history")
    coverage(orig["tournaments"],tournaments,tournament_identity)
    require_fields(orig["tournaments"],tournaments,tournament_identity,("catalog_display_name",))
    for t in tournaments: t["catalog_display_name"]=leagues.get(t["league_id"],t.get("catalog_display_name") or "")
    counts=project(raw["counts"],TC,TC)
    coverage(orig["counts"],counts,lambda r:r["league_id"])
    if len({r["league_id"] for r in counts})!=len(counts): raise Review("Duplicate league counts")
    players=project(raw["players"],TP,("team_id","player_key","career_games","total_points","display_gamertag"))
    if not all(r["team_id"]==i and KEY.fullmatch(str(r["player_key"])) for r in players): raise Review("Invalid club players")
    coverage(orig["players"],players,lambda r:r["player_key"])
    require_fields(orig["players"],players,lambda r:r["player_key"])
    # These compatibility fields are not used by the current team page; do not
    # infer their special filtering rules. Active page uses the four updated blocks.
    return {**old,"exported_at":stamp,"rows":{**orig,"team":team,"tournaments":stable_rows(tournaments),"counts":stable_rows(counts),"players":stable_rows(players)}}

def selection(root,mode,day):
    players=[];teams=[]
    for path in sorted((root/PBASE).glob("[0-9a-f][0-9a-f]/*.json")):
        doc=read(path); k=doc.get("player_key")
        if doc.get("version")!=1 or not KEY.fullmatch(str(k)) or path.stem!=k or path.parent.name!=k[:2]: raise Review("Invalid saved player file")
        active=any(r.get("league_id") in WINTER for r in doc["history"])
        if mode=="pilot" and active or mode=="rotation" and int(k[:8],16)%(4 if active else 28)==day%(4 if active else 28):
            players.append((path,doc))
    for path in sorted((root/TBASE).glob("*/*.json")):
        doc=read(path);i=doc.get("team_id")
        if doc.get("version")!=1 or not isinstance(i,int) or i<=0 or path.stem!=str(i) or path.parent.name!=str(i//32): raise Review("Invalid saved team file")
        active=any(r.get("league_id") in WINTER for r in doc["rows"]["tournaments"])
        if mode=="pilot" and active or mode=="rotation" and i%(4 if active else 28)==day%(4 if active else 28):
            teams.append((path,doc))
    return (players[:8],teams[:4]) if mode=="pilot" else (players,teams)

def batch(items,query_fn,apply_fn,leagues,stamp,kind):
    changes={}; skipped=0; checked=0
    # Eight profiles maximum per transaction; no retries on quota/timeouts.
    for offset in range(0,len(items),8):
        chunk=items[offset:offset+8]; parts={}; source={}
        for path,doc in chunk:
            identity=str(doc["player_key"] if kind=="player" else doc["team_id"])
            try: parts[identity]=query_fn(doc)
            except Review:
                skipped+=1
                continue
            source[identity]=(path,doc)
        if not parts: continue
        result=query(parts)
        if set(result)!=set(parts): raise RuntimeError("Incomplete batch response")
        for identity,(path,doc) in source.items():
            try: new=apply_fn(doc,result[identity],leagues,stamp)
            except Review:
                skipped+=1
                continue
            checked+=1
            if {k:v for k,v in new.items() if k!="exported_at"}!={k:v for k,v in doc.items() if k!="exported_at"}:
                changes[path]=json.dumps(new,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n"
    print(f"{kind}: {len(items)} selected; {checked} validated; {skipped} retained for review; {len(changes)} changed")
    if items and (not checked or skipped>math.floor(len(items)*.20)):
        raise RuntimeError("Too many unresolved profiles; publication stopped")
    return changes

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",type=Path,default=Path("."))
    parser.add_argument("--mode",choices=("pilot","rotation"),default="pilot")
    parser.add_argument("--group",choices=("players","teams","all"),default="all")
    parser.add_argument("--write",action="store_true")
    args=parser.parse_args()
    today=dt.datetime.now(dt.timezone.utc)
    if today.astimezone(ZoneInfo("Europe/Stockholm")).date()<dt.date(2026,12,28):
        raise RuntimeError("Quota restart date not reached")
    catalog=read(args.root/"data/search-v1/catalog.json")
    leagues={r["league_id"]:r["display_name"] for r in catalog["leagues"]}
    players,teams=selection(args.root,args.mode,today.date().toordinal())
    changes={}
    if args.group in ("all","players"): changes.update(batch(players,player_sql,refresh_player,leagues,today.isoformat(),"player"))
    if args.group in ("all","teams"): changes.update(batch(teams,team_sql,refresh_team,leagues,today.isoformat(),"team"))
    if args.write:
        for path,data in changes.items(): path.write_text(data,encoding="utf-8")
    print(f"Validated {len(changes)} changed profile files; {'write' if args.write else 'dry run'}")

if __name__=="__main__":
    try: main()
    except Exception as exc:
        # Never print raw rows, query strings or database credentials.
        print("Profile refresh stopped:",type(exc).__name__,file=sys.stderr)
        raise SystemExit(1) from None
