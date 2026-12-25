"""Lokaler Speicher: eigenes PostgreSQL mit der Erweiterung pgvector."""

from pathlib import Path

import psycopg
from pgvector import Vector
from pgvector.psycopg import register_vector
from psycopg.rows import dict_row

from ..settings import RagSettings

SCHEMA_FILE = Path(__file__).with_name("schema.sql")


class PostgresStore:
    def __init__(self, database_url: str):
        self.database_url = database_url
        # Tabellen anlegen, falls es sie noch nicht gibt.
        with psycopg.connect(self.database_url) as connection:
            connection.execute(SCHEMA_FILE.read_text(encoding="utf-8"))

    def _connect(self):
        """
        Öffnet eine Verbindung. Mit "with" benutzt gilt: Am Ende wird gespeichert,
        bei einem Fehler wird alles rückgängig gemacht (Transaktion).
        """
        connection = psycopg.connect(self.database_url, row_factory=dict_row)
        register_vector(connection)
        return connection

    def has_document(self, course_id: str, content_hash: str, settings: RagSettings, kind: str = "text") -> bool:
        with self._connect() as connection:
            return connection.execute(
                """
                SELECT 1 FROM rag.sources
                WHERE course_id = %s AND index_id = %s AND kind = %s AND content_hash = %s
                """,
                (course_id, settings.index_id, kind, content_hash),
            ).fetchone() is not None

    def add_document(self, course_id: str, title: str, chunks: list[dict], settings: RagSettings,
                     content_hash: str, kind: str = "text", page_kind: str | None = None,
                     replace_same_title: bool = False):
        with self._connect() as connection:
            if replace_same_title:
                # Neue Fassung einer Datei: alte Fassung samt Abschnitten entfernen.
                connection.execute(
                    "DELETE FROM rag.sources WHERE course_id = %s AND index_id = %s AND kind = %s AND title = %s",
                    (course_id, settings.index_id, kind, title),
                )
            source = connection.execute(
                """
                INSERT INTO rag.sources (course_id, title, kind, page_kind, index_id, content_hash)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT DO NOTHING
                RETURNING id
                """,
                (course_id, title, kind, page_kind, settings.index_id, content_hash),
            ).fetchone()
            if source is None:
                return  # Eine gleichzeitige Anfrage hat denselben Inhalt schon gespeichert.

            for index, chunk in enumerate(chunks):
                connection.execute(
                    """
                    INSERT INTO rag.chunks (source_id, chunk_index, page_number, content, embedding)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (source["id"], index, chunk.get("page_number"), chunk["content"], Vector(chunk["embedding"])),
                )

    def search(self, course_id: str, embedding: list[float], settings: RagSettings) -> list[dict]:
        kinds = ["text", "image_description"] if settings.include_images else ["text"]
        # "<=>" ist der Kosinus-Abstand von pgvector: 0 = gleiche Richtung, also sehr ähnlich.
        # Ähnlichkeit = 1 - Abstand, damit ein größerer Wert "passt besser" bedeutet.
        # c.id am Ende macht die Reihenfolge auch bei Gleichstand eindeutig.
        with self._connect() as connection:
            return connection.execute(
                """
                SELECT c.id::text AS id, c.content, c.page_number, s.title, s.kind, s.page_kind,
                       1 - (c.embedding <=> %(question)s) AS similarity
                FROM rag.chunks c
                JOIN rag.sources s ON s.id = c.source_id
                WHERE s.course_id = %(course)s AND s.index_id = %(index)s AND s.kind = ANY(%(kinds)s)
                ORDER BY c.embedding <=> %(question)s, c.id
                LIMIT %(limit)s
                """,
                {"question": Vector(embedding), "course": course_id, "index": settings.index_id,
                 "kinds": kinds, "limit": settings.top_k},
            ).fetchall()

    def list_chunks(self, course_id: str, settings: RagSettings, kind: str = "text") -> list[dict]:
        """Alle Abschnitte eines Kurses, für Stichproben und Evaluation."""
        with self._connect() as connection:
            return connection.execute(
                """
                SELECT c.id::text AS id, s.title, s.page_kind, c.page_number, c.content
                FROM rag.chunks c
                JOIN rag.sources s ON s.id = c.source_id
                WHERE s.course_id = %s AND s.index_id = %s AND s.kind = %s
                ORDER BY s.title, c.chunk_index, c.id
                """,
                (course_id, settings.index_id, kind),
            ).fetchall()

    def get_topics(self, course_id: str) -> list[dict]:
        return self._read_platform_table(
            "Topic",
            'SELECT name, content, "wikipediaTitle" FROM public."Topic" WHERE "courseId" = %s ORDER BY "order", id',
            (course_id,),
        )

    def list_courses(self) -> list[dict]:
        return self._read_platform_table("Course", 'SELECT id, title FROM public."Course" ORDER BY title')

    def _read_platform_table(self, table: str, query: str, params: tuple = ()) -> list[dict]:
        """Liest Plattformdaten. Für reine Versuche darf die Datenbank auch ohne Plattformtabellen laufen."""
        with self._connect() as connection:
            exists = connection.execute("SELECT to_regclass(%s) AS name", (f'public."{table}"',)).fetchone()
            return connection.execute(query, params).fetchall() if exists["name"] else []
