"""Macht aus dem Protokoll eines Laufs Ergebnistabelle und blinde Bewertungsbögen."""

import csv
import random
import re
import secrets
from collections import defaultdict
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from openpyxl.worksheet.datavalidation import DataValidation

from .metrics import evidence_rank, maximum, median, mrr, percentile_95, recall_at_3

# --- Ergebnistabelle ---


def summarize(answers: list[dict], questions: list[dict]) -> list[dict]:
    """Eine Zeile je Konfiguration."""
    by_id = {question["id"]: question for question in questions}
    groups = defaultdict(list)
    for answer in answers:
        groups[answer["config_id"]].append(answer)
    return [{"config_id": config_id, **_summarize_config(group, by_id)} for config_id, group in groups.items()]


def _summarize_config(answers: list[dict], questions: dict[str, dict]) -> dict:
    uses_retrieval = answers[0]["params"]["retrieval"]
    first = [a for a in answers if a["repetition"] == 1]
    answerable = [a for a in first if questions[a["question_id"]]["evidence"]]
    unanswerable = [a for a in first if not questions[a["question_id"]]["evidence"]]
    ranks = {a["question_id"]: evidence_rank(a, questions[a["question_id"]]["evidence"])
             for a in answerable} if uses_retrieval else {}
    refused = [a for a in answerable if a["refusal_trigger"] != "none"]

    return {
        "fragen": len(first),
        "recall_at_3": recall_at_3(list(ranks.values())),
        "mrr": mrr(list(ranks.values())),
        "latenz_median_ms": median([a["timing_ms"]["total"] for a in answers]),
        "latenz_p95_ms": percentile_95([a["timing_ms"]["total"] for a in answers]),
        "tokens_pro_s_median": median([a["tokens_per_second"] for a in answers]),
        "vram_spitze_mb": maximum([a["gpu_mem_peak_mb"] for a in answers]),
        "modell_vram_mb": maximum([a["model_vram_mb"] for a in answers]),
        "cpu_offload": any(a["cpu_offload"] for a in answers),
        # Nur automatisch erkannte Verweigerungen. Frei formulierte zählen erst bei der Bewertung durch Menschen.
        "verweigert_unbeantwortbar": len([a for a in unanswerable if a["refusal_trigger"] != "none"]),
        "unbeantwortbar": len(unanswerable),
        "fehlverweigert_mit_evidenz": len([a for a in refused if ranks.get(a["question_id"])]) if ranks else None,
        "fehlverweigert_ohne_evidenz": len([a for a in refused if not ranks.get(a["question_id"])]) if ranks else None,
        "fehlverweigert": len(refused),
        "beantwortbar": len(answerable),
        "ausloeser_schwellenwert": len([a for a in first if a["refusal_trigger"] == "threshold"]),
        "ausloeser_prompt": len([a for a in first if a["refusal_trigger"] == "prompt"]),
        "antworten_ohne_quelle": len([a for a in first if a["refusal_trigger"] == "none" and not a["sources"]])
        if uses_retrieval else None,
        "abgeschnitten": len([a for a in answers if a["finish_reason"] == "length"]),
        "abweichende_wiederholungen": _count_changed(answers),
    }


def _count_changed(answers: list[dict]) -> int | None:
    """Bei wie vielen Fragen kam in den Wiederholungen nicht immer derselbe Text?"""
    texts = defaultdict(list)
    for answer in answers:
        texts[answer["question_id"]].append(answer["answer"])
    if all(len(group) < 2 for group in texts.values()):
        return None  # nicht gemessen
    return sum(len(set(group)) > 1 for group in texts.values())


def _write_tables(rows: list[dict], run_dir: Path):
    if not rows:
        (run_dir / "results.md").write_text("Keine Antworten vorhanden.\n", encoding="utf-8")
        return
    with (run_dir / "results.csv").open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)

    # In Markdown gedreht: Kennzahlen untereinander, Konfigurationen nebeneinander.
    def show(value):
        if value is None:
            return "–"
        if isinstance(value, bool):
            return "ja" if value else "nein"
        return f"{value:.3f}".rstrip("0").rstrip(".") if isinstance(value, float) else str(value)

    lines = ["| Kennzahl | " + " | ".join(row["config_id"] for row in rows) + " |", "| --- |" + " --- |" * len(rows)]
    lines += [f"| {name} | " + " | ".join(show(row[name]) for row in rows) + " |" for name in list(rows[0])[1:]]
    (run_dir / "results.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


# --- Bewertungsbögen ---

COLUMNS = ["item_id", "question", "reference_answer", "evidence_text", "answer", "korrektheit", "quellentreue",
           "korrekte_verweigerung", "fehlverweigerung", "kommentar"]
WIDTHS = [10, 35, 45, 60, 60, 14, 14, 22, 18, 30]
CHOICES = {"korrektheit": "richtig,teilweise,falsch", "quellentreue": "ja,nein",
           "korrekte_verweigerung": "ja,nein", "fehlverweigerung": "ja,nein"}
NOT_APPLICABLE = "entfällt"

# Verrät, dass das Modell Kursmaterial hatte. Solche Antworten werden im Schlüssel markiert, nicht verändert.
REVEALING = re.compile(r"kursmaterial|kontext|unterlagen|vorlesungsfolie|laut (dem )?(text|material)", re.IGNORECASE)


def strip_sources(text: str) -> str:
    """Entfernt Quellenangaben, weil sie die Bedingung verraten."""
    text = re.sub(r"(?im)^\W*(quellen?|sources?)\W*:.*$", "", text)
    text = re.sub(r"[(\[][^()\[\]]*\b(Seite|Folie|S\.)\s*\d+[^()\[\]]*[)\]]", "", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def _evidence_text(question: dict, chunks: list[dict]) -> str:
    evidence = question["evidence"]
    if not evidence:
        return "(keine, Frage ist mit dem Material nicht beantwortbar)"
    text = "\n".join(c["content"] for c in chunks
                     if c["title"] == evidence["document"] and c["page_number"] == evidence["page"])
    return f"{evidence['document']}, Seite/Folie {evidence['page']}\n{text or '(kein Text auf dieser Seite, bitte Original ansehen)'}"


def _write_sheet(items: list[dict], path: Path):
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Bewertung"
    sheet.append(COLUMNS)
    for item in items:
        answerable = item["answerable"]
        values = [item["item_id"], item["question"], item["reference_answer"], item["evidence_text"], item["answer"],
                  None if answerable else NOT_APPLICABLE, None if answerable else NOT_APPLICABLE,
                  NOT_APPLICABLE if answerable else None, None if answerable else NOT_APPLICABLE, None]
        sheet.append([None] * len(COLUMNS))
        for column, value in enumerate(values, start=1):
            cell = sheet.cell(sheet.max_row, column)
            if value is not None:
                # Als Text speichern: Eine Antwort, die mit "=" beginnt, wäre sonst eine Excel-Formel.
                cell.value = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", value)
                cell.data_type = "s"
            cell.alignment = Alignment(wrap_text=True, vertical="top")

    for index, (name, width) in enumerate(zip(COLUMNS, WIDTHS), start=1):
        letter = sheet.cell(1, index).column_letter
        sheet.column_dimensions[letter].width = width
        sheet.cell(1, index).font = Font(bold=True)
        if name in CHOICES:
            rule = DataValidation(type="list", formula1=f'"{CHOICES[name]},{NOT_APPLICABLE}"', showErrorMessage=True)
            sheet.add_data_validation(rule)
            rule.add(f"{letter}2:{letter}{len(items) + 1}")
    sheet.freeze_panes = "B2"
    workbook.save(path)


def write_report(answers: list[dict], questions: list[dict], chunks: list[dict], run_dir: Path, rating_dir: Path):
    _write_tables(summarize(answers, questions), run_dir)

    by_id = {question["id"]: question for question in questions}
    items, key = [], []
    for answer in answers:
        if answer["repetition"] != 1:  # Wiederholungen dienen nur der Stabilitätsmessung.
            continue
        question = by_id[answer["question_id"]]
        item_id = secrets.token_hex(4)  # zufällig, verrät nichts über Reihenfolge oder Konfiguration
        cleaned = strip_sources(answer["answer"])
        items.append({"item_id": item_id, "question": question["question"], "answer": cleaned,
                      "reference_answer": question["reference_answer"], "answerable": question["evidence"] is not None,
                      "evidence_text": _evidence_text(question, chunks)})
        key.append({"item_id": item_id, "config_id": answer["config_id"], "question_id": answer["question_id"],
                    "quelle_entfernt": cleaned != answer["answer"].strip(),
                    "verraet_bedingung": bool(REVEALING.search(cleaned))})
    if not items:
        return

    rating_dir.mkdir(parents=True)
    for rater in (1, 2):
        random.shuffle(items)  # eigene Reihenfolge je Rater
        _write_sheet(items, rating_dir / f"bewertungsbogen_rater{rater}.xlsx")

    # Der Schlüssel liegt absichtlich nicht bei den Bögen. Erst nach der Bewertung öffnen.
    with (run_dir / "key.csv").open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=key[0].keys())
        writer.writeheader()
        writer.writerows(key)
