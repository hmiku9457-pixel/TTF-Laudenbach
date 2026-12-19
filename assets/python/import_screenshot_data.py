#!/usr/bin/env python3
"""Import user-reviewed browser OCR, without claiming verified original URLs."""
from __future__ import annotations

import json
import re
import sys
from datetime import date
from pathlib import Path

from import_assistant_data import key, normalized, game_date, TABLE_FIELDS

from cms_sport_protection import assert_manual_corrections

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "assets" / "data"
INPUT = ROOT / "content" / "screenshot-import" / "aktuell.json"
TEAMS = ("Herren1", "Herren2", "Herren3", "Herren4", "Herren5", "Jugend1", "Jugend2")
SHARED = {"Herren2", "Herren3"}
COUNTS = ("partien", "siege", "unentschieden", "niederlagen")


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def pair(value, digits=3):
    require(isinstance(value, str) and re.fullmatch(rf"\d{{1,{digits}}}:\d{{1,{digits}}}", value),
            "Ungültiges Zahlenpaar: " + repr(value))
    return tuple(map(int, value.split(":")))


def validate_table(rows, previous, filename):
    require(isinstance(rows, list) and 4 <= len(rows) <= 30 and len(rows) == len(previous),
            "Nur vollständige Tabellen: " + filename)
    prior = {normalized(r["mannschaft"]): r for r in previous}
    require(len(prior) == len(previous), "Doppelte Mannschaft im Bestand: " + filename)
    seen, ranks, clean = set(), set(), []
    for r in rows:
        require(isinstance(r, dict) and set(r) == TABLE_FIELDS and
                all(isinstance(v, str) and v.strip() for v in r.values()), "Tabellenfelder fehlen: " + filename)
        name = normalized(r["mannschaft"])
        require(name in prior and name not in seen, "Unbekannte oder doppelte Mannschaft: " + r["mannschaft"])
        seen.add(name)
        require(re.fullmatch(r"\d{1,2}", r["rang"]), "Ungültiger Rang")
        rank = int(r["rang"])
        require(1 <= rank <= len(rows) and rank not in ranks, "Doppelter oder ungültiger Rang")
        ranks.add(rank)
        require(all(re.fullmatch(r"\d{1,2}", r[k]) for k in COUNTS), "Ungültige Partien/S/U/N")
        games, wins, draws, losses = (int(r[k]) for k in COUNTS)
        require(games == wins + draws + losses, "Partien stimmen nicht mit S/U/N überein")
        a, b = pair(r["spiele"])
        pair(r["punkte"])
        require(re.fullmatch(r"[+-]?\d{1,3}", r["spieleDifferenz"]) and
                int(r["spieleDifferenz"]) == a-b, "Ungültige Spieledifferenz")
        p = prior[name]
        pa, pb = pair(p["spiele"])
        require(all(int(r[k]) >= int(p[k]) for k in COUNTS) and a >= pa and b >= pb,
                "Älterer oder widersprüchlicher Tabellenstand: " + filename + " / " + r["mannschaft"])
        clean.append({**r, "mannschaft": p["mannschaft"], "rang": str(rank),
                      **{k: str(int(r[k])) for k in COUNTS},
                      "spiele": f"{a}:{b}", "spieleDifferenz": f"{a-b:+d}" if a-b else "0",
                      "punkte": ":".join(map(str, pair(r["punkte"])))})
    require(seen == set(prior) and ranks == set(range(1, len(rows)+1)), "Unvollständige Tabelle")
    return sorted(clean, key=lambda r: int(r["rang"]))


def plan(feed, data_dir=DATA, today=None):
    """Build every change in memory. An invalid batch never writes a file."""
    today = today or date.today().isoformat()
    require(isinstance(feed, dict) and set(feed) == {"schemaVersion", "matches", "tables"} and
            type(feed["schemaVersion"]) is int and feed["schemaVersion"] == 1, "Unbekanntes Importformat")
    matches, tables = feed["matches"], feed["tables"]
    require(isinstance(matches, list) and len(matches) <= 150, "Zu viele Ergebnisse")
    require(isinstance(tables, list) and len(tables) <= 7, "Zu viele Tabellen")
    if not matches and not tables:
        return {}
    team_paths = {t: data_dir / ("spiele" + t + ".json") for t in TEAMS}
    originals = {p: load(p) for p in team_paths.values()}
    summaries = [data_dir / f for f in ("spieleStartseite.json", "startseiteSpiele.json") if (data_dir / f).exists()]
    originals.update({p: load(p) for p in summaries})
    index = {}
    for team, path in team_paths.items():
        for row in originals[path]:
            k = key(row)
            index.setdefault(k, {}).setdefault(team, []).append(row)
    approved = {}
    moves = {}
    destinations = set()
    for item in matches:
        require(isinstance(item, dict) and set(item) in ({"team","datum","heim","gast","ergebnis"}, {"team","datum","heim","gast","ergebnis","previousDatum"})
                and all(isinstance(v, str) and v.strip() for v in item.values()), "Ungültige Begegnung")
        team = item["team"]
        require(team in TEAMS, "Unbekannte Mannschaft")
        k = key(item)
        require(item["datum"] == k[0] and k[0] <= today, "Datum ungültig oder in Zukunft")
        require("ttf laudenbach" in k[1] or "ttf laudenbach" in k[2], "Keine TTF-Begegnung")
        a,b = pair(item["ergebnis"], 2)
        require(0 < a+b and max(a,b) <= 20, "Unplausibles Mannschaftsergebnis")
        result = f"{a}:{b}"
        target = k
        previous = item.get("previousDatum")
        if previous is not None:
            require(previous == game_date(previous) and previous != k[0] and
                    previous <= today and
                    abs((date.fromisoformat(previous)-date.fromisoformat(k[0])).days) <= 30,
                    "Unplausible Terminänderung")
            old_key = (previous, k[1], k[2])
            if old_key in index:
                require(k not in index, "Zieltermin existiert bereits")
                target = old_key
                require(all(not r.get("ergebnis") for rs in index[target].values() for r in rs),
                        "Bereits gespielte Begegnung darf nicht verschoben werden")
                delta_path = data_dir.parent.parent / "content" / "ewige-rangliste" / "delta" / "2026-27.json"
                if delta_path.exists():
                    require(not any(key(e) == old_key for e in load(delta_path).get("begegnungen", [])),
                            "Spielbericht vorhanden: Terminänderung separat prüfen")
                require(target not in moves or moves[target] == k, "Widersprüchliche Terminänderung")
                require(k not in destinations or moves.get(target) == k, "Doppelter Zieltermin")
                moves[target] = k
                destinations.add(k)
            else:
                require(k in index and all(r.get("ergebnis") == result for rs in index[k].values() for r in rs),
                        "Ursprünglicher Termin nicht gefunden")
        hits = index.get(target, {})
        require(team in hits and all(len(v) == 1 for v in hits.values()), "Begegnung nicht eindeutig im Spielplan")
        require(len(hits) == 1 or set(hits) == SHARED, "Begegnung in mehreren unterschiedlichen Mannschaften")
        require(target not in approved or approved[target] == result, "Widersprüchliche Screenshot-Ergebnisse")
        approved[target] = result
    require(not (destinations & set(approved)), "Terminänderung kollidiert mit anderem Ergebnis")
    changes = {}
    for path, rows in originals.items():
        updated = []
        for row in rows:
            entry = dict(row)
            k = key(row)
            if k in approved:
                candidate = approved[k]
                old = str(row.get("ergebnis") or "").strip()
                require(not old or old == candidate, f"Vorhandenes Ergebnis weicht ab: {path.name}: {k}")
                if k in moves:
                    require(not old, "Bereits gespielte Begegnung darf nicht verschoben werden")
                    new_date = date.fromisoformat(moves[k][0])
                    weekdays = ("Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa.", "So.")
                    entry["datum"] = weekdays[new_date.weekday()] + ", " + new_date.strftime("%d.%m.%Y")
                if not old:
                    entry.update(ergebnis=candidate, status="gespielt")
            updated.append(entry)
        if updated != rows:
            if any(key(row) in moves for row in rows):
                updated.sort(key=lambda row: (game_date(row['datum']), str(row.get('uhrzeit', ''))))
            changes[path] = updated
    processed = set()
    for item in tables:
        require(isinstance(item, dict) and set(item) == {"team","rows"} and
                isinstance(item["team"], str) and item["team"] in TEAMS, "Ungültige Tabelle")
        team = item["team"]
        targets = SHARED if team in SHARED else {team}
        require(not (processed & targets), "Doppelte Liga im Import")
        processed.update(targets)
        for t in sorted(targets):
            path = data_dir / ("tabelle" + t + ".json")
            previous = load(path)
            clean = validate_table(item["rows"], previous, path.name)
            if clean != previous:
                changes[path] = clean
    return changes


def apply(input_path=INPUT, data_dir=DATA):
    envelope = load(input_path)
    require(isinstance(envelope, dict) and isinstance(envelope.get("payload"), str), "CMS-Datenblock fehlt")
    payload = envelope["payload"].strip()
    require(len(payload) <= 250_000, "Datenblock zu groß")
    if not payload:
        print("Kein Screenshot-Datenblock vorhanden.")
        return
    changes = plan(json.loads(payload), data_dir)
    assert_manual_corrections(changes, data_dir.parent.parent)
    for path, rows in changes.items():
        path.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Screenshot-Import: {len(changes)} Datendatei(en) geändert.")


if __name__ == "__main__":
    try:
        apply()
    except (ValueError, KeyError, TypeError, OSError) as exc:
        print("FEHLER Screenshot-Import: " + str(exc), file=sys.stderr)
        sys.exit(1)
