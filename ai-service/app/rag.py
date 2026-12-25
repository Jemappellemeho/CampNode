"""Kern des RAG-Systems: passende Textabschnitte suchen und damit die Frage beantworten."""

import time

from .llm import chat, create_embedding
from .prompts import build_messages, is_refusal, refusal_text
from .run_log import log_answer
from .settings import DEFAULT_SETTINGS, RagSettings
from .vector_store import get_store


def search_chunks(course_id: str, question: str, settings: RagSettings) -> list[dict]:
    """
    Sucht die Textabschnitte, deren Vektoren dem Vektor der Frage am ähnlichsten sind.
    """
    embedding = create_embedding(question, settings, is_question=True)
    return get_store().search(course_id, embedding, settings) or []


def apply_threshold(chunks: list[dict], threshold: float | None) -> list[dict]:
    """Behält nur Abschnitte, die der Frage ähnlich genug sind."""
    if threshold is None:
        return chunks
    if any(chunk.get("similarity") is None for chunk in chunks):
        raise RuntimeError("THRESHOLD gesetzt, aber der Speicher liefert keine Ähnlichkeit")
    return [chunk for chunk in chunks if chunk["similarity"] >= threshold]


def ingest_existing_topics(course_id: str, settings: RagSettings) -> int:
    """
    Self-Healing: Hat ein Kurs noch keine Chunks, werden die vorhandenen Themen-Texte eingelesen.
    Gibt zurück, wie viele Themen eingelesen wurden.
    """
    from .ingest import ingest_course_material  # Erst hier, weil es nur in diesem Sonderfall gebraucht wird

    count = 0
    for topic in get_store().get_topics(course_id):
        if topic.get("content") and topic["content"].strip():
            print(f"[RAG-Self-Healing] Ingesting topic: {topic['name']}")
            ingest_course_material(course_id, topic["name"], topic["content"], settings)
            count += 1
    return count


def format_source(chunk: dict) -> str:
    """Quellenangabe, z.B. "VO03.pdf (Seite 12)". Ohne bekannte Seite nur der Titel."""
    if chunk.get("page_number") is None:
        return chunk["title"]
    return f"{chunk['title']} ({chunk.get('page_kind') or 'Seite'} {chunk['page_number']})"


def answer_question(course_id: str, question: str, settings: RagSettings = DEFAULT_SETTINGS,
                    run_id: str | None = None, config_id: str | None = None,
                    question_id: str | None = None) -> dict:
    """
    Beantwortet eine Frage und gibt Antwort, Quellen und alle Zwischenergebnisse zurück.
    Die IDs sind optional und dienen nur dem Protokoll.
    """
    start = time.perf_counter()
    found, used, self_healing_used = [], None, False

    # 1. Suchen (entfällt unter C0)
    if settings.retrieval:
        found = search_chunks(course_id, question, settings)

        # Nichts gefunden: Themen-Texte des Kurses nachladen und erneut suchen
        if not found and settings.self_healing:
            try:
                self_healing_used = ingest_existing_topics(course_id, settings) > 0
                if self_healing_used:
                    found = search_chunks(course_id, question, settings)
            except Exception as e:
                print(f"[RAG-Self-Healing] Error during on-the-fly ingestion: {e}")

        # 2. Zu unähnliche Abschnitte aussortieren
        used = apply_threshold(found, settings.threshold)
    retrieval_ms = _milliseconds_since(start)

    # 3. Antworten. Mit Retrieval, aber ohne Abschnitte, wird das Modell gar nicht gefragt (Halluzinations-Schutz!)
    generation = None
    if settings.retrieval and not used:
        answer = refusal_text(settings.prompt_id)
        refusal_trigger = "threshold" if found else "no_chunks"
    else:
        generation = chat(build_messages(settings.prompt_id, question, used), settings)
        answer = generation["text"]
        refusal_trigger = "prompt" if is_refusal(answer) else "none"

    # 4. Quellen: jede nur einmal, beste zuerst. Eine Verweigerung hat keine Quelle.
    sources = [] if refusal_trigger != "none" else list(dict.fromkeys(format_source(c) for c in used or []))

    result = {
        "answer": answer,
        "sources": sources,
        "refusal_trigger": refusal_trigger,
        "retrieved": found,
        "used_ids": [chunk.get("id") for chunk in used or []],
        "self_healing_used": self_healing_used,
        "generation": generation,
        "timing_ms": {"total": _milliseconds_since(start), "retrieval": retrieval_ms},
    }
    # 5. Protokollieren (nur wenn RUN_LOG_DIR gesetzt ist)
    log_answer(question, result, settings, run_id, config_id, question_id)
    return result


def _milliseconds_since(start: float) -> int:
    return round((time.perf_counter() - start) * 1000)
