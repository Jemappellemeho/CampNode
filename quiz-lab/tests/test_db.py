"""Tests for quiz_lab.db on a temporary database.

Run from the quiz-lab folder:
    python3 -m unittest discover tests
"""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from quiz_lab import db

QUOTAS = {"S01": 3, "S02": 2, "S03": 0, "S04": 4, "S05": 6}  # sum 15


class DatabaseTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.conn = db.connect(Path(self.tmp.name) / "test.sqlite")

    def tearDown(self):
        self.conn.close()
        self.tmp.cleanup()

    def new_attempt(self, approach="C"):
        run_id = db.create_run(self.conn, "testing", approach, 1, "dev")
        return run_id, db.start_attempt(self.conn, run_id)

    def test_run_and_attempts(self):
        run_id, first = self.new_attempt()
        self.assertEqual(run_id, "testing-C-r1-dev")
        db.finish_attempt(self.conn, first, "failed", topup_rounds=3, failure_reason="S04: 3 of 4 valid")
        second = db.start_attempt(self.conn, run_id)
        db.finish_attempt(self.conn, second, "completed", topup_rounds=1)

        attempts = db.get_attempts(self.conn, run_id)
        self.assertEqual([a["attempt_number"] for a in attempts], [1, 2])
        self.assertEqual(attempts[0]["failure_reason"], "S04: 3 of 4 valid")
        runs = db.list_runs(self.conn)
        self.assertEqual((runs[0]["attempt_number"], runs[0]["status"]), (2, "completed"))
        self.assertTrue(db.get_run(self.conn, run_id)["code_version"])

    def test_duplicate_run_is_rejected(self):
        db.create_run(self.conn, "testing", "A", 1, "pilot")
        with self.assertRaises(sqlite3.IntegrityError):
            db.create_run(self.conn, "testing", "A", 1, "pilot")

    def test_inputs_and_quota_check(self):
        run_id, _ = self.new_attempt()
        with self.assertRaisesRegex(ValueError, "2 question\\(s\\) missing"):
            db.save_inputs(self.conn, run_id, "ch. 8", "abc", "v1", "v1", {"S01": 13})
        with self.assertRaisesRegex(ValueError, "1 question\\(s\\) too many"):
            db.save_inputs(self.conn, run_id, "ch. 8", "abc", "v1", "v1", {"S01": 16})
        db.save_inputs(self.conn, run_id, "ch. 8, pp. 175-192", "abc", "v1", "v1", QUOTAS)
        self.assertEqual(db.get_inputs(self.conn, run_id)["quotas"], QUOTAS)

    def test_settings(self):
        run_id, _ = self.new_attempt()
        db.save_settings(self.conn, run_id, "openrouter", "openai/gpt-oss-120b", "v1",
                         {"temperature": 0.7}, {"topic": "testing"},
                         selection_model="BAAI/bge-base-en-v1.5", selection_model_revision="r1")
        settings = db.get_settings(self.conn, run_id)
        self.assertEqual(settings["generation_params"], {"temperature": 0.7})
        self.assertEqual(settings["selection_model"], "BAAI/bge-base-en-v1.5")

    def test_model_consistency(self):
        _, attempt = self.new_attempt()
        for fingerprint in ("fp_1", "fp_1", "fp_2"):
            db.save_llm_call(self.conn, attempt, 4, "prompt", "{}", section_id="S01",
                             model_reported="gpt-oss-120b", system_fingerprint=fingerprint)
        db.save_llm_call(self.conn, attempt, 4, "prompt", None, error="HTTP 503")
        rows = db.model_consistency(self.conn)
        self.assertEqual([(r["system_fingerprint"], r["calls"]) for r in rows], [("fp_1", 2), ("fp_2", 1)])

    def test_candidates_selection_and_quiz(self):
        _, attempt = self.new_attempt()
        call = db.save_llm_call(self.conn, attempt, 30, "prompt", "{...}", section_id="S01")
        ids = [db.save_candidate(self.conn, attempt, n, "S01", f"Question {n}?", ["a", "b", "c", "d"],
                                 n % 4, 176, call_id=call, best_passage_id=f"P{n}", grounding=0.5)
               for n in range(1, 16)]
        with self.assertRaises(ValueError):
            db.save_candidate(self.conn, attempt, 99, "S01", "Bad?", ["a", "b"], 0, 176)

        db.save_selection_step(self.conn, attempt, "S01", 1,
                               [{"candidate_id": ids[0], "unused_passage": True, "difference": None},
                                {"candidate_id": ids[1], "unused_passage": True, "difference": None}],
                               picked_candidate_id=ids[0])
        steps = db.get_selection_steps(self.conn, attempt, "S01")
        self.assertEqual([s["picked"] for s in steps], [1, 0])
        self.assertEqual(sum(c["selected"] for c in db.get_candidates(self.conn, attempt)), 1)

        with self.assertRaises(ValueError):
            db.save_quiz(self.conn, attempt, ids[:14])
        db.save_quiz(self.conn, attempt, ids)
        quiz = db.get_quiz(self.conn, attempt)
        self.assertEqual(len(quiz), 15)
        self.assertEqual((quiz[0]["position"], quiz[0]["options"]), (1, ["a", "b", "c", "d"]))

    def test_invalid_items(self):
        _, attempt = self.new_attempt()
        db.save_invalid_item(self.conn, attempt, {"stem": "X?", "options": ["a", "a", "b", "c"]},
                             "options not different", section_id="S02")
        items = db.get_invalid_items(self.conn, attempt)
        self.assertEqual(items[0]["reason"], "options not different")

    def test_evaluations_and_labels(self):
        _, attempt = self.new_attempt()
        db.save_evaluation(self.conn, attempt, "coverage", "automatic", 0.64, tau_cov=0.55,
                           details={"covered": ["U01", "U07"]})
        with self.assertRaises(sqlite3.IntegrityError):
            db.save_evaluation(self.conn, attempt, "accuracy", "automatic", 1.0)
        self.assertEqual(db.get_evaluations(self.conn, attempt)[0]["details"], {"covered": ["U01", "U07"]})

        db.save_reviewer_label(self.conn, attempt, 1, "R1", ["U01"], [])
        db.save_reviewer_label(self.conn, attempt, 2, "R1", ["U01"], [1], comment="same fact")
        labels = db.get_reviewer_labels(self.conn, attempt, "R1")
        self.assertEqual(labels[1]["redundant_with"], [1])

    def test_materials(self):
        material_id = db.save_material(self.conn, "testing", "v1", "draft", "a" * 64, "b" * 64,
                                       "data/passages/testing_v1.json", "c" * 64, 31, 71,
                                       {"max_paragraphs": 3, "max_chars": 1200})
        rows = db.get_materials(self.conn, "testing", "v1")
        self.assertEqual(rows[0]["material_id"], material_id)
        self.assertEqual(rows[0]["settings"]["max_paragraphs"], 3)
        self.assertEqual(rows[0]["num_passages"], 71)

    def test_version_1_database_is_upgraded(self):
        path = Path(self.tmp.name) / "old.sqlite"
        old = sqlite3.connect(path)
        old.executescript(db.SCHEMA)               # a database made before table materials
        old.execute("PRAGMA user_version = 1")
        old.close()
        conn = db.connect(path)
        self.assertEqual(conn.execute("PRAGMA user_version").fetchone()[0], db.SCHEMA_VERSION)
        self.assertEqual(db.get_materials(conn, "testing"), [])
        conn.close()

    def test_foreign_keys_are_enforced(self):
        with self.assertRaises(sqlite3.IntegrityError):
            db.start_attempt(self.conn, "no-such-run")


if __name__ == "__main__":
    unittest.main()
