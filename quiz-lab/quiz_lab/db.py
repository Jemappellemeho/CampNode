"""Local SQLite storage for the experiment (Exposé FR-09, section "Storage").

Separate from the CampNode database. The database file lives in quiz-lab/data/ and is not
committed; only this schema and the code are.

Groups from the Exposé and their tables:
    Run         runs, attempts
    Input       inputs, materials (prepared sections and passages of a topic, with file hashes)
    Settings    settings, llm_calls (what each request sent and which model actually answered)
    Output      candidates, selection_steps (C), questions (final quiz), invalid_items
    Evaluation  evaluations, reviewer_labels

Usage:
    python3 -m quiz_lab.db init       # create the database (safe to run again)
    python3 -m quiz_lab.db summary    # counts per table and the runs
"""
from __future__ import annotations

import json
import sqlite3
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

QUIZ_LAB_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = QUIZ_LAB_DIR / "data" / "quiz_lab.sqlite"
SCHEMA_VERSION = 2   # 2: table materials

SCHEMA = """
-- Run: one cell of the experiment (topic x approach x run number).
CREATE TABLE IF NOT EXISTS runs (
    run_id        TEXT PRIMARY KEY,               -- e.g. testing-C-r1
    topic         TEXT NOT NULL,
    approach      TEXT NOT NULL CHECK (approach IN ('A', 'B', 'C')),
    run_number    INTEGER NOT NULL,
    phase         TEXT NOT NULL CHECK (phase IN ('dev', 'pilot', 'validation', 'main')),
    created_at    TEXT NOT NULL,
    code_version  TEXT NOT NULL,                  -- Git commit, with "-dirty" if uncommitted changes
    notes         TEXT,
    UNIQUE (topic, approach, run_number, phase)
);

-- Attempt: a run is repeated as a new attempt if it fails (at most 3 attempts).
CREATE TABLE IF NOT EXISTS attempts (
    attempt_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id          TEXT NOT NULL REFERENCES runs (run_id),
    attempt_number  INTEGER NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
    failure_reason  TEXT,
    topup_rounds    INTEGER NOT NULL DEFAULT 0,   -- total top-up rounds over all requests
    started_at      TEXT NOT NULL,
    finished_at     TEXT,
    UNIQUE (run_id, attempt_number)
);

-- Input: material and frozen lists used by the run.
CREATE TABLE IF NOT EXISTS inputs (
    run_id                TEXT PRIMARY KEY REFERENCES runs (run_id),
    source_ref            TEXT NOT NULL,          -- e.g. Beginning Software Engineering, ch. 8, pp. 175-192
    source_file_hash      TEXT NOT NULL,          -- SHA-256 of the PDF
    section_list_version  TEXT NOT NULL,
    unit_list_version     TEXT NOT NULL,
    quotas_json           TEXT NOT NULL           -- {"S01": 2, "S02": 0, ...}, sum must be 15
);

-- Settings: model, prompt and embedding models, fixed before the pilot.
CREATE TABLE IF NOT EXISTS settings (
    run_id                     TEXT PRIMARY KEY REFERENCES runs (run_id),
    provider                   TEXT NOT NULL,
    model_name                 TEXT NOT NULL,     -- as requested
    prompt_version             TEXT NOT NULL,
    generation_params_json     TEXT NOT NULL,     -- temperature, reasoning effort, max tokens, seed, ...
    selection_model            TEXT,              -- C only
    selection_model_revision   TEXT,
    evaluation_model           TEXT,
    evaluation_model_revision  TEXT,
    config_json                TEXT NOT NULL      -- full configuration file as used
);

-- Every request to the LLM, including top-up rounds, with the raw answer.
CREATE TABLE IF NOT EXISTS llm_calls (
    call_id              INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id           INTEGER NOT NULL REFERENCES attempts (attempt_id),
    section_id           TEXT,                    -- NULL in A (all sections in one request)
    topup_round          INTEGER NOT NULL DEFAULT 0,  -- 0 = first request, 1-3 = top-up rounds
    requested_n          INTEGER NOT NULL,
    prompt_text          TEXT NOT NULL,
    raw_response         TEXT,
    model_reported       TEXT,                    -- model named in the response
    provider_reported    TEXT,
    system_fingerprint   TEXT,                    -- changes when the provider changes its setup
    tokens_in            INTEGER,
    tokens_out           INTEGER,
    latency_seconds      REAL,
    error                TEXT,
    created_at           TEXT NOT NULL
);

-- Every valid generated question. In A and B all of them end up in the quiz;
-- in C these are the candidates (2 x quota per section).
CREATE TABLE IF NOT EXISTS candidates (
    candidate_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id         INTEGER NOT NULL REFERENCES attempts (attempt_id),
    call_id            INTEGER REFERENCES llm_calls (call_id),
    candidate_number   INTEGER NOT NULL,          -- order within the section (tie-break in C)
    section_id         TEXT NOT NULL,             -- assigned section
    section_method     TEXT NOT NULL CHECK (section_method IN ('generated', 'embedding')),
    stem               TEXT NOT NULL,
    options_json       TEXT NOT NULL,             -- exactly four options
    correct_index      INTEGER NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
    source_page        INTEGER NOT NULL,
    best_passage_id    TEXT,                      -- C: best-matching passage of the section
    grounding          REAL,                      -- C: similarity to that passage
    selected           INTEGER NOT NULL DEFAULT 0 CHECK (selected IN (0, 1)),
    UNIQUE (attempt_id, section_id, candidate_number)
);

-- C: criteria of every remaining candidate at every pick (they are recalculated after each pick).
CREATE TABLE IF NOT EXISTS selection_steps (
    attempt_id      INTEGER NOT NULL REFERENCES attempts (attempt_id),
    section_id      TEXT NOT NULL,
    step            INTEGER NOT NULL,              -- 1 = first pick
    candidate_id    INTEGER NOT NULL REFERENCES candidates (candidate_id),
    unused_passage  INTEGER CHECK (unused_passage IN (0, 1)),
    difference      REAL,                          -- 1 - similarity to the most similar selected question
    picked          INTEGER NOT NULL DEFAULT 0 CHECK (picked IN (0, 1)),
    PRIMARY KEY (attempt_id, section_id, step, candidate_id)
);

-- The final quiz: 15 questions of a completed attempt.
CREATE TABLE IF NOT EXISTS questions (
    attempt_id    INTEGER NOT NULL REFERENCES attempts (attempt_id),
    position      INTEGER NOT NULL CHECK (position BETWEEN 1 AND 15),
    candidate_id  INTEGER NOT NULL REFERENCES candidates (candidate_id),
    PRIMARY KEY (attempt_id, position)
);

-- Questions rejected by the format checks, never repaired by hand.
CREATE TABLE IF NOT EXISTS invalid_items (
    invalid_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id   INTEGER NOT NULL REFERENCES attempts (attempt_id),
    call_id      INTEGER REFERENCES llm_calls (call_id),
    section_id   TEXT,
    raw_item     TEXT NOT NULL,                    -- the item as the model returned it
    reason       TEXT NOT NULL,
    created_at   TEXT NOT NULL
);

-- Metric results, automatic or computed from reviewer labels.
CREATE TABLE IF NOT EXISTS evaluations (
    evaluation_id              INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id                 INTEGER NOT NULL REFERENCES attempts (attempt_id),
    metric                     TEXT NOT NULL CHECK (metric IN
                                   ('coverage', 'redundancy', 'topic_distribution_accuracy')),
    source                     TEXT NOT NULL,      -- automatic | reviewer_agreed | reviewer_1 | reviewer_2
    value                      REAL NOT NULL,
    tau_cov                    REAL,
    tau_red                    REAL,
    evaluation_model           TEXT,
    evaluation_model_revision  TEXT,
    unit_list_version          TEXT,
    details_json               TEXT,               -- e.g. covered unit IDs, redundant pairs
    created_at                 TEXT NOT NULL
);

-- Reviewer labels per question.
CREATE TABLE IF NOT EXISTS reviewer_labels (
    attempt_id            INTEGER NOT NULL REFERENCES attempts (attempt_id),
    position              INTEGER NOT NULL,
    reviewer              TEXT NOT NULL,           -- R1 | R2 | agreed
    units_json            TEXT NOT NULL,           -- unit IDs tested by the question
    redundant_with_json   TEXT NOT NULL,           -- question positions, [] for none
    comment               TEXT,
    PRIMARY KEY (attempt_id, position, reviewer)
);
"""


# Added in schema version 2. Kept separate so that an existing version-1 database can be
# upgraded by running only this part (see MIGRATIONS and connect()).
MATERIALS_SCHEMA = """
-- Material preparation (FR-02, FR-03): one row per build of the sections and passages.
-- The passages themselves contain book text and stay in data/passages/ (not committed);
-- the hashes prove which PDF and which passage file a run used.
CREATE TABLE IF NOT EXISTS materials (
    material_id           INTEGER PRIMARY KEY AUTOINCREMENT,
    topic                 TEXT NOT NULL,
    section_list_version  TEXT NOT NULL,          -- v1, v2, ...
    section_list_status   TEXT NOT NULL CHECK (section_list_status IN ('draft', 'frozen')),
    source_file_hash      TEXT NOT NULL,          -- SHA-256 of the PDF
    section_list_hash     TEXT NOT NULL,          -- SHA-256 of data/sections/<topic>_<version>.yaml
    passages_file         TEXT NOT NULL,          -- path relative to quiz-lab
    passages_file_hash    TEXT NOT NULL,          -- SHA-256 of that JSON file
    num_sections          INTEGER NOT NULL,
    num_passages          INTEGER NOT NULL,
    settings_json         TEXT NOT NULL,          -- passage size limits used
    code_version          TEXT NOT NULL,
    created_at            TEXT NOT NULL
);
"""

# Upgrades from the previous schema version: {new version: SQL}.
MIGRATIONS = {2: MATERIALS_SCHEMA}


# -------------- connection

def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def current_git_commit() -> str:
    """Commit of the quiz-lab code, marked "-dirty" if there are uncommitted changes in quiz-lab."""
    def git(*args: str) -> str:
        return subprocess.run(["git", *args], cwd=QUIZ_LAB_DIR, capture_output=True,
                              text=True, check=True).stdout.strip()
    try:
        commit = git("rev-parse", "HEAD")
        dirty = git("status", "--porcelain", "--", ".")
        return f"{commit}-dirty" if dirty else commit
    except (subprocess.CalledProcessError, FileNotFoundError):
        return "unknown"


def connect(path: Path | str = DEFAULT_DB_PATH) -> sqlite3.Connection:
    """Open the database, create it if needed and check the schema version."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if version == 0:
        conn.executescript(SCHEMA + MATERIALS_SCHEMA)
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        conn.commit()
    elif version < SCHEMA_VERSION:
        # Upgrade step by step; existing rows are kept.
        for step in range(version + 1, SCHEMA_VERSION + 1):
            conn.executescript(MIGRATIONS[step])
            conn.execute(f"PRAGMA user_version = {step}")
        conn.commit()
    elif version != SCHEMA_VERSION:
        raise RuntimeError(f"Database schema version {version}, code expects {SCHEMA_VERSION}.")
    return conn


def _json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True)


def _rows(cursor: sqlite3.Cursor) -> list[dict]:
    return [dict(row) for row in cursor.fetchall()]


# -------------------- run

def create_run(conn: sqlite3.Connection, topic: str, approach: str, run_number: int,
               phase: str, notes: str | None = None) -> str:
    run_id = f"{topic}-{approach}-r{run_number}" + ("" if phase == "main" else f"-{phase}")
    conn.execute(
        "INSERT INTO runs (run_id, topic, approach, run_number, phase, created_at, code_version, notes)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (run_id, topic, approach, run_number, phase, now(), current_git_commit(), notes))
    conn.commit()
    return run_id


def start_attempt(conn: sqlite3.Connection, run_id: str) -> int:
    """Start the next attempt of a run (1, 2, 3)."""
    number = conn.execute("SELECT COALESCE(MAX(attempt_number), 0) + 1 FROM attempts WHERE run_id = ?",
                          (run_id,)).fetchone()[0]
    cursor = conn.execute(
        "INSERT INTO attempts (run_id, attempt_number, status, started_at) VALUES (?, ?, 'running', ?)",
        (run_id, number, now()))
    conn.commit()
    return cursor.lastrowid


def finish_attempt(conn: sqlite3.Connection, attempt_id: int, status: str, topup_rounds: int,
                   failure_reason: str | None = None) -> None:
    conn.execute(
        "UPDATE attempts SET status = ?, topup_rounds = ?, failure_reason = ?, finished_at = ?"
        " WHERE attempt_id = ?",
        (status, topup_rounds, failure_reason, now(), attempt_id))
    conn.commit()


def get_run(conn: sqlite3.Connection, run_id: str) -> dict | None:
    row = conn.execute("SELECT * FROM runs WHERE run_id = ?", (run_id,)).fetchone()
    return dict(row) if row else None


def list_runs(conn: sqlite3.Connection, phase: str | None = None) -> list[dict]:
    """Runs with the status of their last attempt."""
    query = """
        SELECT r.*, a.attempt_id, a.attempt_number, a.status
        FROM runs r
        LEFT JOIN attempts a ON a.run_id = r.run_id
             AND a.attempt_number = (SELECT MAX(attempt_number) FROM attempts WHERE run_id = r.run_id)
    """
    if phase:
        return _rows(conn.execute(query + " WHERE r.phase = ? ORDER BY r.run_id", (phase,)))
    return _rows(conn.execute(query + " ORDER BY r.run_id"))


def get_attempts(conn: sqlite3.Connection, run_id: str) -> list[dict]:
    return _rows(conn.execute("SELECT * FROM attempts WHERE run_id = ? ORDER BY attempt_number",
                              (run_id,)))


# ------------------ input and settings

def save_inputs(conn: sqlite3.Connection, run_id: str, source_ref: str, source_file_hash: str,
                section_list_version: str, unit_list_version: str, quotas: dict[str, int]) -> None:
    total = sum(quotas.values())
    if total != 15:
        diff = 15 - total
        raise ValueError(f"Quotas sum to {total}: {abs(diff)} question(s) "
                         f"{'missing' if diff > 0 else 'too many'}.")
    conn.execute("INSERT INTO inputs VALUES (?, ?, ?, ?, ?, ?)",
                 (run_id, source_ref, source_file_hash, section_list_version, unit_list_version,
                  _json(quotas)))
    conn.commit()


def save_settings(conn: sqlite3.Connection, run_id: str, provider: str, model_name: str,
                  prompt_version: str, generation_params: dict, config: dict,
                  selection_model: str | None = None, selection_model_revision: str | None = None,
                  evaluation_model: str | None = None,
                  evaluation_model_revision: str | None = None) -> None:
    conn.execute("INSERT INTO settings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                 (run_id, provider, model_name, prompt_version, _json(generation_params),
                  selection_model, selection_model_revision, evaluation_model,
                  evaluation_model_revision, _json(config)))
    conn.commit()


def get_inputs(conn: sqlite3.Connection, run_id: str) -> dict | None:
    row = conn.execute("SELECT * FROM inputs WHERE run_id = ?", (run_id,)).fetchone()
    if not row:
        return None
    data = dict(row)
    data["quotas"] = json.loads(data.pop("quotas_json"))
    return data


def get_settings(conn: sqlite3.Connection, run_id: str) -> dict | None:
    row = conn.execute("SELECT * FROM settings WHERE run_id = ?", (run_id,)).fetchone()
    if not row:
        return None
    data = dict(row)
    data["generation_params"] = json.loads(data.pop("generation_params_json"))
    data["config"] = json.loads(data.pop("config_json"))
    return data


# -----------------LLM calls

def save_llm_call(conn: sqlite3.Connection, attempt_id: int, requested_n: int, prompt_text: str,
                  raw_response: str | None, section_id: str | None = None, topup_round: int = 0,
                  model_reported: str | None = None, provider_reported: str | None = None,
                  system_fingerprint: str | None = None, tokens_in: int | None = None,
                  tokens_out: int | None = None, latency_seconds: float | None = None,
                  error: str | None = None) -> int:
    cursor = conn.execute(
        "INSERT INTO llm_calls (attempt_id, section_id, topup_round, requested_n, prompt_text,"
        " raw_response, model_reported, provider_reported, system_fingerprint, tokens_in,"
        " tokens_out, latency_seconds, error, created_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (attempt_id, section_id, topup_round, requested_n, prompt_text, raw_response,
         model_reported, provider_reported, system_fingerprint, tokens_in, tokens_out,
         latency_seconds, error, now()))
    conn.commit()
    return cursor.lastrowid


def model_consistency(conn: sqlite3.Connection, phase: str | None = None) -> list[dict]:
    """Distinct (model, provider, fingerprint) combinations that answered. More than one row
    means the runs were not all generated by the same model setup and cannot be compared."""
    query = """
        SELECT c.model_reported, c.provider_reported, c.system_fingerprint,
               COUNT(*) AS calls, MIN(c.created_at) AS first_call, MAX(c.created_at) AS last_call
        FROM llm_calls c
        JOIN attempts a ON a.attempt_id = c.attempt_id
        JOIN runs r ON r.run_id = a.run_id
        WHERE c.error IS NULL {phase_filter}
        GROUP BY c.model_reported, c.provider_reported, c.system_fingerprint
        ORDER BY first_call
    """
    if phase:
        return _rows(conn.execute(query.format(phase_filter="AND r.phase = ?"), (phase,)))
    return _rows(conn.execute(query.format(phase_filter="")))


# -------------output

def save_candidate(conn: sqlite3.Connection, attempt_id: int, candidate_number: int,
                   section_id: str, stem: str, options: list[str], correct_index: int,
                   source_page: int, call_id: int | None = None,
                   section_method: str = "generated", best_passage_id: str | None = None,
                   grounding: float | None = None) -> int:
    if len(options) != 4:
        raise ValueError("A candidate needs exactly four options; invalid items go to invalid_items.")
    cursor = conn.execute(
        "INSERT INTO candidates (attempt_id, call_id, candidate_number, section_id, section_method,"
        " stem, options_json, correct_index, source_page, best_passage_id, grounding)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (attempt_id, call_id, candidate_number, section_id, section_method, stem, _json(options),
         correct_index, source_page, best_passage_id, grounding))
    conn.commit()
    return cursor.lastrowid


def save_selection_step(conn: sqlite3.Connection, attempt_id: int, section_id: str, step: int,
                        criteria: Iterable[dict], picked_candidate_id: int) -> None:
    """Save the criteria of all remaining candidates at one pick and mark the picked one.
    Each item of criteria: {"candidate_id": ..., "unused_passage": bool, "difference": float}."""
    for item in criteria:
        conn.execute(
            "INSERT INTO selection_steps VALUES (?, ?, ?, ?, ?, ?, ?)",
            (attempt_id, section_id, step, item["candidate_id"],
             None if item.get("unused_passage") is None else int(item["unused_passage"]),
             item.get("difference"), int(item["candidate_id"] == picked_candidate_id)))
    conn.execute("UPDATE candidates SET selected = 1 WHERE candidate_id = ?", (picked_candidate_id,))
    conn.commit()


def save_quiz(conn: sqlite3.Connection, attempt_id: int, candidate_ids: list[int]) -> None:
    """Save the final quiz: the candidates in quiz order (positions 1-15)."""
    if len(candidate_ids) != 15:
        raise ValueError(f"A quiz has 15 questions, got {len(candidate_ids)}.")
    conn.executemany("INSERT INTO questions VALUES (?, ?, ?)",
                     [(attempt_id, position, cid) for position, cid in enumerate(candidate_ids, 1)])
    conn.commit()


def save_invalid_item(conn: sqlite3.Connection, attempt_id: int, raw_item: Any, reason: str,
                      call_id: int | None = None, section_id: str | None = None) -> int:
    raw = raw_item if isinstance(raw_item, str) else _json(raw_item)
    cursor = conn.execute(
        "INSERT INTO invalid_items (attempt_id, call_id, section_id, raw_item, reason, created_at)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (attempt_id, call_id, section_id, raw, reason, now()))
    conn.commit()
    return cursor.lastrowid


def _candidate(row: sqlite3.Row) -> dict:
    data = dict(row)
    data["options"] = json.loads(data.pop("options_json"))
    return data


def get_candidates(conn: sqlite3.Connection, attempt_id: int, section_id: str | None = None) -> list[dict]:
    query = "SELECT * FROM candidates WHERE attempt_id = ?"
    params: tuple = (attempt_id,)
    if section_id:
        query += " AND section_id = ?"
        params += (section_id,)
    return [_candidate(row) for row in conn.execute(query + " ORDER BY section_id, candidate_number",
                                                    params)]


def get_quiz(conn: sqlite3.Connection, attempt_id: int) -> list[dict]:
    """The 15 quiz questions in order, with position."""
    rows = conn.execute(
        "SELECT q.position, c.* FROM questions q JOIN candidates c ON c.candidate_id = q.candidate_id"
        " WHERE q.attempt_id = ? ORDER BY q.position", (attempt_id,))
    return [_candidate(row) for row in rows]


def get_invalid_items(conn: sqlite3.Connection, attempt_id: int) -> list[dict]:
    return _rows(conn.execute("SELECT * FROM invalid_items WHERE attempt_id = ? ORDER BY invalid_id",
                              (attempt_id,)))


def get_selection_steps(conn: sqlite3.Connection, attempt_id: int, section_id: str) -> list[dict]:
    return _rows(conn.execute(
        "SELECT * FROM selection_steps WHERE attempt_id = ? AND section_id = ? ORDER BY step, candidate_id",
        (attempt_id, section_id)))


# -----------evaluation

def save_evaluation(conn: sqlite3.Connection, attempt_id: int, metric: str, source: str,
                    value: float, tau_cov: float | None = None, tau_red: float | None = None,
                    evaluation_model: str | None = None,
                    evaluation_model_revision: str | None = None,
                    unit_list_version: str | None = None, details: dict | None = None) -> int:
    cursor = conn.execute(
        "INSERT INTO evaluations (attempt_id, metric, source, value, tau_cov, tau_red,"
        " evaluation_model, evaluation_model_revision, unit_list_version, details_json, created_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (attempt_id, metric, source, value, tau_cov, tau_red, evaluation_model,
         evaluation_model_revision, unit_list_version, None if details is None else _json(details),
         now()))
    conn.commit()
    return cursor.lastrowid


def save_reviewer_label(conn: sqlite3.Connection, attempt_id: int, position: int, reviewer: str,
                        units: list[str], redundant_with: list[int], comment: str | None = None) -> None:
    conn.execute("INSERT OR REPLACE INTO reviewer_labels VALUES (?, ?, ?, ?, ?, ?)",
                 (attempt_id, position, reviewer, _json(units), _json(redundant_with), comment))
    conn.commit()


def get_evaluations(conn: sqlite3.Connection, attempt_id: int) -> list[dict]:
    rows = _rows(conn.execute("SELECT * FROM evaluations WHERE attempt_id = ? ORDER BY evaluation_id",
                              (attempt_id,)))
    for row in rows:
        row["details"] = json.loads(row.pop("details_json")) if row["details_json"] else None
    return rows


def get_reviewer_labels(conn: sqlite3.Connection, attempt_id: int, reviewer: str | None = None) -> list[dict]:
    query = "SELECT * FROM reviewer_labels WHERE attempt_id = ?"
    params: tuple = (attempt_id,)
    if reviewer:
        query += " AND reviewer = ?"
        params += (reviewer,)
    rows = _rows(conn.execute(query + " ORDER BY reviewer, position", params))
    for row in rows:
        row["units"] = json.loads(row.pop("units_json"))
        row["redundant_with"] = json.loads(row.pop("redundant_with_json"))
    return rows


# ------------------ materials

def save_material(conn: sqlite3.Connection, topic: str, section_list_version: str,
                  section_list_status: str, source_file_hash: str, section_list_hash: str,
                  passages_file: str, passages_file_hash: str, num_sections: int,
                  num_passages: int, settings: dict) -> int:
    """Record one build of sections and passages. Returns material_id."""
    cur = conn.execute(
        "INSERT INTO materials (topic, section_list_version, section_list_status, source_file_hash,"
        " section_list_hash, passages_file, passages_file_hash, num_sections, num_passages,"
        " settings_json, code_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (topic, section_list_version, section_list_status, source_file_hash, section_list_hash,
         passages_file, passages_file_hash, num_sections, num_passages, _json(settings),
         current_git_commit(), now()))
    conn.commit()
    return cur.lastrowid


def get_materials(conn: sqlite3.Connection, topic: str, section_list_version: str | None = None) -> list[dict]:
    """Builds of a topic, newest first."""
    sql, params = "SELECT * FROM materials WHERE topic = ?", [topic]
    if section_list_version:
        sql += " AND section_list_version = ?"
        params.append(section_list_version)
    rows = _rows(conn.execute(sql + " ORDER BY material_id DESC", params))
    for row in rows:
        row["settings"] = json.loads(row.pop("settings_json"))
    return rows


# ----------- command line

def _summary(conn: sqlite3.Connection) -> None:
    tables = [r[0] for r in conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    print("Rows per table:")
    for table in tables:
        print(f"  {table:18} {conn.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0]}")
    runs = list_runs(conn)
    if runs:
        print("\nRuns (last attempt):")
        for r in runs:
            print(f"  {r['run_id']:28} attempt {r['attempt_number'] or '-'}  {r['status'] or 'not started'}")


def main(argv: list[str]) -> None:
    command = argv[0] if argv else "summary"
    conn = connect()
    if command == "init":
        print(f"Database ready: {DEFAULT_DB_PATH} (schema version {SCHEMA_VERSION})")
    elif command == "summary":
        _summary(conn)
    else:
        sys.exit(f"Unknown command {command!r}. Use: init | summary")


if __name__ == "__main__":
    main(sys.argv[1:])
