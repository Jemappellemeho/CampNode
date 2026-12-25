"""Alle Einstellungen des KI-Dienstes. Werte kommen aus Umgebungsvariablen oder der .env-Datei."""

import os
from dotenv import load_dotenv

# Lade die Umgebungsvariablen aus der .env Datei
load_dotenv()

# KI-Provider (OpenAI-kompatibler Endpoint: Uni-Server oder lokales Ollama).
# A1: Diese Namen spiegeln exakt docker-compose.yml / die Root-.env.example.
AI_API_KEY = os.getenv("AI_API_KEY")
AI_BASE_URL = os.getenv("AI_BASE_URL")
# Modellnamen und alle Stellschrauben des RAG-Systems stehen in settings.py.

# Über welche Schnittstelle wird das Modell angesprochen?
#   "openai" = OpenAI-kompatibel (Standard, funktioniert mit jedem Anbieter)
#   "ollama" = Ollama direkt; nur hier wirken NUM_CTX und genaue Zeitmessung
LLM_API = (os.getenv("LLM_API") or "openai").strip().lower()

# A4: Shared Secret. Das Node-Backend schickt diesen Wert im Header "X-Internal-Secret".
# Ist er gesetzt, weist der Service Anfragen ohne gültiges Secret mit 401 ab.
INTERNAL_AI_SECRET = os.getenv("INTERNAL_AI_SECRET")

# Wo liegen die Textabschnitte und ihre Vektoren?
#   "supabase" = gehostet, bisheriger Betrieb (Standard)
#   "postgres" = eigene Datenbank mit pgvector, vollständig lokal
VECTOR_STORE = (os.getenv("VECTOR_STORE") or "supabase").strip().lower()

# Nur für VECTOR_STORE=supabase
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY")

# Nur für VECTOR_STORE=postgres
RAG_DATABASE_URL = os.getenv("RAG_DATABASE_URL")

# Protokoll für Versuche. Leer = aus (Fragen können persönliche Daten enthalten).
RUN_LOG_DIR = os.getenv("RUN_LOG_DIR") or None
# Name der aktuellen Einstellungen im Protokoll, z.B. "qwen3b_c1"
CONFIG_ID = os.getenv("CONFIG_ID") or "default"
