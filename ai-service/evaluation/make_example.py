"""
Erzeugt einen kleinen erfundenen Beispielkurs samt Testset, um alles ohne echtes Kursmaterial auszuprobieren:

    python -m evaluation.make_example ../data/beispiel

Die Fakten sind frei erfunden. Ohne Retrieval (C0) kann das Modell sie also nicht kennen.
"""

import argparse
import json
from pathlib import Path

from pptx import Presentation
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfgen import canvas

PDF_PAGES = [
    ["Das Kolibri-Protokoll", "Kolibri ist ein erfundenes Netzwerkprotokoll für Sensoren.",
     "Es überträgt Messwerte in Paketen mit höchstens 48 Byte Nutzdaten."],
    ["Verbindungsaufbau", "Ein Sensor meldet sich mit der Nachricht WAKE an.",
     "Die Basisstation antwortet innerhalb von 200 Millisekunden mit READY.",
     "Bleibt READY aus, wiederholt der Sensor WAKE höchstens dreimal."],
    ["Energiesparen", "Zwischen zwei Messungen schaltet der Sensor den Funk ab.",
     "Dadurch sinkt der Stromverbrauch, weil der Empfänger am meisten Energie braucht."],
]
SLIDES = [
    ("Fehlerbehandlung",
     "Jedes Paket enthält eine Prüfsumme mit 16 Bit. Ist sie falsch, verwirft die Basisstation das Paket."),
    ("Sicherheit",
     "Kolibri verschlüsselt Pakete mit einem Schlüssel, der alle 12 Stunden gewechselt wird. "
     "Ein häufiger Wechsel begrenzt den Schaden, wenn ein Schlüssel bekannt wird."),
]
BARS = [("Sensor A", 30), ("Sensor B", 75), ("Sensor C", 50)]
NO_ANSWER = "Das Kursmaterial enthält dazu keine Antwort."


def question(id, split, category, text, reference, document=None, page=None, unanswerable=None):
    return {"id": id, "split": split, "category": category, "unanswerable_type": unanswerable,
            "image_dependent": split == "pilot", "question": text, "reference_answer": reference,
            "evidence": {"document": document, "page": page} if document else None,
            "origin": "abgeleitet", "anonymized_checked": True}


QUESTIONS = [
    question("D-1", "dev", "fakt", "Wie groß ist die Prüfsumme bei Kolibri?", "16 Bit", "kolibri2.pptx", 1),
    question("D-2", "dev", "erklaer", "Warum schaltet ein Kolibri-Sensor den Funk ab?",
             "Der Empfänger braucht am meisten Energie.", "kolibri1.pdf", 3),
    question("D-3", "dev", "unbeantwortbar", "Wie backt man Sauerteigbrot?", NO_ANSWER, unanswerable="ausserhalb"),
    question("T-1", "test", "fakt", "Wie viele Byte Nutzdaten passen höchstens in ein Kolibri-Paket?", "48 Byte",
             "kolibri1.pdf", 1),
    question("T-2", "test", "fakt", "Wie oft wird der Schlüssel bei Kolibri gewechselt?", "Alle 12 Stunden",
             "kolibri2.pptx", 2),
    question("T-3", "test", "erklaer", "Was macht ein Kolibri-Sensor, wenn er kein READY erhält?",
             "Er wiederholt WAKE höchstens dreimal.", "kolibri1.pdf", 2),
    question("T-4", "test", "unbeantwortbar", "Wer hat das Kolibri-Protokoll entwickelt?", NO_ANSWER,
             unanswerable="ausserhalb"),
    question("T-5", "test", "unbeantwortbar", "Warum verschlüsselt Kolibri nur jedes zweite Paket?", NO_ANSWER,
             unanswerable="falsche_voraussetzung"),
    question("P-1", "pilot", "fakt", "Welcher Sensor hat im Balkendiagramm den höchsten Stromverbrauch?", "Sensor B",
             "kolibri3.pdf", 1),
]


def write_text_pdf(path: Path):
    pdf = canvas.Canvas(str(path), pagesize=landscape(A4))
    for title, *lines in PDF_PAGES:
        pdf.setFont("Helvetica-Bold", 28)
        pdf.drawString(60, 500, title)
        pdf.setFont("Helvetica", 18)
        for number, line in enumerate(lines):
            pdf.drawString(60, 430 - 40 * number, line)
        pdf.showPage()
    pdf.save()


def write_chart_pdf(path: Path):
    """Der größte Balken ist nur im Bild zu erkennen, die Werte stehen nicht im Text."""
    pdf = canvas.Canvas(str(path), pagesize=landscape(A4))
    pdf.setFont("Helvetica-Bold", 28)
    pdf.drawString(60, 520, "Stromverbrauch der Sensoren")
    pdf.setFont("Helvetica", 18)
    for number, (name, value) in enumerate(BARS):
        x = 120 + 220 * number
        pdf.setFillColorRGB(0.2, 0.4, 0.8)
        pdf.rect(x, 100, 120, value * 5, fill=1)
        pdf.setFillColorRGB(0, 0, 0)
        pdf.drawString(x + 20, 70, name)
    pdf.save()


def write_slides(path: Path):
    deck = Presentation()
    for title, text in SLIDES:
        slide = deck.slides.add_slide(deck.slide_layouts[1])
        slide.shapes.title.text, slide.placeholders[1].text = title, text
    deck.save(str(path))


def main():
    parser = argparse.ArgumentParser(description="Beispielkurs erzeugen")
    parser.add_argument("folder", type=Path)
    folder = parser.parse_args().folder
    folder.mkdir(parents=True, exist_ok=True)
    write_text_pdf(folder / "kolibri1.pdf")
    write_slides(folder / "kolibri2.pptx")
    write_chart_pdf(folder / "kolibri3.pdf")
    (folder / "testset.jsonl").write_text(
        "\n".join(json.dumps(q, ensure_ascii=False) for q in QUESTIONS) + "\n", encoding="utf-8")
    print(f"3 Dateien und testset.jsonl in {folder}")


if __name__ == "__main__":
    main()
