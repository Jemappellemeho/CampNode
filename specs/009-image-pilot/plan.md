# Implementation Plan: Multimodal Pilot

**Branch**: `wfp2-local-rag` | **Date**: 2026-12-25 | **Spec**: [spec.md](./spec.md)

## Summary

Pages are rendered as PNG, described through Ollama and stored as passages of the kind `image_description`.

## Constitution Check

Only `ai-service`, Compose and documentation change. Backend and client stay untouched and `/ask` keeps its response
format. The exception for SQL outside Prisma is justified in [spec 005](../005-local-operation/plan.md).

## Decisions

| Decision | Reason |
| --- | --- |
| Whole page instead of single images | Diagrams often consist of many drawing objects |
| At most 1024 pixels per side | Limits time and graphics memory |

## Files

- `ai-service/app/images.py`: renders and describes pages
- `ai-service/evaluation/experiments/pilot.yaml`: C1 against C2
