#!/usr/bin/env python3
"""Public FA listings, teammate shards and mobile/desktop history summaries."""
from __future__ import annotations
import argparse, collections, datetime as dt, importlib.util, json, math, re, sys
from pathlib import Path
from zoneinfo import ZoneInfo
spec=importlib.util.spec_from_file_location("profiles",Path(__file__).with_name("refresh-profile-snapshots.py"))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
PBASE=p.PBASE
FAFILE=Path("data/free-agents-v1/public.json")
MATES=Path("data/player-teammates-v1")
DESKTOP=Path("data/laghistorik-pilot-v1.json")
MOBILE=Path("data/laghistorik-mobile-pilot-v1.json")
FA=p.fields("player_key,display_gamertag,primary_position,alternate_positions,positions_text,looking_for_levels,levels_text,fa_date,created_at,expires_at,latest_ecl_team,latest_ecl_division,player_type")
MF=p.fields("teammate_key,display_gamertag,player_image,sports_gamer_player_url,shared_games,shared_tournaments,latest_shared_team,latest_shared_season")
TF=p.fields("team_id,current_name,effective_country,sports_gamer_team_ids,historical_names,names_used_in_leagues,league_appearances,first_registered_at,last_registered_at,logo_path,logo_url,profile_url")
HF=p.fields("team_id,sports_gamer_team_id,current_name,competition_code,competition_name,season_label,season_number,season_year,season_period,start_date,end_date,sort_date,chronology_date,chronology_end_date,display_start_date,display_end_date,registered_at,league_id,external_league_id,league_name,division,division_key,division_rank,name_used_in_tournament,games_played,wins,losses,overtime_wins,overtime_losses,goals_for,goals_against,goal_diff,table_points,playoff_games,has_statistics")
PF=p.fields("team_id,player_key,display_gamertag,total_points,career_games,total_skater_games,total_goalie_games,player_type,last_appearance_date")
SF=p.fields("sports_gamer_team_id,team_name,team_logo_url,registered_at")
POSITIONS={"C","LW","RW","LD","RD","G","F","D","W","UTIL"}
LEVELS=("Elite","Pro","Lite","Core","Neo")
def read(root,path): return p.read(root/path)
def valid(k): return isinstance(k,str) and p.KEY.fullmatch(k) is not None
def pos(i): return isinstance(i,int) and not isinstance(i,bool) and i>0
def num(x):
    try:
        n=float(x or 0)
        if not math.isfinite(n): raise ValueError()
        return n
    except (ValueError,TypeError):raise p.Review("Invalid numeric public field")
def date(x):
    if not x:return None
    try:
        d=dt.datetime.fromisoformat(str(x).replace("Z","+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=ZoneInfo("Europe/Stockholm"))
    except ValueError:raise p.Review("Invalid public date")
def public_name(v):
    return isinstance(v,str) and 0<len(v.strip())<=100 and "@" not in v and not re.search(r"https?://|\b\d{7,}\b",v,re.I)

def known_players(root):
    out={}
    for path in (root/PBASE).glob("[0-9a-f][0-9a-f]/*.json"):
        doc=p.read(path);k=doc.get("player_key")
        if doc.get("version")!=1 or not valid(k) or path.stem!=k or path.parent.name!=k[:2] or k in out:
            raise p.Review("Invalid saved player")
        out[k]=doc
    if not out:raise p.Review("No saved player profiles")
    return out

def items(v): return v if isinstance(v,list) else [v] if v else []

def fa_list(raw,profiles,stamp):
    if not isinstance(raw,list):raise p.Review("Missing public FA source")
    rows=[];seen=set()
    for r in p.project(raw,FA,("player_key","display_gamertag")):
        name=r["display_gamertag"];k=r["player_key"]
        if not public_name(name):continue
        expiry=date(r.get("expires_at"))
        if expiry and expiry<=date(stamp):continue
        listing_date=r.get("fa_date") or r.get("created_at")
        fa_date=date(listing_date)
        if not fa_date:raise p.Review("Missing public listing date")
        # No unverified profile link: manual FA listings are still visible.
        key=k if valid(k) and k in profiles else None
        identity=(key or name.casefold(),str(listing_date))
        if identity in seen: raise p.Review("Duplicate public FA listing")
        seen.add(identity)
        # Reconstruct from allowed position and level tokens only. Never copy
        # availability, messages, contact fields or arbitrary text to Git.
        positions=[]
        for value in [r.get("primary_position"),*items(r.get("alternate_positions")),r.get("positions_text")]:
            for token in re.split(r"[^A-Za-z]+",str(value or "").upper()):
                if token in POSITIONS and token not in positions:positions.append(token)
        level_input=" ".join([str(r.get("levels_text") or ""),*(str(x) for x in items(r.get("looking_for_levels")))])
        levels=[v for v in LEVELS if re.search(r"\b"+v+r"\b",level_input,re.I)]
        if re.search(r"\balla\b|öppen för förslag",level_input,re.I):levels=[]
        # Only structured public data plus the approved displayed gamertag.
        rows.append({"player_key":key,"display_gamertag":name,"primary_position":positions[0] if positions else "",
                     "alternate_positions":positions[1:],"positions_text":" / ".join(positions),
                     "looking_for_levels":levels,"levels_text":" / ".join(levels),"fa_date":listing_date,
                     "expires_at":r.get("expires_at"),"latest_ecl_team":r.get("latest_ecl_team") or "",
                     "latest_ecl_division":r.get("latest_ecl_division") or "","player_type":r.get("player_type") or ""})
    return {"version":1,"dataset":"free-agents-public","exported_at":stamp,"rows":sorted(rows,key=lambda x:(x["fa_date"],x["display_gamertag"]),reverse=True)}

def fetch_fa(root,players,stamp):
    raw=p.query({"fa":p.sqlrows("public.v_ehockey_free_agents_public",FA,"coalesce(r.display_gamertag,'') !~ '@'")})
    if set(raw)!={"fa"}:raise p.Review("Missing FA source")
    doc=fa_list(raw["fa"],players,stamp)
    # A successfully empty public view is legitimate; expired ads must vanish.
    # A schema failure raises before any file is written.
    print("Public structured FA listings:",len(doc["rows"]))
    return {FAFILE:doc}

def mate_rowset(old,raw,owner,profiles):
    rows=p.project(raw,MF,MF)
    if len(rows)>5:raise p.Review("Unexpected teammate limit")
    seen=set();out=[]
    for r in rows:
        k=r["teammate_key"]
        if not valid(k) or k==owner or k in seen or not public_name(r["display_gamertag"]) or num(r["shared_games"])<=0 or num(r["shared_tournaments"])<=0:
            raise p.Review("Invalid teammate identity or count")
        seen.add(k);out.append({**r,"snapshot_profile":k in profiles})
    if len(out)<len(old):raise p.Review("Previously saved teammate coverage decreased")
    return sorted(out,key=lambda r:(-num(r["shared_games"]),-num(r["shared_tournaments"]),r["teammate_key"]))

def mate_changes(root,players,stamp,pilot):
    selected=[]
    day=date(stamp).date().toordinal()
    for k,d in sorted(players.items()):
        active=any(h.get("league_id") in p.WINTER for h in d["history"])
        if (pilot and active) or (not pilot and int(k[:8],16)%(7 if active else 28)==day%(7 if active else 28)):
            selected.append(k)
    if pilot:selected=selected[:4]
    shards={};changed=set();checked=0;skips=0
    for start in range(0,len(selected),4):
        keys=selected[start:start+4]
        queries={k:p.sqlrows("public.seh_get_player_teammates_v2(p_player_key => "+p.sqltext(k)+",p_limit => 5)",MF) for k in keys}
        raw=p.query(queries)
        if set(raw)!=set(keys):raise p.Review("Incomplete teammates batch")
        for k in keys:
            prefix=k[0];path=MATES/(prefix+".json")
            if prefix not in shards:
                shards[prefix]=read(root,path) if (root/path).exists() else {"version":1,"players":{}}
                if shards[prefix].get("version")!=1 or not isinstance(shards[prefix].get("players"),dict):raise p.Review("Invalid teammate shard")
            shard=shards[prefix];old=shard["players"].get(k,[])
            try:new=mate_rowset(old,raw[k],k,players)
            except p.Review:skips+=1;continue
            checked+=1
            if k not in shard["players"] or new!=old:
                shard["players"][k]=new;changed.add(prefix)
    if selected and (not checked or skips>math.floor(.2*len(selected))):raise p.Review("Too many unresolved teammate profiles")
    print(f"Teammates: {len(selected)} selected, {checked} validated, {skips} retained for review, {len(changed)} changed shards")
    return {MATES/(prefix+".json"):{**shards[prefix],"exported_at":stamp} for prefix in changed}

def decode_block(b,fields):
    if b["fields"]!=fields or b["count"]!=len(b["rows"]) or any(len(r)!=len(fields) for r in b["rows"]):raise p.Review("Unexpected compact block schema")
    return [dict(zip(fields,r)) for r in b["rows"]]

def encode_block(rows,fields):
    return {"fields":fields,"count":len(rows),"rows":[[r.get(f) for f in fields] for r in rows]}

def guard_by_team(old,new,identity):
    old_groups=collections.defaultdict(list);new_groups=collections.defaultdict(list)
    for r in old:old_groups[r["team_id"]].append(identity(r))
    for r in new:new_groups[r["team_id"]].append(identity(r))
    for i,rs in old_groups.items():
        a=collections.Counter(rs);b=collections.Counter(new_groups[i])
        if sum((a&b).values())<math.ceil(len(rs)*.85):raise p.Review("Historical identity coverage decreased")

def mobile_from(teams,tournaments,players,stamp):
    groups=collections.defaultdict(list);teammates=collections.defaultdict(list)
    for r in tournaments:groups[r["team_id"]].append(r)
    for r in players:teammates[r["team_id"]].append(r)
    rows=[]
    for t in teams:
        i=t["team_id"];ts=groups[i];ps=teammates[i]
        # Matches the existing mobile export's sort/date and label tie-break.
        latest=max(ts,key=lambda r:(str(r.get("sort_date") or ""),str(r.get("season_label") or "")),default={})
        best=max(ps,key=lambda r:(num(r["total_points"]),num(r["career_games"])),default={})
        rows.append({"team_id":i,"current_name":t["current_name"],"effective_country":"SE","league_appearances":t["league_appearances"],
                     "logo_path":t["logo_path"],"logo_url":t["logo_url"],"last_registered_at":t["last_registered_at"],
                     "player_count":len({r["player_key"] for r in ps}),"competitions":sorted({r["competition_code"] for r in ts if r["competition_code"]}),
                     "latest":latest.get("season_label") or "","top_player":best.get("display_gamertag"),"top_points":best.get("total_points"),"top_player_url":best.get("sports_gamer_player_url")})
    rows.sort(key=lambda r:(str(r["last_registered_at"] or ""),r["current_name"]),reverse=True)
    return {"version":1,"exported_at":stamp,"count":len(rows),"rows":rows}

def history_refresh(root,stamp):
    old=read(root,DESKTOP);mobile=read(root,MOBILE)
    if old.get("version")!=1 or mobile.get("version")!=1 or mobile.get("count")!=len(mobile["rows"]):raise p.Review("Saved history schema changed")
    views=old["views"]
    oldteams=decode_block(views["teams"],TF);oldts=decode_block(views["tournaments"],HF);oldps=decode_block(views["players"],PF)
    ids={r["team_id"] for r in oldteams if r["effective_country"]=="SE"}
    if not ids or not all(pos(i) for i in ids) or {r["team_id"] for r in mobile["rows"]}!=ids:
        raise p.Review("Mobile and desktop team identities differ")
    safe_ids="("+",".join(str(i) for i in sorted(ids))+")"
    raw=p.query({
        "teams":p.sqlrows("public.v_local_team_list",TF,f"r.team_id IN {safe_ids} AND r.effective_country='SE'"),
        "tournaments":p.sqlrows("public.v_ehockey_team_tournaments_web_v14",HF,f"r.team_id IN {safe_ids} AND r.effective_country='SE'"),
        "players":p.sqlrows("public.v_ehockey_team_all_time_players_chronological",PF+["sports_gamer_player_url"],f"r.team_id IN {safe_ids} AND coalesce(r.display_gamertag,'') !~ '@'"),
        "scl":p.sqlrows("public.sportsgamer_league_teams_current",SF,"r.sports_gamer_league_id=527 AND r.is_available=true"),
    })
    if set(raw)!={"teams","tournaments","players","scl"}:raise p.Review("Incomplete history datasets")
    teams=p.project(raw["teams"],TF,TF);ts=p.project(raw["tournaments"],HF,HF);ps=p.project(raw["players"],PF+["sports_gamer_player_url"],PF+["sports_gamer_player_url"]);scl=p.project(raw["scl"],SF,SF)
    if {r["team_id"] for r in teams}!=ids or len(teams)!=len(ids) or any(r["effective_country"]!="SE" for r in teams):raise p.Review("Historical club identities changed")
    previous={r["team_id"]:r for r in oldteams}
    if any(r["current_name"]!=previous[r["team_id"]]["current_name"] for r in teams):raise p.Review("Club name changed; canonical identity requires review")
    if any(r["team_id"] not in ids for r in ts+ps) or any(not valid(r["player_key"]) for r in ps):raise p.Review("Invalid historical row identity")
    guard_by_team([r for r in oldts if r["team_id"] in ids],ts,lambda r:(r["league_id"],r["sports_gamer_team_id"]))
    guard_by_team([r for r in oldps if r["team_id"] in ids],ps,lambda r:r["player_key"])
    if len(scl)<math.ceil(.85*len(decode_block(views["scl"],SF))):raise p.Review("SCL team coverage decreased")
    league_block=decode_block(views["leagues"],["league_id","display_name"])
    league_catalog=read(root,Path("data/search-v1/catalog.json"))["leagues"]
    leagues=p.project(league_catalog,["league_id","display_name"],["league_id","display_name"])
    if len({r["league_id"] for r in leagues})!=len(leagues) or len(leagues)<math.ceil(.95*len(league_block)):raise p.Review("League catalog incomplete")
    # Keep previously saved non-SE support/alias rows untouched.
    teams.sort(key=lambda r:r["team_id"])
    ts.sort(key=lambda r:(r["team_id"],str(r["sort_date"] or ""),str(r["league_id"])),reverse=True)
    ps.sort(key=lambda r:(r["team_id"],-num(r["total_points"]),-num(r["career_games"]),str(r["display_gamertag"]).casefold(),r["player_key"]))
    combined={**views,
        "teams":encode_block(teams+[r for r in oldteams if r["team_id"] not in ids],TF),
        "tournaments":encode_block(ts+[r for r in oldts if r["team_id"] not in ids],HF),
        "players":encode_block(ps+[r for r in oldps if r["team_id"] not in ids],PF),
        "leagues":encode_block(leagues,["league_id","display_name"]),
        "scl":encode_block(scl,SF)}
    mob=mobile_from(teams,ts,ps,stamp)
    print(f"History: {len(teams)} Swedish clubs, {len(ts)} tournament rows, {len(ps)} player rows")
    return {DESKTOP:{**old,"exported_at":stamp,"views":combined},MOBILE:mob}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",type=Path,default=Path("."))
    parser.add_argument("--group",choices=("fa","teammates","history","all"),default="all")
    parser.add_argument("--pilot",action="store_true")
    parser.add_argument("--write",action="store_true")
    args=parser.parse_args();now=dt.datetime.now(dt.timezone.utc)
    if now.astimezone(ZoneInfo("Europe/Stockholm")).date()<dt.date(2026,12,28):raise RuntimeError("Quota restart not reached")
    stamp=now.isoformat();changes={}
    if args.group in ("fa","teammates","all"):players=known_players(args.root)
    if args.group in ("fa","all"):changes.update(fetch_fa(args.root,players,stamp))
    if args.group in ("teammates","all"):changes.update(mate_changes(args.root,players,stamp,args.pilot))
    if args.group in ("history","all"):changes.update(history_refresh(args.root,stamp))
    payload={path:json.dumps(doc,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n" for path,doc in changes.items()}
    if args.write:
        for path,data in payload.items():
            dest=args.root/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_text(data,encoding="utf-8")
    print(f"Validated {len(payload)} public files; {'write' if args.write else 'dry run'}")
if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("Public extras refresh stopped:",type(exc).__name__,file=sys.stderr)
        raise SystemExit(1) from None
