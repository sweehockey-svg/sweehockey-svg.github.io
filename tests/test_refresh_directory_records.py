import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("export",Path(__file__).parents[1]/"scripts/refresh-directory-records.py")
m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)

class Tests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=Path(self.temp.name)
        self.key="a"*64
        self.row={f:None for f in m.DIRECTORY}
        self.row.update(player_key=self.key,display_gamertag="Player",player_country="SE",career_games=11,divisions=["Elite"])
        self.dir=self.root/m.D
        (self.dir/self.key[:2]).mkdir(parents=True)
        (self.dir/self.key[:2]/(self.key+".json")).write_text("{}")
        (self.dir/"index.json").write_text(json.dumps({"players":{"player":self.key}}))
        self.old={"version":1,"rows":[{**self.row,"career_games":10,"snapshot_route":"player","approved_image_url":"old","current_status":"team"}]}
    def tearDown(self):
        self.temp.cleanup()
    def test_directory_keeps_routes_and_metadata(self):
        out=m.refresh_directory(self.root,self.old,[self.row],"stamp")
        self.assertEqual(out["rows"][0]["snapshot_route"],"player")
        self.assertEqual(out["rows"][0]["career_games"],11)
        self.assertEqual(out["rows"][0]["approved_image_url"],"old")
    def test_hash_route(self):
        self.old["rows"][0]["snapshot_route"]=self.key
        self.assertEqual(m.refresh_directory(self.root,self.old,[self.row],"stamp")["rows"][0]["snapshot_route"],self.key)
    def test_missing_and_duplicate_rejected(self):
        for rows in ([],[self.row,self.row]):
            with self.assertRaises(ValueError): m.refresh_directory(self.root,self.old,rows,"stamp")
    def test_new_identity_not_published_without_profile(self):
        new={**self.row,"player_key":"b"*64,"display_gamertag":"New"}
        self.assertEqual(len(m.refresh_directory(self.root,self.old,[self.row,new],"stamp")["rows"]),1)
    def test_unknown_fields_filtered(self):
        r=m.projection({**self.row,"private_email":"hidden","player_image":"https://x/storage/v1/object/sign/x?token=hidden"},m.DIRECTORY)
        self.assertNotIn("private_email",r); self.assertEqual(r["player_image"],"")
    def test_invalid_ranking(self):
        row={f:None for f in m.RANK}
        row.update(player_key=self.key,display_gamertag="Player",overall_rank=0,ranking_points=100)
        with self.assertRaises(ValueError): m.refresh_rank({"version":1,"rows":[row]},[row],{self.key},"stamp")
    def test_record_projection_and_profile(self):
        row={f:None for f in m.CAREER}
        row.update(player_key=self.key,display_gamertag="Player",games=20)
        name="players-ECL-career"
        prev={"version":1,"dataset":name,"rows":[{**row,"games":19}]}
        out=m.refresh_record(self.root,prev,[{**row,"user_id":"private"}],name,m.CAREER,"stamp")
        self.assertTrue(out["rows"][0]["snapshot_profile"])
        self.assertNotIn("user_id",out["rows"][0])
    def test_all_21_record_datasets(self):
        self.assertEqual(len(m.record_specs()),21)
        sql=m.record_query(m.record_specs())
        self.assertNotIn("SELECT *",sql.upper())
        self.assertNotIn("user_id",sql)
if __name__=="__main__": unittest.main()
