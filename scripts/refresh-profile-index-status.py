#!/usr/bin/env python3
"""Guarded new identities plus public current status/leadership refresh."""
from __future__ import annotations
import argparse, collections, datetime as dt, importlib.util, json, math, re, sys, unicodedata
from pathlib import Path
from zoneinfo import ZoneInfo
spec=importlib.util.spec_from_file_location("profiles",Path(__file__).with_name("refresh-profile-snapshots.py"))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
PBASE=p.PBASE;TBASE=p.TBASE
DIRECTORY=PBASE/"directory-se-v1.json";INDEX=PBASE/"index.json";TINDEX=PBASE/"team-index.json";STATUS=PBASE/"current-status-v1.json"
EXTRAS=Path("data/team-extras-v1")
CLUBS=Path("data/winter-builds-v1/clubs.json")
ROSTERS=Path("data/winter-builds-v1/official-rosters.json")
DESKTOP=Path("data/laghistorik-pilot-v1.json")
MOBILE=Path("data/laghistorik-mobile-pilot-v1.json")
DIV={540:"Elite",541:"Pro",542:"Lite",543:"Core",544:"Neo"}
ALLOWED=set(range(536,545))
RF=p.fields("sports_gamer_league_id,official_league_name,sports_gamer_team_id,team_name_in_league,sports_gamer_player_id,display_gamertag,listed_in_roster,game_mode_id")
LF=p.fields("team_id,player_key,display_gamertag,player_country,player_image,sports_gamer_player_url,captain_role,league_id,competition_code,competition_name,season_label,league_name,division,team_name_in_tournament,leadership_date")
LOGO=p.fields("sports_gamer_league_id,sports_gamer_team_id,team_logo_in_league")
FA=p.fields("player_key,display_gamertag,fa_date,expires_at")
TI=p.fields("team_id,current_name,historical_names,names_used_in_leagues,logo_path,logo_url,profile_url")

def read(root,path): return p.read(root/path)
def valid(k): return isinstance(k,str) and p.KEY.fullmatch(k) is not None
def tag(s): return " ".join(str(s or "").strip().casefold().split())
def slug(s):
    v="".join(c for c in unicodedata.normalize("NFD",str(s).strip()) if not unicodedata.combining(c)).lower()
    return re.sub("[^a-z0-9]+","-",v).strip("-")
def positive(i): return isinstance(i,int) and not isinstance(i,bool) and i>0

def load_all(root):
    players={};teams={}
    for f in (root/PBASE).glob("[0-9a-f][0-9a-f]/*.json"):
        doc=p.read(f);k=doc.get("player_key")
        if doc.get("version")!=1 or not valid(k) or f.stem!=k or f.parent.name!=k[:2] or k in players:
            raise p.Review("Unexpected player file identity")
        players[k]=doc
    for f in (root/TBASE).glob("*/*.json"):
        doc=p.read(f);i=doc.get("team_id")
        if doc.get("version")!=1 or not positive(i) or f.stem!=str(i) or f.parent.name!=str(i//32) or i in teams:
            raise p.Review("Unexpected team file identity")
        teams[i]=doc
    if not players or not teams: raise p.Review("Missing existing profile archive")
    return players,teams

def unique_sg(players):
    ids=collections.defaultdict(set)
    for k,doc in players.items():
        if not doc["directory"]: continue
        i=p.sgid(doc["directory"][0])
        if i: ids[i].add(k)
    return {i:next(iter(keys)) for i,keys in ids.items() if len(keys)==1}

def catalog(root):
    return {r["league_id"]:r["display_name"] for r in read(root,Path("data/search-v1/catalog.json"))["leagues"]}

def add_player_routes(index,players,new):
    aliases=index["players"]
    k=new["player_key"]; name=new["directory"][0]["display_gamertag"]
    if k in aliases and aliases[k]!=k: raise p.Review("New direct route collides")
    aliases[k]=k
    # New name aliases require a complete collision review across the catalog.
    # Directory, search, and team links already support the full key/PK hint.

def player_seed(row,stamp):
    return {"version":1,"exported_at":stamp,"player_key":row["player_key"],"directory":[{k:row[k] for k in p.PD}],"history":[],"approved_image_url":"","merits":{k:[] for k in p.MERITS}}

def team_seed(row,stamp):
    return {"version":1,"team_id":row["team_id"],"exported_at":stamp,"rows":{"team":[row],"counts":[],"players":[],"statRows":[],"podiumRows":[],"historyRows":[],"tournaments":[]}}

def choose_canonical(row,aliases):
    name=row["current_name"]
    matches={a.get("canonical_team_key") for a in aliases if a.get("alias_name")==name and a.get("canonical_team_key")}
    if len(matches)>1: raise p.Review("Ambiguous club name")
    return next(iter(matches)) if matches else p.fallback_key(name)

def add_listings(desktop,mobile,doc):
    i=doc["team_id"]; team=doc["rows"]["team"][0]
    if desktop.get("version")!=1 or mobile.get("version")!=1 or mobile.get("count")!=len(mobile["rows"]):
        raise p.Review("Invalid saved history listing")
    views=desktop["views"]
    for name in ("teams","tournaments","players"):
        b=views[name]
        if b["count"]!=len(b["rows"]) or any(len(r)!=len(b["fields"]) for r in b["rows"]):
            raise p.Review("Invalid compact history listing")
    def append(block,rows):
        # Only add a new local identity; never duplicate or reassign an old team.
        offset=block["fields"].index("team_id")
        if any(r[offset]==i for r in block["rows"]):return
        for row in rows:
            if row.get("team_id")!=i:raise p.Review("Unsafe list identity")
            block["rows"].append([row.get(k) for k in block["fields"]])
        block["count"]=len(block["rows"])
    # The canonical profile may contain old technical IDs. Never inject those
    # historical rows under another existing local club in the compact listing.
    tournaments=[r for r in doc["rows"]["tournaments"] if r.get("team_id")==i]
    if not tournaments:raise p.Review("No matching technical team for history list")
    tf=views["teams"]["fields"];ti=tf.index("team_id");tn=tf.index("current_name")
    if any(r[ti]==i and tag(r[tn])!=tag(team["current_name"]) for r in views["teams"]["rows"]):
        raise p.Review("Existing desktop listing refers to another name")
    if any(r["team_id"]==i and tag(r["current_name"])!=tag(team["current_name"]) for r in mobile["rows"]):
        raise p.Review("Existing mobile listing refers to another name")
    append(views["teams"],[team])
    append(views["tournaments"],tournaments)
    append(views["players"],doc["rows"]["players"])
    if not any(r["team_id"]==i for r in mobile["rows"]):
        latest=max(tournaments,key=lambda r:str(r.get("chronology_date") or r.get("sort_date") or ""))
        top=max(doc["rows"]["players"],key=lambda r:float(r.get("total_points") or 0),default={})
        mobile["rows"].append({"team_id":i,"current_name":team["current_name"],"effective_country":"SE","league_appearances":team.get("league_appearances"),"logo_path":team.get("logo_path"),"logo_url":team.get("logo_url"),"last_registered_at":team.get("last_registered_at"),"player_count":len(doc["rows"]["players"]),"competitions":sorted({r["competition_code"] for r in tournaments if r.get("competition_code")}),"latest":latest.get("catalog_display_name") or latest.get("season_label"),"top_player":top.get("display_gamertag"),"top_points":top.get("total_points"),"top_player_url":top.get("sports_gamer_player_url")})
        mobile["count"]=len(mobile["rows"])


def new_profiles(root,players,teams,stamp,limit):
    # All embedded keys/IDs come from validated local filenames, not user input.
    player_ids=",".join("'"+k+"'" for k in sorted(players))
    team_ids=",".join(str(i) for i in sorted(teams))
    # A bounded candidate list guards against unexpectedly large imports.
    candidates=p.query({
        "players":p.sqlrows("(SELECT "+",".join(p.PD)+" FROM public.app_account_player_directory_cache WHERE player_country IN ('SE','NO','DK') AND coalesce(display_gamertag,'') !~ '@' AND player_key NOT IN ("+player_ids+") ORDER BY player_key LIMIT 60)",p.PD),
        "teams":p.sqlrows("(SELECT "+",".join(p.TD)+" FROM public.v_local_team_list WHERE effective_country='SE' AND team_id NOT IN ("+team_ids+") ORDER BY team_id LIMIT 30)",p.TD),
    })
    if set(candidates)!={"players","teams"}: raise p.Review("Incomplete discovery")
    rows=p.project(candidates["players"],p.PD,p.PD)
    clubrows=p.project(candidates["teams"],p.TD,p.TD)
    if len({r["player_key"] for r in rows})!=len(rows) or len({r["team_id"] for r in clubrows})!=len(clubrows):
        raise p.Review("Duplicate new candidate identities")
    previous_sg={p.sgid(d["directory"][0]) for d in players.values() if d["directory"]}
    new_sg=collections.Counter(p.sgid(r) for r in rows if p.sgid(r))
    index=read(root,INDEX);directory=read(root,DIRECTORY);teamindex=read(root,TINDEX);clubs=read(root,CLUBS)
    desktop=read(root,DESKTOP);mobile=read(root,MOBILE)
    if index.get("version")!=1 or directory.get("version")!=1 or clubs.get("version")!=1 or not isinstance(teamindex,list):
        raise p.Review("Invalid saved indexes")
    existing_dir={r["player_key"] for r in directory["rows"]}; existing_ti={r["team_id"]:r for r in teamindex}; existing_clubs={r["team_id"]:r for r in clubs["rows"]}
    changes={};new_players=0;new_teams=0;skips=0
    lg=catalog(root)
    eligible=[]
    for row in rows:
        k=row["player_key"];sid=p.sgid(row)
        if not valid(k) or k in players or row["player_country"] not in ("SE","NO","DK") or not row["display_gamertag"] or (sid and (sid in previous_sg or new_sg[sid]>1)):
            skips+=1;continue
        eligible.append(row)
    chosen=eligible[:limit]
    swedish=[r["player_key"] for r in chosen if r["player_country"]=="SE"]
    verified_se={}
    if swedish:
        result=p.query({"swedish":p.sqlrows("public.app_player_directory_cache",p.PD+["filter_divisions"],"r.player_country='SE' AND r.player_key IN ("+",".join("'"+k+"'" for k in swedish)+")")})
        checked=p.project(result["swedish"],p.PD+["filter_divisions"],p.PD+["filter_divisions"])
        verified_se={r["player_key"]:r for r in checked}
        if len(verified_se)!=len(checked):raise p.Review("Duplicate Swedish directory identity")
    for row in chosen:
        k=row["player_key"]
        if row["player_country"]=="SE" and (k not in verified_se or p.sgid(verified_se[k])!=p.sgid(row)):
            skips+=1;continue
        seed=player_seed(row,stamp)
        full=p.query({k:p.player_sql(seed)})
        try:
            if set(full)!={k}: raise p.Review("Missing profile")
            doc=p.refresh_player(seed,full[k],lg,stamp)
            if not doc["history"] and float(doc["directory"][0].get("career_games") or 0)>0:
                raise p.Review("New player's history is unavailable")
            if k in existing_dir: raise p.Review("Existing directory key has a missing profile")
            if p.sgid(doc["directory"][0])!=p.sgid(row) or doc["directory"][0].get("player_country")!=row["player_country"]: raise p.Review("New player source identity changed")
            add_player_routes(index,players,doc)
        except p.Review:
            skips+=1;continue
        if row["player_country"]=="SE":
            d=verified_se[k].copy()
            d.update(snapshot_route=k,current_status="unknown",approved_image_url="")
            directory["rows"].append(d);existing_dir.add(k)
        players[k]=doc;new_players+=1
        changes[PBASE/k[:2]/(k+".json")]=doc
    used_keys={}
    for i,d in teams.items():
        try: used_keys.setdefault(p.canonical(d),set()).add(i)
        except p.Review: pass
    for row in clubrows[:max(1,limit//2)]:
        i=row["team_id"]
        if not positive(i) or i in teams or row["effective_country"]!="SE" or not row["current_name"]:
            skips+=1;continue
        alias=p.query({"aliases":p.sqlrows("public.ehockey_team_name_aliases",["alias_name","canonical_team_key"],"r.alias_name="+p.sqltext(row["current_name"]))})
        try:
            ck=choose_canonical(row,alias["aliases"])
            if not ck or ck=="name:" or ck in used_keys:
                raise p.Review("New team collides with existing canonical club")
            seed=team_seed(row,stamp)
            full=p.query({str(i):p.team_sql(seed,ck)})
            doc=p.refresh_team(seed,full[str(i)],lg,stamp,ck)
            if not doc["rows"]["tournaments"]: raise p.Review("New club has no canonical tournament evidence")
            if i in existing_ti and tag(existing_ti[i]["current_name"])!=tag(row["current_name"]):
                raise p.Review("Team index already refers to another name")
            # Validate changes on separate copies, then stage them together.
            import copy
            next_desktop=copy.deepcopy(desktop);next_mobile=copy.deepcopy(mobile)
            add_listings(next_desktop,next_mobile,doc)
        except p.Review:
            skips+=1;continue
        desktop=next_desktop;mobile=next_mobile
        teams[i]=doc;used_keys.setdefault(ck,set()).add(i);new_teams+=1
        changes[TBASE/str(i//32)/(str(i)+".json")]=doc
        # The existing team index may already know a club without its profile.
        if i not in existing_ti:
            t=doc["rows"]["team"][0];teamindex.append({f:t.get(f) for f in TI})
        t=doc["rows"]["team"][0]
        if i not in existing_clubs: clubs["rows"].append({k:t.get(k) for k in ("team_id","effective_country","sports_gamer_team_ids","logo_url")})
    if new_players:
        directory["exported_at"]=stamp
        changes[DIRECTORY]=directory;changes[INDEX]=index
    if new_teams:
        clubs["exported_at"]=stamp
        desktop["exported_at"]=stamp;mobile["exported_at"]=stamp
        changes[TINDEX]=teamindex;changes[CLUBS]=clubs;changes[DESKTOP]=desktop;changes[MOBILE]=mobile
    print(f"Discovery: {len(rows)} player candidates, {len(clubrows)} club candidates; {new_players} player profiles and {new_teams} club profiles validated; {skips} need review")
    return changes

def priority(league): return 4 if league in DIV else 3 if league==539 else 2 if league==538 else 1

def official_groups(rows,logos):
    teams={};logo_map={}
    for r in p.project(logos,LOGO,LOGO):
        if r["sports_gamer_league_id"] in ALLOWED and positive(r["sports_gamer_team_id"]):
            key=(r["sports_gamer_league_id"],r["sports_gamer_team_id"])
            if key in logo_map and logo_map[key]!=r["team_logo_in_league"]:
                logo_map[key]=""
            else: logo_map[key]=r["team_logo_in_league"] or ""
    for r in p.project(rows,RF,RF):
        league=r["sports_gamer_league_id"];i=r["sports_gamer_team_id"];player=r["sports_gamer_player_id"]
        if league not in ALLOWED or not positive(i) or not positive(player) or r["listed_in_roster"]!=1 or r["game_mode_id"]!=3 or not r["team_name_in_league"]:
            raise p.Review("Unexpected official roster row")
        key=(league,i)
        t=teams.setdefault(key,{"id":i,"leagueId":league,"name":r["team_name_in_league"],"leagueName":r["official_league_name"],"requestedDivision":league if league in DIV else None,"partial":True,"logoUrl":logo_map.get(key,""),"players":[]})
        if t["name"]!=r["team_name_in_league"]: raise p.Review("Conflicting official team names")
        current=next((x for x in t["players"] if x["id"]==player),None)
        if current and tag(current["name"])!=tag(r["display_gamertag"]): raise p.Review("Conflicting roster player names")
        if not current:t["players"].append({"id":player,"name":r["display_gamertag"]})
    for t in teams.values():t["players"].sort(key=lambda r:r["id"])
    return sorted(teams.values(),key=lambda t:(t["leagueId"],t["id"]))

def local_club(t,teams):
    candidates=[]
    for i,doc in teams.items():
        row=doc["rows"]["team"][0]
        if row.get("effective_country")!="SE":continue
        # The exact competition + canonical tournament beats a reused technical team ID.
        exact=any(r.get("league_id")==t["leagueId"] and str(r.get("sports_gamer_team_id"))==str(t["id"]) and tag(r.get("tournament_team_name") or r.get("name_used_in_tournament"))==tag(t["name"]) for r in doc["rows"]["tournaments"])
        name_and_id=tag(row.get("current_name"))==tag(t["name"]) and str(t["id"]) in {str(x) for x in row.get("sports_gamer_team_ids") or []}
        if exact or name_and_id:candidates.append((2 if exact else 1,i))
    if not candidates:return None
    best=max(x[0] for x in candidates);ids={i for rank,i in candidates if rank==best}
    return next(iter(ids)) if len(ids)==1 else None

def current_status(old,official,fa,players,teams,stamp):
    if old.get("version")!=1 or not old.get("partial"): raise p.Review("Unexpected previous status schema")
    previous=old.get("officialTeams",[])
    if not official or len(official)<math.ceil(.85*len(previous)) or sum(len(t["players"]) for t in official)<math.ceil(.85*sum(len(t["players"]) for t in previous)):
        raise p.Review("Official roster data unexpectedly incomplete")
    byid=unique_sg(players);members=collections.defaultdict(list);local=collections.defaultdict(list)
    for t in official:
        club=local_club(t,teams)
        if club: local[club].append(t)
        for r in t["players"]:members[r["id"]].append((t,club))
    statuses={};rosters={};blocked=set()
    for key,doc in players.items():
        if doc["directory"]:
            sid=p.sgid(doc["directory"][0])
            if sid in members and sid not in byid:blocked.add(key)
    for pid,entries in members.items():
        k=byid.get(pid)
        if not k: continue
        high=max(priority(t["leagueId"]) for t,_ in entries)
        best=[(t,i) for t,i in entries if priority(t["leagueId"])==high]
        if len(best)!=1:blocked.add(k);continue
        t,i=best[0];league=t["leagueId"]
        row=teams[i]["rows"]["team"][0] if i else {}
        statuses[k]={"kind":"team","playerKey":k,"teamName":t["name"],"teamId":i,"logoName":row.get("logo_path") or row.get("logo_url") or "","division":DIV.get(league,""),"competitionKey":"ecl27winter","competitionName":t["leagueName"],"phase":"playing" if league in DIV else "qualifying","source":"winter-tournament","href":f"#/lag/{i}" if i else f"https://sportsgamer.gg/leagues/{league}/teams/{t['id']}","label":t["leagueName"],"checkedAt":stamp}
    for i,entries in local.items():
        high=max(priority(t["leagueId"]) for t in entries)
        best=[t for t in entries if priority(t["leagueId"])==high]
        if len(best)!=1:continue
        t=best[0];league=t["leagueId"]
        rosters[str(i)]={"edition":"ECL ’27: Winter","source":"SportsGamer · registrerade spelare","partial":True,"players":[{"display_gamertag":r["name"],"sports_gamer_player_id":r["id"],"player_key":byid.get(r["id"]),"league_id":league,"division":DIV.get(league,"")} for r in t["players"] if byid.get(r["id"]) not in blocked]}
    active=dt.datetime.fromisoformat(stamp)
    for r in p.project(fa,FA,("player_key","display_gamertag")):
        k=r["player_key"]
        if not valid(k) or k not in players or k in statuses or k in blocked:continue
        expiry=r.get("expires_at")
        if expiry:
            try: end=dt.datetime.fromisoformat(expiry.replace("Z","+00:00"))
            except ValueError:continue
            if end.tzinfo is None or end<=active:continue
        statuses[k]={"kind":"free_agent","playerKey":k,"teamName":"","teamId":None,"logoName":"","division":"","source":"free_agent_list","href":"","checkedAt":stamp,"expiresAt":expiry}
    old_team_count=sum(x.get("kind")=="team" for x in old.get("statuses",{}).values())
    new_team_count=sum(x.get("kind")=="team" for x in statuses.values())
    if new_team_count<math.ceil(.85*old_team_count) or len(rosters)<math.ceil(.85*len(old.get("rosters",{}))):
        raise p.Review("Resolved team status coverage unexpectedly low")
    # A successful partial snapshot never implies an absent person has no team.
    return {**old,"exported_at":stamp,"partial":True,"statuses":statuses,"rosters":rosters,"officialTeams":official}

def valid_leadership(row,doc):
    if row["captain_role"] not in ("C","A") or not valid(row["player_key"]):return False
    return any(t.get("league_id")==row["league_id"] and tag(t.get("tournament_team_name") or t.get("name_used_in_tournament"))==tag(row["team_name_in_tournament"]) for t in doc["rows"]["tournaments"])

def status_refresh(root,players,teams,stamp,desktop_override=None):
    ids=",".join(str(i) for i in sorted(teams))
    sources=p.query({
        "rosters":p.sqlrows("public.sportsgamer_team_player_stats",RF,"r.sports_gamer_league_id BETWEEN 536 AND 544 AND r.listed_in_roster=1 AND r.game_mode_id=3 AND coalesce(r.display_gamertag,'') !~ '@'"),
        "logos":p.sqlrows("public.sportsgamer_team_tournament_stats",LOGO,"r.sports_gamer_league_id BETWEEN 536 AND 544"),
        "fa":p.sqlrows("public.v_ehockey_free_agents_public",FA,"coalesce(r.display_gamertag,'') !~ '@'"),
        "leadership":p.sqlrows("public.app_team_latest_leadership_cache",LF,f"r.team_id IN ({ids}) AND coalesce(r.display_gamertag,'') !~ '@'"),
    })
    if set(sources)!={"rosters","logos","fa","leadership"}: raise p.Review("Incomplete current status sources")
    official=official_groups(sources["rosters"],sources["logos"])
    previous=read(root,STATUS);status=current_status(previous,official,sources["fa"],players,teams,stamp)
    oldroster=read(root,ROSTERS)
    if oldroster.get("version")!=1 or len(sources["rosters"])<math.ceil(.85*len(oldroster["players"])) or len(sources["logos"])<math.ceil(.85*len(oldroster["logos"])):
        raise p.Review("Official roster row coverage shrank")
    # Keep both consumers of the official roster on the same validated snapshot.
    cleanroster=p.project(sources["rosters"],RF,RF);cleanlogos=p.project(sources["logos"],LOGO,LOGO)
    changes={STATUS:status,ROSTERS:{**oldroster,"exported_at":stamp,"partial":True,"players":cleanroster,"logos":cleanlogos}}
    desktop=desktop_override if desktop_override is not None else read(root,DESKTOP)
    if desktop.get("version")!=1: raise p.Review("Invalid saved history listing")
    changed=False
    for name,rows in (("winterplayers",cleanroster),("winterteams",cleanlogos)):
        block=desktop["views"][name]
        if block["count"]!=len(block["rows"]) or not all(len(r)==len(block["fields"]) for r in block["rows"]):
            raise p.Review("Invalid compact Winter listing")
        data=[[r.get(k) for k in block["fields"]] for r in rows]
        ordered=lambda items: sorted(items,key=lambda r:json.dumps(r,ensure_ascii=False))
        if ordered(data)!=ordered(block["rows"]):
            block["rows"]=ordered(data);block["count"]=len(data);changed=True
    if changed:
        desktop["winter_exported_at"]=stamp;changes[DESKTOP]=desktop
    leaders=collections.defaultdict(list);unresolved=0
    for r in p.project(sources["leadership"],LF,LF):
        i=r["team_id"]
        if i not in teams: raise p.Review("Unexpected leadership club")
        if valid_leadership(r,teams[i]):leaders[i].append(r)
        else:unresolved+=1
    old_covered=0;new_covered=0
    for bucket in sorted({i//32 for i in teams}):
        path=EXTRAS/(str(bucket)+".json")
        old=read(root,path) if (root/path).exists() else {"version":1,"teams":{}}
        if old.get("version")!=1: raise p.Review("Invalid team extras")
        for i in sorted(x for x in teams if x//32==bucket):
            oldteam=old["teams"].get(str(i),{"leadership":[],"images":{},"roster":None})
            prev=oldteam.get("leadership",[])
            if prev:old_covered+=1
            new=leaders.get(i,[])
            if prev and new:new_covered+=1
            if new and (not prev or max(str(r.get("leadership_date") or "") for r in new)>=max(str(r.get("leadership_date") or "") for r in prev)):
                by={(r["player_key"],r["captain_role"]):r for r in new}
                leadership=sorted(by.values(),key=lambda r:(r["captain_role"]!="C",tag(r["display_gamertag"])))[:10]
            else:leadership=prev
            old["teams"][str(i)]={**oldteam,"leadership":leadership,"roster":status["rosters"].get(str(i))}
        old["exported_at"]=stamp;changes[path]=old
    if old_covered and new_covered<math.ceil(.85*old_covered):
        raise p.Review("Leadership coverage unexpectedly low")
    print(f"Status: {len(status['statuses'])} known player statuses, {len(status['rosters'])} local rosters, {len(leaders)} clubs with verified leadership; {unresolved} leadership rows need review")
    return changes

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",type=Path,default=Path("."))
    parser.add_argument("--group",choices=("new","status","all"),default="all")
    parser.add_argument("--pilot",action="store_true",help="Limit new identities to 2 players and 1 club")
    parser.add_argument("--write",action="store_true")
    args=parser.parse_args()
    now=dt.datetime.now(dt.timezone.utc)
    if now.astimezone(ZoneInfo("Europe/Stockholm")).date()<dt.date(2026,12,28):
        raise RuntimeError("Quota restart date not reached")
    stamp=now.isoformat()
    players,teams=load_all(args.root)
    all_changes={}
    if args.group in ("new","all"):all_changes.update(new_profiles(args.root,players,teams,stamp,2 if args.pilot else 8))
    if args.group in ("status","all"):all_changes.update(status_refresh(args.root,players,teams,stamp,all_changes.get(DESKTOP)))
    # Validate serialization for every affected file before writing anything.
    payload={path:json.dumps(doc,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n" for path,doc in all_changes.items()}
    if args.write:
        for path,data in payload.items():
            dest=args.root/path;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_text(data,encoding="utf-8")
    print(f"Validated {len(payload)} files; {'write' if args.write else 'dry run'}")

if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("Index/status export stopped:",type(exc).__name__,file=sys.stderr)
        raise SystemExit(1) from None
