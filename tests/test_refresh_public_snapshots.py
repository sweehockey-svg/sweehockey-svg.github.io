import importlib.util
import pathlib
import unittest

PATH = pathlib.Path(__file__).resolve().parents[1] / "scripts" / "refresh-public-snapshots.py"
SPEC = importlib.util.spec_from_file_location("refresh_public_snapshots", PATH)
M = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(M)


def fixture():
    player = {"player_key": "a" * 64, "display_gamertag": "Skater", "player_country": "SE", "league_id": 540}
    official = {"sports_gamer_league_id": 540, "sports_gamer_team_id": 1, "team_name_in_league": "Team", "statistics_stage": "regular"}
    roster = {"sports_gamer_league_id": 540, "sports_gamer_player_id": 12, "display_gamertag": "Skater"}
    match = {"match_id": 1, "league_id": 540, "season_id": M.SEASON}
    transfer = {"season_id": M.SEASON, "transfer_key": "winter-invite:hidden-id", "player_name": "Skater", "player_id": 12}
    news = {"slug": "one", "title": "Public article", "body": ["Public text"], "inline_images": [], "sections": []}
    league = {"league_id": 540, "display_name": "Winter Elite"}
    phase = {"competition_key": M.SEASON, "phase": "playing"}
    src = {"teams": [], "players": [player], "matches": [match], "transfers": [transfer], "metrics": [],
           "winterOfficialRows": [official], "rosterPlayers": [roster], "rosterLogos": [official],
           "leagues": [league], "news": [news], "competitionStates": [phase]}
    base = {"version": 1, "exported_at": "2026-12-25T00:00:00Z"}
    old = {
        "season": {**base, "season_id": M.SEASON, "league_ids": list(M.WINTER), "partial": True,
                   **{k: src[k] for k in ("teams","players","matches","transfers","metrics","winterOfficialRows")}, "rawTeamRows": [official]},
        "transfers": {**base, "dataset": "transfers", "rows": [transfer]},
        "rosters": {**base, "dataset": "official-rosters", "partial": True, "players": [roster], "logos": [official]},
        "catalog": {**base, "leagues": [league], "news": [news], "competitionStates": [phase]},
        "news": {**base, "rows": [news]},
    }
    return old, src


class SnapshotTests(unittest.TestCase):
    def test_valid_export_keeps_shape(self):
        old, fresh = fixture()
        out = M.make_candidates(old, fresh, "2026-12-28T22:45:00Z")
        self.assertEqual(set(out), set(M.PATHS))
        self.assertEqual(len(out["season"]["players"]), 1)
        self.assertEqual(out["season"]["rawTeamRows"][0]["statistics_stage"], "regular")
        self.assertTrue(out["season"]["partial"])
        self.assertEqual(out["season"]["transfers"][0]["transfer_key"], "winter-invite:saved-0")
        self.assertNotIn("season_id", out["transfers"]["rows"][0])

    def test_missing_dataset_is_failure(self):
        old, fresh = fixture()
        del fresh["matches"]
        with self.assertRaises(ValueError):
            M.make_candidates(old, fresh, "now")

    def test_empty_player_export_is_failure(self):
        old, fresh = fixture()
        fresh["players"] = []
        with self.assertRaises(ValueError):
            M.make_candidates(old, fresh, "now")

    def test_missing_division_is_failure(self):
        old, fresh = fixture()
        fresh["players"] = [{**fresh["players"][0], "league_id": 541}]
        with self.assertRaises(ValueError):
            M.make_candidates(old, fresh, "now")

    def test_protect_news_and_private_fields(self):
        old, fresh = fixture()
        fresh["news"][0] = {**fresh["news"][0], "author_email": "private@example.test", "body": ["Contact: private@example.test"], "inline_images":[{"slot":1,"image_url":"https://example.test/storage/v1/object/sign/x?token=secret","user_id":"private"}]}
        out = M.make_candidates(old, fresh, "now")["news"]["rows"][0]
        self.assertNotIn("author_email", out)
        self.assertNotIn("user_id", out["inline_images"][0])
        self.assertNotIn("private@example.test", str(out))
        self.assertEqual(out["inline_images"][0]["image_url"], "")

    def test_no_write_for_only_timestamp_change(self):
        self.assertFalse(M.changed({"rows":[1], "exported_at":"old"},{"rows":[1], "exported_at":"new"}))
        self.assertTrue(M.changed({"rows":[1]}, {"rows":[2]}))

    def test_public_query_whitelist(self):
        for sql in M.QUERIES.values():
            self.assertNotIn("select *", sql.lower())
            self.assertNotIn("user_id", sql.lower())
        self.assertIn("status='published'", M.QUERIES["news"])


if __name__ == "__main__":
    unittest.main()
