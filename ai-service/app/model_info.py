"""Fragt Ollama, welches Modell genau läuft. Nur für das Protokoll."""

import requests

from .config import AI_BASE_URL

UNKNOWN = {"model_digest": None, "quantization": None, "server_version": None}


def get_model_info(model: str) -> dict:
    """
    Der Name eines Modells kann später auf eine neue Version zeigen.
    Der Digest (Fingerabdruck) ist dagegen eindeutig und macht Läufe nachvollziehbar.
    Antwortet kein Ollama, bleiben die Werte leer. Es wird nie geraten.
    """
    ollama_url = (AI_BASE_URL or "").rstrip("/").removesuffix("/v1")
    # Ollama ergänzt bei Namen ohne Tag automatisch ":latest".
    full_name = model if ":" in model else f"{model}:latest"

    try:
        version = requests.get(f"{ollama_url}/api/version", timeout=2)
        version.raise_for_status()
        tags = requests.get(f"{ollama_url}/api/tags", timeout=2)
        tags.raise_for_status()
        entry = next((m for m in tags.json()["models"] if m["name"] == full_name), {})
        return {
            "model_digest": entry.get("digest"),
            "quantization": entry.get("details", {}).get("quantization_level"),
            "server_version": version.json().get("version"),
        }
    except (requests.RequestException, ValueError, KeyError, AttributeError):
        return dict(UNKNOWN)
