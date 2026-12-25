"""PDF- und PowerPoint-Dateien. Die Beispieldateien entstehen erst im Test."""

import pytest
from conftest import fake_embedding
from pptx import Presentation
from pptx.util import Inches
from reportlab.pdfgen import canvas

from app import ingest
from app.documents import DocumentError, clean_text, read_document
from app.ingest_files import find_files
from app.settings import RagSettings


def make_pdf(path, pages, password=None):
    pdf = canvas.Canvas(str(path), encrypt=password)
    for text in pages:
        pdf.drawString(50, 700, text)
        pdf.showPage()
    pdf.save()
    return path


def test_pdf_pages(tmp_path):
    kind, pages = read_document(make_pdf(tmp_path / "a.pdf", ["Größe eins", "", "Seite drei"]))
    assert kind == "Seite"
    assert [(p.number, p.text) for p in pages] == [(1, "Größe eins"), (2, ""), (3, "Seite drei")]


def test_pptx_slides_with_table_but_without_notes(tmp_path):
    deck = Presentation()
    for title in ("Erste", "Zweite"):
        deck.slides.add_slide(deck.slide_layouts[5]).shapes.title.text = title
    table = deck.slides[1].shapes.add_table(1, 2, Inches(1), Inches(3), Inches(4), Inches(1)).table
    table.cell(0, 0).text, table.cell(0, 1).text = "links", "rechts"
    deck.slides[1].notes_slide.notes_text_frame.text = "Geheime Notiz"
    deck.save(tmp_path / "a.pptx")
    kind, pages = read_document(tmp_path / "a.pptx")
    assert kind == "Folie" and [p.number for p in pages] == [1, 2]
    assert "links | rechts" in pages[1].text and "Notiz" not in pages[1].text


def test_unusable_files_are_rejected(tmp_path):
    (tmp_path / "kaputt.pdf").write_bytes(b"kein pdf")
    (tmp_path / "text.docx").write_bytes(b"x")
    make_pdf(tmp_path / "leer.pdf", [""])
    make_pdf(tmp_path / "geschuetzt.pdf", ["Text"], password="geheim")
    for name, message in [("kaputt.pdf", "nicht lesbar"), ("geschuetzt.pdf", "nicht lesbar"),
                          ("text.docx", "nicht unterstützt"), ("leer.pdf", "Kein Text")]:
        with pytest.raises(DocumentError, match=message):
            read_document(tmp_path / name)


def test_hyphenation_is_joined():
    assert clean_text("Daten\ufffe\r\nbank\x00") == "Datenbank"


def test_find_files_skips_office_lock_files(tmp_path):
    for name in ("b.PDF", "a.pptx", "~$a.pptx", "notiz.txt"):
        (tmp_path / name).touch()
    assert [f.name for f in find_files([tmp_path])] == ["a.pptx", "b.PDF"]


def test_chunks_stay_on_their_page_and_reingest_is_skipped(tmp_path, course_id, database_url, monkeypatch):
    from app.vector_store.postgres_store import PostgresStore
    store = PostgresStore(database_url)
    monkeypatch.setattr(ingest, "get_store", lambda: store)
    monkeypatch.setattr(ingest, "create_embedding", fake_embedding)
    settings = RagSettings(embed_model="test-embed", chunk_size_words=2)

    path = make_pdf(tmp_path / "VO.pdf", ["eins zwei drei", "vier"])
    assert "3 Abschnitte aus 2" in ingest.ingest_file(course_id, path, settings)
    assert "bereits gespeichert" in ingest.ingest_file(course_id, path, settings)
    chunks = store.list_chunks(course_id, settings)
    assert [(c["page_number"], c["content"]) for c in chunks] == [(1, "eins zwei"), (1, "drei"), (2, "vier")]

    make_pdf(path, ["neu"])
    ingest.ingest_file(course_id, path, settings)
    assert [c["content"] for c in store.list_chunks(course_id, settings)] == ["neu"]
