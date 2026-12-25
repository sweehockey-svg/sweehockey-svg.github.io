import importlib.util
import unittest
from pathlib import Path
from copy import deepcopy
spec=importlib.util.spec_from_file_location("status",Path(__file__).parents[1]/"scripts/refresh-profile-index-status.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class Tests(unittest.TestCase):
    def setUp(self):
        self.k="a"*64;self.k2="b"*64
        self.player={"player_key":self.k,"directory":[{"display_gamertag":"Player","sports_gamer_player_url":"https://sportsgamer.gg/ehockey/players/123"}]}
        self.players={self.k:self.player}
        self.team={"team_id":7,"rows":{"team":[{"effective_country":"SE","current_name":"A Laget","sports_gamer_team_ids":[99],"logo_path":"teamlogos/a.png"}],"tournaments":[{"league_id":540,"sports_gamer_team_id":99,"tournament_team_name":"A Laget"}]}}
        self.teams={7:self.team}
        self.row={"sports_gamer_league_id":540,"official_league_name":"Elite","sports_gamer_team_id":99,"team_name_in_league":"A Laget","sports_gamer_player_id":123,"display_gamertag":"Player","listed_in_roster":1,"game_mode_id":3}
        self.logo={"sports_gamer_league_id":540,"sports_gamer_team_id":99,"team_logo_in_league":""}
        self.now="2026-12-29T00:00:00+00:00"
        self.old={"version":1,"partial":True,"officialTeams":[],"statuses":{},"rosters":{}}
    def test_new_hash_route_does_not_replace_alias(self):
        idx={"players":{"player":self.k2}}
        m.add_player_routes(idx,self.players,self.player)
        self.assertEqual(idx["players"],{"player":self.k2,self.k:self.k})
    def test_new_canonical_mapping(self):
        self.assertEqual(m.choose_canonical({"current_name":"A Laget"},[]),"name:a-laget")
        with self.assertRaises(m.p.Review):m.choose_canonical({"current_name":"A Laget"},[{"alias_name":"A Laget","canonical_team_key":"one"},{"alias_name":"A Laget","canonical_team_key":"two"}])
    def test_official_status_precedes_fa(self):
        official=m.official_groups([self.row],[self.logo])
        out=m.current_status(self.old,official,[{"player_key":self.k,"display_gamertag":"Player"}],self.players,self.teams,self.now)
        self.assertEqual(out["statuses"][self.k]["kind"],"team")
        self.assertEqual(out["statuses"][self.k]["href"],"#/lag/7")
        self.assertEqual(out["rosters"]["7"]["players"][0]["player_key"],self.k)
    def test_unrelated_reused_id_not_mapped(self):
        official=m.official_groups([{**self.row,"team_name_in_league":"Another Club"}],[self.logo])
        out=m.current_status(self.old,official,[],self.players,self.teams,self.now)
        self.assertIsNone(out["statuses"][self.k]["teamId"])
        self.assertEqual(out["statuses"][self.k]["href"],"https://sportsgamer.gg/leagues/540/teams/99")
    def test_double_roster_membership_unknown(self):
        other={**self.row,"sports_gamer_team_id":100,"team_name_in_league":"Other"}
        official=m.official_groups([self.row,other],[self.logo])
        out=m.current_status(self.old,official,[{"player_key":self.k,"display_gamertag":"Player"}],self.players,self.teams,self.now)
        self.assertNotIn(self.k,out["statuses"])
    def test_duplicate_sg_identity_unknown(self):
        players={**self.players,self.k2:{**self.player,"player_key":self.k2}}
        official=m.official_groups([self.row],[self.logo])
        out=m.current_status(self.old,official,[{"player_key":self.k,"display_gamertag":"Player"}],players,self.teams,self.now)
        self.assertEqual(out["statuses"],{})
    def test_absence_does_not_mean_no_team(self):
        official=m.official_groups([{**self.row,"sports_gamer_player_id":999}],[self.logo])
        out=m.current_status(self.old,official,[],self.players,self.teams,self.now)
        self.assertNotIn(self.k,out["statuses"])
    def test_expired_fa_not_exported(self):
        official=m.official_groups([{**self.row,"sports_gamer_player_id":999}],[self.logo])
        out=m.current_status(self.old,official,[{"player_key":self.k,"display_gamertag":"Player","expires_at":"2026-12-01T00:00:00+00:00"}],self.players,self.teams,self.now)
        self.assertNotIn(self.k,out["statuses"])
    def test_coverage_guard(self):
        old={**self.old,"officialTeams":[{"players":[{"id":i} for i in range(10)]}]}
        with self.assertRaises(m.p.Review):m.current_status(old,m.official_groups([self.row],[self.logo]),[],self.players,self.teams,self.now)
    def test_new_team_listings_include_exact_local_identity(self):
        doc=deepcopy(self.team)
        doc["rows"]["team"][0].update(team_id=7,league_appearances=1)
        doc["rows"]["tournaments"][0].update(team_id=7,competition_code="ECL",season_label="Winter")
        doc["rows"]["players"]=[]
        desktop={"version":1,"views":{"teams":{"count":0,"fields":["team_id","current_name"],"rows":[]},"tournaments":{"count":0,"fields":["team_id","league_id"],"rows":[]},"players":{"count":0,"fields":["team_id","player_key"],"rows":[]}}}
        mobile={"version":1,"count":0,"rows":[]}
        m.add_listings(desktop,mobile,doc)
        self.assertEqual(desktop["views"]["teams"]["rows"],[[7,"A Laget"]])
        self.assertEqual(mobile["rows"][0]["team_id"],7)
        m.add_listings(desktop,mobile,doc)
        self.assertEqual(mobile["count"],1)
    def test_captain_requires_exact_club_history(self):
        row={"captain_role":"C","player_key":self.k,"league_id":540,"team_name_in_tournament":"A Laget"}
        self.assertTrue(m.valid_leadership(row,self.team))
        row["team_name_in_tournament"]="Unrelated Club"
        self.assertFalse(m.valid_leadership(row,self.team))
if __name__=="__main__":unittest.main()
