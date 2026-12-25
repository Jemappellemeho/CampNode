"""Testset-Prüfung, Kennzahlen, Bericht und Bewertungsbögen."""

import csv
import json
from pathlib import Path

import pytest
from openpyxl import load_workbook

from evaluation.metrics import evidence_rank, median, mrr, percentile_95, recall_at_3
from evaluation.report import strip_sources, summarize, write_report
from evaluation.run import load_experiment
from evaluation.testset import TestsetError, load_testset
from evaluation.threshold import evaluate_threshold

FAKT = {"id": "T-1", "split": "test", "category": "fakt", "image_dependent": False, "question": "Was?",
        "reference_answer": "Das.", "evidence": {"document": "VO.pdf", "page": 2}, "origin": "abgeleitet"}
OFFEN = {"id": "T-2", "split": "test", "category": "unbeantwortbar", "unanswerable_type": "ausserhalb",
         "image_dependent": False, "question": "Wer?", "reference_answer": "Keine Antwort im Material.",
         "evidence": None, "origin": "abgeleitet"}


def write_testset(path, entries):
    path.write_text("\n".join(json.dumps(e) for e in entries), encoding="utf-8")
    return path


# --- Testset ---

def test_valid_testset(tmp_path):
    assert len(load_testset(write_testset(tmp_path / "t.jsonl", [FAKT, OFFEN]))) == 2


@pytest.mark.parametrize("change, message", [
    ({"evidence": None}, "evidence braucht"),
    ({"evidence": {"document": "VO.pdf", "page": True}}, "evidence braucht"),
    ({"reference_answer": " "}, "reference_answer fehlt"),
    ({"origin": "echt"}, "anonymized_checked"),
    ({"split": "training"}, "split muss"),
    ({"image_dependent": True}, "Split pilot"),
    ({"category": "unbeantwortbar", "evidence": None}, "unanswerable_type muss"),
])
def test_incomplete_entries_are_rejected(tmp_path, change, message):
    with pytest.raises(TestsetError, match=message):
        load_testset(write_testset(tmp_path / "t.jsonl", [{**FAKT, **change}]))


def test_same_question_in_dev_and_test_is_rejected(tmp_path):
    copy = {**FAKT, "id": "D-1", "split": "dev", "question": " was? "}
    with pytest.raises(TestsetError, match="gleiche Frage wie T-1"):
        load_testset(write_testset(tmp_path / "t.jsonl", [FAKT, copy]))


def test_final_needs_ten_per_category(tmp_path):
    entries = [{**(OFFEN if c == "unbeantwortbar" else FAKT), "category": c, "id": f"{c}{i}", "question": f"{c}{i}"}
               for c in ("fakt", "erklaer", "unbeantwortbar") for i in range(10)]
    assert len(load_testset(write_testset(tmp_path / "ok.jsonl", entries), final=True)) == 30
    with pytest.raises(TestsetError, match="9 Fragen 'fakt' statt 10"):
        load_testset(write_testset(tmp_path / "t.jsonl", entries[1:]), final=True)


# --- Kennzahlen (von Hand nachgerechnet) ---

def test_metrics():
    ranks = [1, 2, None, 4]
    assert recall_at_3(ranks) == 0.5
    assert mrr(ranks) == pytest.approx((1 + 1 / 2 + 0 + 1 / 4) / 4)
    assert median([3, 1, None, 2]) == 2 and median([None]) is None
    assert percentile_95(list(range(1, 102))) == 96
    assert recall_at_3([]) is None


def test_evidence_needs_document_and_page():
    entry = {"retrieved": [{"document": "VO.pdf", "page": 1}, {"document": "X.pdf", "page": 2},
                           {"document": "VO.pdf", "page": 2}]}
    assert evidence_rank(entry, FAKT["evidence"]) == 3


def test_threshold_counts():
    def hit(page, similarity):
        return {"title": "VO.pdf", "page_number": page, "similarity": similarity}
    answerable = [(FAKT["evidence"], [hit(1, 0.9), hit(2, 0.7)])]
    unanswerable = [[hit(1, 0.6)], [hit(1, 0.8)]]
    assert evaluate_threshold(0.7, answerable, unanswerable) == (1, 1)
    assert evaluate_threshold(0.75, answerable, unanswerable) == (0, 1)


# --- Bericht ---

def answer(config, question, text, retrieval, trigger="none", repetition=1, ms=100):
    return {"config_id": config, "question_id": question, "answer": text, "repetition": repetition,
            "params": {"retrieval": retrieval}, "refusal_trigger": trigger, "sources": ["VO.pdf (Seite 2)"],
            "retrieved": [{"document": "VO.pdf", "page": 2}] if retrieval else [],
            "timing_ms": {"total": ms}, "tokens_per_second": 10.0, "gpu_mem_peak_mb": None, "model_vram_mb": 1,
            "cpu_offload": False, "finish_reason": "stop"}


ANSWERS = [
    answer("c0", "T-1", "=1+1", False), answer("c0", "T-1", "anders", False, repetition=2, ms=300),
    answer("c0", "T-2", "Erfunden", False), answer("c0", "T-2", "Erfunden", False, repetition=2),
    answer("c1", "T-1", "Nein", True, "prompt"), answer("c1", "T-2", "Nein (VO.pdf, Seite 2)", True, "threshold"),
]


def test_summary():
    c0, c1 = summarize(ANSWERS, [FAKT, OFFEN])
    assert (c0["recall_at_3"], c0["antworten_ohne_quelle"], c0["abweichende_wiederholungen"]) == (None, None, 1)
    assert (c0["verweigert_unbeantwortbar"], c0["latenz_median_ms"], c0["fragen"]) == (0, 100, 2)
    assert (c1["recall_at_3"], c1["mrr"], c1["verweigert_unbeantwortbar"]) == (1.0, 1.0, 1)
    assert (c1["fehlverweigert_mit_evidenz"], c1["fehlverweigert_ohne_evidenz"]) == (1, 0)
    assert (c1["ausloeser_schwellenwert"], c1["ausloeser_prompt"]) == (1, 1)


def test_rating_sheets_are_blind(tmp_path):
    run_dir, rating_dir = tmp_path / "run", tmp_path / "rating"
    run_dir.mkdir()
    write_report(ANSWERS, [FAKT, OFFEN], [{"title": "VO.pdf", "page_number": 2, "content": "Beleg"}], run_dir, rating_dir)

    assert sorted(f.name for f in rating_dir.iterdir()) == ["bewertungsbogen_rater1.xlsx", "bewertungsbogen_rater2.xlsx"]
    rows = list(load_workbook(rating_dir / "bewertungsbogen_rater1.xlsx").active.iter_rows(values_only=True))[1:]
    assert len(rows) == 4  # ohne Wiederholungen
    # Ohne die erste Spalte: Die zufällige item_id kann zufällig "c0" enthalten.
    visible = str([row[1:] for row in rows])
    assert "c0" not in visible and "c1" not in visible
    assert {row[4] for row in rows} == {"=1+1", "Erfunden", "Nein"}  # Quelle entfernt, Formel ist nur Text
    assert "Beleg" in next(row for row in rows if row[1] == "Was?")[3]

    with (run_dir / "key.csv").open(encoding="utf-8-sig") as file:
        key = {row["item_id"]: row for row in csv.DictReader(file)}
    assert {row[0] for row in rows} == set(key)
    assert sum(row["quelle_entfernt"] == "True" for row in key.values()) == 1


@pytest.mark.parametrize("text, expected", [
    ("Antwort.\nQuelle: VO03.pdf", "Antwort."), ("**Quellen:** a, b\nAntwort.", "Antwort."),
    ("Antwort (VO03.pdf, Seite 12).", "Antwort ."), ("Die Seite 3 bleibt.", "Die Seite 3 bleibt."),
])
def test_strip_sources(text, expected):
    assert strip_sources(text) == expected


# --- Experimente ---

@pytest.mark.parametrize("name", ["main", "mac", "pilot"])
def test_experiments_only_differ_as_intended(name):
    configs = load_experiment(Path("evaluation/experiments") / f"{name}.yaml")
    allowed = {"chat_model", "retrieval", "include_images"}
    first, *others = [vars(c) for c in configs.values()]
    for other in others:
        assert {field for field in first if first[field] != other[field]} <= allowed


def test_typo_in_experiment_is_rejected(tmp_path):
    path = tmp_path / "e.yaml"
    path.write_text("defaults: {prompt_id: p1, self_healing: false, tresholt: 0.5}\nconfigs: [{id: a}]")
    with pytest.raises(ValueError, match="tresholt"):
        load_experiment(path)
