# Feature Specification: Evaluation

**Feature Branch**: `wfp2-local-rag`

**Created**: 2026-12-25

**Status**: Draft

**Input**: User description: "A tool checks the test set: every question needs category, split and origin; answerable questions a reference answer and evidence; unanswerable ones a type. One call runs all configurations and creates a result table per configuration and a blinded rating sheet; the mapping is stored separately. Requirements E1, E2, N3."

## Terms

- **Test set**: questions with reference answers
- **Split**: `dev` for tuning, `test` for the experiment, `pilot` for image questions
- **Recall@3**: share of questions with the evidence page among the first 3 passages
- **MRR**: average of 1 divided by the rank of the evidence page

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Run all configurations (Priority: P1)

The operator starts one command and gets tables and rating sheets.

**Why this priority**: This produces the data of the thesis.

**Acceptance Scenarios**:

1. **Given** a valid test set, **When** the run is started, **Then** every question is answered under every configuration.
2. **Given** a finished run, **When** results are opened, **Then** recall, MRR, response time, tokens per second and graphics memory are listed per configuration.

### User Story 2 - Rate blindly (Priority: P1)

Two raters judge answers without knowing the condition.

**Why this priority**: Knowing it would bias the ratings.

**Acceptance Scenarios**:

1. **Given** a rating sheet, **When** it is opened, **Then** it contains neither configuration nor sources in the answer.
2. **Given** two raters, **When** they get their sheets, **Then** the order differs.

### User Story 3 - Check the test set (Priority: P2)

The operator checks the questions before the run.

**Why this priority**: Mistakes found later cost a full run.

**Acceptance Scenarios**:

1. **Given** incomplete questions, **When** the check runs, **Then** all errors are listed with line and ID.
2. **Given** the final test set, **When** the check runs, **Then** it requires 10 questions per category.

### User Story 4 - Choose the threshold (Priority: P2)

The operator sees the effect of possible values.

**Why this priority**: The threshold must not be tuned on test questions.

**Acceptance Scenarios**:

1. **Given** development questions, **When** the tool runs, **Then** it shows kept and rejected questions per value.

### Edge Cases

- Model, document or image descriptions missing: the run does not start and lists what is missing.
- One question fails: the run continues, the error is stored and the run ends as incomplete.
- The run ID exists: nothing is overwritten.
- No NVIDIA graphics card: memory values stay empty.
- The answer mentions the course material: marked in the mapping, because it reveals the condition.

## Requirements *(mandatory)*

- **FR-001**: Incomplete questions MUST be rejected. Evidence is required for answerable questions only.
- **FR-002**: The same question MUST NOT appear twice, also not in different splits.
- **FR-003**: One command MUST run all configurations.
- **FR-004**: Configurations MUST only differ in the values listed for them.
- **FR-005**: Models MUST be loaded before measuring.
- **FR-006**: Rating sheets MUST NOT reveal the condition; the mapping MUST be stored elsewhere.
- **FR-007**: Runs MUST be repeatable and deviations between repetitions counted.
- **FR-008**: The threshold tool MUST use development questions only.

## Success Criteria *(mandatory)*

- **SC-001**: One command produces complete tables and sheets.
- **SC-002**: No memory error with 8 GB graphics memory.
- **SC-003**: Every answer can be traced from the sheet to its log entry with the mapping.

## Assumptions

- Ratings and statistics belong to the thesis, not to this software.
- Graphics memory is measured for the whole card, including the desktop.
