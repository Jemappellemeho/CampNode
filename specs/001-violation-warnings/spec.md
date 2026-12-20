# Feature Specification: Violation Rule and Warnings

**Feature Branch**: `refactor/course-manager-split` (existing branch, no new branch created)

**Created**: 2026-12-20

**Status**: Draft (documents behavior that is already implemented)

**Input**: User description: "Violation rule and warnings. The feature already exists; the spec
describes the current behavior and covers F-01, F-04, F-05, NF-01, NF-02 and NF-05 from SRS v2.2."

## Terms

- **Item**: a topic or a subtopic.
- **Prerequisite link**: item X needs item Y, so Y must be learned before X.
- **Violated link** (also "problem"): a prerequisite link where Y does not come before X in the
  course order.
- **Closed topic**: a topic whose subtopics are currently hidden.
- **List view / graph view**: the two ways professors can display the course content.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See which items have an ordering problem (Priority: P1)

A professor opens a course and sees which topics and subtopics are placed before something they need.
This works the same in the list view and the graph view.

**Why this priority**: Without a correct rule and a visible mark, the professor has to compare all
links with the course order by hand.

**Independent Test**: Open a course with known violated links in both views and compare the marked
items with the expected ones.

**Acceptance Scenarios**:

1. **Given** subtopic 1.1 needs subtopic 2.1, **When** topic 1 is open, **Then** 1.1 has an amber "!"
   badge in both views and 2.1 gets no badge from this link.
2. **Given** subtopic 2.2 needs subtopic 2.1, **When** the course is shown, **Then** this link causes no
   badge.
3. **Given** topic 2 needs topic 3, **When** the course is shown, **Then** topic 2 has a badge in both
   views.
4. **Given** the graph view with prerequisite arrows hidden, **When** the professor looks at an item
   with a violated link, **Then** its badge is visible.

---

### User Story 2 - Notice problems inside closed topics (Priority: P2)

A professor keeps topics closed for a better overview and still sees which of them contain problems and
how many.

**Why this priority**: Topics can be closed, so problems inside them would otherwise be missed.

**Independent Test**: Close a topic that contains a subtopic with a violated link and check its badge
and number in both views.

**Acceptance Scenarios**:

1. **Given** a closed topic with one subtopic that has two violated links, **When** the course is shown,
   **Then** the topic has a badge with the number 2 beside it.
2. **Given** a closed topic that has one violated link itself and one in a subtopic, **When** the course
   is shown, **Then** the number is 2.
3. **Given** a closed topic whose only problems are in its subtopics, **When** the professor opens it,
   **Then** the topic's badge and number disappear and the affected subtopics show their own badges.

---

### User Story 3 - Understand a problem (Priority: P3)

A professor reads what is wrong in one sentence per violated link, with the same text in both views.

**Why this priority**: The badge shows where a problem is. The sentence explains which two items are
involved, which is needed to repair it.

**Independent Test**: Compare the explanation text of the same badge in the list view and the graph
view.

**Acceptance Scenarios**:

1. **Given** subtopic "1.1 Loops" needs subtopic "2.1 Variables", **When** the explanation of the badge
   on 1.1 is shown, **Then** it reads: `"1.1 Loops" needs "2.1 Variables", but 2.1 comes later.`
2. **Given** an item with two violated links, **When** its explanation is shown, **Then** it contains two
   sentences, each on its own line.
3. **Given** a closed topic with two problems in its subtopics, **When** its explanation is shown,
   **Then** the first line is `2 prerequisite violations:` and both sentences follow.

### Edge Cases

- A topic needs one of its own subtopics: the link is violated, because a topic comes before its
  subtopics.
- A subtopic needs its own parent topic: the link is not violated.
- A prerequisite is not part of the displayed course content: the link is ignored.
- An item has no prerequisites, or all of them come earlier: no badge and no explanation.
- A subtopic is an AI suggestion: it has a position and is checked like every other subtopic.
- The course order changes by moving an item: warnings follow the order on the screen immediately. If
  saving a subtopic move fails, the previous order and its warnings return.

## Requirements *(mandatory)*

### Functional Requirements

**Rule (F-01)**

- **FR-001** (F-01): Every topic and subtopic MUST get a position made of the topic order and the
  subtopic order. A topic comes directly before its own first subtopic.
- **FR-002** (F-01): Positions MUST be compared by topic order first, then by subtopic order.
- **FR-003** (F-01): Every prerequisite link whose required item has a later position than the item that
  needs it MUST be flagged as violated. The flag belongs to the item that needs it.
- **FR-004** (F-01): The rule MUST check the links of all topics and subtopics, including subtopics
  inside closed topics.
- **FR-005** (F-01): Each violated link MUST produce exactly one explanation sentence in this form:
  `"<number> <name>" needs "<number> <name>", but <number> comes later.` Numbers start at 1, for
  example `2` for a topic and `2.3` for a subtopic.

**Warnings (F-04, NF-01)**

- **FR-006** (F-04): In both views, an item with at least one violated link MUST show one "!" badge: in
  the list view beside its displayed name, in the graph view at the top right corner of its node.
- **FR-007** (F-04): In both views, a closed topic MUST show the badge if the topic itself or at least
  one of its subtopics has a violated link.
- **FR-008** (F-04): If a subtopic inside a closed topic has a violated link, the number of problems
  MUST be shown beside the badge. It counts the violated links of the topic and all its subtopics.
- **FR-009** (F-04): Badges in the graph view MUST NOT depend on whether prerequisite arrows are shown.
- **FR-010** (NF-01): Badges MUST be amber with a "!" icon. They MUST NOT be red and MUST NOT pulse.

**Explanations (F-05, NF-02)**

- **FR-011** (F-05): The badge of a subtopic or an open topic MUST carry the explanation sentences of
  that item's own violated links as its hover text, one per line.
- **FR-012** (F-05): The badge of a closed topic MUST carry as its hover text the line
  `<number> prerequisite violations:`, followed by all sentences of the topic and its subtopics.
- **FR-013** (NF-02): Both views MUST use the same rule function and the same function for the
  explanation sentence, so that they flag the same links with the same text.

**Calculation (NF-05)**

- **FR-014** (NF-05): Positions and warnings MUST be calculated in the browser from the course data that
  is already loaded. No separate server endpoint is used.
- **FR-015** (NF-05): Warnings MUST be recalculated from the displayed course data whenever the order or
  the prerequisites in it change.

### Key Entities

- **Topic**: a main unit of the course, with a name, an order in the course, subtopics and
  prerequisites.
- **Subtopic**: a unit inside one topic, with a name, an order inside that topic and prerequisites.
- **Position**: the pair (topic order, subtopic order). It is calculated, not stored.
- **Violation**: one violated link, with the number and name of the item that needs the prerequisite and
  of the required item. It is calculated, not stored.

### Requirement Coverage

| SRS v2.2 | Covered by |
|----------|------------|
| F-01 | FR-001 to FR-005 |
| F-04 | FR-006 to FR-009 |
| F-05 | FR-011, FR-012 |
| NF-01 | FR-010 |
| NF-02 | FR-013 |
| NF-05 | FR-014, FR-015 |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For a course with known violated links, 100% of them are flagged and no correct link is
  flagged.
- **SC-002**: With all topics open, the list view and the graph view mark exactly the same items.
- **SC-003**: For every badge, the explanation text is identical in both views.
- **SC-004**: With all topics closed, every problem in the course is still indicated by a badge on its
  topic.
- **SC-005**: Showing warnings or switching between the views needs no additional request to the server.

## Assumptions

- The warnings are for professors who manage a course. The student view shows no violation warnings.
- Warnings in the list view are switched on.
- The loaded course data contains the order and the prerequisites of all topics and subtopics.
- Out of scope: moving items, editing prerequisites, prerequisite arrows, cycle detection, alternative
  (OR) prerequisites and automatic repair.
