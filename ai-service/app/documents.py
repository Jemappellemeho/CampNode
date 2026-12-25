"""Liest PDF- und PowerPoint-Dateien und liefert den Text je Seite oder Folie."""

import re
from dataclasses import dataclass
from pathlib import Path

import pypdfium2 as pdfium
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

SUPPORTED = (".pdf", ".pptx")


class DocumentError(Exception):
    """Datei kann nicht verwendet werden. Die Meldung ist für Menschen gedacht."""


@dataclass
class Page:
    number: int  # beginnt bei 1, wie im Dokument gezählt
    text: str


def read_document(path: Path) -> tuple[str, list[Page]]:
    """Gibt die Seitenart ("Seite" oder "Folie") und alle Seiten zurück."""
    suffix = path.suffix.lower()
    if suffix not in SUPPORTED:
        raise DocumentError(f"Dateityp {suffix or '(ohne Endung)'} wird nicht unterstützt, nur {', '.join(SUPPORTED)}")
    try:
        page_kind, pages = ("Seite", _read_pdf(path)) if suffix == ".pdf" else ("Folie", _read_pptx(path))
    except Exception as error:  # Die Bibliotheken werfen bei defekten Dateien sehr verschiedene Fehler.
        raise DocumentError(f"Datei ist nicht lesbar (beschädigt oder mit Passwort geschützt?): {error}") from error

    if not any(page.text for page in pages):
        raise DocumentError("Kein Text gefunden. Vermutlich ein Scan, der erst Texterkennung (OCR) braucht")
    return page_kind, pages


def _read_pdf(path: Path) -> list[Page]:
    with pdfium.PdfDocument(path) as pdf:
        pages = []
        for index in range(len(pdf)):
            page = pdf[index]
            text_page = page.get_textpage()
            pages.append(Page(index + 1, clean_text(text_page.get_text_bounded())))
            text_page.close()
            page.close()
        return pages


def _read_pptx(path: Path) -> list[Page]:
    # Notizen bleiben draußen: Studierende sehen sie auf den Folien nicht.
    # Ausgeblendete Folien zählen mit, damit die Nummern zur Datei passen.
    return [
        Page(number, clean_text("\n".join(_shape_texts(slide.shapes))))
        for number, slide in enumerate(Presentation(str(path)).slides, start=1)
    ]


def _shape_texts(shapes):
    """Text aus Textfeldern, Tabellen und Gruppen (eine Gruppe enthält wieder Formen)."""
    for shape in shapes:
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from _shape_texts(shape.shapes)
        elif shape.has_text_frame:
            yield shape.text_frame.text
        elif getattr(shape, "has_table", False) and shape.has_table:
            for row in shape.table.rows:
                yield " | ".join(cell.text for cell in row.cells)


def clean_text(text: str) -> str:
    # pdfium markiert eine Silbentrennung am Zeilenende mit einem Sonderzeichen: "Daten\ufffe\r\nbank" -> "Datenbank"
    text = re.sub(r"[\ufffe\x02\u00ad]\s*", "", text)
    # PostgreSQL kann das Zeichen NUL nicht speichern.
    return text.replace("\x00", "").strip()
