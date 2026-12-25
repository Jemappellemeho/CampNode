"""
Protokoll für Versuche: eine JSON-Zeile je Antwort (Format "JSONL").

Datei: <RUN_LOG_DIR>/<run_id>/answers.jsonl
Ist RUN_LOG_DIR leer, passiert nichts.
"""

import json
import os
import subprocess
import threading
from dataclasses import asdict
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from uuid import uuid4

from .config import CONFIG_ID, LLM_API, RUN_LOG_DIR, VECTOR_STORE
from .model_info import get_model_info
from .settings import RagSettings

# Fragen ohne eigene Lauf-ID (z.B. aus dem Chat) landen in einem Lauf pro Dienststart.
DEFAULT_RUN_ID = datetime.now().strftime("service-%Y%m%d-%H%M%S")

# FastAPI bearbeitet Anfragen gleichzeitig. Das Lock verhindert vermischte Zeilen.
_write_lock = threading.Lock()


@lru_cache(maxsize=1)
def get_git_commit() -> str | None:
    """Stand des Codes. "-dirty" am Ende heißt: Es gab nicht eingecheckte Änderungen."""
    if os.getenv("GIT_COMMIT"):  # Im Docker-Container gibt es kein Git.
        return os.getenv("GIT_COMMIT")
    try:
        return subprocess.run(
            ["git", "describe", "--always", "--dirty", "--abbrev=40", "--exclude=*"],
            cwd=Path(__file__).parent, capture_output=True, text=True, check=True, timeout=5,
        ).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None


def build_entry(question: str, result: dict, settings: RagSettings, run_id: str | None,
                config_id: str | None, question_id: str | None) -> dict:
    """Stellt einen Protokolleintrag zusammen."""
    generation = result["generation"] or {}
    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "run_id": run_id or DEFAULT_RUN_ID,
        "config_id": config_id or CONFIG_ID,
        "question_id": question_id or str(uuid4()),
        "git_commit": get_git_commit(),
        "model": settings.chat_model,
        **get_model_info(settings.chat_model),
        "embedding_digest": get_model_info(settings.embed_model)["model_digest"],
        "llm_api": LLM_API,
        "vector_store": VECTOR_STORE,
        "params": asdict(settings),
        "question": question,
        # Alle Suchtreffer. "used" sagt, ob der Abschnitt über dem Schwellenwert lag und ans Modell ging.
        "retrieved": [
            {
                "chunk_id": chunk.get("id"),
                "document": chunk.get("title"),
                "page": chunk.get("page_number"),
                "kind": chunk.get("kind"),
                "similarity": chunk.get("similarity"),
                "used": chunk.get("id") in result["used_ids"],
            }
            for chunk in result["retrieved"]
        ],
        "self_healing_used": result["self_healing_used"],
        "model_called": result["generation"] is not None,
        "refusal_trigger": result["refusal_trigger"],
        "answer": result["answer"],
        "sources": result["sources"],
        "timing_ms": {**result["timing_ms"], "model_load": generation.get("load_ms")},
        "tokens": {"prompt": generation.get("prompt_tokens"), "completion": generation.get("completion_tokens")},
        "tokens_per_second": generation.get("tokens_per_second"),
        "finish_reason": generation.get("finish_reason"),
    }


def append_jsonl(path: Path, entry: dict):
    """Hängt einen Eintrag als eine Zeile an."""
    with _write_lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as file:
            file.write(json.dumps(entry, ensure_ascii=False, default=str) + "\n")


def log_answer(question: str, result: dict, settings: RagSettings, run_id: str | None = None,
               config_id: str | None = None, question_id: str | None = None):
    if not RUN_LOG_DIR:
        return
    entry = build_entry(question, result, settings, run_id, config_id, question_id)
    try:
        append_jsonl(Path(RUN_LOG_DIR) / entry["run_id"] / "answers.jsonl", entry)
    except OSError as error:
        # Die Antwort soll trotzdem beim Studierenden ankommen.
        print(f"[ERROR] Protokoll konnte nicht geschrieben werden: {error}")
