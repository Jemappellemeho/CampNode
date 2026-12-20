# Feature Specification: Showing Prerequisites

**Feature Branch**: `refactor/course-manager-split` (existing branch, no new branch created)

**Created**: 2026-12-20

**Status**: Draft (documents behavior that is already implemented)

**Input**: User description: "Showing prerequisites. The feature already exists; the spec describes the
current behavior and covers F-02, F-03 and NF-03 from SRS v2.2."

## Terms

- **Prerequisite link**: subtopic X needs subtopic Y, so Y must be learned before X. Y is the
  **required** subtopic, X is the **dependent** subtopic.
- **Violated link**: a prerequisite link where Y does not come before X in the course order. The rule is
  defined in [spec 001](../001-violation-warnings/spec.md).
- **Open topic**: a topic whose subtopics are currently shown.
- **Opened subtopic**: a subtopic in the list view whose details are shown after clicking its "›" button.
- **List view / graph view**: the two ways professors can display the course content.
- **Student graph**: the graph students see (Retro).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Read the prerequisites of a subtopic in the list (Priority: P1)

A professor opens a subtopic in the list view and reads which subtopics it needs, with their numbers and
titles.

**Why this priority**: The list is the view shown first, and a professor needs to know the prerequisites
of a subtopic before changing the course order.

**Independent Test**: Open a subtopic with known prerequisites in the list view and compare the filled
buttons with the expected subtopics.

**Acceptance Scenarios**:

1. **Given** subtopic 2.1 needs subtopic "1.3 Loops", **When** the professor opens 2.1, **Then** a filled
   blue button `1.3 Loops` is shown under "Prerequisites (must be learned first)".
2. **Given** subtopic 1.1 needs the later subtopic 2.1, **When** the professor opens 1.1, **Then** 2.1 is
   also shown as a filled blue button.
3. **Given** subtopic 2.1 does not need the earlier subtopic 1.2, **When** the professor opens 2.1,
   **Then** 1.2 is shown as an outlined button, not a filled one.
4. **Given** subtopic 2.1 is opened, **When** the professor opens 2.2, **Then** 2.1 closes and the
   prerequisites of 2.2 are shown.

---

### User Story 2 - See the violated links in the graph (Priority: P2)

A professor turns on the switch "Prerequisites" in the graph view and sees an amber arrow for each
violated link between the subtopics on the screen.

**Why this priority**: The arrows show which two subtopics are involved in a problem. They are off by
default, so the graph stays readable.

**Independent Test**: Open the graph view of a course with known violated links, open all topics, turn the
switch on and compare the amber arrows with the expected links.

**Acceptance Scenarios**:

1. **Given** the professor has just opened the graph view, **When** they have not used the switch, **Then**
   no prerequisite arrows are shown.
2. **Given** 1.1 needs 2.1 and topics 1 and 2 are open, **When** the switch is turned on, **Then** a curved
   amber arrow goes from 2.1 to 1.1.
3. **Given** 2.2 needs 2.1 and topic 2 is open, **When** the switch is turned on and no node button has
   been used, **Then** no arrow is shown for this link.
4. **Given** the amber arrow from 2.1 to 1.1 is shown, **When** topic 2 is closed, **Then** the arrow
   disappears, and it returns when topic 2 is opened again.

---

### User Story 3 - See all links of one node in the graph (Priority: P3)

A professor uses the button on a node to add the arrows of its links that are not violated, and uses it
again to hide them.

**Why this priority**: It gives the full picture for one node without showing all links of the course at
once.

**Independent Test**: With the switch on, use the button on a subtopic that has incoming and outgoing
links that are not violated, and compare the blue arrows with the expected links.

**Acceptance Scenarios**:

1. **Given** the switch is on, topic 2 is open, 2.2 needs 2.1 and 2.3 needs 2.2, **When** the professor
   uses the button on 2.2, **Then** blue arrows go from 2.1 to 2.2 and from 2.2 to 2.3.
2. **Given** these arrows are shown and no other node button is active, **When** the professor uses the
   button on 2.2 again, **Then** both blue arrows disappear.
3. **Given** amber arrows are shown, **When** the professor uses any node button, **Then** the amber arrows
   stay.

---

### User Story 4 - Keep the student graph unchanged (Priority: P4)

A student opens the student graph and sees the familiar look. The professor graph is built from the same
parts, so both graphs are recognizable as the same kind of graph.

**Why this priority**: Both graphs share code, so a change for professors could change the student view by
accident.

**Independent Test**: Compare the student graph before and after a change to the professor graph.

**Acceptance Scenarios**:

1. **Given** a course with prerequisite links, **When** a student opens the student graph, **Then** it shows
   no prerequisite arrows and no "Prerequisites" switch.
2. **Given** the professor graph shows titles inside its nodes and shrinks them as topics are opened,
   **When** a student opens the student graph, **Then** its nodes show only the number, show the title on
   hover, and do not shrink.

### Edge Cases

- A link where both nodes have their button active: its blue arrow stays until both buttons are off.
- The switch is turned off and on again in the same visit: all arrows disappear, and the node buttons
  chosen before apply again.
- The professor changes to the list view and back: the switch is off again and no node button is active.
- A link has at least one subtopic in a closed topic: no arrow is drawn, but the link is still counted in
  the number on the switch if it is violated.
- The course has no violated links: the switch shows no number, and turning it on shows no arrows until a
  node button is used.
- The opened subtopic has no prerequisites: no button is filled.
- No buttons can be offered for the opened subtopic, for example for an unlinked 1.1: the text "Add more
  subtopics to set prerequisites." is shown instead.

## Requirements *(mandatory)*

### Functional Requirements

**Prerequisites in the list (F-02)**

- **FR-001** (F-02): The list view MUST show a number before the name of every topic (`1`, `2`, ...) and
  every subtopic (`1.1`, `1.2`, ...). Subtopics MUST have the same number in the list view and the graph
  view.
- **FR-002** (F-02): When a subtopic is opened, each subtopic it needs MUST be shown as a filled blue button
  with the number and title of the required subtopic, for example `1.3 Loops`.
- **FR-003** (F-02): The same area MUST also show every earlier subtopic that is not a prerequisite, as an
  outlined button. A later subtopic MUST be shown only if it is already a prerequisite. All buttons are in
  course order.
- **FR-004** (F-02): Only one subtopic MUST be open at a time. The buttons of subtopics that are not opened
  are not shown.

**Prerequisites in the graph (F-03)**

- **FR-005** (F-03): A prerequisite link in the graph MUST be drawn as a curved arrow that points from the
  required subtopic to the dependent subtopic.
- **FR-006** (F-03): The graph view MUST have a switch "Prerequisites" that is off by default. While it is
  off, no prerequisite arrows are shown.
- **FR-007** (F-03): Turning the switch on MUST show an amber arrow for each violated link, and no other
  arrows unless a node button is active.
- **FR-008** (F-03): While the switch is on, the toolbar that appears when the pointer is on a node MUST
  contain a button that adds or hides the blue arrows of that node's links that are not violated. This
  includes the links to its prerequisites and the links to subtopics that need it. While the
  switch is off, this button MUST NOT be shown.
- **FR-009** (F-03): A blue arrow MUST be shown if the button of at least one of its two nodes is active.
  Several node buttons can be active at the same time.
- **FR-010** (F-03): Node buttons MUST NOT hide amber arrows.
- **FR-011** (F-03): An arrow between two subtopics MUST be drawn only if the topics of both are open.
- **FR-012** (F-03): The switch MUST show the number of violated links in the whole course if there is at
  least one, whether it is on or off.

**Shared graph look (NF-03)**

- **FR-013** (NF-03): The professor graph MUST use the same layout function and the same node component as
  the student graph.
- **FR-014** (NF-03): Differences that only the professor graph needs (title inside the node, smaller nodes
  when topics are open) MUST be optional settings of these shared parts. The student graph does not use
  them and keeps its look.

### Key Entities

- **Topic**: a main unit of the course, with a name, an order in the course and subtopics.
- **Subtopic**: a unit inside one topic, with a name, an order inside that topic and prerequisites.
- **Prerequisite link**: connects one required subtopic with one dependent subtopic. Whether it is violated
  is calculated, not stored.

### Requirement Coverage

| SRS v2.2 | Covered by |
|----------|------------|
| F-02 | FR-001 to FR-004 |
| F-03 | FR-005 to FR-012 |
| NF-03 | FR-013, FR-014 |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For every subtopic, the filled buttons in the list view match its prerequisite subtopics 100%.
- **SC-002**: With all topics open and the switch on, the number of amber arrows equals the number of
  violated links between subtopics.
- **SC-003**: With all topics open, the switch on and the button of one node active, every link of that node
  to another subtopic is shown as an arrow.
- **SC-004**: After opening the graph view, a professor sees zero prerequisite arrows until they turn the
  switch on.
- **SC-005**: The student graph shows no visible difference after a change to the professor graph.

## Assumptions

- The list view and the graph view are for professors who manage a course.
- The loaded course data contains the order and the prerequisites of all subtopics.
- The list view is set to offer only earlier subtopics and existing prerequisites (FR-003). This is the
  current setting.
- Out of scope: changing prerequisites with the buttons, moving subtopics, and the violation rule, badges
  and explanations (spec 001).
