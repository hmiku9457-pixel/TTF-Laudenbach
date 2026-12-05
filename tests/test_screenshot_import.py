import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "assets" / "python"))
from import_screenshot_data import TEAMS, plan, apply


class ScreenshotImportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.data = Path(self.temp.name)
        self.game = {"datum": "Sa., 28.11.2026", "heim": "TTF Laudenbach III",
                     "gast": "TTF Laudenbach II", "ergebnis": None, "status": "geplant"}
        for team in TEAMS:
            self.write("spiele"+team+".json", [self.game] if team in ("Herren2","Herren3") else [])
        self.write("startseiteSpiele.json", [self.game])
        self.rows = [{"rang":str(i), "mannschaft":name, "partien":"1", "siege":"1",
                      "unentschieden":"0", "niederlagen":"0", "spiele":"9:1",
                      "spieleDifferenz":"+8", "punkte":"2:0"} for i,name in enumerate(
                        ["TTF Laudenbach II","TTF Laudenbach III","TSV A","TSV B"],1)]
        for team in ("Herren2","Herren3"):
            self.write("tabelle"+team+".json", self.rows)
        self.match = {"team":"Herren2","datum":"2026-11-28","heim":self.game["heim"],
                      "gast":self.game["gast"],"ergebnis":"3:9"}

    def write(self, name, value):
        (self.data/name).write_text(json.dumps(value), encoding="utf-8")

    def feed(self, matches=None, tables=None):
        return {"schemaVersion":1,"matches":matches or [],"tables":tables or []}

    def plan(self, feed):
        return plan(feed,self.data,today="2026-12-05")

    def test_shared_match_and_home(self):
        changes=self.plan(self.feed([self.match]))
        self.assertEqual(len(changes),3)
        for rows in changes.values():
            self.assertEqual(rows[0]["ergebnis"],"3:9")
            self.assertEqual(rows[0]["status"],"gespielt")
        for path,rows in changes.items():
            self.write(path.name,rows)
        self.assertEqual(self.plan(self.feed([self.match])),{})

    def test_conflict_rejected_without_writes(self):
        self.write("spieleHerren3.json",[{**self.game,"ergebnis":"4:9"}])
        before={p:p.read_bytes() for p in self.data.glob("*.json")}
        with self.assertRaisesRegex(ValueError,"abweicht|weicht ab"):
            self.plan(self.feed([self.match]))
        self.assertEqual(before,{p:p.read_bytes() for p in self.data.glob("*.json")})

    def test_wrong_team_and_future(self):
        with self.assertRaises(ValueError):
            self.plan(self.feed([{**self.match,"team":"Herren1"}]))
        with self.assertRaises(ValueError):
            self.plan(self.feed([{**self.match,"datum":"2027-01-01"}]))

    def test_shared_table_and_stale(self):
        rows=[{**r,"partien":"2","siege":"2","spiele":"18:2","spieleDifferenz":"+16","punkte":"4:0"} for r in self.rows]
        feed=self.feed(tables=[{"team":"Herren3","rows":rows}])
        changes=self.plan(feed)
        self.assertEqual({p.name for p in changes},{"tabelleHerren2.json","tabelleHerren3.json"})
        for path,data in changes.items():
            self.write(path.name,data)
        self.assertEqual(self.plan(feed),{})
        with self.assertRaisesRegex(ValueError,"Älterer"):
            self.plan(self.feed(tables=[{"team":"Herren2","rows":self.rows}]))

    def test_partial_or_bad_table(self):
        for rows in (self.rows[:-1],[{**self.rows[0],"spieleDifferenz":"+9"},*self.rows[1:]],
                     [{**self.rows[0],"mannschaft":"Unbekannt"},*self.rows[1:]]):
            with self.assertRaises(ValueError):
                self.plan(self.feed(tables=[{"team":"Herren2","rows":rows}]))

    def test_duplicate_conflict(self):
        with self.assertRaises(ValueError):
            self.plan(self.feed([self.match,{**self.match,"ergebnis":"4:9"}]))

    def test_confirmed_date_move_and_replay(self):
        item={**self.match,"datum":"2026-11-30","previousDatum":"2026-11-28"}
        changes=self.plan(self.feed([item]))
        self.assertEqual(len(changes),3)
        for path,rows in changes.items():
            self.assertEqual(rows[0]["datum"],"Mo., 30.11.2026")
            self.assertEqual(rows[0]["ergebnis"],"3:9")
            self.write(path.name,rows)
        self.assertEqual(self.plan(self.feed([item])),{})

    def test_date_move_rejects_existing_result(self):
        self.write("spieleHerren3.json",[{**self.game,"ergebnis":"3:9"}])
        with self.assertRaises(ValueError):
            self.plan(self.feed([{**self.match,"datum":"2026-11-30","previousDatum":"2026-11-28"}]))

    def test_date_move_rejects_collision(self):
        self.write("spieleHerren2.json",[self.game,{**self.game,"datum":"30.11.2026"}])
        with self.assertRaises(ValueError):
            self.plan(self.feed([{**self.match,"datum":"2026-11-30","previousDatum":"2026-11-28"}]))

    def test_bad_table_does_not_apply_valid_match(self):
        payload=self.feed([self.match],[{"team":"Herren2","rows":self.rows[:-1]}])
        self.write("input.json",{"payload":json.dumps(payload)})
        before={p:p.read_bytes() for p in self.data.glob("*.json")}
        with self.assertRaises(ValueError):
            apply(self.data/"input.json",self.data)
        self.assertEqual(before,{p:p.read_bytes() for p in self.data.glob("*.json")})


if __name__ == "__main__":
    unittest.main()
