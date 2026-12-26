#!/usr/bin/env python3
"""Read only public Swedish Winter skater position aggregates from SportsGamer.
Never writes to SportsGamer or accesses Supabase. Only publish rows matching the
saved tournament totals, so a newer source cannot be mixed into an older snapshot.
"""
import json
import os
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEASON = "ecl27winter"
SNAPSHOT = ROOT / "data/seasons-v1" / (SEASON + ".json")
OUTPUT = ROOT / "data/seasons-v1" / (SEASON + "-positions.json")
FIELDS = ("gp", "goals", "assists", "points", "penalties")
SOURCE_FIELDS = ("gamesPlayed", "goals", "assists", "points", "penaltyMinutes")
SNAP_FIELDS = ("skater_games", "goals", "assists", "points", "penalty_minutes")

def norm(value):
    return str(value or "").strip().casefold()

def n(value):
    return int(value or 0)

def key(row):
    return (row["player_key"], n(row["league_id"]), norm(row["team"]), row["stage"])

def basis(row, stage):
    return {f:n(row.get(stage+"_"+column)) for f,column in zip(FIELDS,SNAP_FIELDS)}

def valid(b, d):
    return (all(isinstance(d.get(f),int) and 0 <= d[f] <= b[f] for f in FIELDS)
            and d["points"] == d["goals"] + d["assists"])

def aggregates(snapshot, source, previous):
    teams = defaultdict(set)
    for row in snapshot["winterOfficialRows"]:
        for name in (row.get("team_name_in_league"), row.get("current_global_team_name")):
            if norm(name):
                teams[(n(row["sports_gamer_league_id"]),norm(name))].add(n(row["sports_gamer_team_id"]))
    grouped = defaultdict(list)
    for row in source:
        stage = "regular" if norm(row["gameType"])=="regular" else "playoff"
        grouped[(n(row["leagueID"]),n(row["teamID"]),n(row["playerID"]),stage)].append(row)
    old = {key(row):row for row in previous.get("rows",[])}
    output = []
    expected = 0
    fresh = 0
    for player in snapshot["players"]:
        player_id = re.search(r"/players/(\d+)(?:[/?#]|$)", str(player.get("sports_gamer_player_url") or ""))
        if not player_id:
            continue
        league = n(player["league_id"])
        team = player["team_name_in_tournament"]
        club_ids = teams[(league,norm(team))]
        for stage in ("regular","playoff"):
            total = basis(player,stage)
            if total["gp"] <= 0:
                continue
            expected += 1
            base = {"player_key":player["player_key"],"league_id":league,"team":team,"stage":stage,"basis":total}
            entry = None
            if len(club_ids)==1:
                rows = grouped.get((league,next(iter(club_ids)),int(player_id[1]),stage),[])
                def summarize(rows):
                    return {k:sum(n(row.get(col)) for row in rows) for k,col in zip(FIELDS,SOURCE_FIELDS)}
                if rows and summarize(rows)==total and all(n(row["positionID"]) in (1,2,3,4,5) for row in rows if n(row["gamesPlayed"])>0):
                    defense = summarize([row for row in rows if n(row["positionID"]) in (4,5)])
                    if valid(total,defense):
                        entry = {**base,"defense":defense,"source":"sportsgamer-position-aggregates"}
                        fresh += 1
            if entry is None:
                saved = old.get(key(base))
                if saved and saved.get("basis")==total and valid(total,saved.get("defense",{})):
                    entry = saved
            if entry is not None:
                output.append(entry)
    if len({key(row) for row in output})!=len(output):
        raise RuntimeError("Duplicate position records")
    if expected and fresh==0:
        raise RuntimeError("No matching source statistics; existing dataset preserved")
    print(f"Position aggregates: {fresh}/{expected} newly verified, {len(output)}/{expected} usable")
    return {"version":1,"season_id":SEASON,"rows":sorted(output,key=key)}

def main():
    import pymysql
    snapshot=json.loads(SNAPSHOT.read_text())
    previous=json.loads(OUTPUT.read_text()) if OUTPUT.exists() else {}
    ids=sorted({int(m[1]) for row in snapshot["players"] if (m:=re.search(r"/players/(\d+)",str(row.get("sports_gamer_player_url") or "")))})
    leagues=sorted(set(map(int,snapshot["league_ids"])))
    if not ids or not leagues:
        raise RuntimeError("No scoped public player ids or leagues")
    if leagues!=[540,541,542,543,544]:
        raise RuntimeError("Unexpected Winter source league IDs")
    via_ssh=bool(os.environ.get("SSH_HOST"))
    connection=pymysql.connect(host="127.0.0.1" if via_ssh else os.environ["DB_HOST"],
        port=int(os.environ.get("SSH_LOCAL_DB_PORT") or "3307") if via_ssh else int(os.environ.get("DB_PORT") or "3306"),
        user=os.environ["DB_USER"],password=os.environ["DB_PASSWORD"],database=os.environ["DB_NAME"],
        charset="utf8mb4",cursorclass=pymysql.cursors.DictCursor,connect_timeout=20,read_timeout=90,
        autocommit=True,init_command="SET SESSION TRANSACTION READ ONLY")
    try:
        with connection.cursor() as cur:
            cur.execute("select leagueID,teamID,playerID,gameType,positionID,gamesPlayed,goals,assists,points,penaltyMinutes from nhlgamer_playerStats where leagueID in ("+",".join(["%s"]*len(leagues))+") and playerID in ("+",".join(["%s"]*len(ids))+")",tuple(leagues+ids))
            rows=cur.fetchall()
    finally:
        connection.close()
    result=aggregates(snapshot,rows,previous)
    OUTPUT.write_text(json.dumps(result,ensure_ascii=False,separators=(",",":"))+"\n")

if __name__=="__main__":
    main()
