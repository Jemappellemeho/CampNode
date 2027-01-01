"""Tests for quiz_lab.config. Run from quiz-lab: python -m unittest discover tests"""
import unittest

from quiz_lab.config import (check_config, check_quotas, check_response_route, load_config,
                             provider_preferences)


class QuotaTest(unittest.TestCase):
    def test_valid_sum(self):
        self.assertIsNone(check_quotas({"S01": 5, "S02": 10}))

    def test_missing_and_too_many(self):
        self.assertIn("3 question(s) missing", check_quotas({"S01": 12}))
        self.assertIn("2 question(s) too many", check_quotas({"S01": 17}))

    def test_bad_values(self):
        self.assertIn("whole numbers", check_quotas({"S01": 15.0}))
        self.assertIn("whole numbers", check_quotas({"S01": -1, "S02": 16}))


class TestingConfigTest(unittest.TestCase):
    def test_testing_config_loads(self):
        config = load_config("testing")
        errors, _ = check_config(config)
        self.assertEqual(config["generation"]["model"], "openai/gpt-oss-120b")
        # Only the quotas may still be missing; the PDF and the prompt must be found.
        self.assertTrue(all("Quotas" in e for e in errors), errors)

    def test_changed_pdf_is_detected(self):
        config = load_config("testing")
        config["source"]["sha256"] = "0" * 64
        errors, _ = check_config(config)
        self.assertTrue(any("has changed" in e for e in errors))


class RouteTest(unittest.TestCase):
    def setUp(self):
        self.generation = load_config("testing")["generation"]

    def test_provider_preferences(self):
        self.assertEqual(provider_preferences(self.generation),
                         {"only": ["deepinfra/bf16"], "quantizations": ["bf16"],
                          "allow_fallbacks": False})

    def test_response_route(self):
        ok = {"model": "openai/gpt-oss-120b", "provider": "DeepInfra"}
        self.assertIsNone(check_response_route(self.generation, ok))
        self.assertIn("Wrong provider",
                      check_response_route(self.generation, {**ok, "provider": "Groq"}))
        self.assertIn("Wrong model",
                      check_response_route(self.generation, {**ok, "model": "openai/gpt-oss-20b"}))


if __name__ == "__main__":
    unittest.main()
