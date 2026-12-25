"""Einlesen: Text in Abschnitte teilen, in Vektoren umwandeln, speichern."""

from .rag import create_embedding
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


def ingest_course_material(course_id: str, title: str, content: str):
    """
    Speichert einen Text als neue Quelle und zerteilt ihn in durchsuchbare Chunks.
    """
    # Zuerst alle Vektoren berechnen: Fällt das Modell aus, wird nichts halb gespeichert.
    chunks = [
        {"content": chunk, "embedding": create_embedding(chunk)}
        for chunk in chunk_text(content)
    ]
    get_store().add_document(course_id, title, chunks)

    return {"message": f"Erfolgreich {len(chunks)} Chunks für '{title}' gespeichert!"}
