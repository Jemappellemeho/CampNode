# Tasks: Local Operation

**Input**: [spec.md](./spec.md), [plan.md](./plan.md)

## Setup

- [x] T001 Ignore local data in `.gitignore`, fix versions in `ai-service/requirements.txt`

## User Story 1 - Ask without internet

- [x] T002 [US1] Settings in `app/config.py`
- [x] T003 [US1] Local storage in `app/vector_store/postgres_store.py` and `schema.sql`
- [x] T004 [US1] Use the interface in `app/rag.py`, `app/ingest.py`, `app/mcp_server.py`
- [x] T005 [US1] Local mode in `docker-compose.yml` and `.env.example`

## User Story 2 - Existing setup keeps working

- [x] T006 [US2] Move the existing calls to `app/vector_store/supabase_store.py`
- [x] T007 [US2] Tests for default mode, database calls and response format

## User Story 3 - Trace every answer

- [x] T008 [US3] Log in `app/run_log.py`, model details in `app/model_info.py`
- [x] T009 [US3] Optional IDs in `app/main.py`

## Verification

- [x] T010 Tests against a real PostgreSQL with pgvector
- [x] T011 Add and ask with real models and blocked internet (Mac)
- [x] T012 Guides `docs/pc-setup.md` and `docs/rag-ueberblick.md`
- [ ] T013 Repeat T011 on the Windows PC with Docker and a disconnected network
