"""Public team summaries derived from the exact files deployed with the site."""
import json
import re
from urllib.parse import unquote, urlsplit
from ewige_rangliste_saison import fixture_key, get_season
from config import SAISON
from generate_site import ROOT, load
from generate_site_media import TEAMS


def report_links():
    # Publish only existing match links, never roster/import metadata.
    slug = get_season()[0]
    links = {}
    for part in ("saison-archiv", "delta"):
        path = ROOT / f"content/ewige-rangliste/{part}/{slug}.json"
        if path.exists():
            for event in json.loads(path.read_text(encoding="utf-8")).get("begegnungen", []):
                url = event.get("url") or ""
                parsed = urlsplit(url)
                if (parsed.scheme == "https" and parsed.netloc.endswith(".click-tt.de")
                        and event.get("heim") and event.get("gast")):
                    links[fixture_key(event)] = url
    return links


def build_sport(output, links, training):
    reports = report_links()
    folder = output / "assets/data"
    def read(name):
        return json.loads((folder / f"{name}.json").read_text(encoding="utf-8"))

    sources = {item["id"]: item["url"] for item in links["spielplaene"]}
    players = {p["name"].strip().casefold() for file in ("spielerHerren", "spielerJugend19")
               for roster in read(file).values() for p in roster if p.get("name")}
    headers = load("teams")
    data = {"season": "20" + SAISON.replace("--", "/"), "players": len(players), "teams": [],
            "halls": {i: training["hall" + i]["name"] for i in ("1", "2")}}
    for key in TEAMS:
        stem = key.capitalize()
        group = key[:-1]
        number = int(key[-1])
        title = f"{number}. {group.capitalize()}"
        own = "TTF Laudenbach" + ("", "", " II", " III", " IV", " V")[number]
        source = sources.get("spiele" + stem, "")
        match = re.search(r"/ligen/([^/]+)/", source)
        league = unquote(match[1]).replace("_", " ") if match else ""
        league = re.sub(r"^(Erwachsene|Jugend) ", "", league).replace(" Gr ", " Gr. ")
        stats = next((r for r in read("tabelle" + stem) if r["mannschaft"].strip() == own), {})
        games = read("spiele" + stem)
        if group == "herren":
            for game in games:
                if game.get("ergebnis") and re.search(r"\d{1,2}\.\d{1,2}\.\d{4}", game["datum"]):
                    report = reports.get(fixture_key(game))
                    if report:
                        game["report"] = report
        data["teams"].append(dict(id=key, title=title, group=group, own=own, league=league,
                                  source=source, stats=stats, games=games,
                                  provisional=(headers.get(key) or {}).get("lineupProvisional") is True))
    (folder / "sport.json").write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
