# Implementation Plan: Local Operation

**Branch**: `wfp2-local-rag` | **Date**: 2026-12-25 | **Spec**: [spec.md](./spec.md)

## Summary

The database code moves behind a small common interface with two implementations: Supabase (existing) and
PostgreSQL with pgvector (new). `VECTOR_STORE` selects one. Ollama is used through the existing
OpenAI-compatible client. An optional JSONL log records every answer.

## Technical Context

**Language/Version**: Python 3.11 | **Storage**: PostgreSQL 16 + pgvector, JSONL files | **Testing**: pytest

**New dependencies**: `psycopg`, `pgvector` | **Target**: Windows PC with 8 GB VRAM; macOS for functional tests

## Constitution Check

| Principle | Result |
| --- | --- |
| I. Minimal changes | Only `ai-service`, Compose and documentation. Backend and client are untouched. |
| II. Coordination | Team was informed. Hosted mode is the default. |
| III., IV. Student view, colors | Not affected. |
| V. Data integrity | Topics are only read. |
| Constraint: PostgreSQL through Prisma | **Exception**, see below. |

**Exception**: The Python service uses its own SQL. Prisma is a Node.js tool and cannot search vectors. The tables
live in their own database schema `rag`, which Prisma does not manage, so neither side can change the other's tables.

## Decisions

| Decision | Reason |
| --- | --- |
| Own schema `rag` instead of `ai_sources` / `ai_chunks` | Prisma would remove additional columns; hosted tables stay as they are |
| Search as a query in Python, no `match_ai_chunks` function | One place to read; the hosted function is not in the repository |
| No vector index | Exact results; one course has few passages |
| Store the embedding model per passage | Vectors of different models cannot be compared |
| Log is opt-in | Questions can contain personal data |
| Fixed dependency versions, `mcp` below 2 | Reproducible; version 2 breaks the existing MCP server |

## Project Structure

```text
ai-service/app/
├── config.py                    settings (extended)
├── rag.py, ingest.py            use the interface instead of Supabase
├── mcp_server.py                uses the interface
├── run_log.py                   log (new)
├── model_info.py                fingerprint, quantization, version from Ollama (new)
└── vector_store/                (new)
    ├── __init__.py              selects the implementation
    ├── postgres_store.py, schema.sql
    └── supabase_store.py
ai-service/tests/                (new)
```
