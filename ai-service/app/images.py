"""
Multimodaler Pilot (Bedingung C2): Ein Bild-Modell beschreibt jede PDF-Seite,
die Beschreibung wird wie normaler Text gespeichert und durchsucht.
"""

import base64
import hashlib
import io
import os
import time
from pathlib import Path

import pypdfium2 as pdfium

from .config import LLM_API
from .documents import DocumentError
from .ingest import embed_chunks
from .llm import ollama_post
from .settings import RagSettings
from .vector_store import get_store

VISION_MODEL = os.getenv("VISION_MODEL") or "qwen2.5vl:3b"
MAX_IMAGE_SIDE = 1024  # Pixel. Größere Bilder brauchen mehr Zeit und Grafikspeicher.
VISION_OPTIONS = {"temperature": 0, "seed": 42, "num_ctx": 4096, "num_predict": 400}

VISION_PROMPT = """Beschreibe den Inhalt dieser Vorlesungsfolie auf Deutsch als Fließtext.
Beschreibe vor allem Diagramme, Abbildungen, Tabellen und Formeln: Beschriftungen, Werte und Zusammenhänge.
Gib nur wieder, was zu sehen ist. Erfinde nichts."""


def render_page(page: pdfium.PdfPage) -> bytes:
    """Wandelt eine PDF-Seite in ein PNG-Bild um."""
    scale = MAX_IMAGE_SIDE / max(page.get_size())
    buffer = io.BytesIO()
    page.render(scale=scale).to_pil().save(buffer, format="PNG")
    return buffer.getvalue()


def describe_image(png: bytes) -> str:
    result = ollama_post("/api/chat", {
        "model": VISION_MODEL,
        "messages": [{"role": "user", "content": VISION_PROMPT, "images": [base64.b64encode(png).decode()]}],
        "stream": False,
        "options": VISION_OPTIONS,
    })
    return result["message"]["content"].strip()


def ingest_images(course_id: str, path: Path, settings: RagSettings) -> list[dict]:
    """Beschreibt alle Seiten einer PDF-Datei und speichert sie. Gibt je Seite Dauer und Beschreibung zurück."""
    if LLM_API != "ollama":
        raise RuntimeError("Bildbeschreibungen brauchen LLM_API=ollama")
    if path.suffix.lower() != ".pdf":
        raise DocumentError("Bilder werden nur aus PDF gelesen. PowerPoint bitte vorher als PDF exportieren")

    # Modell und Prompt gehören zum Fingerabdruck: Ändern sie sich, wird neu beschrieben.
    fingerprint = path.read_bytes() + f"{VISION_MODEL}{VISION_PROMPT}{VISION_OPTIONS}{MAX_IMAGE_SIDE}".encode()
    content_hash = hashlib.sha256(fingerprint).hexdigest()
    if get_store().has_document(course_id, content_hash, settings, kind="image_description"):
        return []

    log, chunks = [], []
    with pdfium.PdfDocument(path) as pdf:
        for number in range(1, len(pdf) + 1):
            start = time.perf_counter()
            description = describe_image(render_page(pdf[number - 1]))
            chunks += embed_chunks(description, settings, number)
            log.append({"document": path.name, "page": number, "model": VISION_MODEL,
                        "duration_ms": round((time.perf_counter() - start) * 1000), "description": description})

    get_store().add_document(course_id, path.name, chunks, settings, content_hash,
                             kind="image_description", page_kind="Seite", replace_same_title=True)
    return log
