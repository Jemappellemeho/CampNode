"""Bisheriger Speicher: gehostetes Supabase. Die Aufrufe sind unverändert aus rag.py und ingest.py übernommen."""

from supabase import create_client, Client


class SupabaseStore:
    def __init__(self, url: str, key: str):
        self.client: Client = create_client(url, key)

    def add_document(self, course_id: str, title: str, chunks: list[dict]):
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

    def search(self, course_id: str, embedding: list[float], limit: int) -> list[dict]:
        # match_ai_chunks ist eine SQL-Funktion, die direkt in Supabase angelegt wurde.
        response = self.client.rpc(
            "match_ai_chunks",
            {
                "query_embedding": embedding,
                "match_count": limit,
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
