# Feature Specification: Documents and Sources

**Feature Branch**: `wfp2-local-rag`

**Created**: 2026-12-25

**Status**: Draft

**Input**: User description: "Course material released for use is added as PDF and slides. Every passage knows its document and page or slide. Every answer with retrieval names this source. The existing text input keeps working. Unreadable files are rejected with a message, duplicate documents are not stored twice. Requirements F1 and F5."

## Terms

- **Passage**: a short piece of text that is searched
- **Source**: document name with page or slide number

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Add course files (Priority: P1)

The operator adds a folder with PDF and PowerPoint files.

**Why this priority**: Without real material there is no experiment.

**Acceptance Scenarios**:

1. **Given** a PDF or PPTX file, **When** it is added, **Then** each passage belongs to exactly one page or slide.
2. **Given** a file that was already added, **When** it is added again, **Then** nothing is stored twice.
3. **Given** a changed file with the same name, **When** it is added, **Then** it replaces the old version.

### User Story 2 - See the source (Priority: P1)

A student sees where the answer comes from.

**Why this priority**: Answers must be verifiable.

**Acceptance Scenarios**:

1. **Given** an answer from a file, **When** it is shown, **Then** document and page or slide are named.
2. **Given** a refusal, **When** it is shown, **Then** no source is named.

### User Story 3 - Check a sample (Priority: P2)

The operator compares random passages with the original.

**Why this priority**: Extraction errors would distort all results.

**Acceptance Scenarios**:

1. **Given** added files, **When** a sample of 10 is requested, **Then** text, document and page are shown.

### Edge Cases

- Damaged, password-protected or unsupported file: rejected with a reason, the other files are still added.
- Scanned file without text: rejected with a hint about text recognition.
- Single pages without text: reported.
- Two files with the same name: rejected, because the name is the source.
- Text without a known page: only the title is shown.

## Requirements *(mandatory)*

- **FR-001**: PDF and PPTX files MUST be accepted.
- **FR-002**: A passage MUST NOT cross a page or slide boundary.
- **FR-003**: Each answer from files MUST name document and page or slide.
- **FR-004**: Unusable files MUST be rejected with a reason.
- **FR-005**: Identical content MUST be stored only once per course.
- **FR-006**: The existing text input MUST keep working.

## Success Criteria *(mandatory)*

- **SC-001**: A sample of 10 passages matches the original.
- **SC-002**: 0 answers without a source under C1.

## Assumptions

- Speaker notes are left out, because students do not see them.
- Files are added on the command line; a new user interface is out of scope.
- Page numbers count from the first page of the file, not the printed number.
- Avoiding duplicates only applies to the local database.
