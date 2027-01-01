"""Tests for quiz_lab.material. Run from quiz-lab: python -m unittest discover tests

The cleaning and passage tests use short made-up strings. The last class reads the real PDF
and is skipped where the PDF is not present (it is not committed).
"""
import unittest

from quiz_lab import material as m
from quiz_lab.config import QUIZ_LAB_DIR, load_config


class CleanTextTest(unittest.TestCase):
    def test_ligatures(self):
        self.assertEqual(m.clean_text("# nding a ! aw in the # le"), "finding a flaw in the file")
        self.assertEqual(m.clean_text("bene# t of in! uence"), "benefit of influence")
        self.assertEqual(m.clean_text("suf\ufb01 ciently dif\ufb01cult"), "sufficiently difficult")

    def test_real_symbols_are_kept(self):
        self.assertEqual(m.clean_text("only 9! = 362,880, fewer than 9! possible"),
                         "only 9! = 362,880, fewer than 9! possible")
        self.assertEqual(m.clean_text("such as &#%!$ (which"), "such as &#%!$ (which")
        self.assertEqual(m.clean_text("that happen! A lot!"), "that happen! A lot!")
        self.assertEqual(m.clean_text("see #3. You"), "see #3. You")

    def test_nbsp_times_and_spacing(self):
        self.assertEqual(m.clean_text("ready to$go. doesn’t$work"), "ready to go. doesn’t work")
        self.assertEqual(m.clean_text("roughly 4.3 , 10^9 values"), "roughly 4.3 × 10^9 values")
        self.assertEqual(m.clean_text("a   bug  is in Chapter  7 , here"), "a bug is in Chapter 7, here")
        self.assertEqual(m.clean_text("Severity  —How painful"), "Severity—How painful")
        self.assertEqual(m.clean_text("spiral\u2010saving"), "spiral-saving")

    def test_bullet(self):
        self.assertEqual(m.clean_text("➤    Start the program"), "• Start the program")

    def test_titles(self):
        self.assertEqual(m.display_title("BLACK-BOX AND WHITE-BOX TESTING"),
                         "Black-Box and White-Box Testing")
        self.assertEqual(m.display_title("It’s Too Soon"), "It’s Too Soon")


class PassageTest(unittest.TestCase):
    @staticmethod
    def paras(*lengths, bullet=False):
        return [m.Paragraph("x" * n, 175, 175, bullet) for n in lengths]

    def test_at_most_three_paragraphs(self):
        groups = m.make_passages(self.paras(100, 100, 100, 100, 100), max_chars=5000)
        self.assertEqual([len(g) for g in groups], [3, 2])

    def test_character_limit(self):
        groups = m.make_passages(self.paras(700, 700, 300), max_chars=1200)
        self.assertEqual([len(g) for g in groups], [1, 2])

    def test_long_paragraph_is_not_cut(self):
        groups = m.make_passages(self.paras(3000), max_chars=1200)
        self.assertEqual(len(groups), 1)
        self.assertEqual(len(groups[0][0].text), 3000)

    def test_bullets_form_one_list(self):
        items = self.paras(100, 100, 100, 100, bullet=True)
        groups = m.make_passages(self.paras(100) + items, max_chars=1200)
        self.assertEqual(len(groups), 1)          # lead-in + one list = 2 paragraphs

    def test_join_across_pages(self):
        unfinished = m.Paragraph("you just need to pry open your", 177, 177)
        finished = m.Paragraph("it is better than nothing.", 177, 177)
        self.assertTrue(m.should_join(unfinished, "wallet, buy something"))
        self.assertFalse(m.should_join(finished, "Usually unit tests apply"))


PDF = QUIZ_LAB_DIR / "data" / "materials" / "testing_ch8.pdf"


@unittest.skipUnless(PDF.is_file(), "source PDF not present")
class TestingPdfTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.blocks, cls.report = m.extract_blocks(PDF, 175)
        cls.draft = m.draft_section_list(cls.blocks, "testing", "v1", "hash")

    def test_headings_and_sidebars(self):
        self.assertEqual(len(self.draft["sections"]), 31)
        self.assertEqual(len(self.draft["sidebars"]), 7)
        self.assertEqual(self.draft["sections"][0]["heading"], "TESTING GOALS")

    def test_noise_is_removed(self):
        text = " ".join(b.text for b in self.blocks)
        self.assertNotIn("it-ebooks", text)
        self.assertNotIn("CHAPTER 8", text)       # running header
        self.assertNotIn("# ", text)              # broken "fi"
        self.assertGreater(len(self.report.stray_letters), 0)

    def test_build_with_checked_list(self):
        config = load_config("testing")
        section_list = m.load_section_list("testing", config["section_list_version"])
        result = m.build_material(self.blocks, section_list)
        passages = [p for s in result["sections"] for p in s["passages"]]
        self.assertTrue(all(175 <= p["page"] <= p["page_end"] <= 192 for p in passages))
        self.assertTrue(all(p["text"] for p in passages))
        ids = [p["id"] for p in passages]
        self.assertEqual(len(ids), len(set(ids)))

    def test_intro_can_be_left_out(self):
        kept = m.build_material(self.blocks, dict(self.draft, intro_attach_to="S01"))
        left_out = m.build_material(self.blocks, dict(self.draft, intro_attach_to=None))
        first = lambda r: r["sections"][0]["passages"][0]["text"]
        self.assertTrue(first(kept).startswith("This chapter explains"))
        self.assertFalse(first(left_out).startswith("This chapter explains"))

    def test_unknown_heading_fails(self):
        broken = dict(self.draft, sections=self.draft["sections"][1:])
        with self.assertRaises(m.MaterialError):
            m.build_material(self.blocks, broken)


if __name__ == "__main__":
    unittest.main()
