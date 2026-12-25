#!/usr/bin/env python3
"""Read only public website fields, validate complete candidates, then stage snapshots.
No database mutations, no raw database records in logs, no credential in output.
"""
from __future__ import annotations
import argparse
import collections
import datetime as dt
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

WINTER = (540, 541, 542, 543, 544)
WINT = ",".join(map(str, WINTER))
SEASON = "ecl27winter"
PATHS = {
    "season": "data/seasons-v1/ecl27winter.json",
    "transfers": "data/winter-builds-v1/transfers.json",
    "rosters": "data/winter-builds-v1/official-rosters.json",
    "catalog": "data/search-v1/catalog.json",
    "news": "data/search-v1/news-public.json",
}
# These are the fields already used by the public website. Never SELECT * from a source.
TEAM = "team_id,league_id,current_name,name_used_in_tournament,effective_country,division,division_rank,group_name,table_position,regular_season_seed,qualified_for_playoffs,final_placement,games_played,wins,losses,overtime_wins,overtime_losses,table_points,goals_for,goals_against,goal_diff,playoff_games,playoff_wins,playoff_losses,playoff_overtime_wins,playoff_overtime_losses,playoff_goals_for,playoff_goals_against,playoff_round_code,playoff_round,playoff_status_code,playoff_status,playoff_series_played,playoff_series_won,playoff_series_lost,final_team_game_wins,final_opponent_game_wins,has_playoff_result,source_url,sports_gamer_tournament_url,chronology_end_date,end_date,regular_games"
PLAYER = "player_key,display_gamertag,player_country,league_id,division,team_id,team_name_in_tournament,primary_position,player_type,sports_gamer_player_url,regular_skater_games,regular_goals,regular_assists,regular_points,regular_penalty_minutes,regular_goalie_games,regular_goalie_wins,regular_goalie_saves,regular_goalie_shots_against,regular_goalie_goals_allowed,regular_goalie_save_percentage,regular_goalie_goals_against_average,regular_goalie_shutouts,playoff_skater_games,playoff_goals,playoff_assists,playoff_points,playoff_penalty_minutes,playoff_goalie_games,playoff_goalie_wins,playoff_goalie_saves,playoff_goalie_shots_against,playoff_goalie_goals_allowed,playoff_goalie_save_percentage,playoff_goalie_goals_against_average,playoff_goalie_shutouts"
MATCH = "season_id,match_id,league_id,division,stage,group_name,played_at,home_team,away_team,home_score,away_score,overtime,swedish_team,goals_summary"
TRANSFER = "season_id,transfer_key,transfer_date,player_name,player_id,nationality,player_role,from_team,from_division,from_team_id,from_league_id,from_team_logo,to_team,to_division,to_team_id,to_league_id,to_team_logo,player_image,previous_group_games,previous_total_games,previous_playoff_games"
METRIC = "season_id,stage,stat_type,division,player_name,team_name,games,goals,assists,points,penalty_minutes,saves,save_percentage,goals_against_average,wins,shutouts,defensive_impact,team_matches,team_logo"
OFFICIAL = "sports_gamer_league_id,official_league_name,sports_gamer_team_id,team_name_in_league,current_global_team_name,team_logo_in_league,current_global_team_logo,group_name,statistics_stage,games_played,wins,losses,overtime_wins,overtime_losses,table_points,goals_for,goals_against,goal_difference,sports_gamer_team_url"
RAW = "sports_gamer_league_id,team_name_in_league,current_global_team_name,statistics_stage,games_played"
ROSTER = "sports_gamer_league_id,official_league_name,sports_gamer_team_id,team_name_in_league,sports_gamer_player_id,display_gamertag,listed_in_roster,game_mode_id"
LOGO = "sports_gamer_league_id,sports_gamer_team_id,team_logo_in_league"
LEAGUE = "league_id,display_name,competition_code,source_league_name,chronology_date"
NEWS = "slug,title,excerpt,tag,author_name,published_at,created_at,desktop_image_url,mobile_image_url,image_alt,body,inline_images,sections"
PHASE = "competition_key,display_name,phase,route_hash"
FIELDS = {
    "teams": TEAM, "players": PLAYER, "matches": MATCH, "transfers": TRANSFER,
    "metrics": METRIC, "winterOfficialRows": OFFICIAL, "rosterPlayers": ROSTER,
    "rosterLogos": LOGO, "leagues": LEAGUE, "news": NEWS, "competitionStates": PHASE,
}
QUERIES = {
    "teams": f"select {TEAM} from public.v_ehockey_team_tournaments_web_v14 where effective_country='SE' and league_id in ({WINT}) order by league_id,team_id",
    "players": f"select {PLAYER} from public.v_ehockey_player_tournaments_web_v14 where player_country='SE' and league_id in ({WINT}) and coalesce(display_gamertag,'') !~ '@' order by league_id,player_key,team_id",
    "matches": f"select {MATCH} from public.ehockey_season_matches_v1 where season_id='{SEASON}' order by played_at desc,match_id",
    "transfers": f"select {TRANSFER} from public.ehockey_season_transfers_v1 where season_id='{SEASON}' and coalesce(player_name,'') !~ '@' order by transfer_date desc nulls last,player_name,transfer_key",
    "metrics": f"select {METRIC} from public.ehockey_season_player_metrics_v1 where season_id='{SEASON}' and coalesce(player_name,'') !~ '@' order by division,stage,stat_type,player_name,team_name",
    "winterOfficialRows": f"select {OFFICIAL} from public.sportsgamer_team_tournament_stats where sports_gamer_league_id in ({WINT}) order by sports_gamer_league_id,sports_gamer_team_id,statistics_stage",
    "rosterPlayers": f"select {ROSTER} from public.sportsgamer_team_player_stats where sports_gamer_league_id between 536 and 544 and listed_in_roster=1 and game_mode_id=3 and coalesce(display_gamertag,'') !~ '@' order by sports_gamer_league_id,sports_gamer_team_id,sports_gamer_player_id",
    "rosterLogos": f"select {LOGO} from public.sportsgamer_team_tournament_stats where sports_gamer_league_id between 536 and 544 order by sports_gamer_league_id,sports_gamer_team_id,statistics_stage",
    "leagues": f"select {LEAGUE} from public.v_ehockey_league_catalog_v1 order by chronology_date desc nulls last,league_id desc",
    "news": f"select {NEWS} from public.seh_news_articles where status='published' order by published_at desc nulls last,created_at desc",
    "competitionStates": f"select {PHASE} from public.seh_app_competition_states where competition_key='{SEASON}' order by competition_key",
}
EMAIL = re.compile(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", re.I)
SIGNED_URL = re.compile(r"/storage/v1/object/sign/|[?&](?:access_token|token|signature|x-amz-signature|x-goog-signature)=", re.I)


def project(row, fields):
    if not isinstance(row, dict):
        raise ValueError("Invalid public row type")
    return {key: row.get(key) for key in fields.split(",")}


def clean(value):
    if isinstance(value, str):
        if SIGNED_URL.search(value):
            return ""
        return EMAIL.sub("[utelämnat]", value)
    if isinstance(value, list):
        return [clean(x) for x in value]
    if isinstance(value, dict):
        return {k: clean(v) for k, v in value.items()}
    return value


def news_row(row):
    row = project(row, NEWS)
    row["inline_images"] = [project(x, "slot,caption,image_alt,image_url,after_paragraph,image_mobile_url") for x in (row["inline_images"] or [])]
    sections = []
    for section in row["sections"] or []:
        item = project(section, "title,text,image,imageMobile,imageAlt")
        item["items"] = [project(x, "rank,title,name,meta,value") for x in section.get("items") or []]
        sections.append(item)
    row["sections"] = sections
    # Public body is text/paragraphs, never arbitrary nested metadata.
    if not isinstance(row["body"], (str, list, type(None))) or (isinstance(row["body"], list) and not all(isinstance(x, str) for x in row["body"])):
        raise ValueError("Unexpected news body format")
    return clean(row)


def fetch_export():
    url = os.environ.get("PGURL")
    if not url:
        raise RuntimeError("Missing existing SUPABASE_DB_URL secret")
    parts = [f"'{key}', (select coalesce(json_agg(row_to_json(q)), '[]'::json) from ({query}) q)" for key, query in QUERIES.items()]
    sql = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL statement_timeout='90s';\nSET LOCAL lock_timeout='5s';\nSET LOCAL ROLE anon;\nSELECT json_build_object(" + ",\n".join(parts) + ");\nCOMMIT;\n"
    try:
        result = subprocess.run(
            ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "--dbname", url],
            input=sql, text=True, capture_output=True, timeout=110,
            env={**os.environ, "PGCONNECT_TIMEOUT": "15"}, check=True,
        )
        return json.loads(result.stdout)
    except (subprocess.SubprocessError, json.JSONDecodeError):
        # psycopg/psql errors can contain connection details or row contents.
        raise RuntimeError("Read-only public export failed; previous files retained") from None


def require_rows(name, old, new, group=None, threshold=0.85):
    if not isinstance(new, list):
        raise ValueError(f"{name}: missing rows")
    floor = math.ceil(len(old) * threshold)
    if len(new) < floor:
        raise ValueError(f"{name}: row count decreased from {len(old)} to {len(new)}; review required")
    if group:
        before = collections.Counter(str(x.get(group)) for x in old)
        after = collections.Counter(str(x.get(group)) for x in new)
        for key, count in before.items():
            if after[key] < math.ceil(count * threshold):
                raise ValueError(f"{name}: incomplete group {key}; review required")


def read_old(root):
    out = {}
    for key, path in PATHS.items():
        doc = json.loads((root / path).read_text(encoding="utf-8"))
        if doc.get("version") != 1:
            raise ValueError(f"{key}: unsupported snapshot version")
        out[key] = doc
    return out


def make_candidates(old, source, stamp):
    if set(source) != set(FIELDS):
        raise ValueError("Missing or unexpected export dataset")
    fresh = {}
    for name, fields in FIELDS.items():
        if not isinstance(source[name], list):
            raise ValueError(f"{name}: invalid list")
        fresh[name] = [news_row(row) if name == "news" else clean(project(row, fields)) for row in source[name]]
    for name, group in [("players", "league_id"), ("teams", "league_id"), ("matches", "league_id"), ("winterOfficialRows", "sports_gamer_league_id"), ("metrics", "division"), ("transfers", None)]:
        require_rows(name, old["season"][name], fresh[name], group)
    require_rows("official roster players", old["rosters"]["players"], fresh["rosterPlayers"], "sports_gamer_league_id")
    require_rows("official roster logos", old["rosters"]["logos"], fresh["rosterLogos"], "sports_gamer_league_id")
    require_rows("league catalog", old["catalog"]["leagues"], fresh["leagues"])
    require_rows("competition states", old["catalog"]["competitionStates"], fresh["competitionStates"])
    # A legitimate small number of unpublishes is fine. If all disappear, stop and review.
    if old["news"]["rows"] and not fresh["news"]:
        raise ValueError("Published news unexpectedly empty")
    for row in fresh["players"]:
        if row.get("player_country") != "SE" or row.get("league_id") not in WINTER or not re.fullmatch(r"[a-f0-9]{32,64}", str(row.get("player_key") or "")) or not row.get("display_gamertag"):
            raise ValueError("Invalid public Winter player identity")
    for row in fresh["teams"]:
        if row.get("effective_country") != "SE" or row.get("league_id") not in WINTER:
            raise ValueError("Unexpected Winter team row")
    for row in fresh["winterOfficialRows"]:
        if row.get("sports_gamer_league_id") not in WINTER:
            raise ValueError("Unexpected official league")
    if len({r.get("league_id") for r in fresh["leagues"]}) != len(fresh["leagues"]):
        raise ValueError("Duplicate league IDs")
    if len({r.get("slug") for r in fresh["news"]}) != len(fresh["news"]) or any(not r.get("slug") for r in fresh["news"]):
        raise ValueError("Invalid article slugs")
    # Transfer keys may encode identifiers not used by the UI. Keep only the public type prefix.
    for i, row in enumerate(fresh["transfers"]):
        prefix = str(row.get("transfer_key") or "").split(":", 1)[0]
        row["transfer_key"] = f"{prefix}:saved-{i}" if prefix in {"winter-registration", "winter-captain", "winter-invite"} else f"saved:{i}"
    raw = [project(row, RAW) for row in fresh["winterOfficialRows"]]
    season = {**old["season"], "exported_at": stamp, "partial": True, "league_ids": list(WINTER),
              **{name: fresh[name] for name in ("teams", "players", "matches", "transfers", "metrics", "winterOfficialRows")}, "rawTeamRows": raw}
    return {
        "season": season,
        "transfers": {**old["transfers"], "exported_at": stamp, "rows": [{k:v for k,v in row.items() if k != "season_id"} for row in fresh["transfers"]]},
        "rosters": {**old["rosters"], "exported_at": stamp, "partial": True, "players": fresh["rosterPlayers"], "logos": fresh["rosterLogos"]},
        "catalog": {**old["catalog"], "exported_at": stamp, "leagues": fresh["leagues"], "competitionStates": fresh["competitionStates"],
                    "news": [project(row, "slug,title,excerpt,tag,published_at") for row in fresh["news"]]},
        "news": {**old["news"], "exported_at": stamp, "rows": fresh["news"]},
    }


def changed(old, new):
    return {k:v for k,v in old.items() if k != "exported_at"} != {k:v for k,v in new.items() if k != "exported_at"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path("."))
    parser.add_argument("--write", action="store_true", help="Write validated snapshots; default is dry run")
    args = parser.parse_args()
    old = read_old(args.root)
    source = fetch_export()
    stamp = dt.datetime.now(dt.timezone.utc).isoformat()
    candidates = make_candidates(old, source, stamp)
    updates = {k: v for k,v in candidates.items() if changed(old[k], v)}
    print("Validated public snapshots; changed files:", len(updates))
    for k in updates:
        print(PATHS[k])
    if not args.write:
        print("Dry run: no files changed")
        return
    # Serialize every candidate before changing any file. The workflow never commits on error.
    staged = {k: json.dumps(v, ensure_ascii=False, separators=(",", ":"), allow_nan=False) for k,v in updates.items()}
    for k, contents in staged.items():
        path = args.root / PATHS[k]
        with tempfile.NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as f:
            f.write(contents)
        Path(f.name).replace(path)
    print("Validated files written; GitHub workflow controls publication.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, RuntimeError, OSError, KeyError) as exc:
        # Only messages written by this script are useful; don't print data or connection strings.
        print("Snapshot export stopped:", str(exc) if isinstance(exc, (ValueError, RuntimeError)) else type(exc).__name__, file=sys.stderr)
        sys.exit(1)
