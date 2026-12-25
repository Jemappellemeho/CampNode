"""
Protokoll für Versuche: eine JSON-Zeile je Antwort (Format "JSONL").

Datei: <RUN_LOG_DIR>/<run_id>/answers.jsonl
Ist RUN_LOG_DIR leer, passiert nichts.
"""

import json
import os
import subprocess
import threading
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from uuid import uuid4

from .config import AI_CHAT_MODEL, AI_EMBED_MODEL, CONFIG_ID, RUN_LOG_DIR, VECTOR_STORE
from .model_info import get_model_info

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


def log_answer(*, question: str, result: dict, chunks: list[dict], params: dict, duration_ms: int,
               model_called: bool, self_healing_used: bool,
               run_id: str | None = None, config_id: str | None = None, question_id: str | None = None):
    if not RUN_LOG_DIR:
        return

    run_id = run_id or DEFAULT_RUN_ID
    entry = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "run_id": run_id,
        "config_id": config_id or CONFIG_ID,
        "question_id": question_id or str(uuid4()),
        "git_commit": get_git_commit(),
        "model": AI_CHAT_MODEL,
        **get_model_info(AI_CHAT_MODEL),
        "embedding_model": AI_EMBED_MODEL,
        "embedding_digest": get_model_info(AI_EMBED_MODEL)["model_digest"],
        "vector_store": VECTOR_STORE,
        "params": params,
        "question": question,
        "retrieved": [
            {
                "chunk_id": chunk.get("id"),
                "document": chunk.get("title"),
                "page": chunk.get("page_number"),
                "similarity": chunk.get("similarity"),
            }
            for chunk in chunks
        ],
        "self_healing_used": self_healing_used,
        "model_called": model_called,
        "answer": result["answer"],
        "sources": result["sources"],
        "timing_ms": {"total": duration_ms},
    }

    try:
        path = Path(RUN_LOG_DIR) / run_id / "answers.jsonl"
        with _write_lock:
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("a", encoding="utf-8") as file:
                file.write(json.dumps(entry, ensure_ascii=False, default=str) + "\n")
    except OSError as error:
        # Die Antwort soll trotzdem beim Studierenden ankommen.
        print(f"[ERROR] Protokoll konnte nicht geschrieben werden: {error}")
