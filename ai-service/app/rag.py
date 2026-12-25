"""Kern des RAG-Systems: passende Textabschnitte suchen und damit die Frage beantworten."""

import time

from openai import OpenAI

from .config import AI_API_KEY, AI_BASE_URL, AI_CHAT_MODEL, AI_EMBED_MODEL
from .prompts import ANSWER_PROMPT
from .run_log import log_answer
from .vector_store import get_store

TOP_K = 3
TEMPERATURE = 0.3  # Niedrige Temperatur = weniger erfinden, strikt an Fakten halten
NO_MATERIAL_ANSWER = "Im verfügbaren Kursmaterial gibt es dazu nicht genug Informationen."

# OpenAI-kompatibler Client. Ollama und der Uni-Server sprechen dieselbe Schnittstelle.
# A2: Provider/URL/Modelle kommen vollständig aus der Config.
openai_client = OpenAI(
    api_key=AI_API_KEY,
    base_url=AI_BASE_URL,
)


def create_embedding(text: str):
    """
    Wandelt einen Text in einen Vektor (Zahlenreihe) um.
    """
    # Zeilenumbrüche entfernen für ein sauberes Embedding-Eingabeformat
    clean_text = text.replace("\n", " ")

    response = openai_client.embeddings.create(
        input=[clean_text],
        model=AI_EMBED_MODEL
    )
    return response.data[0].embedding


def search_chunks(course_id: str, question: str, limit: int = TOP_K):
    """
    Sucht die Textabschnitte, deren Vektoren dem Vektor der Frage am ähnlichsten sind.
    """
    return get_store().search(course_id, create_embedding(question), limit)


def ingest_existing_topics(course_id: str) -> int:
    """
    Self-Healing: Hat ein Kurs noch keine Chunks, werden die vorhandenen Themen-Texte eingelesen.
    Gibt zurück, wie viele Themen eingelesen wurden.
    """
    from .ingest import ingest_course_material  # Erst hier, weil ingest.py selbst rag.py importiert

    count = 0
    for topic in get_store().get_topics(course_id):
        if topic.get("content") and topic["content"].strip():
            print(f"[RAG-Self-Healing] Ingesting topic: {topic['name']}")
            ingest_course_material(course_id, topic["name"], topic["content"])
            count += 1
    return count


def generate_answer(question: str, chunks: list[dict]) -> str:
    """
    Schickt die Frage zusammen mit den gefundenen Abschnitten an das Sprachmodell.
    """
    context_text = "\n\n".join([chunk["content"] for chunk in chunks])
    prompt = ANSWER_PROMPT.format(context=context_text, question=question)

    response = openai_client.chat.completions.create(
        model=AI_CHAT_MODEL,
        messages=[
            {"role": "system", "content": "You are a helpful learning assistant."},
            {"role": "user", "content": prompt}
        ],
        temperature=TEMPERATURE
    )
    return response.choices[0].message.content


def answer_question(course_id: str, question: str, run_id: str | None = None,
                    config_id: str | None = None, question_id: str | None = None):
    """
    Beantwortet eine Frage. Die drei IDs sind optional und dienen nur dem Protokoll.
    """
    start = time.perf_counter()

    # 1. Passende Abschnitte suchen
    chunks = search_chunks(course_id, question)

    # 2. Nichts gefunden: Themen-Texte des Kurses nachladen und erneut suchen
    self_healing_used = False
    if not chunks:
        try:
            self_healing_used = ingest_existing_topics(course_id) > 0
            if self_healing_used:
                chunks = search_chunks(course_id, question)
        except Exception as e:
            print(f"[RAG-Self-Healing] Error during on-the-fly ingestion: {e}")

    # 3. Antworten. Ohne Abschnitte wird das Modell gar nicht gefragt (Halluzinations-Schutz!)
    if chunks:
        result = {
            "answer": generate_answer(question, chunks),
            "sources": list(set([f"{chunk['title']} (Seite {chunk['page_number']})" for chunk in chunks]))
        }
    else:
        result = {"answer": NO_MATERIAL_ANSWER, "sources": []}

    # 4. Protokollieren (nur wenn RUN_LOG_DIR gesetzt ist)
    log_answer(
        question=question,
        result=result,
        chunks=chunks or [],
        params={"temperature": TEMPERATURE, "top_k": TOP_K},
        duration_ms=round((time.perf_counter() - start) * 1000),
        model_called=bool(chunks),
        self_healing_used=self_healing_used,
        run_id=run_id,
        config_id=config_id,
        question_id=question_id,
    )
    return result
