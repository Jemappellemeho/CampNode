-- Tabellen für den lokalen Betrieb. Wird bei jedem Start ausgeführt;
-- "IF NOT EXISTS" sorgt dafür, dass vorhandene Daten bleiben.

-- pgvector: gibt PostgreSQL den Datentyp "vector" und die Ähnlichkeitssuche.
CREATE EXTENSION IF NOT EXISTS vector;

-- Eigenes Schema (= eigener Bereich), damit Prisma diese Tabellen nicht verändert.
CREATE SCHEMA IF NOT EXISTS rag;

-- Ein Eintrag je eingelesenem Dokument und Suchbestand.
CREATE TABLE IF NOT EXISTS rag.sources (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id     text NOT NULL,
    title         text NOT NULL,              -- bei Dateien der Dateiname
    kind          text NOT NULL,              -- 'text' oder 'image_description'
    page_kind     text,                       -- 'Seite' (PDF), 'Folie' (PPTX) oder leer
    -- Suchbestand: Embedding-Modell, Vorsatz und Abschnittslänge (siehe settings.py).
    -- Nur Vektoren aus demselben Bestand sind vergleichbar.
    index_id      text NOT NULL,
    content_hash  text NOT NULL,              -- Fingerabdruck des Inhalts
    created_at    timestamptz NOT NULL DEFAULT now(),
    -- Derselbe Inhalt wird je Kurs und Bestand nur einmal gespeichert.
    UNIQUE (course_id, index_id, kind, content_hash)
);

-- Ein Eintrag je Textabschnitt (Chunk).
CREATE TABLE IF NOT EXISTS rag.chunks (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id     uuid NOT NULL REFERENCES rag.sources(id) ON DELETE CASCADE,
    chunk_index   int  NOT NULL,
    page_number   int,
    content       text NOT NULL,
    -- Ohne feste Länge, weil jedes Embedding-Modell eine andere hat.
    embedding     vector NOT NULL
);

-- Bewusst kein Vektorindex: Der wäre schneller, findet aber nur ungefähr die besten Treffer.
CREATE INDEX IF NOT EXISTS chunks_source_idx ON rag.chunks (source_id);
