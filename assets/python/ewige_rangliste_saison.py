#!/usr/bin/env python3
"""Öffentliche Saisonzahlen für die Ewige Rangliste, ohne Webabruf.

Liest die aktuelle Erwachsenen-Meldung, die Begegnungen der aktuellen Saison
und die beim Masterimport archivierten Begegnungen. Der GitHub-Pages-Deploy
erzeugt die JSON-Datei direkt im veröffentlichten Artefakt.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import date
from pathlib import Path

from config import SAISON
from ewige_rangliste import ALIASES, iso_date, key, load_json, norm, write_json
import re


def fixture_key(row):
    raw = row['datum']
    match = re.search(r'(\d{1,2})\.(\d{1,2})\.(\d{4})', raw)
    day = date(int(match[3]), int(match[2]), int(match[1])).isoformat() if match else iso_date(raw)
    return day, key(row['heim']), key(row['gast'])

ROOT = Path(__file__).resolve().parents[2]


def get_season(config=SAISON):
    parts = config.split("--")
    if len(parts) != 2 or not all(len(p) == 2 and p.isdigit() for p in parts):
        raise ValueError(f"Ungültiger Saisonbezeichner: {config}")
    start, end = map(int, parts)
    if end != (start + 1) % 100:
        raise ValueError(f"Saison muss aufeinanderfolgende Jahre enthalten: {config}")
    return f"20{start:02d}-{end:02d}", f"20{start:02d}/{end:02d}", f"20{start:02d}-07-01", f"20{end:02d}-06-30"


def canonical(name):
    clean = norm(name)
    return ALIASES.get(key(clean), clean)


def podium_history(root, season):
    """Undo each match day until the current rank changes or the archive stops."""
    path = root / "assets/data/ewigeRangliste.json"
    if not path.exists():
        return {}
    players = load_json(path)["spieler"]
    totals = {key(canonical(p["name"])): p["spiele"] for p in players}
    podium = {p["name"]: p["rang"] for p in players if p["rang"] <= 3}
    result = {}
    year = int(season[:4])
    while podium and year > 1900:
        label = f"{year}/{(year+1)%100:02d}"
        folder = root / "content/ewige-rangliste"
        files = [folder / part / (label.replace("/", "-")+".json")
                 for part in ("delta", "saison-archiv")]
        events = {}
        for file in files:
            if file.exists():
                for event in load_json(file)["begegnungen"]:
                    events[event["id"]] = event
        if not events:
            break
        days = {}
        for event in events.values():
            day = days.setdefault(event["datum"], Counter())
            day.update({key(canonical(p if isinstance(p,str) else p["name"]))
                        for p in event["spieler"]})
        for day in sorted(days, reverse=True):
            for player, count in days[day].items():
                if totals.get(player, 0) < count:
                    return result
                totals[player] -= count
            for name, rank in list(podium.items()):
                score = totals[key(canonical(name))]
                changed = 1 + sum(n > score for n in totals.values()) != rank
                result[name] = {"saison": label, "mindestens": not changed}
                if changed:
                    del podium[name]
        year -= 1
    return result


def generate(root=ROOT, season=SAISON):
    slug, display_season, start, end = get_season(season)
    roster = load_json(root / "assets/data/spielerHerren.json")
    delta_path = root / f"content/ewige-rangliste/delta/{slug}.json"
    archive_path = root / f"content/ewige-rangliste/saison-archiv/{slug}.json"
    registered = {}
    for team, players in roster.items():
        if not isinstance(players, list) or not team.startswith("Herren "):
            continue
        for player in players:
            name = canonical(player.get("name", ""))
            if not name:
                continue
            k = key(name)
            entry = registered.setdefault(k, {"name": name, "mannschaften": set()})
            entry["mannschaften"].add(team)

    seen_events = set()
    covered_fixtures = set()
    appearances = Counter()
    event_names = {}
    encounter_count = 0
    for file in (archive_path, delta_path):
        if not file.exists():
            continue
        payload = load_json(file)
        if payload.get("saison") != display_season:
            raise ValueError(f"Falsche Saison in {file}: {payload.get('saison')}")
        for event in payload.get("begegnungen", []):
            event_date = iso_date(event["datum"])
            if not start <= event_date <= end:
                raise ValueError(f"Begegnung außerhalb der Saison: {event.get('id')}")
            event_id = str(event["id"])
            if event_id in seen_events:
                raise ValueError(f"Begegnung mehrfach im aktiven und archivierten Delta: {event_id}")
            seen_events.add(event_id)
            if event.get("heim") and event.get("gast"):
                covered_fixtures.add(fixture_key(event))
            encounter_count += 1
            counted = set()
            for player in event.get("spieler", []):
                name = player if isinstance(player, str) else player.get("name", "")
                name = canonical(name)
                if not name:
                    continue
                k = key(name)
                if k in counted:
                    continue
                counted.add(k)
                appearances[k] += 1
                event_names.setdefault(k, name)

    names = set(registered) | set(appearances)
    records = []
    for k in sorted(names):
        registered_item = registered.get(k)
        records.append({
            "name": registered_item["name"] if registered_item else event_names[k],
            "einsätze": appearances[k],
            "gemeldet": registered_item is not None,
            "mannschaften": sorted(registered_item["mannschaften"]) if registered_item else []
        })
    delta = load_json(delta_path) if delta_path.exists() else {}
    active_path = root / "content/ewige-rangliste/aktiver-master.json"
    cutoff = load_json(active_path)["stichtag"] if active_path.exists() else ""
    played = set()
    for i in range(1, 6):
        path = root / f"assets/data/spieleHerren{i}.json"
        if not path.exists():
            continue
        for row in load_json(path):
            result = str(row.get("ergebnis") or "")
            if not re.fullmatch(r"\d{1,2}:\d{1,2}", result) or result == "0:0":
                continue
            k = fixture_key(row)
            if start <= k[0] <= end and cutoff < k[0] <= date.today().isoformat():
                played.add(k)
    return {
        "schemaVersion": 1,
        "saison": display_season,
        "saisonBeginn": start,
        "saisonEnde": end,
        "erfassteBegegnungen": encounter_count,
        "fehlendeGespielteBegegnungen": len(played - covered_fixtures),
        "vollstaendigBis": delta.get("vollstaendigBis"),
        "unvollstaendig": bool(delta.get("fehler", [])) or delta.get("zuletztGeprueft") is None,
        "podium": podium_history(root, display_season),
        "spieler": records
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, default=ROOT / "assets/data/ewigeRanglisteSaison.json")
    args = parser.parse_args()
    result = generate()
    write_json(args.output, result)
    print(f"Saison {result['saison']}: {len(result['spieler'])} Spieler, "
          f"{result['erfassteBegegnungen']} Begegnungen; Ziel: {args.output}")


if __name__ == "__main__":
    main()
