"""
Verbindung zu den Modellen: Texte in Vektoren umwandeln und Antworten erzeugen.

Zwei Wege, gewählt mit LLM_API:
- openai: OpenAI-kompatible Schnittstelle (bisheriger Betrieb)
- ollama: Ollama direkt. Nur so lassen sich Kontextlänge setzen und Zeiten genau messen.
"""

import requests
from openai import OpenAI

from .config import AI_API_KEY, AI_BASE_URL, LLM_API
from .settings import RagSettings

TIMEOUT_SECONDS = 600

if LLM_API not in ("openai", "ollama"):
    raise RuntimeError(f"LLM_API='{LLM_API}' ist unbekannt. Erlaubt: openai, ollama")

openai_client = OpenAI(api_key=AI_API_KEY, base_url=AI_BASE_URL) if LLM_API == "openai" else None


def ollama_url() -> str:
    """AI_BASE_URL endet für die OpenAI-Schnittstelle auf /v1. Ollama selbst liegt eine Ebene darüber."""
    return (AI_BASE_URL or "").rstrip("/").removesuffix("/v1")


def ollama_post(path: str, body: dict) -> dict:
    """Ruft Ollama auf. Fehlertexte (z.B. "model not found") bleiben lesbar."""
    response = requests.post(f"{ollama_url()}{path}", json=body, timeout=TIMEOUT_SECONDS)
    if not response.ok:
        raise RuntimeError(f"Ollama {path}: {response.status_code} {response.text}")
    return response.json()


def create_embedding(text: str, settings: RagSettings, is_question: bool = False) -> list[float]:
    """Wandelt einen Text in einen Vektor (Zahlenreihe) um."""
    text = settings.embedding_input(text, is_question)
    if LLM_API == "ollama":
        # truncate=False: lieber ein Fehler als ein still abgeschnittener Text
        result = ollama_post("/api/embed", {"model": settings.embed_model, "input": text, "truncate": False})
        return result["embeddings"][0]
    return openai_client.embeddings.create(input=[text], model=settings.embed_model).data[0].embedding


def chat(messages: list[dict], settings: RagSettings) -> dict:
    """
    Schickt Nachrichten an das Sprachmodell.
    Gibt den Text und Messwerte zurück. Was der Anbieter nicht liefert, bleibt None.
    """
    return _chat_ollama(messages, settings) if LLM_API == "ollama" else _chat_openai(messages, settings)


def _chat_openai(messages: list[dict], settings: RagSettings) -> dict:
    if settings.num_ctx is not None:
        raise ValueError("NUM_CTX wirkt nur mit LLM_API=ollama")
    optional = {"seed": settings.seed, "max_tokens": settings.num_predict}
    response = openai_client.chat.completions.create(
        model=settings.chat_model,
        messages=messages,
        temperature=settings.temperature,
        **{name: value for name, value in optional.items() if value is not None},
    )
    usage = response.usage
    return {
        "text": response.choices[0].message.content or "",
        "finish_reason": response.choices[0].finish_reason,
        "prompt_tokens": usage.prompt_tokens if usage else None,
        "completion_tokens": usage.completion_tokens if usage else None,
        "load_ms": None,
        "tokens_per_second": None,
    }


def _chat_ollama(messages: list[dict], settings: RagSettings) -> dict:
    options = {"temperature": settings.temperature, "seed": settings.seed,
               "num_ctx": settings.num_ctx, "num_predict": settings.num_predict}
    result = ollama_post("/api/chat", {
        "model": settings.chat_model,
        "messages": messages,
        "stream": False,
        # Zu langer Prompt soll einen Fehler geben, nicht still gekürzt werden.
        "truncate": False,
        "shift": False,
        "options": {name: value for name, value in options.items() if value is not None},
    })
    seconds = result.get("eval_duration", 0) / 1e9  # Ollama misst in Nanosekunden
    return {
        "text": result["message"]["content"],
        "finish_reason": result.get("done_reason"),  # "length" = Antwort wurde abgeschnitten
        "prompt_tokens": result.get("prompt_eval_count"),
        "completion_tokens": result.get("eval_count"),
        "load_ms": round(result.get("load_duration", 0) / 1e6),
        "tokens_per_second": round(result.get("eval_count", 0) / seconds, 2) if seconds else None,
    }
