"""
Kursdateien einlesen:

    python -m app.ingest_files --course KURS-ID ../data/material
    python -m app.ingest_files --course KURS-ID ../data/material --images     (Pilot C2)
    python -m app.ingest_files --course KURS-ID --sample 10                   (Stichprobe zeigen)
"""

import argparse
import random
from datetime import datetime
from pathlib import Path

from .documents import SUPPORTED, DocumentError
from .images import ingest_images
from .ingest import ingest_file
from .run_log import append_jsonl
from .settings import DEFAULT_SETTINGS
from .vector_store import get_store


def find_files(paths: list[Path]) -> list[Path]:
    """Ordner werden durchsucht (nur passende Dateitypen), einzeln genannte Dateien immer genommen."""
    files = []
    for path in paths:
        if path.is_dir():
            # "~$..." sind Sperrdateien, die Office beim Öffnen anlegt.
            files += sorted(f for f in path.rglob("*")
                            if f.suffix.lower() in SUPPORTED and not f.name.startswith("~$"))
        else:
            files.append(path)
    return files


def show_sample(course_id: str, size: int):
    """Zeigt zufällige Abschnitte, um sie von Hand mit dem Original zu vergleichen."""
    chunks = [c for c in get_store().list_chunks(course_id, DEFAULT_SETTINGS) if c["page_number"]]
    for chunk in random.sample(chunks, min(size, len(chunks))):
        print(f"\n--- {chunk['title']}, {chunk['page_kind']} {chunk['page_number']}\n{chunk['content']}")
    print(f"\n{min(size, len(chunks))} von {len(chunks)} Abschnitten")


def main():
    parser = argparse.ArgumentParser(description="Kursdateien einlesen")
    parser.add_argument("paths", nargs="*", type=Path, help="Dateien oder Ordner")
    parser.add_argument("--course", required=True, help="Kurs-ID")
    parser.add_argument("--images", action="store_true", help="zusätzlich Seitenbilder beschreiben (Pilot C2)")
    parser.add_argument("--sample", type=int, metavar="N", help="N zufällige Abschnitte anzeigen")
    args = parser.parse_args()

    files = find_files(args.paths)
    if not files and not args.sample:
        parser.error("keine PDF- oder PPTX-Dateien gefunden")

    # Der Dateiname ist die Quellenangabe und muss deshalb eindeutig sein.
    names = [file.name for file in files]
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        parser.error(f"Dateiname kommt mehrfach vor, bitte umbenennen: {', '.join(duplicates)}")

    failed = 0
    image_log = Path("../runs") / f"images-{datetime.now():%Y%m%d-%H%M%S}.jsonl"
    for file in files:
        try:
            print(f"{file.name}: {ingest_file(args.course, file)}")
            if args.images:
                entries = ingest_images(args.course, file, DEFAULT_SETTINGS)
                for entry in entries:
                    append_jsonl(image_log, entry)
                print(f"{file.name}: {len(entries)} Bildbeschreibungen neu")
        except (DocumentError, OSError) as error:
            failed += 1
            print(f"{file.name}: ABGELEHNT. {error}")

    if args.sample:
        show_sample(args.course, args.sample)
    if failed:
        raise SystemExit(f"{failed} Datei(en) abgelehnt")


if __name__ == "__main__":
    main()
