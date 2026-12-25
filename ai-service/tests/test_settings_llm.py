"""Einstellungen aus Umgebungsvariablen und Aufrufe an die Modelle."""

from types import SimpleNamespace

import pytest

from app import llm
from app.settings import RagSettings


def test_values_come_from_environment(monkeypatch):
    for name, value in {"AI_CHAT_MODEL": "m", "TOP_K": "5", "THRESHOLD": "0.6", "RETRIEVAL": "false",
                        "PROMPT_ID": "p1", "CHUNK_SIZE_WORDS": "80", "AI_EMBED_MODEL": "bge-m3"}.items():
        monkeypatch.setenv(name, value)
    settings = RagSettings.from_env()
    assert (settings.chat_model, settings.top_k, settings.threshold, settings.retrieval) == ("m", 5, 0.6, False)
    assert settings.index_id == "bge-m3|plain|80w"


@pytest.mark.parametrize("name, value", [("TOP_K", "drei"), ("RETRIEVAL", "vielleicht"), ("THRESHOLD", "7"),
                                         ("TOP_K", "0"), ("PROMPT_ID", "p99"), ("RETRIEVAL", "false")])
def test_bad_values_are_rejected(monkeypatch, name, value):
    monkeypatch.setenv(name, value)
    with pytest.raises(ValueError):
        RagSettings.from_env()


def test_embedding_prefix():
    settings = RagSettings(embed_model="nomic-embed-text:latest", embed_prefix=True)
    assert settings.embedding_input("a\nb", is_question=False) == "search_document: a b"
    assert settings.embedding_input("a", is_question=True) == "search_query: a"
    assert RagSettings().embedding_input("a", is_question=True) == "a"
    with pytest.raises(ValueError):
        RagSettings(embed_model="bge-m3", embed_prefix=True).embedding_input("a", True)


def test_ollama_request_and_measurements(monkeypatch):
    sent = {}

    def fake_post(path, body):
        sent.update(body, path=path)
        return {"message": {"content": "Hallo"}, "done_reason": "stop", "prompt_eval_count": 7, "eval_count": 20,
                "eval_duration": 2_000_000_000, "load_duration": 5_000_000}

    monkeypatch.setattr(llm, "LLM_API", "ollama")
    monkeypatch.setattr(llm, "ollama_post", fake_post)
    result = llm.chat([], RagSettings(temperature=0, seed=42, num_ctx=4096))
    assert sent["options"] == {"temperature": 0, "seed": 42, "num_ctx": 4096}
    assert sent["truncate"] is False
    assert (result["text"], result["tokens_per_second"], result["load_ms"]) == ("Hallo", 10.0, 5)


def test_openai_request_is_unchanged_by_default(monkeypatch):
    sent = {}

    def create(**kwargs):
        sent.update(kwargs)
        choice = SimpleNamespace(message=SimpleNamespace(content="Hallo"), finish_reason="stop")
        return SimpleNamespace(choices=[choice], usage=None)

    client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    monkeypatch.setattr(llm, "openai_client", client)
    assert llm.chat([], RagSettings())["text"] == "Hallo"
    assert sent == {"model": "mistral", "messages": [], "temperature": 0.3}
    with pytest.raises(ValueError, match="NUM_CTX"):
        llm.chat([], RagSettings(num_ctx=4096))
