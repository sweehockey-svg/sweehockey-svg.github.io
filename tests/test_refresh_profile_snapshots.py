import importlib.util
import unittest
from pathlib import Path
from copy import deepcopy

spec=importlib.util.spec_from_file_location("profiles",Path(__file__).parents[1]/"scripts/refresh-profile-snapshots.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class Tests(unittest.TestCase):
    def setUp(self):
        self.k="a"*64
        self.d={f:None for f in m.PD}
        self.d.update(player_key=self.k,display_gamertag="Player",player_country="SE",sports_gamer_player_url="https://sportsgamer.gg/ehockey/players/123")
        self.h={f:None for f in m.PH}
        self.h.update(player_key=self.k,display_gamertag="Player",player_type="skater",league_id=540,team_id=7,appearance_games=10,total_points=15,total_skater_games=10,total_goalie_games=0,effective_sports_gamer_player_id=123)
        self.old={"version":1,"player_key":self.k,"directory":[self.d],"history":[self.h],"merits":{k:[] for k in m.MERITS},"approved_image_url":"public.jpg"}
        self.raw={"directory":[self.d.copy()],"history":[self.h.copy()],**{k:[] for k in m.MERITS}}
        td={f:None for f in m.TD};td.update(team_id=7,current_name="A Laget",effective_country="SE")
        tt={f:None for f in m.TT};tt.update(league_id=540,sports_gamer_team_id=99,canonical_team_key="name:a-laget",games_played=10,goals_for=20,goals_against=10)
        tp={f:None for f in m.TP};tp.update(team_id=7,player_key=self.k,display_gamertag="Player",career_games=10,total_points=15)
        self.team={"version":1,"team_id":7,"rows":{"team":[td],"tournaments":[tt],"players":[tp],"counts":[{"league_id":540,"player_count":7}],"historyRows":[],"statRows":[],"podiumRows":[]}}
        self.traw={k:deepcopy(v) for k,v in self.team["rows"].items() if k in ("team","tournaments","players","counts")}
        self.traw["aliases"]=[]
    def test_player_refresh_and_portrait_preserved(self):
        self.raw["history"][0]["total_points"]=19
        self.raw["history"][0]["private_email"]="secret"
        out=m.refresh_player(self.old,self.raw,{540:"Winter"},"now")
        self.assertEqual(out["history"][0]["total_points"],19)
        self.assertEqual(out["history"][0]["catalog_display_name"],"Winter")
        self.assertEqual(out["approved_image_url"],"public.jpg")
        self.assertNotIn("private_email",out["history"][0])
    def test_no_player_name_fallback_sql(self):
        sql=m.player_sql(self.old)
        self.assertIn("p_display_gamertag => NULL",sql)
        self.assertIn("p_sports_gamer_player_id => 123",sql)
        self.assertNotIn("SELECT *",sql.upper())
        self.assertNotIn("user_id",sql)
    def test_wrong_player_identity(self):
        self.raw["history"][0].update(player_key="b"*64,effective_sports_gamer_player_id=999)
        with self.assertRaises(m.Review): m.refresh_player(self.old,self.raw,{},"now")
    def test_history_loss(self):
        self.raw["history"]=[]
        with self.assertRaises(m.Review): m.refresh_player(self.old,self.raw,{},"now")
    def test_missing_field(self):
        del self.raw["history"][0]["total_goals"]
        with self.assertRaises(m.Review): m.refresh_player(self.old,self.raw,{},"now")
    def test_stable_sg_alias(self):
        self.raw["history"][0]["player_key"]="b"*64
        self.assertEqual(len(m.refresh_player(self.old,self.raw,{},"now")["history"]),1)
    def test_merit_loss(self):
        self.old["merits"]["team"]=[{"player_key":self.k}]
        with self.assertRaises(m.Review): m.refresh_player(self.old,self.raw,{},"now")
    def test_team_refresh(self):
        self.traw["tournaments"][0]["games_played"]=12
        out=m.refresh_team(self.team,self.traw,{540:"Winter"},"now")
        self.assertEqual(out["rows"]["tournaments"][0]["games_played"],12)
        self.assertEqual(out["rows"]["players"][0]["player_key"],self.k)
        self.assertEqual(out["rows"]["historyRows"],[])
    def test_wrong_canonical_club(self):
        self.traw["aliases"]=[{"alias_name":"A Laget","canonical_team_key":"different-club"}]
        with self.assertRaises(m.Review): m.refresh_team(self.team,self.traw,{},"now")
    def test_reused_team_id(self):
        self.traw["team"][0]["current_name"]="New Club"
        with self.assertRaises(m.Review): m.refresh_team(self.team,self.traw,{},"now")
    def test_tournament_and_player_loss(self):
        for block in ("tournaments","players","counts"):
            raw=deepcopy(self.traw);raw[block]=[]
            with self.assertRaises(m.Review): m.refresh_team(self.team,raw,{},"now")
    def test_public_sql_projection(self):
        sql=m.team_sql(self.team)
        self.assertIn("v_ehockey_team_tournaments_by_name_dedup",sql)
        self.assertIn("v_ehockey_team_tournament_player_counts_by_name",sql)
        self.assertNotIn("SELECT *",sql.upper())
    def test_signed_urls_and_email_removed(self):
        self.assertEqual(m.clean_scalar("https://x/storage/v1/object/sign/x?token=hidden"),"")
        self.assertEqual(m.clean_scalar("nickname@example.org"),"[utelämnat]")
if __name__=="__main__": unittest.main()
