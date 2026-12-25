"""Auswahl des Speichers und beide Speicher selbst."""

import subprocess
import sys
from unittest.mock import MagicMock

import psycopg
import pytest
from conftest import fake_embedding

from app import config, vector_store


@pytest.fixture(autouse=True)
def fresh_store():
    vector_store.get_store.cache_clear()
    yield
    vector_store.get_store.cache_clear()


# --- Auswahl ---

def test_supabase_is_default():
    code = ("import os; os.environ['VECTOR_STORE'] = ''; from app import config; print(config.VECTOR_STORE)")
    output = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert output.stdout.strip() == "supabase"


@pytest.mark.parametrize("store, message", [("supabase", "SUPABASE_URL"), ("postgres", "RAG_DATABASE_URL"),
                                             ("quatsch", "unbekannt")])
def test_wrong_settings_name_the_problem(monkeypatch, store, message):
    monkeypatch.setattr(config, "VECTOR_STORE", store)
    monkeypatch.setattr(config, "SUPABASE_URL", None)
    monkeypatch.setattr(config, "RAG_DATABASE_URL", None)
    with pytest.raises(RuntimeError, match=message):
        vector_store.get_store()


# --- Supabase: gleiche Aufrufe wie vor dem Umbau ---

def test_supabase_calls(monkeypatch):
    from app.vector_store import supabase_store
    client = MagicMock()
    client.table.return_value.insert.return_value.execute.return_value.data = [{"id": "s1"}]
    monkeypatch.setattr(supabase_store, "create_client", lambda url, key: client)
    store = supabase_store.SupabaseStore("url", "key")

    store.add_document("kurs", "VO01", [{"content": "Text", "embedding": [1.0]}])
    inserts = [call.args[0] for call in client.table.return_value.insert.call_args_list]
    assert inserts == [
        {"course_id": "kurs", "title": "VO01", "source_type": "text", "approved": True},
        {"course_id": "kurs", "source_id": "s1", "content": "Text", "chunk_index": 0, "embedding": [1.0]},
    ]

    store.search("kurs", [1.0], 3)
    client.rpc.assert_called_once_with(
        "match_ai_chunks", {"query_embedding": [1.0], "match_count": 3, "p_course_id": "kurs"})


# --- PostgreSQL: echte Datenbank ---

def chunk(text):
    return {"content": text, "embedding": fake_embedding(text)}


@pytest.fixture
def store(database_url):
    from app.vector_store.postgres_store import PostgresStore
    return PostgresStore(database_url, "test-embed")


def test_search_order_limit_and_similarity(store, course_id):
    store.add_document(course_id, "VO01", [chunk("Datenbank Tabelle"), chunk("Fotosynthese Licht"), chunk("Licht")])
    hits = store.search(course_id, fake_embedding("Fotosynthese Licht"), 2)
    assert [hit["content"] for hit in hits] == ["Fotosynthese Licht", "Licht"]
    assert hits[0]["similarity"] == pytest.approx(1.0)
    assert hits[0]["title"] == "VO01"


def test_search_ignores_other_courses(store, course_id):
    store.add_document(course_id, "VO01", [chunk("Licht")])
    assert store.search(course_id + "-anderer", fake_embedding("Licht"), 3) == []


def test_search_ignores_other_embedding_models(store, course_id, database_url):
    from app.vector_store.postgres_store import PostgresStore
    # Absichtlich andere Vektorlänge: Ein Vergleich würde in der Datenbank einen Fehler auslösen.
    PostgresStore(database_url, "anderes").add_document(course_id, "Alt", [{"content": "x", "embedding": [1.0, 2.0]}])
    store.add_document(course_id, "Neu", [chunk("Licht")])
    assert [hit["title"] for hit in store.search(course_id, fake_embedding("Licht"), 3)] == ["Neu"]


def test_failed_document_leaves_nothing(store, course_id, database_url):
    with pytest.raises(psycopg.Error):
        store.add_document(course_id, "Kaputt", [chunk("Licht"), {"content": None, "embedding": [1.0]}])
    with psycopg.connect(database_url) as connection:
        count = connection.execute("SELECT count(*) FROM rag.sources WHERE course_id = %s", (course_id,)).fetchone()[0]
    assert count == 0


def test_works_without_platform_tables(store):
    assert store.get_topics("kurs") == []
    assert store.list_courses() == []


def test_local_mode_does_not_load_supabase(database_url):
    code = "import sys, app.main; assert 'supabase' not in sys.modules"
    env = {"VECTOR_STORE": "postgres", "RAG_DATABASE_URL": database_url, "AI_API_KEY": "x",
           "AI_BASE_URL": "http://127.0.0.1:1/v1", "INTERNAL_AI_SECRET": "x"}
    subprocess.run([sys.executable, "-c", code], env=env, check=True)
