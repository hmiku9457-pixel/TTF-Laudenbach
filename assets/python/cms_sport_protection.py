"""Refuse legacy importer writes that conflict with published CMS corrections."""
import json
from pathlib import Path

def assert_manual_corrections(changes, root):
    root = Path(root)
    registry = root / "content/site/sport-overrides.json"
    if not registry.exists():
        return
    config = json.loads(registry.read_text(encoding="utf-8"))
    if config.get("version") != 1 or not isinstance(config.get("overrides"), list):
        raise ValueError("Ungültiges CMS-Korrekturregister")
    by_path = {str(Path(p).resolve()): rows for p, rows in changes.items()}
    for entry in config["overrides"]:
        relative = entry["path"]
        if not relative.startswith("assets/data/"):
            raise ValueError("Ungültiger Schutzpfad")
        path = str((root / relative).resolve())
        if path not in by_path:
            continue
        def row_key(row):
            return row.get("mannschaft") if Path(relative).name.startswith("tabelle") else json.dumps(
                [row.get("datum"), row.get("heim"), row.get("gast")], ensure_ascii=False, separators=(",", ":")
            )
        rows = [r for r in by_path[path] if row_key(r) == entry["key"]]
        if len(rows) != 1 or rows[0].get(entry["field"]) != entry["value"]:
            raise ValueError("CMS-Korrekturkonflikt: " + relative + " / " + entry["field"] + " / " + entry["key"])
