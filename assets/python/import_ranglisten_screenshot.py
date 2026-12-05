#!/usr/bin/env python3
"""Separate, reviewed appearance import. No result or master updates."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from ewige_rangliste import ALIASES, key as name_key, norm, load_active, build, write_json, load_json
from ewige_rangliste_saison import get_season
from config import SPIELPLAENE
from import_assistant_data import key as fixture_key

ROOT = Path(__file__).resolve().parents[2]
INPUT = ROOT / "content/ranglisten-import/aktuell.json"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def canonical(name):
    name = norm(name)
    return ALIASES.get(name_key(name), name)


def player_key(name):
    return name_key(canonical(name))


def token(k):
    return hashlib.sha256(json.dumps(k, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()[:32]


def revision(event):
    return hashlib.sha256(json.dumps(event, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def read_state(root=ROOT, today=None, master_info=None):
    today = today or date.today().isoformat()
    slug, season, start, end = get_season()
    base = root / "content/ewige-rangliste"
    delta_path = base / "delta" / (slug+".json")
    archive_path = base / "saison-archiv" / (slug+".json")
    active, master = master_info or load_active()
    delta = load_json(delta_path) if delta_path.exists() else {"saison":season,"begegnungen":[],"fehler":[]}
    require(delta.get("saison")==season, "Saison des Deltas stimmt nicht")
    archived = load_json(archive_path) if archive_path.exists() else {"saison":season,"begegnungen":[]}
    require(archived.get("saison")==season, "Saison des Archivs stimmt nicht")
    fixtures, events, ids = {}, {}, set()
    for i in range(1,6):
        for row in load_json(root / f"assets/data/spieleHerren{i}.json"):
            k=fixture_key(row)
            if not start<=k[0]<=end or k[0]>today:
                continue
            if k in fixtures:
                require(fixtures[k]["ergebnis"]==row.get("ergebnis"),"Widersprüchliche Ergebnisse im Spielplan")
                fixtures[k]["teams"].append(i)
            else:
                fixtures[k]={"datum":k[0],"heim":row["heim"],"gast":row["gast"],"ergebnis":row.get("ergebnis"),"teams":[i]}
    # Names are accepted only from the master or a previously verified identity.
    people={player_key(p["name"]):{"name":canonical(p["name"]),"ids":set(),"teams":set(),"master":True}
            for p in master.values()}
    roster=load_json(root / "assets/data/spielerHerren.json")
    for team, players in roster.items():
        for p in players:
            n=canonical(p["name"]); k=player_key(n)
            entry=people.setdefault(k,{"name":n,"ids":set(),"teams":set(),"master":False})
            entry["teams"].add(team)
    # IDs from other seasons are also useful, but never invent an ID from a name.
    files=list((base/"delta").glob("*.json"))+list((base/"saison-archiv").glob("*.json"))
    for file in files:
        for event in load_json(file).get("begegnungen",[]):
            for p in event["spieler"]:
                n=canonical(p if isinstance(p,str) else p["name"])
                e=people.setdefault(player_key(n),{"name":n,"ids":set(),"teams":set(),"master":False})
                if isinstance(p,dict) and p.get("personId"):
                    pid=str(p["personId"])
                    require(re.fullmatch(r"\d{1,25}",pid), "Ungültige vorhandene Personen-ID")
                    e["ids"].add(pid)
    owners={}
    for k,e in people.items():
        for pid in e["ids"]: owners.setdefault(pid,set()).add(k)
    for k,e in people.items():
        e["eligible"]=(e["master"] or bool(e["ids"])) and len(e["ids"])<=1 and all(len(owners[pid])==1 for pid in e["ids"])
    for source, rows in (("archiv",archived["begegnungen"]),("delta",delta["begegnungen"])):
        for event in rows:
            k=fixture_key(event); eid=str(event["id"])
            require(k not in events and eid not in ids, "Doppelter Spielbericht im Ranglistenbestand")
            events[k]=(source,event);ids.add(eid)
    return {"season":season,"slug":slug,"start":start,"end":end,"today":today,"cutoff":active["stichtag"],"fixtures":fixtures,"events":events,"people":people,"delta":delta,"delta_path":delta_path}


def public_view(state):
    rows=[]
    for k,g in sorted(state["fixtures"].items()):
        entry=state["events"].get(k)
        status="erfasst" if entry else "master" if k[0]<=state["cutoff"] else "fehlt" if g["ergebnis"] else "ergebnis-fehlt"
        editable=False
        rev=None
        if entry and entry[0]=="delta" and k[0]>state["cutoff"]:
            event=entry[1]
            editable=event.get("quelle",{}).get("typ")=="nutzer-screenshot" and str(event["id"]).startswith("reviewed-")
            if editable: rev=revision(event)
        rows.append({**g,"key":token(k),"status":status,"editable":editable,"revision":rev})
    links={str(i):next((p["url"] for p in SPIELPLAENE if p["id"]==f"spieleHerren{i}"),None) for i in range(1,6)}
    return {"schemaVersion":1,"saison":state["season"],"masterStichtag":state["cutoff"],"begegnungen":rows,"spielplanLinks":links,
            "spieler":[{"name":e["name"],"teams":sorted(e["teams"]),"eligible":e["eligible"]}
                       for e in sorted(state["people"].values(),key=lambda e:e["name"].casefold())]}


def plan(feed,state):
    require(isinstance(feed,dict) and set(feed)=={"schemaVersion","saison","reports"} and
            type(feed["schemaVersion"]) is int and feed["schemaVersion"]==1 and feed["saison"]==state["season"],"Unbekanntes Importformat oder falsche Saison")
    reports=feed["reports"]
    require(isinstance(reports,list) and len(reports)<=100,"Zu viele Spielberichte")
    events=dict(state["events"])
    by_token={token(k):k for k in state["fixtures"]}
    seen=set()
    changed=False
    for report in reports:
        require(isinstance(report,dict) and set(report)=={"key","players","confirmed","revision"} and report["confirmed"] is True,
                "Unbestätigter oder ungültiger Spielbericht")
        ident=report["key"]
        require(isinstance(ident,str) and ident in by_token and ident not in seen,"Unbekannte oder doppelte Begegnung")
        seen.add(ident);k=by_token[ident];g=state["fixtures"][k]
        require(state["cutoff"]<k[0]<=state["today"] and re.fullmatch(r"\d{1,2}:\d{1,2}",str(g["ergebnis"] or "")),
                "Nur abgeschlossene Erwachsenenbegegnungen nach Masterstichtag")
        names=report["players"]
        require(isinstance(names,list) and 3<=len(names)<=12 and all(isinstance(n,str) and n.strip() for n in names),
                "3–12 tatsächlich eingesetzte TTF-Spieler erforderlich")
        is_internal=all(side.casefold().startswith("ttf laudenbach") for side in (g["heim"],g["gast"]))
        require(is_internal or len(names)<=6, "Mehr als sechs TTF-Spieler: Sonderfall separat prüfen")
        selected={}
        for n in names:
            pk=player_key(n);e=state["people"].get(pk)
            require(e is not None and e["eligible"] and pk not in selected,"Unbekannter, mehrdeutiger oder doppelter Spieler: "+n)
            selected[pk]={"name":e["name"],"personId":next(iter(e["ids"]),None)}
        players=[selected[pk] for pk in sorted(selected)]
        existing=events.get(k)
        if existing:
            source,old=existing
            old_keys={player_key(p if isinstance(p,str) else p["name"]) for p in old["spieler"]}
            if old_keys==set(selected): continue
            require(source=="delta" and str(old["id"]).startswith("reviewed-") and
                    old.get("quelle",{}).get("typ")=="nutzer-screenshot" and report["revision"]==revision(old),
                    "Spielbericht bereits erfasst oder inzwischen geändert: "+g["heim"]+" – "+g["gast"])
        else:
            require(report["revision"] is None,"Vorhandener Bericht fehlt inzwischen")
        event={"id":"reviewed-"+ident,"datum":k[0],"heim":g["heim"],"gast":g["gast"],"spieler":players,
               "quelle":{"typ":"nutzer-screenshot","beschreibung":"Redaktionell bestätigte Aufstellung aus Spielbericht (OCR oder manuelle Auswahl)"}}
        events[k]=("delta",event);changed=True
    if not changed: return None
    delta=dict(state["delta"])
    delta["begegnungen"]=sorted((e for source,e in events.values() if source=="delta"),key=lambda e:(e["datum"],str(e["id"])))
    # Recompute outstanding report gaps from fixtures, preserving unrelated errors.
    delta["fehler"]=[e for e in delta.get("fehler",[]) if e.get("typ")!="bericht"]
    for k,g in sorted(state["fixtures"].items()):
        if k[0]<=state["cutoff"] or k in events: continue
        delta["fehler"].append({"typ":"bericht","datum":k[0],"mannschaft":"spieleHerren"+str(g["teams"][0]),
                                "meldung":"Bestätigte TTF-Aufstellung aus Spielbericht fehlt." if g["ergebnis"] else "Ergebnis oder TTF-Aufstellung noch nicht verifiziert."})
    delta["zuletztGeprueft"]=datetime.now(timezone.utc).isoformat(timespec="seconds")
    # Do not advance certified coverage from a screenshot submission alone.
    return delta


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--public-output",type=Path)
    args=parser.parse_args()
    state=read_state()
    if args.public_output:
        write_json(args.public_output,public_view(state))
        return
    envelope=load_json(INPUT)
    payload=envelope.get("payload")
    require(isinstance(payload,str) and len(payload)<=250000,"Ungültiger CMS-Datenblock")
    if not payload.strip():
        print("Kein Ranglisten-Datenblock vorhanden.");return
    delta=plan(json.loads(payload),state)
    if delta is not None:
        write_json(state["delta_path"],delta)
        build()
    print("Ranglisten-Import geprüft; "+("Delta aktualisiert." if delta is not None else "keine Änderung."))


if __name__=="__main__":
    main()
