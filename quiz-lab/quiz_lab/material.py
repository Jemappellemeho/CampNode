"""Material preparation (Exposé FR-02, FR-03): PDF -> clean paragraphs -> sections -> passages.

Pipeline:
    1. extract_blocks()      PyMuPDF text blocks with page, position and font. In this book
                             layout one block is one paragraph (or one bullet item).
                             Running headers, the download watermark and the "continues"
                             markers of sidebars are dropped here.
    2. clean_text()          Repairs errors of the PDF text layer: broken ligatures, lost
                             non-breaking spaces, the multiplication sign, odd spacing.
    3. draft_section_list()  Proposes the section list from the headings found in the PDF.
                             The list is then checked by hand and frozen (data/sections/).
    4. build_material()      Assigns every paragraph to a section of the checked list and
                             groups paragraphs into passages of 1-3 paragraphs with a page.

Why the section list is a separate, hand-checked file: the headings decide what a "section"
is for quotas, generation and evaluation. Detecting them automatically is reliable for this
PDF, but the result must be looked at once by a person and then never change silently
(Exposé: section list version is stored with every run).

The layout values below (fonts, sizes, positions) describe the Wrox book of the Testing
topic. Another book needs its own values; the build fails loudly rather than guessing.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from quiz_lab.config import QUIZ_LAB_DIR

SECTIONS_DIR = QUIZ_LAB_DIR / "data" / "sections"    # hand-checked section lists (committed)
PASSAGES_DIR = QUIZ_LAB_DIR / "data" / "passages"    # built passages, contain book text (not committed)

# ------------------- layout of the Testing book

HEADING_FONT = "AvenirLTStd-Heavy"   # all headings use this font, sizes tell the level
LEVEL1_SIZE = (13.5, 14.25)          # "TESTING GOALS": top-level section, all caps
LEVEL2_SIZE = (14.25, 15.0)          # "Unit Testing": subsection
SIDEBAR_TITLE_SIZE = (9.5, 10.5)     # "THE TOOLSMITH": title inside a gray sidebar box
HEADER_MAX_Y = 40.0                  # running header "176 | CHAPTER 8 TESTING" sits above this
WATERMARK = re.compile(r"www\.it-ebooks\.info")
CONTINUATION_MARKERS = {"continues", "(continued)"}   # small italic notes of split sidebars
MIN_BOX_WIDTH, MIN_BOX_HEIGHT = 300.0, 20.0           # gray sidebar boxes (filled rectangles)
BULLET = "➤"


@dataclass
class Block:
    """One paragraph-sized piece of text of the PDF."""
    page: int                 # printed book page (175...), not the PDF page index
    y0: float                 # top position on the page, used for reading order
    kind: str                 # heading1 | heading2 | sidebar_title | body
    text: str                 # already cleaned
    box: int | None = None    # index of the sidebar box on its page, None for main text

    @property
    def bullet(self) -> bool:
        return self.text.startswith("• ")


@dataclass
class Paragraph:
    text: str
    page: int
    page_end: int
    bullet: bool = False


@dataclass
class ExtractReport:
    """What extraction removed, so the result can be checked against the PDF."""
    stray_letters: list[str] = field(default_factory=list)   # "p.175: 'g'"
    dropped_blocks: int = 0


# ---------------------- 2. text cleaning

# Ligatures in this PDF are mapped to wrong characters: "fi" -> "#", "fl" -> "!", and the
# extractor adds a space after them ("# nding" = "finding", "! aw" = "flaw"). They are repaired
# only where a lowercase letter follows, so real "#" and "!" stay: "9! = 362,880" (a digit
# before "!"), "&#%!$" (a symbol after "#"), "happen! A lot!" (uppercase after "!").
_FI = re.compile(r"(?<![A-Z&])# ?(?=[a-z])")
_FL = re.compile(r"(?<![0-9%&#])! ?(?=[a-z])")
# Real Unicode ligature characters also occur, with the same extra space ("sufﬁ ciently").
_UNICODE_LIGATURES = {"ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl"}
_UNICODE_LIG = re.compile("(" + "|".join(_UNICODE_LIGATURES) + r") ?(?=[a-z])")
# A non-breaking space is encoded as "$" between words ("to$go", "doesn’t$work").
_NBSP_DOLLAR = re.compile(r"(?<=[\w’.,)])\$(?=\w)")
# The multiplication sign is lost and appears as a comma before a power of ten:
# "4.3 , 10^9" is "4.3 × 10^9" (the exponent is marked by extract_blocks).
_TIMES = re.compile(r"(\d) , 10 ?\^")


def clean_text(text: str) -> str:
    """Repair one paragraph of extracted text. Pure function, tested in tests/test_material.py."""
    text = text.replace("\u00a0", " ")
    text = _UNICODE_LIG.sub(lambda m: _UNICODE_LIGATURES[m.group(1)], text)
    for lig, plain in _UNICODE_LIGATURES.items():          # ligature at the end of a word
        text = text.replace(lig, plain)
    text = _FI.sub("fi", text)
    text = _FL.sub("fl", text)
    text = _NBSP_DOLLAR.sub(" ", text)
    text = text.replace("\u2010", "-").replace("\u2011", "-")   # Unicode hyphens -> "-"
    text = re.sub(r"\s+", " ", text).strip()                   # bold/italic terms add spaces
    text = _TIMES.sub(r"\1 × 10^", text)
    text = re.sub(r"\s+([,.;:?!)\]])", r"\1", text)            # "Chapter 7 ," -> "Chapter 7,"
    text = re.sub(r"([(\[])\s+", r"\1", text)
    text = re.sub(r"\s*—\s*", "—", text)                       # "Severity —How" -> "Severity—How"
    if text.startswith(BULLET):
        text = "• " + text[len(BULLET):].strip()
    return text


# Leftovers worth a look in the review file: symbols that should not appear in prose and
# single letters standing alone (other than "a", "I" and list letters).
SUSPICIOUS = re.compile(r"[#%&$+^]|(?<![\w’'])(?![aAI]\b)[a-zA-Z](?![\w’'.)])")


def suspicious(text: str) -> list[str]:
    return sorted({m.group(0) for m in SUSPICIOUS.finditer(text)})


def normalize_heading(text: str) -> str:
    """Form used to match a heading of the PDF with an entry of the section list."""
    return re.sub(r"\s+", " ", text.replace("\u2010", "-")).strip()


_SMALL_WORDS = {"a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to"}


def display_title(heading: str) -> str:
    """'BLACK-BOX AND WHITE-BOX TESTING' -> 'Black-Box and White-Box Testing'. Mixed-case
    headings are kept as they are."""
    if heading != heading.upper():
        return heading
    words = heading.lower().split(" ")
    out = []
    for i, word in enumerate(words):
        if i > 0 and word in _SMALL_WORDS:
            out.append(word)
        else:
            out.append("-".join(part[:1].upper() + part[1:] for part in word.split("-")))
    return " ".join(out)


# --------------------- 1. extraction

def first_page_number(pages: str) -> int:
    """'175-192' -> 175 (config source.pages)."""
    return int(str(pages).split("-")[0])


def _in_range(size: float, bounds: tuple[float, float]) -> bool:
    return bounds[0] <= size < bounds[1]


def _is_stray_letter(span: dict) -> bool:
    # Next to italic key terms the PDF holds an extra italic letter ("g" or "t") at the end of
    # the line: "to behave g / unexpectedly". It is not part of the text.
    return bool(span["flags"] & 2) and len(span["text"].strip()) == 1 and span["text"].strip().isalpha()


def extract_blocks(pdf_path: Path, first_page: int) -> tuple[list[Block], ExtractReport]:
    """Read the PDF and return the paragraph blocks in reading order (main text and sidebars
    mixed, sorted by page and position; build_material separates them again)."""
    import warnings
    with warnings.catch_warnings():
        # PyMuPDF on Python 3.14 warns about its own SWIG bindings; harmless noise.
        warnings.filterwarnings("ignore", message=".*swigvarlink.*", category=DeprecationWarning)
        import pymupdf   # imported here so that the rest of the module works without it

    report = ExtractReport()
    blocks: list[Block] = []
    with pymupdf.open(pdf_path) as doc:
        for index, page in enumerate(doc):
            page_no = first_page + index
            # Gray sidebar boxes are filled rectangles; thin rules and underlines are smaller.
            boxes = sorted((d["rect"] for d in page.get_drawings()
                            if d.get("fill") and d["rect"].width > MIN_BOX_WIDTH
                            and d["rect"].height > MIN_BOX_HEIGHT), key=lambda r: r.y0)
            for raw in page.get_text("dict")["blocks"]:
                if raw["type"] != 0:            # images
                    continue
                block = _read_block(raw, page_no, boxes, report)
                if block is None:
                    report.dropped_blocks += 1
                else:
                    blocks.append(block)
    blocks.sort(key=lambda b: (b.page, b.box if b.box is not None else -1, b.y0))
    return blocks, report


def _read_block(raw: dict, page_no: int, boxes: list, report: ExtractReport) -> Block | None:
    x0, y0, x1, y1 = raw["bbox"]
    lines: list[str] = []
    fonts: dict[tuple[str, float], int] = {}
    italic_small = True
    for line in raw["lines"]:
        spans = [s for s in line["spans"] if s["text"].strip()]
        # The stray letter is usually a line of its own, sometimes the last span of a line.
        if spans and _is_stray_letter(spans[-1]):
            report.stray_letters.append(f"p.{page_no}: {spans[-1]['text'].strip()!r}")
            spans = spans[:-1]
        parts = []
        for span in spans:
            text = span["text"]
            if span["flags"] & 1:                 # superscript: exponent of "10^9"
                text = "^" + text.strip()
            parts.append(text)
            key = (span["font"], round(span["size"], 1))
            fonts[key] = fonts.get(key, 0) + len(span["text"])
            italic_small &= bool(span["flags"] & 2) and span["size"] < 9
        if parts:
            lines.append("".join(parts))
    if not lines:
        return None

    # Join the lines of the paragraph. A line ending in a hyphen is joined without a space
    # ("object-" + "oriented"); the hyphen is kept because this book hyphenates compounds.
    raw_text = ""
    for line in lines:
        line = line.rstrip()
        if raw_text.endswith(("\u2010", "-")):
            raw_text += line.lstrip()
        else:
            raw_text += (" " if raw_text else "") + line.strip()

    if y1 < HEADER_MAX_Y or WATERMARK.search(raw_text):
        return None
    if italic_small and raw_text.strip() in CONTINUATION_MARKERS:
        return None

    font, size = max(fonts, key=fonts.get)      # dominant font of the block
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    box = next((i for i, r in enumerate(boxes)
                if r.x0 - 2 <= cx <= r.x1 + 2 and r.y0 - 2 <= cy <= r.y1 + 2), None)

    kind = "body"
    if font == HEADING_FONT:
        if box is None and _in_range(size, LEVEL2_SIZE):
            kind = "heading2"
        elif box is None and _in_range(size, LEVEL1_SIZE):
            kind = "heading1"
        elif box is not None and _in_range(size, SIDEBAR_TITLE_SIZE):
            kind = "sidebar_title"
    text = normalize_heading(raw_text) if kind != "body" else clean_text(raw_text)
    if not text:
        return None
    return Block(page=page_no, y0=y0, kind=kind, text=text, box=box)


# --------------------- 3. draft section list

def section_list_path(topic: str, version: str) -> Path:
    return SECTIONS_DIR / f"{topic}_{version}.yaml"


def draft_section_list(blocks: list[Block], topic: str, version: str, source_sha256: str) -> dict:
    """Section list proposed from the headings. Every heading becomes one section (Exposé:
    "one per heading"); each sidebar is attached to the section it is printed in."""
    sections, sidebars = [], []
    current = None
    for block in _main(blocks):
        if block.kind in ("heading1", "heading2"):
            current = f"S{len(sections) + 1:02d}"
            sections.append({"id": current, "title": display_title(block.text), "heading": block.text,
                             "page": block.page, "level": 1 if block.kind == "heading1" else 2,
                             "merge_into": None})
    for block in blocks:
        if block.kind == "sidebar_title":
            sidebars.append({"title": display_title(block.text), "heading": block.text,
                             "page": block.page, "attach_to": _section_at(blocks, block, sections)})
    return {"topic": topic, "version": version, "status": "draft", "source_sha256": source_sha256,
            "intro_attach_to": sections[0]["id"] if sections else None,
            "sections": sections, "sidebars": sidebars, "replacements": []}


def _main(blocks: list[Block]) -> list[Block]:
    return [b for b in blocks if b.box is None]


def _section_at(blocks: list[Block], target: Block, sections: list[dict]) -> str | None:
    """ID of the last heading printed before `target` in reading order (page, then position)."""
    found = None
    index = 0
    for block in sorted(_main(blocks), key=lambda b: (b.page, b.y0)):
        if (block.page, block.y0) > (target.page, target.y0):
            break
        if block.kind in ("heading1", "heading2"):
            found = sections[index]["id"]
            index += 1
    return found


def write_section_list(data: dict, path: Path) -> None:
    header = (
        f"# Section list for topic {data['topic']!r}, version {data['version']} (Exposé FR-03).\n"
        "# Drafted by `python run.py material draft`, then checked by hand against the PDF.\n"
        "# Fields you may edit while status is draft:\n"
        "#   sections[].title       display title (the heading field must stay as in the PDF)\n"
        "#   sections[].merge_into  ID of another section that takes this section's text, or null\n"
        "#   sidebars[].attach_to   section ID that takes the sidebar's text, or null to leave it out\n"
        "#   intro_attach_to        section that takes the text before the first heading, or null to leave it out\n"
        "#   replacements           exact text fixes found while comparing with the PDF\n"
        "# When everything matches the PDF set status: frozen. A frozen list is never edited;\n"
        "# a change means a new version (v2) in a new file.\n"
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    body = yaml.safe_dump(data, sort_keys=False, allow_unicode=True, width=100)
    path.write_text(header + body, encoding="utf-8")


def load_section_list(topic: str, version: str) -> dict:
    path = section_list_path(topic, version)
    if not path.is_file():
        raise FileNotFoundError(f"No section list {path.relative_to(QUIZ_LAB_DIR)}. "
                                f"Run: python run.py material draft --topic {topic}")
    return yaml.safe_load(path.read_text(encoding="utf-8"))


# --------------------- 4. sections and passages

def should_join(previous: Paragraph, text: str) -> bool:
    """A paragraph split by a page break: the previous part does not end a sentence, or the
    next part starts in lowercase ("...pry open your" | "wallet, buy something")."""
    return (not re.search(r"[.?!:”\")]$", previous.text)) or bool(re.match(r"[a-z]", text))


def make_passages(paragraphs: list[Paragraph], max_paragraphs: int = 3,
                  max_chars: int = 1200) -> list[list[Paragraph]]:
    """Group consecutive paragraphs into passages of at most `max_paragraphs` paragraphs and
    about `max_chars` characters (Exposé: a passage is one to three paragraphs).

    Bullet items are short, so a run of bullets counts as one paragraph (a list) as long as it
    fits into `max_chars`; longer lists are split into several list paragraphs. A paragraph
    longer than `max_chars` becomes a passage on its own; it is never cut."""
    units: list[list[Paragraph]] = []          # a unit is one paragraph or one list chunk
    for p in paragraphs:
        last = units[-1] if units else None
        if (p.bullet and last and all(x.bullet for x in last)
                and _length(last) + len(p.text) <= max_chars):
            last.append(p)
        else:
            units.append([p])

    passages: list[list[Paragraph]] = []
    current: list[list[Paragraph]] = []
    for unit in units:
        size = sum(_length(u) for u in current)
        if current and (len(current) >= max_paragraphs or size + _length(unit) > max_chars):
            passages.append([p for u in current for p in u])
            current = []
        current.append(unit)
    if current:
        passages.append([p for u in current for p in u])
    return passages


def _length(paragraphs: list[Paragraph]) -> int:
    return sum(len(p.text) for p in paragraphs)


class MaterialError(Exception):
    """The PDF and the section list do not match."""


def build_material(blocks: list[Block], section_list: dict, max_paragraphs: int = 3,
                   max_chars: int = 1200) -> dict:
    """Assign paragraphs to the sections of the checked list and make passages.

    Main text and sidebars are kept apart: a passage never mixes them, and sidebar passages
    come after the main passages of their section."""
    sections = section_list["sections"]
    by_heading = {(normalize_heading(s["heading"]), s["page"]): s for s in sections}
    sidebar_by_heading = {(normalize_heading(s["heading"]), s["page"]): s
                          for s in section_list.get("sidebars", [])}
    ids = {s["id"] for s in sections}
    errors: list[str] = []
    replacements = _check_replacements(section_list.get("replacements") or [])

    main: dict[str, list[Paragraph]] = {s["id"]: [] for s in sections}
    side: dict[str, list[tuple[str, list[Paragraph]]]] = {s["id"]: [] for s in sections}
    found_sections, found_sidebars = set(), set()

    # Main text: headings open sections, body blocks go to the current section.
    current = section_list.get("intro_attach_to")
    if current is not None and current not in ids:
        errors.append(f"intro_attach_to {current} is not a section ID.")
        current = None
    # "intro_attach_to: null" written in the file leaves the chapter introduction out on
    # purpose (like "attach_to: null" for sidebars). A missing key is still an error.
    skip_intro = "intro_attach_to" in section_list and section_list["intro_attach_to"] is None
    last: Paragraph | None = None
    for block in sorted(_main(blocks), key=lambda b: (b.page, b.y0)):
        if block.kind in ("heading1", "heading2"):
            entry = by_heading.get((block.text, block.page))
            if entry is None:
                errors.append(f"Heading {block.text!r} on p.{block.page} is not in the section list.")
                continue
            found_sections.add(entry["id"])
            current, last = entry["id"], None
        elif block.kind == "body":
            if current is None:
                if skip_intro:
                    continue                  # introduction deliberately left out
                errors.append(f"Text before the first heading on p.{block.page} has no section "
                              "(set intro_attach_to).")
                continue
            last = _add_paragraph(main[current], block, last)

    # Sidebars: a box that starts with a title opens a sidebar; a box without a title at the
    # top of a page continues the sidebar of the previous page (pp.183, 184, 189, 191, 192).
    sidebar = None
    paragraphs: list[Paragraph] | None = None
    last = None
    for block in [b for b in blocks if b.box is not None]:
        if block.kind == "sidebar_title":
            entry = sidebar_by_heading.get((block.text, block.page))
            if entry is None:
                errors.append(f"Sidebar {block.text!r} on p.{block.page} is not in the section list.")
                sidebar, paragraphs = None, None
                continue
            found_sidebars.add(entry["heading"])
            sidebar, paragraphs, last = entry, [], None
            if entry.get("attach_to"):
                if entry["attach_to"] not in ids:
                    errors.append(f"Sidebar {entry['heading']!r}: unknown section {entry['attach_to']}.")
                else:
                    title = entry.get("title") or display_title(entry["heading"])
                    side[entry["attach_to"]].append((title, paragraphs))
        elif block.kind == "body":
            if paragraphs is None:
                errors.append(f"Sidebar text on p.{block.page} without a sidebar title before it.")
                continue
            last = _add_paragraph(paragraphs, block, last)

    for s in sections:
        if s["id"] not in found_sections:
            errors.append(f"Section {s['id']} {s['heading']!r} (p.{s['page']}) was not found in the PDF.")
        if s.get("merge_into") and s["merge_into"] not in ids:
            errors.append(f"Section {s['id']}: merge_into {s['merge_into']} is not a section ID.")
    for s in section_list.get("sidebars", []):
        if s["heading"] not in found_sidebars:
            errors.append(f"Sidebar {s['heading']!r} (p.{s['page']}) was not found in the PDF.")
    if errors:
        raise MaterialError("\n".join(errors))

    # Manual replacements, then merges (a merged section's text goes to its target).
    used = set()
    for paras in [*main.values(), *(p for lst in side.values() for _, p in lst)]:
        for p in paras:
            for i, (find, repl) in enumerate(replacements):
                if find in p.text:
                    p.text = p.text.replace(find, repl).strip()
                    used.add(i)
            p.text = re.sub(r"\s+", " ", p.text).strip()
        paras[:] = [p for p in paras if p.text]          # a replacement may empty a paragraph
    unused = [replacements[i][0] for i in range(len(replacements)) if i not in used]
    if unused:
        raise MaterialError("Replacements that match no text (fix or remove them): "
                            + "; ".join(repr(u) for u in unused))
    for s in sections:
        target = s.get("merge_into")
        if target:
            main[target].extend(main.pop(s["id"]))
            side[target].extend(side.pop(s["id"]))

    out_sections = []
    for s in sections:
        if s.get("merge_into"):
            continue
        passages = []
        for group in make_passages(main[s["id"]], max_paragraphs, max_chars):
            passages.append(_passage(s["id"], len(passages) + 1, group, "main", None))
        for title, paras in side[s["id"]]:
            for group in make_passages(paras, max_paragraphs, max_chars):
                passages.append(_passage(s["id"], len(passages) + 1, group, "sidebar", title))
        out_sections.append({"id": s["id"], "title": s["title"], "level": s["level"],
                             "page": s["page"], "passages": passages})
    return {"sections": out_sections}


def _check_replacements(items: list[dict]) -> list[tuple[str, str]]:
    pairs = []
    for item in items:
        if not isinstance(item, dict) or not item.get("find"):
            raise MaterialError(f"Replacement needs a non-empty 'find': {item!r}")
        pairs.append((item["find"], item.get("replace") or ""))
    return pairs


def _add_paragraph(paragraphs: list[Paragraph], block: Block, last: Paragraph | None) -> Paragraph:
    """Append a body block, joining it to the previous paragraph if a page break split it."""
    if last is not None and block.page == last.page_end + 1 and not block.bullet \
            and not last.bullet and paragraphs and paragraphs[-1] is last \
            and _first_on_page(block) and should_join(last, block.text):
        last.text = f"{last.text} {block.text}"
        last.page_end = block.page
        return last
    paragraph = Paragraph(text=block.text, page=block.page, page_end=block.page, bullet=block.bullet)
    paragraphs.append(paragraph)
    return paragraph


def _first_on_page(block: Block) -> bool:
    # Body text starts at y≈71 and sidebar text at y≈80-97 in this book; anything near the top
    # of the page can continue the previous page.
    return block.y0 < 100


def _passage(section_id: str, number: int, group: list[Paragraph], kind: str,
             sidebar: str | None) -> dict:
    # Lists keep one item per line so that the model sees the structure.
    text = ""
    for p in group:
        sep = "\n" if (text and (p.bullet or text.endswith(":"))) else ("\n\n" if text else "")
        text += sep + p.text
    # A run of bullet items counts as one paragraph (a list), as in make_passages.
    paragraphs = sum(1 for i, p in enumerate(group) if not (p.bullet and i > 0 and group[i - 1].bullet))
    return {"id": f"{section_id}-P{number:02d}", "page": group[0].page,
            "page_end": max(p.page_end for p in group), "kind": kind, "sidebar": sidebar,
            "paragraphs": paragraphs, "text": text}


# ----------------- review file

def review_text(material: dict) -> str:
    """Plain-text view of sections and passages for comparing with the PDF by eye."""
    lines = [f"Topic {material['topic']}, section list {material['section_list_version']} "
             f"({material['section_list_status']}), {material['num_sections']} sections, "
             f"{material['num_passages']} passages.",
             "Lines marked '!!' contain characters worth a second look.", ""]
    for s in material["sections"]:
        lines.append("=" * 90)
        lines.append(f"{s['id']}  {s['title']}  (level {s['level']}, p.{s['page']}, "
                     f"{len(s['passages'])} passages)")
        lines.append("=" * 90)
        for p in s["passages"]:
            pages = f"p.{p['page']}" + (f"-{p['page_end']}" if p["page_end"] != p["page"] else "")
            where = f"sidebar: {p['sidebar']}" if p["kind"] == "sidebar" else "main text"
            marks = suspicious(p["text"])
            lines.append(f"--- {p['id']}  {pages}  {where}  {p['paragraphs']} paragraph(s)"
                         + (f"   !! {' '.join(marks)}" if marks else ""))
            lines.append(p["text"])
            lines.append("")
    return "\n".join(lines)
