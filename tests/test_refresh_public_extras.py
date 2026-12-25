import importlib.util
import unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("extras",Path(__file__).parents[1]/"scripts/refresh-public-extras.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class Tests(unittest.TestCase):
    def setUp(self):
        self.k="a"*64;self.mate="b"*64
        self.now="2026-12-29T00:00:00+00:00"
        self.fa={"player_key":self.k,"display_gamertag":"Player","primary_position":"C","alternate_positions":["RW"],"positions_text":"C / RW","looking_for_levels":["Elite","Pro"],"levels_text":"Elite / Pro","fa_date":"2026-12-20","expires_at":None,"contact":"private@example.org","message":"personal text","availability":"private address","user_id":"private"}
        self.r={f:None for f in m.MF};self.r.update(teammate_key=self.mate,display_gamertag="Mate",shared_games="15",shared_tournaments=2)
    def test_public_fa_fields_only(self):
        out=m.fa_list([self.fa],{self.k:{}},self.now)["rows"][0]
        self.assertEqual(out["positions_text"],"C / RW")
        self.assertEqual(out["looking_for_levels"],["Elite","Pro"])
        self.assertEqual(out["player_key"],self.k)
        for k in ("contact","message","availability","user_id"):self.assertNotIn(k,out)
    def test_expired_fa(self):
        r={**self.fa,"expires_at":"2026-12-28T00:00:00+00:00"}
        self.assertEqual(m.fa_list([r],{self.k:{}},self.now)["rows"],[])
    def test_unknown_profile_and_manual_fa(self):
        out=m.fa_list([self.fa],{},self.now)["rows"][0]
        self.assertIsNone(out["player_key"])
    def test_created_date_fallback(self):
        r={**self.fa,"fa_date":None,"created_at":"2026-12-20"}
        self.assertEqual(m.fa_list([r],{},self.now)["rows"][0]["fa_date"],"2026-12-20")
    def test_invalid_fa_date_rejected(self):
        with self.assertRaises(m.p.Review):m.fa_list([{**self.fa,"fa_date":"bad"}],{},self.now)
    def test_mates_stable_identity(self):
        out=m.mate_rowset([], [self.r],self.k,{self.mate:{}})
        self.assertEqual(out[0]["shared_games"],"15")
        self.assertTrue(out[0]["snapshot_profile"])
    def test_mate_loss_or_wrong_self(self):
        with self.assertRaises(m.p.Review):m.mate_rowset([self.r],[],self.k,{})
        with self.assertRaises(m.p.Review):m.mate_rowset([], [{**self.r,"teammate_key":self.k}],self.k,{})
    def test_history_coverage(self):
        old=[{"team_id":1,"player_key":"x"},{"team_id":1,"player_key":"y"}]
        with self.assertRaises(m.p.Review):m.guard_by_team(old,old[:1],lambda r:r["player_key"])
    def test_mobile_latest_label_and_top(self):
        t={k:None for k in m.TF};t.update(team_id=1,current_name="Team",league_appearances=2)
        ts=[{"team_id":1,"sort_date":"2026-01-01","season_label":"A","competition_code":"ECL"},{"team_id":1,"sort_date":"2026-01-01","season_label":"Z","competition_code":"SCL"}]
        ps=[{"team_id":1,"player_key":self.k,"total_points":4,"career_games":5,"display_gamertag":"A","sports_gamer_player_url":"url"},{"team_id":1,"player_key":self.mate,"total_points":7,"career_games":5,"display_gamertag":"B","sports_gamer_player_url":"url2"}]
        out=m.mobile_from([t],ts,ps,self.now)["rows"][0]
        self.assertEqual(out["latest"],"Z");self.assertEqual(out["top_player"],"B");self.assertEqual(out["player_count"],2);self.assertEqual(out["competitions"],["ECL","SCL"])
    def test_compact_fields(self):
        rows=[{k:1 for k in m.TF}]
        self.assertEqual(m.decode_block(m.encode_block(rows,m.TF),m.TF),rows)
if __name__=="__main__":unittest.main()
