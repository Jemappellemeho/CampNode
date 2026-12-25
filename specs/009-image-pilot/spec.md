# Feature Specification: Multimodal Pilot

**Feature Branch**: `wfp2-local-rag`

**Created**: 2026-12-25

**Status**: Draft

**Input**: User description: "Slide images are described by a small vision model and become searchable as a separate condition C2. Indexing time per slide and response time are logged. C1 stays unchanged. Requirement F6."

## Terms

- **C2**: text passages and image descriptions are searched together

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ask about images (Priority: P3)

The operator adds image descriptions and compares C1 with C2.

**Why this priority**: Optional pilot; the thesis is complete without it.

**Acceptance Scenarios**:

1. **Given** PDF files, **When** image descriptions are requested, **Then** each page is described and its duration logged.
2. **Given** image descriptions, **When** C1 is used, **Then** they are not searched.
3. **Given** image descriptions, **When** C2 is used, **Then** they are searched together with the text.

### Edge Cases

- PowerPoint files: must be exported as PDF first.
- The same file with the same model and prompt: not described again.
- The description is wrong: logged for the error analysis.

## Requirements *(mandatory)*

- **FR-001**: Each page MUST be described with a fixed model and prompt.
- **FR-002**: Descriptions MUST be stored separately from text and only be used under C2.
- **FR-003**: Duration per page MUST be logged.

## Success Criteria *(mandatory)*

- **SC-001**: It is documented whether the pilot runs with 8 GB graphics memory.
- **SC-002**: Recall@3 is available for C1 and C2 on the pilot questions.

## Assumptions

- Success criteria are agreed with the supervisor before the run.
- Searching page images directly (ColPali) is out of scope.
