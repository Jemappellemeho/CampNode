"""
Funktionstest mit echten Modellen: Text einlesen, Frage stellen, Ergebnis zeigen.

Aufruf: python -m app.smoke_test
Prüft nur, ob alle Teile zusammenarbeiten, nicht wie gut die Antworten sind.
"""

from uuid import uuid4

from .ingest import ingest_course_material
from .rag import answer_question

TEXT = (
    "Die Übungsbibliothek Falkenstein hat dienstags von 13 bis 17 Uhr geöffnet. "
    "Bücher können dort 21 Tage lang ausgeliehen werden."
)
QUESTION = "Wie viele Tage kann man Bücher in der Übungsbibliothek Falkenstein ausleihen?"


def main():
    # Erfundene Fakten: Eine richtige Antwort kann nur aus dem eingelesenen Text stammen.
    course_id = str(uuid4())
    print(ingest_course_material(course_id, "Smoke-Test", TEXT)["message"])
    result = answer_question(course_id, QUESTION, run_id="smoke-test")
    print("Ähnlichkeit:", result["retrieved"][0].get("similarity"))
    print("Antwort:", result["answer"])
    print("Quellen:", result["sources"])

    print("Auslöser einer Verweigerung:", result["refusal_trigger"])

    if "21" not in result["answer"] or not result["sources"]:
        raise SystemExit("FEHLER: erwartete Angabe (21 Tage) oder Quelle fehlt")
    print("OK")


if __name__ == "__main__":
    main()
