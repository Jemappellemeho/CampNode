# quiz-lab

Code for the bachelor thesis *Content-Guided Generation and Selection of Diverse Assessment
Questions*. The source of truth is `../Expose.md`.

Separate from CampNode: own SQLite database, own dependencies, run from the command line.
CampNode can call it later through a small HTTP endpoint (final test on the Tests page).

## Structure

| Path | Content |
|---|---|
| `run.py` | Command line entry point |
| `quiz_lab/` | Python package: configuration, database, later material processing, generation, validation, selection, metrics |
| `config/` | One configuration file per topic (source, quotas, model, settings) |
| `prompts/` | Generation prompt templates (frozen versions) |
| `data/materials/` | Source PDFs (not committed) |
| `data/sections/` | Hand-checked section lists per topic and version (headings and pages only) |
| `data/passages/` | Built passages and review files (contain book text, not committed) |
| `data/units/` | Frozen information unit lists (v1, v2, ...) |
| `data/quiz_lab.sqlite` | Local database (not committed) |
| `scripts/` | One-off checks, e.g. the API key |
| `tests/` | Unit tests |

## Setup

```bash
cd quiz-lab
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # then add the API key
```

## Usage

```bash
python run.py show --topic testing     # configuration, checks, code version
python run.py db init                  # create the local database
python run.py db summary               # what is stored so far
python run.py material draft --topic testing   # propose the section list from the PDF headings
python run.py material build --topic testing   # sections and passages -> data/passages/
python -m unittest discover tests      # tests
```

Every run saves its run ID and the Git commit of the code (`-dirty` if quiz-lab has
uncommitted changes), so commit before generating quizzes for the pilot or the experiment.
