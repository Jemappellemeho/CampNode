# Implementation Plan: Evaluation

**Branch**: `wfp2-local-rag` | **Date**: 2026-12-25 | **Spec**: [spec.md](./spec.md)

## Summary

The evaluation is a Python package next to the service. It calls the same function as `/ask`, directly and without
HTTP, so that it can switch configurations and measure graphics memory on the host.

## Constitution Check

Only `ai-service`, Compose and documentation change. Backend and client stay untouched and `/ask` keeps its response
format. The exception for SQL outside Prisma is justified in [spec 005](../005-local-operation/plan.md).

## Decisions

| Decision | Reason |
| --- | --- |
| Direct call instead of HTTP (differs from the architecture diagram) | The service has one fixed configuration and no public port |
| One YAML file per experiment with shared defaults | Differences between configurations are visible at a glance |
| Recall before the threshold is applied | Judges the search itself |
| Models are unloaded between configurations | Each one starts with free graphics memory |

## Files

- `ai-service/evaluation/testset.py`: checks the test set
- `ai-service/evaluation/run.py`: runs the experiment
- `ai-service/evaluation/metrics.py`: calculations
- `ai-service/evaluation/gpu.py`: graphics memory
- `ai-service/evaluation/report.py`: tables and rating sheets
- `ai-service/evaluation/threshold.py`: helps to choose the threshold
- `ai-service/evaluation/make_example.py`: invented example course
