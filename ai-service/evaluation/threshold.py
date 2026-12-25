"""
Hilft, den Schwellenwert mit Entwicklungsfragen festzulegen. Verwendet nie Testfragen.

    python -m evaluation.threshold --experiment evaluation/experiments/main.yaml \\
        --testset ../data/testset.jsonl --course KURS-ID

behalten   = beantwortbare Fragen, bei denen die richtige Seite noch über dem Wert liegt (soll hoch sein)
abgelehnt  = unbeantwortbare Fragen, bei denen gar nichts über dem Wert liegt (soll hoch sein)
"""

import argparse
from pathlib import Path

from app.rag import search_chunks

from .run import load_experiment
from .testset import load_testset


def evaluate_threshold(threshold: float, answerable: list[tuple[dict, list]], unanswerable: list[list]) -> tuple[int, int]:
    kept = sum(
        any(c["title"] == evidence["document"] and c["page_number"] == evidence["page"] and c["similarity"] >= threshold
            for c in chunks)
        for evidence, chunks in answerable)
    rejected = sum(all(c["similarity"] < threshold for c in chunks) for chunks in unanswerable)
    return kept, rejected


def main():
    parser = argparse.ArgumentParser(description="Schwellenwert mit Entwicklungsfragen prüfen")
    parser.add_argument("--experiment", type=Path, required=True)
    parser.add_argument("--testset", type=Path, required=True)
    parser.add_argument("--course", required=True)
    args = parser.parse_args()

    settings = next((s for s in load_experiment(args.experiment).values() if s.retrieval), None)
    if settings is None:
        raise SystemExit("Das Experiment enthält keine Konfiguration mit Retrieval")
    questions = [q for q in load_testset(args.testset) if q["split"] == "dev"]
    answerable, unanswerable = [], []
    for question in questions:
        chunks = search_chunks(args.course, question["question"], settings)
        if question["evidence"]:
            answerable.append((question["evidence"], chunks))
        else:
            unanswerable.append(chunks)
    if not answerable or not unanswerable:
        raise SystemExit("Es braucht beantwortbare und unbeantwortbare Entwicklungsfragen")

    # Interessant sind nur Werte, an denen sich etwas ändert: die gemessenen Ähnlichkeiten selbst.
    values = sorted({round(c["similarity"], 3) for _, chunks in answerable for c in chunks}
                    | {round(c["similarity"], 3) for chunks in unanswerable for c in chunks})
    print(f"{settings.index_id}\nSchwellenwert  behalten (von {len(answerable)})  abgelehnt (von {len(unanswerable)})")
    for value in values:
        kept, rejected = evaluate_threshold(value, answerable, unanswerable)
        print(f"{value:13.3f}  {kept:17}  {rejected:18}")


if __name__ == "__main__":
    main()
