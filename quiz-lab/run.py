"""Command line entry point of quiz-lab.

Run from the quiz-lab folder with the virtual environment active:
    python run.py show --topic testing                       # configuration, checks, code version
    python run.py db init                                    # create the local database
    python run.py db summary                                 # what is stored so far
    python run.py material draft --topic testing             # propose the section list from the PDF
    python run.py material build --topic testing             # sections and passages -> data/passages/
    python run.py generate --topic testing --approach B --run 1 --phase dev

How this file is organised:
    - one function per command: show(), database(), material(), generate()
    - main() at the bottom reads the command line and calls the matching function
    - every function returns an exit code: 0 = success, 1 = something is wrong
      (the terminal and scripts can check it; the message explains what to fix)

The real work happens in the package quiz_lab/:
    config.py    reads and checks config/<topic>.yaml
    db.py        the local SQLite database (data/quiz_lab.sqlite)
    material.py  PDF -> clean text -> sections -> passages
This file only connects them and prints the results.
"""
from __future__ import annotations

import argparse                        # standard library: parses "show --topic testing" etc.
import json
import sys
from datetime import datetime, timezone

from quiz_lab import db
from quiz_lab import material as mat   # "mat" keeps lines short: mat.extract_blocks(...)
from quiz_lab.config import (ConfigError, available_topics, check_config, file_sha256,
                             load_config, QUIZ_LAB_DIR)


# ========== command: show

def show(args: argparse.Namespace) -> int:
    """Print the configuration of one topic and everything that is still missing.

    Nothing is changed; this is the quick "where do I stand?" command."""
    # Read config/<topic>.yaml and check it. errors block generation (e.g. the PDF is
    # missing or the quotas do not sum to 15); open_points are values still set to null
    # in the file that must be fixed before the pilot (e.g. the thresholds).
    config = load_config(args.topic)
    errors, open_points = check_config(config)

    print(f"Topic:         {config['topic']}")
    print(f"Source:        {config['source'].get('title')}, pages {config['source'].get('pages')}")
    # The SHA-256 hash is a fingerprint of the PDF file: if one byte changes, the hash changes.
    # It is compared with source.sha256 in the config so nobody silently swaps the material.
    pdf = QUIZ_LAB_DIR / config["source"].get("pdf", "")
    print(f"PDF SHA-256:   {file_sha256(pdf) if pdf.is_file() else 'file missing'}")
    gen = config["generation"]
    print(f"Model:         {gen.get('provider')} / {gen.get('model')}, temperature {gen.get('temperature')},"
          f" reasoning {gen.get('reasoning_effort')}")
    print(f"Prompt:        {gen.get('prompt')}")
    print(f"Quotas:        {json.dumps(config['quotas']) if config['quotas'] else 'not set yet'}")
    # Section list of step 3: data/sections/<topic>_<version>.yaml, draft or frozen.
    sections = mat.section_list_path(config["topic"], config["section_list_version"])
    status = mat.load_section_list(config["topic"], config["section_list_version"])["status"] \
        if sections.is_file() else "missing"
    print(f"Section list:  {sections.relative_to(QUIZ_LAB_DIR)} ({status})")
    # Git commit of the code; "-dirty" means there are uncommitted changes in quiz-lab.
    print(f"Code version:  {db.current_git_commit()}")

    if open_points:
        print("\nStill to fix before the pilot:")
        for point in open_points:
            print(f"  - {point}")
    if errors:
        print("\nNot ready for generation:")
        for error in errors:
            print(f"  - {error}")
        return 1
    print("\nConfiguration OK.")
    return 0


# ========== command: db

def database(args: argparse.Namespace) -> int:
    """'db init' creates data/quiz_lab.sqlite (or upgrades it); 'db summary' counts the rows.

    The work is done by quiz_lab/db.py; this only forwards the word init or summary."""
    db.main([args.command])
    return 0


# ========== command: generate

def generate(args: argparse.Namespace) -> int:
    """Generate one quiz for one approach (A, B or C). Not implemented yet (plan steps 6-8).

    For now it only checks that the configuration is ready and shows the run ID it would use."""
    config = load_config(args.topic)
    errors, _ = check_config(config)
    if errors:
        print("Configuration not ready for generation:")
        for error in errors:
            print(f"  - {error}")
        return 1
    # Run ID format: testing-B-r1-dev (topic, approach, run number, phase; no phase for "main").
    # The run ID and the Git commit are saved by db.create_run when generation starts.
    print(f"Would create run {args.topic}-{args.approach}-r{args.run}"
          f"{'' if args.phase == 'main' else '-' + args.phase} at code version {db.current_git_commit()}.")
    print("Generation itself is not implemented yet (plan steps 6-8).")
    return 1


# ========== command: material

def material(args: argparse.Namespace) -> int:
    """Plan step 3: section list (draft, checked by hand) and passages (build).

    material draft  reads the PDF headings and WRITES data/sections/<topic>_v1.yaml.
                    You check and edit that file by hand.
    material build  reads the PDF and YOUR checked yaml, and writes
                    data/passages/<topic>_v1.json         (passages for the model, used later)
                    data/passages/<topic>_v1_review.txt   (the same text, readable, for checking)
                    plus one row in the database table "materials" with the file hashes."""

    # --- 1. Find the PDF and make sure it is the same file as when the config was written.
    config = load_config(args.topic)
    source = config["source"]
    pdf = QUIZ_LAB_DIR / source["pdf"]
    if not pdf.is_file():
        print(f"Source PDF not found: {source['pdf']}")
        return 1
    sha = file_sha256(pdf)
    if source.get("sha256") and sha != source["sha256"]:
        print("Source PDF has changed: its SHA-256 does not match source.sha256 in the config.")
        return 1

    # --- 2. Read the PDF into paragraph blocks (both commands need them).
    # "version" is v1 now; a changed section list later becomes v2 in a new file.
    version = config["section_list_version"]
    path = mat.section_list_path(args.topic, version)          # data/sections/testing_v1.yaml
    # pages "175-192" -> first page 175, so PDF page 1 is reported as book page 175.
    # report lists what was removed automatically (stray letters, headers, watermark).
    blocks, report = mat.extract_blocks(pdf, mat.first_page_number(source["pages"]))

    # --- 3a. DRAFT: propose the section list from the headings found in the PDF.
    if args.command == "draft":
        if path.exists():
            # A frozen list is final: it is part of the experiment and must never change.
            if mat.load_section_list(args.topic, version).get("status") == "frozen":
                print(f"{path.name} is frozen and is never overwritten. Use a new version (v2).")
                return 1
            # A draft may already contain your manual edits; replacing it needs --force.
            if not args.force:
                print(f"{path.name} exists. Use --force to replace the draft (your edits are lost).")
                return 1
        data = mat.draft_section_list(blocks, args.topic, version, sha)
        mat.write_section_list(data, path)
        print(f"Draft written: {path.relative_to(QUIZ_LAB_DIR)}")
        print(f"  {len(data['sections'])} sections, {len(data['sidebars'])} sidebars.")
        print("Next: check it against the PDF, then run: python run.py material build --topic "
              f"{args.topic}")
        return 0

    # --- 3b. BUILD: use the checked section list to make sections and passages.
    section_list = mat.load_section_list(args.topic, version)
    # The yaml remembers which PDF it was made from; a different PDF would not match.
    if section_list.get("source_sha256") != sha:
        print("The section list was drafted from a different PDF (source_sha256 differs).")
        return 1
    # Passage size limits from the config (block "material"), with the defaults 3 and 1200.
    settings = {"max_paragraphs": config.get("material", {}).get("passage_max_paragraphs", 3),
                "max_chars": config.get("material", {}).get("passage_max_chars", 1200)}
    try:
        result = mat.build_material(blocks, section_list, **settings)
    except mat.MaterialError as err:
        # Stops here if a heading in the PDF is missing from the yaml, a section of the yaml
        # is not in the PDF, or a manual replacement matches no text. Nothing is written.
        print("The PDF and the section list do not match:")
        for line in str(err).splitlines():
            print(f"  - {line}")
        return 1

    # --- 4. Put everything needed to reproduce this build into one dictionary.
    sections = result["sections"]
    material = {
        "topic": args.topic,
        "section_list_version": version,
        "section_list_status": section_list["status"],       # draft or frozen
        "source": {"title": source.get("title"), "pages": source.get("pages"),
                   "pdf": source["pdf"], "sha256": sha},
        "settings": settings,
        "extraction": {"stray_letters_removed": report.stray_letters,
                       "blocks_dropped": report.dropped_blocks},
        "code_version": db.current_git_commit(),
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "num_sections": len(sections),
        "num_passages": sum(len(s["passages"]) for s in sections),
        "sections": sections,                                  # the passages themselves
    }

    # --- 5. Write the two output files (both contain book text, so Git ignores data/passages/).
    mat.PASSAGES_DIR.mkdir(parents=True, exist_ok=True)
    # JSON: for the program (generation in step 6 reads it). Not meant for reading by eye.
    out = mat.PASSAGES_DIR / f"{args.topic}_{version}.json"
    out.write_text(json.dumps(material, ensure_ascii=False, indent=2), encoding="utf-8")
    # TXT: the same passages laid out for a person, to compare with the PDF.
    review = mat.PASSAGES_DIR / f"{args.topic}_{version}_review.txt"
    review.write_text(mat.review_text(material), encoding="utf-8")

    # --- 6. Record the build in the database: which PDF, which section list, which passage
    # file (as hashes), so every later run can prove which material it used.
    conn = db.connect()
    material_id = db.save_material(
        conn, args.topic, version, section_list["status"], sha, file_sha256(path),
        str(out.relative_to(QUIZ_LAB_DIR)), file_sha256(out), material["num_sections"],
        material["num_passages"], settings)

    # --- 7. Print a short table: one line per section with its pages and number of passages.
    print(f"{'ID':4} {'Title':36} {'Pages':8} Passages")
    for s in sections:
        pages = sorted({p["page"] for p in s["passages"]} | {p["page_end"] for p in s["passages"]})
        span = f"{pages[0]}-{pages[-1]}" if pages and pages[0] != pages[-1] else str(s["page"])
        print(f"{s['id']:4} {s['title'][:36]:36} {span:8} {len(s['passages'])}")
    # Passages with unusual characters (#, %, ^, a lone letter) are marked "!!" in the review file.
    flagged = sum(1 for s in sections for p in s["passages"] if mat.suspicious(p["text"]))
    print(f"\n{material['num_sections']} sections, {material['num_passages']} passages, "
          f"{len(report.stray_letters)} stray letters removed, {flagged} passages marked '!!' to check.")
    print(f"Passages: {out.relative_to(QUIZ_LAB_DIR)}")
    print(f"Review:   {review.relative_to(QUIZ_LAB_DIR)}  (compare with the PDF)")
    print(f"Saved in the database as material {material_id}.")
    if section_list["status"] != "frozen":
        print("Section list is still a draft: freeze it after the check (status: frozen) and build again.")
    return 0


# ================ command line

def main() -> int:
    """Read the command line, then call the function of the chosen command.

    argparse builds the help text automatically: try  python run.py --help
    or  python run.py material --help."""
    parser = argparse.ArgumentParser(prog="run.py", description="quiz-lab: quiz generation experiment")
    # Each sub-parser is one command (show, db, material, generate) with its own options.
    # set_defaults(func=...) remembers which function handles that command.
    sub = parser.add_subparsers(dest="action", required=True)

    p_show = sub.add_parser("show", help="show and check a topic configuration")
    # choices=available_topics(): only topics with a file in config/ are accepted.
    p_show.add_argument("--topic", required=True, choices=available_topics())
    p_show.set_defaults(func=show)

    p_db = sub.add_parser("db", help="local database")
    p_db.add_argument("command", choices=["init", "summary"])
    p_db.set_defaults(func=database)

    p_mat = sub.add_parser("material", help="section list and passages of a topic (plan step 3)")
    p_mat.add_argument("command", choices=["draft", "build"])
    p_mat.add_argument("--topic", required=True, choices=available_topics())
    p_mat.add_argument("--force", action="store_true", help="replace an existing draft section list")
    p_mat.set_defaults(func=material)

    p_gen = sub.add_parser("generate", help="generate one quiz")
    p_gen.add_argument("--topic", required=True, choices=available_topics())
    p_gen.add_argument("--approach", required=True, choices=["A", "B", "C"])
    p_gen.add_argument("--run", required=True, type=int, help="run number (1-3)")
    p_gen.add_argument("--phase", default="dev", choices=["dev", "pilot", "validation", "main"])
    p_gen.set_defaults(func=generate)

    args = parser.parse_args()
    try:
        return args.func(args)        # e.g. show(args) for "python run.py show --topic testing"
    except ConfigError as err:
        # A broken or missing config file: print the reason instead of a long Python traceback.
        print(err)
        return 1


# Runs only when the file is started directly (python run.py ...), not when it is imported.
# sys.exit passes the 0/1 exit code to the terminal.
if __name__ == "__main__":
    sys.exit(main())
