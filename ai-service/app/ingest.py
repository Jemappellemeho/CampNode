"""Einlesen: Text in Abschnitte teilen, in Vektoren umwandeln, speichern."""

import hashlib
from pathlib import Path

from .documents import read_document
from .llm import create_embedding
from .settings import DEFAULT_SETTINGS, RagSettings
from .vector_store import get_store


def chunk_text(text: str, max_words: int = 150):
    """
    Zerteilt einen langen Text in kleine, verdauliche Abschnitte (Chunks).
    """
    words = text.split()
    chunks = []
    for i in range(0, len(words), max_words):
        chunk = " ".join(words[i:i + max_words])
        chunks.append(chunk)
    return chunks


def embed_chunks(text: str, settings: RagSettings, page_number: int | None = None) -> list[dict]:
    """Zerteilt den Text einer Seite und berechnet zu jedem Abschnitt den Vektor."""
    return [
        {"content": chunk, "page_number": page_number, "embedding": create_embedding(chunk, settings)}
        for chunk in chunk_text(text, settings.chunk_size_words)
    ]


def ingest_course_material(course_id: str, title: str, content: str, settings: RagSettings = DEFAULT_SETTINGS):
    """
    Speichert einen Text als neue Quelle und zerteilt ihn in durchsuchbare Chunks.
    """
    content_hash = hashlib.sha256(content.encode("utf-8")).hexdigest()
    if get_store().has_document(course_id, content_hash, settings):
        return {"message": f"'{title}' ist bereits gespeichert, nichts geändert."}

    # Zuerst alle Vektoren berechnen: Fällt das Modell aus, wird nichts halb gespeichert.
    chunks = embed_chunks(content, settings)
    get_store().add_document(course_id, title, chunks, settings, content_hash)
    return {"message": f"Erfolgreich {len(chunks)} Chunks für '{title}' gespeichert!"}


def ingest_file(course_id: str, path: Path, settings: RagSettings = DEFAULT_SETTINGS) -> str:
    """
    Liest eine PDF- oder PPTX-Datei ein. Jede Seite wird einzeln zerteilt,
    deshalb gehört jeder Abschnitt zu genau einer Seite.
    """
    page_kind, pages = read_document(path)
    content_hash = hashlib.sha256(path.read_bytes()).hexdigest()
    if get_store().has_document(course_id, content_hash, settings):
        return "bereits gespeichert, nichts geändert"

    chunks = [chunk for page in pages for chunk in embed_chunks(page.text, settings, page.number)]
    get_store().add_document(course_id, path.name, chunks, settings, content_hash,
                             page_kind=page_kind, replace_same_title=True)

    empty = [str(page.number) for page in pages if not page.text]
    hint = f", ohne Text: {page_kind} {', '.join(empty)}" if empty else ""
    return f"{len(chunks)} Abschnitte aus {len(pages)} Seiten/Folien{hint}"
