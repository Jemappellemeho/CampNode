"""Automatische Kennzahlen. Reine Rechenfunktionen ohne Datenbank und Modell."""

import statistics


def evidence_rank(entry: dict, evidence: dict) -> int | None:
    """
    Auf welchem Platz der Suchtreffer steht die richtige Seite? None = nicht gefunden.
    Gezählt wird vor dem Schwellenwert, damit die Suche selbst beurteilt wird.
    """
    for rank, chunk in enumerate(entry["retrieved"], start=1):
        if chunk["document"] == evidence["document"] and chunk["page"] == evidence["page"]:
            return rank
    return None


def recall_at_3(ranks: list[int | None]) -> float | None:
    """Anteil der Fragen, bei denen die richtige Seite unter den ersten 3 Treffern ist."""
    return sum(rank is not None and rank <= 3 for rank in ranks) / len(ranks) if ranks else None


def mrr(ranks: list[int | None]) -> float | None:
    """Mean Reciprocal Rank: Platz 1 zählt 1, Platz 2 zählt 1/2, nicht gefunden zählt 0. Davon der Durchschnitt."""
    return sum(1 / rank if rank else 0 for rank in ranks) / len(ranks) if ranks else None


def median(values: list) -> float | None:
    values = [value for value in values if value is not None]
    return statistics.median(values) if values else None


def percentile_95(values: list) -> float | None:
    """95 % der Werte liegen höchstens hier. Zwischen zwei Messwerten wird linear interpoliert."""
    values = sorted(value for value in values if value is not None)
    if len(values) < 2:
        return values[0] if values else None
    return statistics.quantiles(values, n=100, method="inclusive")[94]


def maximum(values: list) -> float | None:
    values = [value for value in values if value is not None]
    return max(values) if values else None
