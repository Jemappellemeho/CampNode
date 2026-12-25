# Feature Specification: Configurable Retrieval and Refusal

**Feature Branch**: `wfp2-local-rag`

**Created**: 2026-12-25

**Status**: Draft

**Input**: User description: "Passage length, number of passages, threshold, embedding model and language model can be set without code changes. The same question can be answered with and without retrieval. If the material has no evidence, the system refuses and logs the cause. Loading course topics automatically can be switched off. Chat and quiz generation keep working. Requirements F2, F3, F4."

## Terms

- **C0 / C1**: answering without / with course material
- **Threshold**: minimum similarity a passage needs to be used
- **Refusal**: the answer that no reliable answer is possible
- **Trigger**: what caused a refusal: `threshold`, `prompt` (the model itself) or `no_chunks` (nothing found at all)

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Compare with and without retrieval (Priority: P1)

The operator asks the same question under C0 and C1.

**Why this priority**: This is the main comparison of the thesis.

**Acceptance Scenarios**:

1. **Given** C0, **When** a question is asked, **Then** no search takes place and the log contains no passages.
2. **Given** C0 and C1, **When** both are used, **Then** the instructions differ only by the course material and the rules about it.

### User Story 2 - Refuse without evidence (Priority: P1)

The system refuses instead of inventing an answer.

**Why this priority**: Correct refusal is one of the measured outcomes.

**Acceptance Scenarios**:

1. **Given** a threshold, **When** all passages are below it, **Then** the system refuses without asking the model and logs `threshold`.
2. **Given** passages above the threshold, **When** the model uses the agreed refusal sentence, **Then** `prompt` is logged and no source is shown.

### User Story 3 - Change parameters (Priority: P2)

The operator changes a value in the settings and restarts.

**Why this priority**: Comparisons need adjustable values.

**Acceptance Scenarios**:

1. **Given** a changed value, **When** a question is answered, **Then** the log contains the new value.
2. **Given** no changed values, **When** a question is asked, **Then** chat and quiz behave as before.

### Edge Cases

- Invalid value: the service does not start and names the setting.
- Embedding model, prefix or passage length changed: old passages are not mixed with new ones; the material must be added again.
- Prompt longer than the context: an error instead of a silently shortened prompt (local model server only).
- The model refuses in its own words: not detected automatically, human raters decide.

## Requirements *(mandatory)*

- **FR-001**: Passage length, number of passages, threshold and both models MUST be adjustable by setting.
- **FR-002**: Retrieval MUST be switchable; C0 MUST NOT search.
- **FR-003**: C0 and C1 MUST share the same basic instruction and refusal sentence.
- **FR-004**: Every refusal MUST be logged with its trigger.
- **FR-005**: Automatic loading of course topics MUST be switchable.
- **FR-006**: Temperature, seed, context length and maximum answer length MUST be adjustable and logged.
- **FR-007**: Defaults MUST keep the previous behavior of chat and quiz.

## Success Criteria *(mandatory)*

- **SC-001**: All parameters of FR-001 and FR-006 appear in each log entry.
- **SC-002**: In C0 runs, 0 log entries contain passages.
- **SC-003**: The request to the model is identical to the previous one when no setting is changed.

## Assumptions

- Course and questions are in German, so the experiment prompt is German.
- The wording of the prompt still has to be agreed with the supervisor.
- The threshold is chosen with development questions only (spec 008).
