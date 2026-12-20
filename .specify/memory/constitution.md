# CampNode Constitution

## Core Principles

### I. Minimal, Targeted Changes

- A change MUST touch only what the task requires. Unrelated fixes go into a separate change.
- Working code MUST NOT be rewritten or "cleaned up" as a side effect of another task.
- When code is moved to another file, it MUST be moved verbatim. Changes in behavior MUST be a
  separate change.

Rationale: rewriting working code has broken existing screens before, and small changes are easier
to review and undo.

### II. Coordination

- Changes in an area another team member works on MUST be agreed with that person first.
- Frontend work that needs a backend change (new endpoint, changed route, schema change) MUST stop
  until the need is written down and agreed with the person working on the backend.
- Quiz functions used by other components MUST be passed in as props, not copied or changed.

Rationale: several people work in one repository, and unannounced changes cause conflicts and
broken contracts.

### III. Stable Student View

- The student graph (`Retro.tsx`) MUST look and behave the same after any change that is not
  explicitly about it.
- Components shared by the student and professor graphs MUST receive professor-only behavior through
  optional props or parameters whose defaults keep the student view unchanged.

Rationale: both graphs share code, so a professor feature can change the student view by accident.

### IV. Consistent Visual Language

- Warnings MUST be amber and include an icon.
- The same warning MUST have the same meaning and explanation in the list view and the graph view.

Rationale: a color with one fixed meaning can be understood without extra explanation.

### V. Data Integrity

- Topics and subtopics are one model: a subtopic is a topic with a `parentTopicId`. A parallel
  subtopic model MUST NOT be introduced.
- `order` is a zero-based integer that restarts for each parent.
- A move MUST use the atomic move endpoint, so that both affected topics are renumbered in one
  transaction.
- Updating prerequisites replaces the whole list, so the client MUST always send the full list.

Rationale: partial updates can silently lose prerequisite links or leave a wrong order.

## Technical Constraints

- Structure: one repository with `/client` and `/backend`, which run as separate processes.
- Client: React, TypeScript, Tailwind and Vite.
- Graphs: plain SVG lines and absolutely positioned elements.
- Backend: Node.js with Express, and PostgreSQL through Prisma.
- No view may cause horizontal scrolling. Only the page scrolls vertically, and the graph adapts to
  the available width.

## Development Workflow

- Unclear scope MUST be resolved before implementation starts.
- Larger changes MUST have a short, agreed plan first and be built in small steps that can be checked
  one by one.
- After every client change, `npx tsc -b` in `/client` MUST finish without errors.
- Every UI change MUST be checked in the browser on the affected screens, including the student view
  when shared components change.
- Secrets, credentials and personal notes MUST NOT be committed.

## Governance

- This constitution takes precedence over other development practices in this repository.
- Every plan and every review MUST check compliance. An exception MUST be justified in writing in the
  plan.
- Amendments MUST be proposed as a change to this file, state the reason, and be agreed by the team.
- Versioning: MAJOR for removed or redefined principles, MINOR for new or expanded principles or
  sections, PATCH for wording and clarifications.

**Version**: 1.0.0 | **Ratified**: 2026-12-20 | **Last Amended**: 2026-12-20
