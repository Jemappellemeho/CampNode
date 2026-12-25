"""
Wählt aus, wo Textabschnitte gespeichert und gesucht werden.

Beide Speicher haben dieselben Methoden. Der übrige Code ruft nur diese auf
und muss nicht wissen, welcher Speicher dahinter steckt:

    has_document(...)      ist dieser Inhalt schon gespeichert?
    add_document(...)      Dokument mit Abschnitten speichern
    search(...)            ähnlichste Abschnitte finden
    get_topics(...)        Kursthemen aus der Plattform lesen
    list_courses()         Kurse aus der Plattform lesen

Bilder, list_chunks und getrennte Suchbestände gibt es nur im lokalen Speicher.
"""

from functools import lru_cache

from .. import config


def _require(**settings):
    """Bricht mit klarer Meldung ab, wenn eine nötige Einstellung fehlt."""
    missing = [name for name, value in settings.items() if not value]
    if missing:
        raise RuntimeError(f"VECTOR_STORE={config.VECTOR_STORE} braucht: {', '.join(missing)}")


@lru_cache(maxsize=1)  # Der Speicher wird nur einmal erzeugt und dann wiederverwendet.
def get_store():
    # Import erst hier: Im lokalen Betrieb wird die Supabase-Bibliothek nie geladen.
    if config.VECTOR_STORE == "supabase":
        _require(
            SUPABASE_URL=config.SUPABASE_URL,
            SUPABASE_SERVICE_ROLE_KEY=config.SUPABASE_SERVICE_ROLE_KEY,
        )
        from .supabase_store import SupabaseStore
        return SupabaseStore(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY)

    if config.VECTOR_STORE == "postgres":
        _require(RAG_DATABASE_URL=config.RAG_DATABASE_URL)
        from .postgres_store import PostgresStore
        return PostgresStore(config.RAG_DATABASE_URL)

    raise RuntimeError(f"VECTOR_STORE='{config.VECTOR_STORE}' ist unbekannt. Erlaubt: supabase, postgres")
