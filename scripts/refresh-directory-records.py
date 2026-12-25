#!/usr/bin/env python3
"""Weekly guarded refresh for the Swedish directory, rank and public records."""
import argparse
import datetime as dt
import json
import math
import os
from pathlib import Path
import re
import subprocess
import urllib.request
from urllib.parse import urlsplit

# Deliberately separate from the daily Winter export. Do not query account/private tables.
D = "data/player-profiles-v1"
R = "data/recordbook-v1"
KEY = re.compile(r"[a-f0-9]{64}")
EMAIL = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.I)
SIGNED = re.compile(r"/storage/v1/object/sign/|[?&](?:access_token|token|signature|x-amz-signature|x-goog-signature)=", re.I)
DIRECTORY = "player_key,display_gamertag,player_country,player_image,sports_gamer_player_url,primary_position,latest_season,latest_team,last_appearance_date,tournament_count,competitions,divisions,filter_divisions,club_names,club_count,total_skater_games,total_goals,total_assists,total_points,total_goalie_games,total_goalie_saves,total_goalie_shots_against,total_goalie_save_percentage,career_games,player_type".split(",")
RANK = "display_gamertag,overall_rank,ranking_points,player_key,primary_position,skater_rp,goalie_rp,team_merit_rp,personal_merit_rp,skater_rank,goalie_rank,eligible_games,performance_rp_per_game,average_merit_bonus,average_rating,average_rank,base_skater_rp,position_adjustment_rp,position_group,position_rank,defender_rank,forward_rank".split(",")
P = "player_key,display_gamertag,player_image,sports_gamer_player_url,primary_position".split(",")
CAREER = P + "games,skater_games,goalie_games,goals,assists,points,penalty_minutes,playoff_games,playoff_goals,playoff_assists,playoff_points,playoff_penalty_minutes,goalie_wins,goalie_saves,goalie_shots_against,goalie_shutouts,save_percentage,tournament_count,club_count,ecl_seasons,golds,silvers,bronzes,medals".split(",")
TEAM = "team_id,current_name,logo_path,logo_url,games,wins,losses,goals_for,goals_against,goal_diff,tournament_count,titles,win_percentage".split(",")
FUN = P + "games,one_club_games,one_club_name,career_span_days,career_first_date,career_last_date".split(",")
DIM = P + "games,defender_games,career_dim,dim_leader_count,best_season_dim,best_season_label,best_season_team,best_season_games,best_season_team_games,best_season_match_share,latest_season_dim,latest_season_label,latest_season_team,latest_season_games,latest_season_team_games,latest_season_match_share,latest_leader_dim,latest_leader_label,latest_leader_team".split(",")
MATCH = P + "fastest_goal_seconds,fastest_goal_date,fastest_goal_competition,hattricks,max_goals_game,detailed_matches,max_goals_match_competition,max_goals_match_season,max_goals_match_date,max_goals_match_team,max_goals_match_opponent,max_goals_match_team_score,max_goals_match_opponent_score,max_goals_match_stage,max_goals_match_count".split(",")
FAST = "fastest_goal_match_season,fastest_goal_match_team,fastest_goal_match_opponent,fastest_goal_match_team_score,fastest_goal_match_opponent_score,fastest_goal_match_stage".split(",")
COMP = ("ALL","ECL","ITHL","LGEL","SCL","SEC","SM")
def record_specs():
    specs = {}
    for c in COMP:
        specs[f"players-{c}-career"] = (f"public.seh_recordbook_players_v3(p_competition => '{c}', p_limit => 2000)", CAREER)
        specs[f"teams-{c}-career"] = (f"public.seh_recordbook_teams_v1(p_competition => '{c}', p_limit => 500)", TEAM)
    specs["players-ALL-fun"] = ("public.seh_recordbook_fun_players_v1(p_limit => 2000)", FUN)
    specs["players-ECL-dim"] = ("public.seh_recordbook_ecl_dim_players_v2(p_limit => 2000)", DIM)
    for c in ("ECL","SCL","SEC","ITHL","LGEL"):
        func = (f"public.seh_recordbook_{c.lower()}_match_players_v2(p_limit => {3000 if c=='ECL' else 2000})" if c in ("ECL","SCL") else f"public.seh_recordbook_match_players_v2(p_competition => '{c}', p_limit => 2000)")
        specs[f"players-{c}-match"] = (func, MATCH + (FAST if c in ("ECL","SCL") else []))
    return specs

def read(root,path):
    return json.loads((root/path).read_text(encoding="utf-8"))

def valid_key(k):
    return isinstance(k,str) and KEY.fullmatch(k) is not None

def plain(value):
    if isinstance(value,str):
        return "" if SIGNED.search(value) else EMAIL.sub("[utelämnat]",value)
    if value is None or isinstance(value,(bool,int,float)):
        return value
    if isinstance(value,list) and all(isinstance(v,(str,int,float,bool,type(None))) for v in value):
        return [plain(v) for v in value]
    raise ValueError("Unexpected nested value in public field")

def projection(row,fields):
    if not isinstance(row,dict) or not set(fields).issubset(row):
        raise ValueError("Public source schema changed")
    return {k:plain(row[k]) for k in fields}

def usable_name(row):
    name=row.get("display_gamertag")
    return isinstance(name,str) and bool(name.strip()) and "@" not in name

def indexed(rows, key):
    out={}
    for row in rows:
        k=row.get(key)
        if k in out or (key=="player_key" and not valid_key(k)) or (key=="team_id" and (not isinstance(k,int) or k<=0)):
            raise ValueError("Invalid or duplicate public identity")
        out[k]=row
    return out

def guard(old,new,key,minimum=.95):
    if not old or len(new)<math.ceil(len(old)*minimum) or len(set(old)&set(new))<math.ceil(len(old)*minimum):
        raise ValueError("Public dataset lost existing identities; no publication")

def query(sql):
    url=os.getenv("PGURL")
    if not url: raise RuntimeError("Missing existing database secret")
    transaction="BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL statement_timeout='150s';\nSET LOCAL lock_timeout='5s';\nSET LOCAL ROLE anon;\n"+sql+";\nCOMMIT;\n"
    try:
        proc=subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1","--dbname",url],input=transaction,text=True,capture_output=True,check=True,timeout=165,env={**os.environ,"PGCONNECT_TIMEOUT":"15"})
        return json.loads(proc.stdout)
    except (subprocess.SubprocessError,json.JSONDecodeError):
        raise RuntimeError("Read-only public query failed; previous data retained") from None

def directory_query():
    return "SELECT coalesce(json_agg(row_to_json(q)), '[]'::json) FROM (SELECT "+",".join(DIRECTORY)+" FROM public.app_player_directory_cache WHERE player_country='SE' AND coalesce(display_gamertag,'') !~ '@' ORDER BY player_key) q"

def record_query(specs):
    parts=[]
    for name,(func,fields) in specs.items():
        # Exact projection from the existing public RPC, never a raw export.
        parts.append(f"'{name}', (SELECT coalesce(json_agg(row_to_json(q)), '[]'::json) FROM (SELECT {','.join(fields)} FROM {func}) q)")
    return "SELECT json_build_object("+",".join(parts)+")"

def fetch_rank(root):
    # Reuse the site's public ranking endpoint, not any private token or new service.
    app=(root/"app.js").read_text(encoding="utf-8")
    match=re.search(r'const SEH_PLAYER_RANKING_ENDPOINT = "([^"]+)"',app)
    if not match: raise ValueError("Ranking endpoint changed")
    url=match.group(1)
    parsed=urlsplit(url)
    if parsed.scheme!="https" or parsed.netloc!="oujqnvrczdavqbqaavuh.supabase.co" or parsed.path!="/functions/v1/app-player-ranking":
        raise ValueError("Unrecognised ranking endpoint")
    try:
        with urllib.request.urlopen(url,timeout=45) as response:
            if response.geturl()!=url: raise ValueError("Unexpected ranking redirect")
            raw=response.read(12_000_001)
            if len(raw)>12_000_000: raise ValueError("Ranking response too large")
        return json.loads(raw)
    except (OSError,json.JSONDecodeError):
        raise RuntimeError("Public ranking fetch failed; previous data retained") from None

def refresh_directory(root,old,rows,stamp):
    if old.get("version")!=1 or not isinstance(rows,list): raise ValueError("Invalid directory")
    existing=indexed(old["rows"],"player_key")
    fresh=indexed([projection(r,DIRECTORY) for r in rows if usable_name(r) and r.get("player_country")=="SE"],"player_key")
    # Keep existing routing (including collisions). New identities require a complete profile and route.
    guard(existing,fresh,"player_key",1.0)
    index=read(root,f"{D}/index.json")["players"]
    updated=[]
    for k,r in existing.items():
        route=r["snapshot_route"]
        if not isinstance(route,str) or (route!=k and index.get(route)!=k) or not (root/D/k[:2]/(k+".json")).is_file():
            raise ValueError("Saved profile route does not resolve")
        # No update to aliases, approved portrait or status metadata.
        updated.append({**r,**fresh[k]})
    return {**old,"exported_at":stamp,"rows":updated}

def refresh_rank(old,rows,dirkeys,stamp):
    if old.get("version")!=1 or not isinstance(rows,list): raise ValueError("Invalid ranking")
    fresh=indexed([projection(r,RANK) for r in rows if usable_name(r) and r.get("player_key") in dirkeys],"player_key")
    existing=indexed(old["rows"],"player_key")
    guard(existing,fresh,"player_key")
    for r in fresh.values():
        if isinstance(r["overall_rank"],bool) or not isinstance(r["overall_rank"],(int,float)) or r["overall_rank"]<=0 or not math.isfinite(float(r["ranking_points"])):
            raise ValueError("Invalid ranking values")
    return {**old,"updated_at":stamp,"rows":sorted(fresh.values(),key=lambda x:(x["overall_rank"],x["player_key"]))}

def refresh_record(root,old,rows,name,fields,stamp):
    if old.get("version")!=1 or old.get("dataset")!=name or not isinstance(rows,list):
        raise ValueError("Invalid record dataset")
    key="team_id" if name.startswith("teams-") else "player_key"
    projected=[projection(r,fields) for r in rows if key=="team_id" or usable_name(r)]
    existing=indexed(old["rows"],key)
    fresh=indexed(projected,key)
    guard(existing,fresh,key)
    if key=="player_key":
        for k,r in fresh.items():
            r["snapshot_profile"]=(root/D/k[:2]/(k+".json")).is_file()
    return {**old,"exported_at":stamp,"rows":list(fresh.values())}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",type=Path,default=Path("."))
    parser.add_argument("--group",choices=["directory","career","match"],required=True)
    parser.add_argument("--write",action="store_true")
    args=parser.parse_args()
    root=args.root
    stamp=dt.datetime.now(dt.timezone.utc).isoformat()
    candidates={}
    if args.group=="directory":
        path=f"{D}/directory-se-v1.json"
        old=read(root,path)
        candidates[path]=(old,refresh_directory(root,old,query(directory_query()),stamp))
        path=f"{D}/ranking-se-v1.json"
        old=read(root,path)
        keys={r["player_key"] for r in candidates[f"{D}/directory-se-v1.json"][1]["rows"]}
        candidates[path]=(old,refresh_rank(old,fetch_rank(root),keys,stamp))
    else:
        specs={n:s for n,s in record_specs().items() if (n.endswith("-match") or n.endswith("-dim") or n.endswith("-fun"))==(args.group=="match")}
        raw=query(record_query(specs))
        if set(raw)!=set(specs): raise ValueError("Missing record dataset")
        for n,(_,fields) in specs.items():
            path=f"{R}/{n}.json"
            old=read(root,path)
            candidates[path]=(old,refresh_record(root,old,raw[n],n,fields,stamp))
    # Validate & serialize every file before changing anything. Commit only on success.
    def content(doc): return {k:v for k,v in doc.items() if k not in ("exported_at","updated_at")}
    changes={p:json.dumps(new,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n" for p,(old,new) in candidates.items() if content(old)!=content(new)}
    if args.write:
        for p,data in changes.items(): (root/p).write_text(data,encoding="utf-8")
    print(f"{args.group}: {len(candidates)} datasets validated; {len(changes)} changed; {'write' if args.write else 'dry run'}")

if __name__=="__main__":
    try: main()
    except Exception as exc:
        # Never log query data, connection URLs, or raw HTTP responses.
        print("Export stopped safely:", type(exc).__name__)
        raise SystemExit(1) from None
