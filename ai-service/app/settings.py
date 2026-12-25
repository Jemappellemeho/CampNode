"""
Alle Stellschrauben des RAG-Systems an einer Stelle.

Der Dienst liest sie aus Umgebungsvariablen. Die Evaluation erzeugt stattdessen
für jede Konfiguration ein eigenes RagSettings-Objekt (siehe evaluation/run.py).
Die Standardwerte entsprechen dem bisherigen Betrieb.
"""

import os
from dataclasses import dataclass, fields

from . import config  # noqa: F401  (lädt die .env-Datei)

# Manche Embedding-Modelle erwarten laut Modellkarte einen Vorsatz: einen für Dokumente, einen für Fragen.
# Ollama ergänzt ihn nicht selbst.
EMBED_PREFIXES = {
    "nomic-embed-text": ("search_document: ", "search_query: "),
}

TRUE_WORDS, FALSE_WORDS = {"true", "1", "yes", "ja"}, {"false", "0", "no", "nein"}


@dataclass(frozen=True)  # frozen: Werte können während eines Laufs nicht versehentlich geändert werden.
class RagSettings:
    # Modelle
    chat_model: str = "mistral"
    embed_model: str = "nomic-embed-text"
    embed_prefix: bool = False           # Vorsatz aus EMBED_PREFIXES verwenden

    # Suche
    retrieval: bool = True               # False = C0 (ohne Kursmaterial), True = C1 (mit Kursmaterial)
    chunk_size_words: int = 150          # wirkt beim Einlesen
    top_k: int = 3                       # wie viele Abschnitte höchstens an das Modell gehen
    threshold: float | None = None       # Mindestähnlichkeit; None = kein Schwellenwert
    include_images: bool = False         # True = C2 (auch Bildbeschreibungen durchsuchen)
    self_healing: bool = True            # fehlende Kursthemen automatisch einlesen; in Versuchen aus

    # Antwort
    prompt_id: str = "legacy"            # siehe prompts.py
    temperature: float = 0.3             # 0 = möglichst immer dieselbe Antwort
    seed: int | None = None              # Startwert für den Zufall
    num_ctx: int | None = None           # Kontextlänge in Tokens (nur LLM_API=ollama)
    num_predict: int | None = None       # maximale Antwortlänge in Tokens

    def __post_init__(self):
        """Prüft die Werte sofort, statt mitten in einem langen Lauf zu scheitern."""
        from .prompts import PROMPT_IDS
        if self.chunk_size_words < 1 or self.top_k < 1:
            raise ValueError("chunk_size_words und top_k müssen mindestens 1 sein")
        if self.threshold is not None and not -1 <= self.threshold <= 1:
            raise ValueError("threshold muss zwischen -1 und 1 liegen")
        if self.prompt_id not in PROMPT_IDS:
            raise ValueError(f"prompt_id '{self.prompt_id}' ist unbekannt. Erlaubt: {', '.join(PROMPT_IDS)}")
        if not self.retrieval and self.prompt_id == "legacy":
            raise ValueError("Ohne Retrieval bitte prompt_id p1: Der alte Prompt verlangt Kontext")

    @property
    def index_id(self) -> str:
        """
        Name des Suchbestands. Abschnitte sind nur vergleichbar, wenn Modell, Vorsatz
        und Abschnittslänge gleich sind. Ändert sich eines davon, muss neu eingelesen werden.
        """
        return f"{self.embed_model}|{'prefix' if self.embed_prefix else 'plain'}|{self.chunk_size_words}w"

    def embedding_input(self, text: str, is_question: bool) -> str:
        # Zeilenumbrüche entfernen für ein sauberes Eingabeformat
        text = text.replace("\n", " ")
        if not self.embed_prefix:
            return text
        name = self.embed_model.split(":")[0]
        if name not in EMBED_PREFIXES:
            raise ValueError(f"Für {name} ist kein Vorsatz bekannt. embed_prefix ausschalten oder ergänzen")
        return EMBED_PREFIXES[name][1 if is_question else 0] + text

    @classmethod
    def from_env(cls) -> "RagSettings":
        """Name der Variable = Feldname in Großbuchstaben, z.B. TOP_K. Leer = Standardwert."""
        env_names = {"chat_model": "AI_CHAT_MODEL", "embed_model": "AI_EMBED_MODEL"}
        values = {}
        for field in fields(cls):
            name = env_names.get(field.name, field.name.upper())
            raw = (os.getenv(name) or "").strip()
            if raw:
                # "int" bei einfachen Typen, "int | None" bei optionalen
                type_name = field.type.__name__ if isinstance(field.type, type) else str(field.type)
                values[field.name] = _convert(name, raw, type_name)
        return cls(**values)


def _convert(name: str, raw: str, type_name: str):
    """Umgebungsvariablen sind immer Text. Hier werden daraus Zahlen und Ja/Nein-Werte."""
    if type_name.startswith("bool"):
        if raw.lower() in TRUE_WORDS | FALSE_WORDS:
            return raw.lower() in TRUE_WORDS
        raise ValueError(f"{name}='{raw}' muss true oder false sein")
    try:
        if type_name.startswith("int"):
            return int(raw)
        if type_name.startswith("float"):
            return float(raw)
    except ValueError:
        raise ValueError(f"{name}='{raw}' ist keine gültige Zahl") from None
    return raw


# Einstellungen des laufenden Dienstes
DEFAULT_SETTINGS = RagSettings.from_env()
