"""Bisheriger Speicher: gehostetes Supabase. Die Aufrufe sind unverändert aus rag.py und ingest.py übernommen."""

from supabase import create_client, Client

from ..settings import RagSettings


class SupabaseStore:
    def __init__(self, url: str, key: str):
        self.client: Client = create_client(url, key)

    def has_document(self, course_id: str, content_hash: str, settings: RagSettings, kind: str = "text") -> bool:
        # Die gehosteten Tabellen kennen keinen Fingerabdruck. Verhalten bleibt wie bisher.
        return False

    def add_document(self, course_id: str, title: str, chunks: list[dict], settings: RagSettings,
                     content_hash: str, kind: str = "text", page_kind: str | None = None,
                     replace_same_title: bool = False):
        if kind != "text" or replace_same_title:
            raise RuntimeError("Dateien und Bilder werden nur mit VECTOR_STORE=postgres unterstützt")

        source_response = self.client.table("ai_sources").insert({
            "course_id": course_id,
            "title": title,
            "source_type": "text",
            "approved": True
        }).execute()
        source_id = source_response.data[0]["id"]

        for index, chunk in enumerate(chunks):
            self.client.table("ai_chunks").insert({
                "course_id": course_id,
                "source_id": source_id,
                "content": chunk["content"],
                "chunk_index": index,
                "embedding": chunk["embedding"]
            }).execute()

    def search(self, course_id: str, embedding: list[float], settings: RagSettings) -> list[dict]:
        if settings.include_images:
            raise RuntimeError("Bilder werden nur mit VECTOR_STORE=postgres unterstützt")
        # match_ai_chunks ist eine SQL-Funktion, die direkt in Supabase angelegt wurde.
        response = self.client.rpc(
            "match_ai_chunks",
            {
                "query_embedding": embedding,
                "match_count": settings.top_k,
                "p_course_id": course_id
            }
        ).execute()
        return response.data

    def get_topics(self, course_id: str) -> list[dict]:
        response = (
            self.client.table("Topic")
            .select("name, content, wikipediaTitle")
            .eq("courseId", course_id)
            .execute()
        )
        return response.data

    def list_courses(self) -> list[dict]:
        return self.client.table("Course").select("id, title").execute().data
