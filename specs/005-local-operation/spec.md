# Feature Specification: Local Operation of the Course Question Service

**Feature Branch**: `wfp2-local-rag`

**Created**: 2026-12-25

**Status**: Draft

**Input**: User description: "The course question service answers questions without an internet connection and
nothing leaves the computer. The current setup stays usable through a setting. Every answer is logged with
question, configuration and run ID, model, quantization, version and parameters. Requirements N1 and N2."

## Terms

- **Service**: the part of CampNode that answers student questions from course material.
- **Local mode**: database, embeddings and language model all run on the user's own machines.
- **Hosted mode**: the existing setup with a hosted database. It is the default.
- **Run**: a group of answers that belong together, for example one experiment.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ask without internet (Priority: P1)

The operator selects local mode, adds course text and asks a question while the network is disconnected.

**Why this priority**: Data protection and the whole thesis experiment depend on it.

**Independent Test**: Block all non-local connections, add a text, ask a question about it.

**Acceptance Scenarios**:

1. **Given** local mode and no internet, **When** a course text is added, **Then** it is stored locally.
2. **Given** that text, **When** a matching question is asked, **Then** an answer with its source is returned.
3. **Given** two courses, **When** a question is asked for one, **Then** no text of the other course is used.

### User Story 2 - Existing setup keeps working (Priority: P1)

A team member updates the code and changes no setting.

**Why this priority**: The team uses the hosted database.

**Independent Test**: Start without the new settings and compare the database calls and the answer format.

**Acceptance Scenarios**:

1. **Given** no new settings, **When** the service starts, **Then** the hosted database is used.
2. **Given** either mode, **When** a question is asked, **Then** the response contains `answer` and `sources`
   in the same format as before.

### User Story 3 - Trace every answer (Priority: P2)

The operator switches on the log and can later see how each answer was produced.

**Why this priority**: Without it, results cannot be reproduced or compared.

**Independent Test**: Ask two questions with a run ID and inspect the log.

**Acceptance Scenarios**:

1. **Given** the log is on, **When** a question is answered, **Then** one complete entry is added.
2. **Given** the log is off, **When** a question is answered, **Then** nothing is written.

### Edge Cases

- Unknown mode or missing connection settings: the service does not start and names the setting.
- The embedding model was changed: passages created with another model are not searched.
- Storing a document fails halfway in local mode: nothing of it is kept.
- The log cannot be written: the student still gets the answer and the operator sees an error message.
- Model details cannot be determined: the entry contains empty values, never guessed ones.

## Requirements *(mandatory)*

- **FR-001**: The operator MUST be able to choose local or hosted mode by setting only.
- **FR-002**: Hosted mode MUST be the default and keep its behavior.
- **FR-003**: In local mode, adding material and answering MUST NOT need a connection outside the local network.
- **FR-004**: Everything needed to create the local storage MUST be in the repository.
- **FR-005**: Local search MUST be exact and limited to the requested course.
- **FR-006**: The log MUST contain run, configuration and question ID, code version, model, model fingerprint,
  quantization, model server version, parameters, retrieved passages, answer and duration.
- **FR-007**: The log MUST be off by default, because questions can contain personal data.
- **FR-008**: The response format MUST stay unchanged.

## Success Criteria *(mandatory)*

- **SC-001**: A text can be added and a question answered with all non-local connections blocked.
- **SC-002**: 100 % of answers in a logged run have an entry with all fields of FR-006.
- **SC-003**: Without new settings, the service uses the same hosted tables and search function as before.

## Assumptions

- Models are downloaded once, before the network is disconnected.
- Local operation covers this service. Other platform features (Wikidata, quiz generation) still use the internet.
- Thresholds, runs without retrieval and context length belong to spec 006, page numbers to spec 007.
