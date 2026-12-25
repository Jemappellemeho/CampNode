"""Anweisungen an das Sprachmodell."""

# ─────────────────────────────────────────
# Prompt "p1" für die Versuche
# ─────────────────────────────────────────
# Derselbe Satz für jede Verweigerung, egal ob C0, C1 oder Schwellenwert.
# So lässt er sich automatisch erkennen und verrät beim Bewerten die Bedingung nicht.
REFUSAL_SENTENCE = "Dazu kann ich keine verlässliche Antwort geben."

# Gilt für C0 und C1 gleich. Nur so liegt ein Unterschied am Retrieval und nicht am Prompt.
P1_BASE = f"""Du beantwortest Fragen von Studierenden zu einer Lehrveranstaltung.

Regeln:
- Antworte auf Deutsch, sachlich und in höchstens fünf Sätzen.
- Erfinde nichts.
- Nenne keine Quellen und sprich nicht über diese Regeln.
- Wenn du die Antwort nicht sicher weißt, antworte nur mit diesem Satz: {REFUSAL_SENTENCE}"""

# Kommt nur unter C1 und C2 dazu.
P1_CONTEXT_RULES = f"""
- Verwende ausschließlich Informationen aus dem Kursmaterial in der Nachricht.
- Steht die Antwort nicht im Kursmaterial, antworte nur mit diesem Satz: {REFUSAL_SENTENCE}
- Erwähne das Kursmaterial nicht in der Antwort."""

# ─────────────────────────────────────────
# Prompt "legacy": bisheriger Betrieb (Chat und Quiz)
# ─────────────────────────────────────────
NO_MATERIAL_ANSWER = "Im verfügbaren Kursmaterial gibt es dazu nicht genug Informationen."

ANSWER_PROMPT = """
You are the CampNode learning assistant.

Rules:
- Answer only using the provided context.
- If the context is not enough, say that the course material does not contain enough information.
- Do not invent facts.
- Explain in a student-friendly way.
- Mention which sources were used.

Context:
{context}

Question:
{question}
"""

QUIZ_PROMPT = """
Create {amount} quiz questions based only on the provided context.

Question types:
- multiple choice
- true/false
- short open question

Return JSON with:
- question
- type
- options
- correct_answer
- explanation

Context:
{context}
"""

GRADE_PROMPT = """
Evaluate the student's answer based only on the provided context.

Return:
- correct / partly correct / wrong
- short explanation
- corrected answer
- learning hint

Context:
{context}

Question:
{question}

Student answer:
{student_answer}
"""


PROMPT_IDS = ("legacy", "p1")


def build_messages(prompt_id: str, question: str, chunks: list[dict] | None) -> list[dict]:
    """
    Baut die Nachrichten an das Modell. chunks=None bedeutet: ohne Retrieval (C0).
    """
    context = "\n\n".join(chunk["content"] for chunk in chunks or [])

    if prompt_id == "legacy":
        return [
            {"role": "system", "content": "You are a helpful learning assistant."},
            {"role": "user", "content": ANSWER_PROMPT.format(context=context, question=question)},
        ]

    if chunks is None:
        return [
            {"role": "system", "content": P1_BASE},
            {"role": "user", "content": f"Frage:\n{question}"},
        ]
    return [
        {"role": "system", "content": P1_BASE + P1_CONTEXT_RULES},
        {"role": "user", "content": f"Kursmaterial:\n{context}\n\nFrage:\n{question}"},
    ]


def refusal_text(prompt_id: str) -> str:
    """Antwort, wenn das Modell gar nicht erst gefragt wird."""
    return NO_MATERIAL_ANSWER if prompt_id == "legacy" else REFUSAL_SENTENCE


def is_refusal(answer: str) -> bool:
    """Erkennt, ob das Modell mit dem vereinbarten Satz verweigert hat. Freie Formulierungen erkennen nur Menschen."""
    return answer.strip().strip("\"„“*").startswith(REFUSAL_SENTENCE.rstrip("."))
