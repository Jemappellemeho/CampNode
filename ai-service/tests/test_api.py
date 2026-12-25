"""HTTP-Schnittstelle: Schutz, Format und Prüfung der Eingaben."""

import pytest
from conftest import FakeStore
from fastapi.testclient import TestClient

from app import vector_store

HEADERS = {"X-Internal-Secret": "geheim"}


@pytest.fixture
def client(monkeypatch, use_store):
    store = FakeStore()
    use_store(store)
    # main.py öffnet den Speicher beim Laden, deshalb vorher ersetzen.
    monkeypatch.setattr(vector_store, "get_store", lambda: store)
    from app.main import app
    return TestClient(app)


def test_ingest_then_ask(client):
    body = {"course_id": "kurs", "title": "VO01", "content": "Licht " * 151}
    response = client.post("/ingest", json=body, headers=HEADERS)
    assert response.json() == {"message": "Erfolgreich 2 Chunks für 'VO01' gespeichert!"}
    answer = client.post("/ask", json={"course_id": "kurs", "question": "Licht?"}, headers=HEADERS)
    assert set(answer.json()) == {"answer", "sources"}


def test_secret_is_required(client):
    assert client.post("/ask", json={"course_id": "k", "question": "?"}).status_code == 401


def test_run_id_cannot_leave_log_folder(client):
    body = {"course_id": "k", "question": "?", "run_id": "../../boese"}
    assert client.post("/ask", json=body, headers=HEADERS).status_code == 422
