import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"assets/python"))
from import_ranglisten_screenshot import read_state, public_view, plan, token, revision

class RankImport(unittest.TestCase):
    def setUp(self):
        self.k=("2026-11-29","ttf laudenbach","sg garnberg ii")
        self.g={"datum":self.k[0],"heim":"TTF Laudenbach","gast":"SG Garnberg II","ergebnis":"9:1","teams":[1]}
        self.people={n.casefold():{"name":n,"ids":{str(i)} if i!=2 else set(),"teams":{"Herren 1"},"eligible":True,"master":True}
                     for i,n in enumerate(["Anna A","Bert B","Clara C","Dora D"],1)}
        self.people["unknown u"]={"name":"Unknown U","ids":set(),"teams":set(),"eligible":False,"master":False}
        self.state={"season":"2026/27","cutoff":"2026-09-18","today":"2026-12-05",
                    "fixtures":{self.k:self.g},"events":{},"people":self.people,
                    "delta":{"saison":"2026/27","begegnungen":[],"fehler":[{"typ":"bericht","datum":"2026-11-29"}],
                             "vollstaendigBis":"2026-11-15"}}
        self.report={"key":token(self.k),"players":["Anna A","Bert B","Clara C"],"confirmed":True,"revision":None}
    def feed(self,*reports):
        return {"schemaVersion":1,"saison":"2026/27","reports":list(reports)}
    def test_import_and_replay(self):
        out=plan(self.feed(self.report),self.state)
        e=out["begegnungen"][0]
        self.assertEqual(len(e["spieler"]),3)
        self.assertEqual(e["quelle"]["typ"],"nutzer-screenshot")
        self.assertEqual(out["fehler"],[])
        self.assertEqual(out["vollstaendigBis"],"2026-11-15")
        self.assertEqual(self.state["delta"]["begegnungen"],[])
        self.state["events"][self.k]=("delta",e)
        self.assertIsNone(plan(self.feed(self.report),self.state))
    def test_bad_names_duplicate_or_unconfirmed(self):
        for names in (["Anna A","Anna A","Clara C"],["Anna A","Bert B","Unknown U"],["Anna A"],["Anna A","Bert B","Nobody"]):
            with self.assertRaises(ValueError): plan(self.feed({**self.report,"players":names}),self.state)
        with self.assertRaises(ValueError): plan(self.feed({**self.report,"confirmed":False}),self.state)
        with self.assertRaises(ValueError): plan(self.feed(self.report,self.report),self.state)
    def test_requires_result_and_after_master(self):
        self.g["ergebnis"]=None
        with self.assertRaises(ValueError): plan(self.feed(self.report),self.state)
        self.g["ergebnis"]="9:1";self.state["cutoff"]="2026-11-29"
        with self.assertRaises(ValueError): plan(self.feed(self.report),self.state)
    def test_revision_and_original_protection(self):
        e=plan(self.feed(self.report),self.state)["begegnungen"][0]
        self.state["events"][self.k]=("delta",e)
        correction={**self.report,"players":["Anna A","Bert B","Dora D"]}
        with self.assertRaises(ValueError): plan(self.feed(correction),self.state)
        out=plan(self.feed({**correction,"revision":revision(e)}),self.state)
        self.assertEqual(len(out["begegnungen"]),1)
        self.assertEqual(out["begegnungen"][0]["id"],e["id"])
        self.assertEqual({p["name"] for p in out["begegnungen"][0]["spieler"]},set(correction["players"]))
        e["id"]="123456";e["quelle"]={}
        with self.assertRaises(ValueError): plan(self.feed({**correction,"revision":revision(e)}),self.state)
    def test_public_view_minimal(self):
        out=public_view(self.state)
        self.assertEqual(out["begegnungen"][0]["status"],"fehlt")
        self.assertNotIn("personId",str(out));self.assertNotIn("ids",out["spieler"][0])
        self.assertNotIn("spieler",out["begegnungen"][0])
        from config import SPIELPLAENE
        expected={str(i):next(p["url"] for p in SPIELPLAENE if p["id"]==f"spieleHerren{i}") for i in range(1,6)}
        self.assertEqual(out["spielplanLinks"],expected)
        self.assertEqual(len(set(expected.values())),5)
        self.assertTrue(all(u.startswith("https://www.mytischtennis.de/") for u in expected.values()))
    def test_repository_snapshot(self):
        state=read_state(today="2026-12-05")
        view=public_view(state)
        self.assertTrue(view["begegnungen"])
        self.assertTrue(any(p["eligible"] for p in view["spieler"]))
        self.assertEqual(len({g["key"] for g in view["begegnungen"]}),len(view["begegnungen"]))

if __name__=="__main__": unittest.main()
