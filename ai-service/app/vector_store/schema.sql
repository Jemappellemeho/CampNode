-- Tabellen für den lokalen Betrieb. Wird bei jedem Start ausgeführt;
-- "IF NOT EXISTS" sorgt dafür, dass vorhandene Daten bleiben.

-- pgvector: gibt PostgreSQL den Datentyp "vector" und die Ähnlichkeitssuche.
CREATE EXTENSION IF NOT EXISTS vector;

-- Eigenes Schema (= eigener Bereich), damit Prisma diese Tabellen nicht verändert.
CREATE SCHEMA IF NOT EXISTS rag;

-- Ein Eintrag je eingelesenem Dokument.
CREATE TABLE IF NOT EXISTS rag.sources (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id   text NOT NULL,
    title       text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Ein Eintrag je Textabschnitt (Chunk).
CREATE TABLE IF NOT EXISTS rag.chunks (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id        uuid NOT NULL REFERENCES rag.sources(id) ON DELETE CASCADE,
    course_id        text NOT NULL,
    chunk_index      int  NOT NULL,
    page_number      int,
    content          text NOT NULL,
    -- Vektoren verschiedener Modelle sind nicht vergleichbar, daher das Modell merken.
    embedding_model  text NOT NULL,
    -- Ohne feste Länge, weil jedes Embedding-Modell eine andere hat.
    embedding        vector NOT NULL
);

-- Beschleunigt nur das Filtern nach Kurs. Bewusst kein Vektorindex:
-- Der wäre schneller, findet aber nur ungefähr die besten Treffer.
CREATE INDEX IF NOT EXISTS chunks_course_idx ON rag.chunks (course_id, embedding_model);
