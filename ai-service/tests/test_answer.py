"""Ablauf einer Frage, ohne Datenbank und ohne echtes Modell."""

import json

import pytest
from conftest import FakeStore

from app import rag, run_log
from app.prompts import ANSWER_PROMPT, NO_MATERIAL_ANSWER, REFUSAL_SENTENCE
from app.settings import RagSettings


def chunk(id, similarity=0.9, page=4, title="VO01.pdf", content="Licht ist hell"):
    return {"id": id, "title": title, "page_number": page, "page_kind": "Seite",
            "content": content, "similarity": similarity}


C0 = RagSettings(prompt_id="p1", retrieval=False, self_healing=False)
C1 = RagSettings(prompt_id="p1", self_healing=False)


# --- Bisheriger Betrieb ---

def test_default_settings_keep_old_behavior(use_store):
    calls = use_store(FakeStore([chunk("a"), chunk("b")]))
    result = rag.answer_question("kurs", "Frage?")
    assert (result["answer"], result["sources"]) == ("Testantwort", ["VO01.pdf (Seite 4)"])
    assert calls[0] == [
        {"role": "system", "content": "You are a helpful learning assistant."},
        {"role": "user", "content": ANSWER_PROMPT.format(context="Licht ist hell\n\nLicht ist hell", question="Frage?")},
    ]


def test_default_without_material(use_store):
    calls = use_store(FakeStore())
    result = rag.answer_question("kurs", "Frage?")
    assert (result["answer"], result["sources"], calls) == (NO_MATERIAL_ANSWER, [], [])


def test_self_healing_can_be_switched_off(use_store):
    topics = [{"name": "Biologie", "content": "Licht"}, {"name": "Leer", "content": None}]
    store = FakeStore(topics=topics)
    use_store(store)
    result = rag.answer_question("kurs", "Frage?")
    assert store.documents == ["Biologie"] and result["self_healing_used"]
    assert result["sources"] == ["Biologie"]  # keine Seite bekannt, also auch keine nennen

    store = FakeStore(topics=topics)
    use_store(store)
    rag.answer_question("kurs", "Frage?", C1)
    assert store.documents == []


# --- C0 und C1 ---

def test_c0_never_searches(use_store):
    store = FakeStore([chunk("a")])
    store.search = lambda *args: pytest.fail("C0 darf nicht suchen")
    calls = use_store(store)
    result = rag.answer_question("kurs", "Frage?", C0)
    assert result["retrieved"] == [] and result["sources"] == []
    assert "Kursmaterial" not in str(calls)


def test_c1_adds_only_the_context_to_c0(use_store):
    calls = use_store(FakeStore([chunk("a")]))
    rag.answer_question("kurs", "Frage?", C0)
    rag.answer_question("kurs", "Frage?", C1)
    (c0_system, _), (c1_system, c1_user) = calls
    assert c1_system["content"].startswith(c0_system["content"])
    assert "Licht ist hell" in c1_user["content"]


# --- Verweigerung ---

def test_threshold_removes_weak_chunks(use_store):
    calls = use_store(FakeStore([chunk("a", 0.8, page=1), chunk("b", 0.4, page=2)]))
    result = rag.answer_question("kurs", "Frage?", RagSettings(prompt_id="p1", threshold=0.5))
    assert result["used_ids"] == ["a"] and len(result["retrieved"]) == 2
    assert result["sources"] == ["VO01.pdf (Seite 1)"] and result["refusal_trigger"] == "none"
    assert len(calls) == 1


@pytest.mark.parametrize("chunks, answer, settings, trigger, model_calls", [
    ([chunk("a", 0.4)], "egal", RagSettings(prompt_id="p1", threshold=0.5), "threshold", 0),
    ([], "egal", C1, "no_chunks", 0),
    ([chunk("a")], REFUSAL_SENTENCE, C1, "prompt", 1),
    ([chunk("a")], f'"{REFUSAL_SENTENCE}"', C1, "prompt", 1),
])
def test_refusal_triggers(use_store, chunks, answer, settings, trigger, model_calls):
    calls = use_store(FakeStore(chunks), answer)
    result = rag.answer_question("kurs", "Frage?", settings)
    assert result["refusal_trigger"] == trigger and REFUSAL_SENTENCE in result["answer"]
    assert result["sources"] == [] and len(calls) == model_calls


def test_threshold_needs_similarity(use_store):
    use_store(FakeStore([chunk("a", similarity=None)]))
    with pytest.raises(RuntimeError, match="Ähnlichkeit"):
        rag.answer_question("kurs", "Frage?", RagSettings(threshold=0.5))


# --- Protokoll ---

def test_log_is_complete(use_store, log_dir, monkeypatch):
    info = {"model_digest": "abc", "quantization": "Q4_K_M", "server_version": "1"}
    monkeypatch.setattr(run_log, "get_model_info", lambda model: info)
    use_store(FakeStore([chunk("a", 0.9), chunk("b", 0.1)]))
    settings = RagSettings(prompt_id="p1", threshold=0.5, seed=42, num_predict=100)
    rag.answer_question("kurs", "Größe?", settings, run_id="r1", config_id="c1", question_id="T-1")
    rag.answer_question("kurs", "Zweite?", settings, run_id="r1")

    lines = (log_dir / "r1/answers.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2
    entry = json.loads(lines[0])
    assert (entry["run_id"], entry["config_id"], entry["question_id"]) == ("r1", "c1", "T-1")
    assert entry["question"] == "Größe?" and entry["model_digest"] == "abc" and entry["quantization"] == "Q4_K_M"
    assert entry["params"]["seed"] == 42 and entry["params"]["threshold"] == 0.5
    assert [(c["chunk_id"], c["used"]) for c in entry["retrieved"]] == [("a", True), ("b", False)]
    assert entry["refusal_trigger"] == "none" and entry["tokens"] == {"prompt": 10, "completion": 5}
    assert entry["git_commit"] and entry["timing_ms"]["total"] >= 0


def test_log_is_off_by_default(use_store, monkeypatch):
    monkeypatch.setattr(run_log, "get_model_info", lambda model: pytest.fail("Protokoll darf nicht laufen"))
    use_store(FakeStore([chunk("a")]))
    rag.answer_question("kurs", "Frage?")


def test_answer_survives_broken_log(use_store, monkeypatch, tmp_path, capsys):
    blocker = tmp_path / "datei"
    blocker.write_text("kein Ordner")
    monkeypatch.setattr(run_log, "RUN_LOG_DIR", str(blocker))
    use_store(FakeStore([chunk("a")]))
    assert rag.answer_question("kurs", "Frage?")["answer"] == "Testantwort"
    assert "Protokoll konnte nicht geschrieben werden" in capsys.readouterr().out
