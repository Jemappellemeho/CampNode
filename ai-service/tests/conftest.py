"""
Gemeinsame Bausteine der Tests. Echte KI-Modelle werden durch einfache Ersatzfunktionen ersetzt,
damit die Tests schnell sind und immer dasselbe Ergebnis liefern.
"""

import os
import uuid

# Muss vor dem Import von app stehen: config.py liest die Werte beim Laden.
os.environ.update({
    "AI_API_KEY": "test", "AI_BASE_URL": "http://127.0.0.1:1/v1",
    "AI_CHAT_MODEL": "test-chat", "AI_EMBED_MODEL": "test-embed",
    "VECTOR_STORE": "postgres", "RAG_DATABASE_URL": "wird-ersetzt",
    "INTERNAL_AI_SECRET": "geheim", "RUN_LOG_DIR": "", "CONFIG_ID": "default", "LLM_API": "openai",
    # Leer = Standardwerte. So beeinflusst eine vorhandene .env die Tests nicht.
    **{name: "" for name in ("EMBED_PREFIX", "RETRIEVAL", "CHUNK_SIZE_WORDS", "TOP_K", "THRESHOLD", "INCLUDE_IMAGES",
                             "SELF_HEALING", "PROMPT_ID", "TEMPERATURE", "SEED", "NUM_CTX", "NUM_PREDICT")},
})

import psycopg
import pytest

from app import ingest, rag, run_log

WORDS = ["fotosynthese", "licht", "datenbank", "tabelle"]


def fake_embedding(text, settings=None, is_question=False) -> list[float]:
    """Zählt bekannte Wörter. Texte mit gleichen Wörtern bekommen dadurch ähnliche Vektoren."""
    lower = text.lower()
    return [float(lower.count(word)) for word in WORDS] + [0.1]


def fake_generation(text: str) -> dict:
    return {"text": text, "finish_reason": "stop", "prompt_tokens": 10, "completion_tokens": 5,
            "load_ms": 0, "tokens_per_second": 20.0}


class FakeStore:
    """Speicher im Arbeitsspeicher, der nur zurückgibt, was der Test vorgibt."""

    def __init__(self, chunks=(), topics=()):
        self.chunks, self.topics, self.documents = list(chunks), list(topics), []

    def has_document(self, course_id, content_hash, settings, kind="text"):
        return False

    def add_document(self, course_id, title, chunks, settings, content_hash, **options):
        self.documents.append(title)
        self.chunks += [{"id": f"neu{i}", "title": title, "similarity": 1.0, **c} for i, c in enumerate(chunks)]

    def search(self, course_id, embedding, settings):
        return self.chunks[:settings.top_k]

    def get_topics(self, course_id):
        return self.topics


@pytest.fixture
def use_store(monkeypatch):
    """Setzt einen Speicher und Ersatzmodelle ein. Gibt die Liste aller Nachrichten an das Modell zurück."""
    def activate(store, answer="Testantwort"):
        calls = []

        def fake_chat(messages, settings):
            calls.append(messages)
            return fake_generation(answer)

        for module in (rag, ingest):
            monkeypatch.setattr(module, "get_store", lambda: store)
            monkeypatch.setattr(module, "create_embedding", fake_embedding)
        monkeypatch.setattr(rag, "chat", fake_chat)
        return calls
    return activate


@pytest.fixture
def log_dir(monkeypatch, tmp_path):
    """Schaltet das Protokoll ein und schreibt in einen Wegwerf-Ordner."""
    monkeypatch.setattr(run_log, "RUN_LOG_DIR", str(tmp_path))
    return tmp_path


@pytest.fixture
def database_url():
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL nicht gesetzt")
    return url


@pytest.fixture
def course_id(database_url):
    """Eigene Kurs-ID je Test. Danach wird nur dieser Kurs wieder gelöscht."""
    course = f"test-{uuid.uuid4()}"
    yield course
    with psycopg.connect(database_url) as connection:
        connection.execute("DELETE FROM rag.sources WHERE course_id = %s", (course,))
