"""Bild-Pilot: Seiten beschreiben und getrennt speichern, ohne echtes Bild-Modell."""

import pytest
from conftest import fake_embedding
from test_documents import make_pdf

from app import images, ingest
from app.documents import DocumentError
from app.settings import RagSettings

SETTINGS = RagSettings(embed_model="test-embed")


def test_pages_are_described_once(tmp_path, course_id, database_url, monkeypatch):
    from app.vector_store.postgres_store import PostgresStore
    store = PostgresStore(database_url)
    seen = []
    monkeypatch.setattr(images, "LLM_API", "ollama")
    monkeypatch.setattr(images, "get_store", lambda: store)
    monkeypatch.setattr(ingest, "create_embedding", fake_embedding)
    monkeypatch.setattr(images, "describe_image", lambda png: seen.append(png) or f"Bild {len(seen)}")

    path = make_pdf(tmp_path / "VO.pdf", ["eins", "zwei"])
    log = images.ingest_images(course_id, path, SETTINGS)
    assert [entry["page"] for entry in log] == [1, 2] and all(png.startswith(b"\x89PNG") for png in seen)
    assert images.ingest_images(course_id, path, SETTINGS) == []

    stored = store.list_chunks(course_id, SETTINGS, kind="image_description")
    assert [(c["page_number"], c["content"]) for c in stored] == [(1, "Bild 1"), (2, "Bild 2")]
    assert store.list_chunks(course_id, SETTINGS) == []


def test_images_need_pdf_and_ollama(tmp_path, monkeypatch):
    with pytest.raises(RuntimeError, match="LLM_API"):
        images.ingest_images("kurs", tmp_path / "a.pdf", SETTINGS)
    monkeypatch.setattr(images, "LLM_API", "ollama")
    with pytest.raises(DocumentError, match="PDF"):
        images.ingest_images("kurs", tmp_path / "a.pptx", SETTINGS)
