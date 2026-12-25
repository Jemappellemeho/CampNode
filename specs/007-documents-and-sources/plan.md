# Implementation Plan: Documents and Sources

**Branch**: `wfp2-local-rag` | **Date**: 2026-12-25 | **Spec**: [spec.md](./spec.md)

## Summary

`documents.py` returns text per page, `ingest.py` splits each page separately, and a fingerprint of the content prevents
duplicates.

## Constitution Check

Only `ai-service`, Compose and documentation change. Backend and client stay untouched and `/ask` keeps its response
format. The exception for SQL outside Prisma is justified in [spec 005](../005-local-operation/plan.md).

## Decisions

| Decision | Reason |
| --- | --- |
| pypdfium2 instead of PyMuPDF | Permissive license; PyMuPDF is AGPL |
| python-pptx instead of converting with LibreOffice | No large installation, correct slide numbers |
| Command line tool | No new interface needed |
| Same file name replaces, same text title does not | Two topics may share a name |

## Files

- `ai-service/app/documents.py`: reads files
- `ai-service/app/ingest.py`: splits and stores
- `ai-service/app/ingest_files.py`: command line tool
