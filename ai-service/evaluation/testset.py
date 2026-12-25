"""
Testset laden und prüfen (Anforderung E1).

    python -m evaluation.testset ../data/testset.jsonl            Format prüfen
    python -m evaluation.testset ../data/testset.jsonl --final    zusätzlich 10/10/10 verlangen
"""

import argparse
import json
from collections import Counter
from pathlib import Path

SPLITS = ("dev", "test", "pilot")  # dev = zum Einstellen, test = Hauptexperiment, pilot = Bildfragen
CATEGORIES = ("fakt", "erklaer", "unbeantwortbar")
UNANSWERABLE_TYPES = ("ausserhalb", "unterspezifiziert", "falsche_voraussetzung")
ORIGINS = ("echt", "abgeleitet")
QUESTIONS_PER_CATEGORY = 10


class TestsetError(Exception):
    """Enthält alle gefundenen Fehler, damit man sie auf einmal beheben kann."""
    __test__ = False  # Name beginnt mit "Test", ist aber kein pytest-Test


def check_entry(entry: dict) -> list[str]:
    """Prüft eine Frage und gibt eine Liste von Fehlern zurück (leer = in Ordnung)."""
    errors = []

    def check(condition, message):
        if not condition:
            errors.append(message)

    def is_text(name):
        return isinstance(entry.get(name), str) and entry[name].strip() != ""

    check(is_text("id"), "id fehlt")
    check(is_text("question"), "question fehlt")
    check(is_text("reference_answer"), "reference_answer fehlt")
    check(entry.get("split") in SPLITS, f"split muss {'/'.join(SPLITS)} sein")
    check(entry.get("category") in CATEGORIES, f"category muss {'/'.join(CATEGORIES)} sein")
    check(entry.get("origin") in ORIGINS, f"origin muss {'/'.join(ORIGINS)} sein")
    check(isinstance(entry.get("image_dependent"), bool), "image_dependent muss true oder false sein")
    check(entry.get("split") != "pilot" or entry.get("image_dependent") is True,
          "Pilotfragen brauchen image_dependent: true")
    check(entry.get("split") != "test" or entry.get("image_dependent") is not True,
          "Bildabhängige Fragen gehören in den Split pilot")
    check(entry.get("origin") != "echt" or entry.get("anonymized_checked") is True,
          "Echte Fragen brauchen anonymized_checked: true")

    evidence = entry.get("evidence")
    if entry.get("category") == "unbeantwortbar":
        check(entry.get("unanswerable_type") in UNANSWERABLE_TYPES,
              f"unanswerable_type muss {'/'.join(UNANSWERABLE_TYPES)} sein")
        check(evidence is None, "unbeantwortbare Fragen haben keine evidence")
    else:
        check(entry.get("unanswerable_type") is None, "unanswerable_type nur bei unbeantwortbaren Fragen")
        check(isinstance(evidence, dict) and isinstance(evidence.get("document"), str)
              and type(evidence.get("page")) is int and evidence["page"] >= 1,
              'evidence braucht {"document": "Datei.pdf", "page": 12}')
    return errors


def load_testset(path: Path, final: bool = False) -> list[dict]:
    """Lädt alle Fragen oder bricht mit einer Liste aller Fehler ab."""
    entries, errors, seen_ids, seen_questions = [], [], set(), {}
    for number, line in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), start=1):
        if not line.strip():
            continue
        try:
            entry = json.loads(line)
        except json.JSONDecodeError as error:
            errors.append(f"Zeile {number}: kein gültiges JSON ({error.msg})")
            continue
        if not isinstance(entry, dict):
            errors.append(f"Zeile {number}: muss ein Objekt {{...}} sein")
            continue

        name = f"Zeile {number} ({entry.get('id')})"
        entry_errors = check_entry(entry)
        errors += [f"{name}: {message}" for message in entry_errors]
        if entry_errors:
            continue
        if entry["id"] in seen_ids:
            errors.append(f"{name}: id kommt mehrfach vor")
        seen_ids.add(entry["id"])
        # Dieselbe Frage in dev und test würde das Ergebnis verfälschen.
        question = " ".join(entry["question"].lower().split())
        if question in seen_questions:
            errors.append(f"{name}: gleiche Frage wie {seen_questions[question]}")
        seen_questions[question] = entry["id"]
        entries.append(entry)

    if final and not errors:
        counts = Counter(entry["category"] for entry in entries if entry["split"] == "test")
        errors += [f"Split test: {counts[category]} Fragen '{category}' statt {QUESTIONS_PER_CATEGORY}"
                   for category in CATEGORIES if counts[category] != QUESTIONS_PER_CATEGORY]
    if not entries and not errors:
        errors.append("Datei enthält keine Fragen")
    if errors:
        raise TestsetError("\n".join(errors))
    return entries


def main():
    parser = argparse.ArgumentParser(description="Testset prüfen")
    parser.add_argument("path", type=Path)
    parser.add_argument("--final", action="store_true", help="10/10/10 im Split test verlangen")
    args = parser.parse_args()
    try:
        entries = load_testset(args.path, args.final)
    except (TestsetError, OSError) as error:
        raise SystemExit(f"FEHLER\n{error}")
    for (split, category), count in sorted(Counter((e["split"], e["category"]) for e in entries).items()):
        print(f"{split:6} {category:15} {count}")
    print("OK")


if __name__ == "__main__":
    main()
