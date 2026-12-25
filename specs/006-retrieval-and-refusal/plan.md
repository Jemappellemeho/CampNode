# Implementation Plan: Configurable Retrieval and Refusal

**Branch**: `wfp2-local-rag` | **Date**: 2026-12-25 | **Spec**: [spec.md](./spec.md)

## Summary

All parameters move into one immutable object, `RagSettings`. The service reads it from environment variables, the
evaluation creates one per configuration. Model calls move to `llm.py`, which can use the OpenAI-compatible interface
(default) or Ollama directly.

## Constitution Check

Only `ai-service`, Compose and documentation change. Backend and client stay untouched and `/ask` keeps its response
format. The exception for SQL outside Prisma is justified in [spec 005](../005-local-operation/plan.md).

## Decisions

| Decision | Reason |
| --- | --- |
| Own object for parameters | Evaluation can switch configurations without restarting |
| Direct Ollama interface as an option | The OpenAI-compatible one cannot set the context length |
| Same refusal sentence for C0, C1 and threshold | Detectable, and does not reveal the condition to raters |
| Old prompt stays the default (`legacy`) | Chat and quiz keep their behavior |
| Prefixes for `nomic-embed-text` | Required by the model card; Ollama does not add them (checked in its template) |

## Files

- `ai-service/app/settings.py`: parameters
- `ai-service/app/llm.py`: model access
- `ai-service/app/prompts.py`: prompts and refusal
- `ai-service/app/rag.py`: threshold and triggers
