"""
Evaluationslauf (Anforderung E2): beantwortet alle Testfragen mit allen Konfigurationen.

    python -m evaluation.run --experiment evaluation/experiments/main.yaml \\
        --testset ../data/testset.jsonl --course KURS-ID

Ergebnis in ../runs/<run_id>/: answers.jsonl, run.json, results.csv, results.md, key.csv
Bewertungsbögen in ../ratings/<run_id>/
"""

import argparse
import hashlib
import json
import os
import platform
from dataclasses import fields
from datetime import datetime, timezone
from pathlib import Path

os.environ["RUN_LOG_DIR"] = ""  # Der Lauf schreibt sein eigenes Protokoll, mit Messwerten der Grafikkarte.

import yaml

from app.llm import LLM_API, chat, create_embedding
from app.model_info import get_model_info
from app.rag import answer_question
from app.run_log import append_jsonl, build_entry
from app.settings import RagSettings
from app.vector_store import get_store

from .gpu import PeakMemory, gpu_info, loaded_model_info, unload_models
from .report import write_report
from .testset import TestsetError, load_testset


def load_experiment(path: Path) -> dict[str, RagSettings]:
    """Liest die YAML-Datei und macht aus jeder Konfiguration ein RagSettings-Objekt."""
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    known = {field.name for field in fields(RagSettings)}
    configs = {}
    for config in data["configs"]:
        values = {**data["defaults"], **config}
        config_id = values.pop("id")
        unknown = set(values) - known
        if unknown:
            raise ValueError(f"{config_id}: unbekannte Felder {', '.join(sorted(unknown))}")
        if config_id in configs:
            raise ValueError(f"Konfiguration {config_id} kommt mehrfach vor")
        settings = RagSettings(**values)
        if settings.top_k < 3:
            raise ValueError(f"{config_id}: top_k muss für Recall@3 mindestens 3 sein")
        if settings.self_healing:
            raise ValueError(f"{config_id}: self_healing würde den Datenbestand im Lauf verändern")
        configs[config_id] = settings
    return configs


def check_ready(configs: dict[str, RagSettings], questions: list[dict], course_id: str) -> list[str]:
    """Findet Probleme vor dem Lauf, nicht erst nach Stunden."""
    problems = []
    models = {s.chat_model for s in configs.values()} | {s.embed_model for s in configs.values() if s.retrieval}
    problems += [f"Modell fehlt in Ollama: {m}" for m in sorted(models) if get_model_info(m)["model_digest"] is None]

    documents = {q["evidence"]["document"] for q in questions if q["evidence"]}
    for index_id, settings in {s.index_id: s for s in configs.values() if s.retrieval}.items():
        chunks = get_store().list_chunks(course_id, settings)
        missing = sorted(documents - {chunk["title"] for chunk in chunks})
        if not chunks:
            problems.append(f"Kurs {course_id} ist für {index_id} nicht eingelesen")
        elif missing:
            problems.append(f"Dokumente aus dem Testset sind nicht eingelesen: {', '.join(missing)}")
    if any(s.include_images for s in configs.values()):
        settings = next(s for s in configs.values() if s.include_images)
        if not get_store().list_chunks(course_id, settings, kind="image_description"):
            problems.append("C2 braucht Bildbeschreibungen: app.ingest_files --images")
    return problems


def warm_up(settings: RagSettings):
    """Lädt die Modelle vor der Messung. Sonst enthielte die erste Antwort die Ladezeit."""
    unload_models()
    if settings.retrieval:
        create_embedding("Test", settings, is_question=True)
    chat([{"role": "user", "content": "Antworte mit OK."}], settings)


def run_config(config_id, settings, questions, course_id, run_id, repeat, answers_file, errors_file):
    warm_up(settings)
    for repetition in range(1, repeat + 1):
        for number, question in enumerate(questions, start=1):
            print(f"{config_id} Durchgang {repetition}: {number}/{len(questions)}", flush=True)
            try:
                with PeakMemory() as peak:
                    result = answer_question(course_id, question["question"], settings)
                append_jsonl(answers_file, {
                    **build_entry(question["question"], result, settings, run_id, config_id, question["id"]),
                    "repetition": repetition,
                    "gpu_mem_peak_mb": peak.mb,
                    **loaded_model_info(settings.chat_model),
                })
            except Exception as error:  # Eine fehlgeschlagene Frage soll nicht den ganzen Lauf beenden.
                print(f"  FEHLER: {error}")
                append_jsonl(errors_file, {"config_id": config_id, "question_id": question["id"],
                                           "repetition": repetition, "error": str(error)})


def main():
    parser = argparse.ArgumentParser(description="Evaluationslauf")
    parser.add_argument("--experiment", type=Path, required=True)
    parser.add_argument("--testset", type=Path, required=True)
    parser.add_argument("--course", required=True)
    parser.add_argument("--split", default="test", choices=["dev", "test", "pilot"])
    parser.add_argument("--repeat", type=int, default=1, help="Wiederholungen je Frage, um Abweichungen zu messen")
    parser.add_argument("--run-id", default=datetime.now().strftime("run-%Y%m%d-%H%M%S"))
    parser.add_argument("--output", type=Path, default=Path(".."), help="Ordner, in dem runs/ und ratings/ liegen")
    args = parser.parse_args()

    if LLM_API != "ollama":
        raise SystemExit("Die Evaluation braucht LLM_API=ollama")
    try:
        configs = load_experiment(args.experiment)
        questions = [q for q in load_testset(args.testset) if q["split"] == args.split]
    except (TestsetError, ValueError, KeyError, TypeError, OSError) as error:
        raise SystemExit(f"FEHLER in Experiment oder Testset\n{error}")
    if not questions:
        raise SystemExit(f"Keine Fragen im Split {args.split}")
    problems = check_ready(configs, questions, args.course)
    if problems:
        raise SystemExit("Lauf nicht möglich:\n" + "\n".join(problems))

    run_dir, rating_dir = args.output / "runs" / args.run_id, args.output / "ratings" / args.run_id
    if run_dir.exists() or rating_dir.exists():
        raise SystemExit(f"Lauf {args.run_id} gibt es schon. Alte Ergebnisse werden nicht überschrieben")
    run_dir.mkdir(parents=True)

    info = {
        "run_id": args.run_id, "split": args.split, "repeat": args.repeat, "course_id": args.course,
        "started": datetime.now(timezone.utc).isoformat(),
        "experiment": args.experiment.read_text(encoding="utf-8"),
        "testset_sha256": hashlib.sha256(args.testset.read_bytes()).hexdigest(),
        "system": platform.platform(), "python": platform.python_version(), "gpu": gpu_info(),
    }
    for config_id, settings in configs.items():
        run_config(config_id, settings, questions, args.course, args.run_id, args.repeat,
                   run_dir / "answers.jsonl", run_dir / "errors.jsonl")
    info["finished"] = datetime.now(timezone.utc).isoformat()
    (run_dir / "run.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")

    answers_file = run_dir / "answers.jsonl"
    lines = answers_file.read_text(encoding="utf-8").splitlines() if answers_file.exists() else []
    answers = [json.loads(line) for line in lines]
    first_retrieval = next((s for s in configs.values() if s.retrieval), None)
    chunks = get_store().list_chunks(args.course, first_retrieval) if first_retrieval else []
    write_report(answers, questions, chunks, run_dir, rating_dir)

    expected = len(configs) * len(questions) * args.repeat
    print(f"\n{(run_dir / 'results.md').read_text(encoding='utf-8')}\nErgebnisse: {run_dir}\nBewertungsbögen: {rating_dir}")
    if len(answers) != expected:
        raise SystemExit(f"UNVOLLSTÄNDIG: {len(answers)} von {expected} Antworten, siehe errors.jsonl")


if __name__ == "__main__":
    main()
