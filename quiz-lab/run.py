"""Command line entry point of quiz-lab.

Run from the quiz-lab folder with the virtual environment active:
    python run.py show --topic testing                       # configuration, checks, code version
    python run.py db init                                    # create the local database
    python run.py db summary                                 # what is stored so far
    python run.py generate --topic testing --approach B --run 1 --phase dev
"""
from __future__ import annotations

import argparse
import json
import sys

from quiz_lab import db
from quiz_lab.config import (ConfigError, available_topics, check_config, file_sha256,
                             load_config, QUIZ_LAB_DIR)


def show(args: argparse.Namespace) -> int:
    config = load_config(args.topic)
    errors, open_points = check_config(config)

    print(f"Topic:         {config['topic']}")
    print(f"Source:        {config['source'].get('title')}, pages {config['source'].get('pages')}")
    pdf = QUIZ_LAB_DIR / config["source"].get("pdf", "")
    print(f"PDF SHA-256:   {file_sha256(pdf) if pdf.is_file() else 'file missing'}")
    gen = config["generation"]
    print(f"Model:         {gen.get('provider')} / {gen.get('model')}, temperature {gen.get('temperature')},"
          f" reasoning {gen.get('reasoning_effort')}")
    print(f"Prompt:        {gen.get('prompt')}")
    print(f"Quotas:        {json.dumps(config['quotas']) if config['quotas'] else 'not set yet'}")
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


def database(args: argparse.Namespace) -> int:
    db.main([args.command])
    return 0


def generate(args: argparse.Namespace) -> int:
    config = load_config(args.topic)
    errors, _ = check_config(config)
    if errors:
        print("Configuration not ready for generation:")
        for error in errors:
            print(f"  - {error}")
        return 1
    # The run ID and the Git commit are saved by db.create_run when generation starts.
    print(f"Would create run {args.topic}-{args.approach}-r{args.run}"
          f"{'' if args.phase == 'main' else '-' + args.phase} at code version {db.current_git_commit()}.")
    print("Generation itself is not implemented yet (plan steps 6-8).")
    return 1


def main() -> int:
    parser = argparse.ArgumentParser(prog="run.py", description="quiz-lab: quiz generation experiment")
    sub = parser.add_subparsers(dest="action", required=True)

    p_show = sub.add_parser("show", help="show and check a topic configuration")
    p_show.add_argument("--topic", required=True, choices=available_topics())
    p_show.set_defaults(func=show)

    p_db = sub.add_parser("db", help="local database")
    p_db.add_argument("command", choices=["init", "summary"])
    p_db.set_defaults(func=database)

    p_gen = sub.add_parser("generate", help="generate one quiz")
    p_gen.add_argument("--topic", required=True, choices=available_topics())
    p_gen.add_argument("--approach", required=True, choices=["A", "B", "C"])
    p_gen.add_argument("--run", required=True, type=int, help="run number (1-3)")
    p_gen.add_argument("--phase", default="dev", choices=["dev", "pilot", "validation", "main"])
    p_gen.set_defaults(func=generate)

    args = parser.parse_args()
    try:
        return args.func(args)
    except ConfigError as err:
        print(err)
        return 1


if __name__ == "__main__":
    sys.exit(main())
