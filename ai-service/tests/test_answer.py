"""Ablauf einer Frage, ohne Datenbank und ohne echtes Modell."""

import json

from conftest import FakeStore

from app import rag, run_log

CHUNK = {"id": "c1", "title": "VO01", "page_number": 4, "content": "Licht", "similarity": 0.9}


def test_answer_format_is_unchanged(use_store):
    use_store(FakeStore([CHUNK]))
    assert rag.answer_question("kurs", "Frage?") == {"answer": "Testantwort", "sources": ["VO01 (Seite 4)"]}


def test_no_material_returns_fixed_answer(use_store):
    use_store(FakeStore())
    assert rag.answer_question("kurs", "Frage?") == {"answer": rag.NO_MATERIAL_ANSWER, "sources": []}


def test_self_healing_ingests_topics(use_store, log_dir):
    store = use_store(FakeStore(topics=[{"name": "Biologie", "content": "Licht"}, {"name": "Leer", "content": None}]))
    assert rag.answer_question("kurs", "Frage?", run_id="r1")["answer"] == "Testantwort"
    assert [title for _, title, _ in store.documents] == ["Biologie"]
    assert json.loads((log_dir / "r1/answers.jsonl").read_text())["self_healing_used"] is True


def test_log_is_complete(use_store, log_dir, monkeypatch):
    info = {"model_digest": "abc", "quantization": "Q4_K_M", "server_version": "1"}
    monkeypatch.setattr(run_log, "get_model_info", lambda model: info)
    use_store(FakeStore([CHUNK]))
    rag.answer_question("kurs", "Größe?", run_id="r1", config_id="c1", question_id="T-1")
    rag.answer_question("kurs", "Zweite?", run_id="r1")

    lines = (log_dir / "r1/answers.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2
    entry = json.loads(lines[0])
    assert (entry["run_id"], entry["config_id"], entry["question_id"]) == ("r1", "c1", "T-1")
    assert entry["question"] == "Größe?"
    assert entry["model"] == "test-chat" and entry["model_digest"] == "abc" and entry["quantization"] == "Q4_K_M"
    assert entry["params"] == {"temperature": 0.3, "top_k": 3}
    assert entry["retrieved"] == [{"chunk_id": "c1", "document": "VO01", "page": 4, "similarity": 0.9}]
    assert entry["git_commit"] and entry["timing_ms"]["total"] >= 0


def test_log_is_off_by_default(use_store, monkeypatch):
    def fail(model):
        raise AssertionError("Protokoll darf nicht laufen")
    monkeypatch.setattr(run_log, "get_model_info", fail)
    use_store(FakeStore([CHUNK]))
    rag.answer_question("kurs", "Frage?")


def test_answer_survives_broken_log(use_store, monkeypatch, tmp_path, capsys):
    blocker = tmp_path / "datei"
    blocker.write_text("kein Ordner")
    monkeypatch.setattr(run_log, "RUN_LOG_DIR", str(blocker))
    use_store(FakeStore([CHUNK]))
    assert rag.answer_question("kurs", "Frage?")["answer"] == "Testantwort"
    assert "Protokoll konnte nicht geschrieben werden" in capsys.readouterr().out
