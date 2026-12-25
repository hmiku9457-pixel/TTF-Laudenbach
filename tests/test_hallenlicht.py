import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1] / "assets/python"))
from ewige_rangliste_saison import podium_history
from generate_site import load, render_training
from generate_site_navigation import resolve


class HallenlichtTests(unittest.TestCase):
    def test_internal_page_opens_in_same_tab(self):
        target = dict(target="external", label="Spielpläne", url="https://www.ttf-laudenbach.de/pages/spielplaene.html")
        self.assertEqual(resolve(target, {}, {}), ("Spielpläne", "/pages/spielplaene.html", False))
        target["url"] = "https://example.org/pages/spielplaene.html"
        self.assertTrue(resolve(target, {}, {})[2])

    def test_venues_repeated_from_cms(self):
        data = load("training")
        data["hall1"]["name"] = "Weikersheim & Umgebung"
        data["times"] = [dict(day="Montag", group="Jugend", time="18:00", hall="1")]*2
        html = render_training(data)
        self.assertEqual(html.count("Weikersheim &amp; Umgebung"), 2)

    def test_podium_tie_and_recovered_lead(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = root / "assets/data"
            data.mkdir(parents=True)
            delta = root / "content/ewige-rangliste/delta"
            delta.mkdir(parents=True)
            (data / "ewigeRangliste.json").write_text(json.dumps({"spieler":[
                dict(name="A",rang=1,spiele=12),dict(name="B",rang=2,spiele=11),
                dict(name="C",rang=3,spiele=8)]}))
            (delta / "2026-27.json").write_text(json.dumps({"begegnungen":[
                dict(id=i, datum=f"2026-10-0{i}",spieler=[name]) for i,name in enumerate("BAA",1)]}))
            (delta / "2025-26.json").write_text(json.dumps({"begegnungen":[
                dict(id=4,datum="2025-10-01",spieler=["C"])]}))
            result = podium_history(root,"2026/27")
            self.assertEqual(result["A"],dict(saison="2026/27",mindestens=False))
            self.assertEqual(result["B"],dict(saison="2026/27",mindestens=False))
            self.assertEqual(result["C"],dict(saison="2025/26",mindestens=True))
