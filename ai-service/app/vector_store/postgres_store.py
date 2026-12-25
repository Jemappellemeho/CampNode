"""Lokaler Speicher: eigenes PostgreSQL mit der Erweiterung pgvector."""

from pathlib import Path

import psycopg
from pgvector import Vector
from pgvector.psycopg import register_vector
from psycopg.rows import dict_row

SCHEMA_FILE = Path(__file__).with_name("schema.sql")


class PostgresStore:
    def __init__(self, database_url: str, embedding_model: str):
        self.database_url = database_url
        self.embedding_model = embedding_model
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

    def add_document(self, course_id: str, title: str, chunks: list[dict]):
        with self._connect() as connection:
            source = connection.execute(
                "INSERT INTO rag.sources (course_id, title) VALUES (%s, %s) RETURNING id",
                (course_id, title),
            ).fetchone()

            for index, chunk in enumerate(chunks):
                connection.execute(
                    """
                    INSERT INTO rag.chunks
                        (source_id, course_id, chunk_index, page_number, content, embedding_model, embedding)
                    VALUES (%s, %s, %s, %s, %s, %s, %s)
                    """,
                    (source["id"], course_id, index, chunk.get("page_number"), chunk["content"],
                     self.embedding_model, Vector(chunk["embedding"])),
                )

    def search(self, course_id: str, embedding: list[float], limit: int) -> list[dict]:
        # "<=>" ist der Kosinus-Abstand von pgvector: 0 = gleiche Richtung, also sehr ähnlich.
        # Ähnlichkeit = 1 - Abstand, damit ein größerer Wert "passt besser" bedeutet.
        # c.id am Ende macht die Reihenfolge auch bei Gleichstand eindeutig.
        with self._connect() as connection:
            return connection.execute(
                """
                SELECT c.id::text AS id, c.content, c.page_number, s.title,
                       1 - (c.embedding <=> %(question)s) AS similarity
                FROM rag.chunks c
                JOIN rag.sources s ON s.id = c.source_id
                WHERE c.course_id = %(course)s AND c.embedding_model = %(model)s
                ORDER BY c.embedding <=> %(question)s, c.id
                LIMIT %(limit)s
                """,
                {"question": Vector(embedding), "course": course_id,
                 "model": self.embedding_model, "limit": limit},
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
