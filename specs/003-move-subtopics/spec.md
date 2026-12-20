# Feature Specification: Moving Subtopics

**Feature Branch**: `refactor/course-manager-split` (existing branch, no new branch created)

**Created**: 2026-12-20

**Status**: Draft (documents behavior that is already implemented)

**Input**: User description: "Moving subtopics. The feature already exists; the spec describes the current
behavior and covers F-06, F-07, F-08, F-09, F-10, NF-04 and NF-06 from SRS v2.2."

## Terms

- **Move**: one subtopic gets a new place, in its own topic or in another topic.
- **Old topic / new topic**: the topic the subtopic was in before the move, and the topic it is in after it.
- **Place**: the position of a subtopic inside its topic. Professors see it counted from 1, it is stored
  counted from 0.
- **Open topic**: a topic whose subtopics are currently shown.
- **Order line**: the line in the graph that connects the nodes in course order.
- **Landing dot**: the blue dot in the graph that marks where the dragged subtopic will land.
- **Landing line**: the blue line in the list that marks where the dragged subtopic will land.
- **Violated link**: a prerequisite link where the required subtopic does not come earlier. The rule is
  defined in [spec 001](../001-violation-warnings/spec.md).
- **List view / graph view**: the two ways professors can display the course content.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Move a subtopic in the list (Priority: P1)

A professor drags a subtopic row to another place in its topic or into another open topic.

**Why this priority**: Moving subtopics is how a professor repairs a wrong course order, and the list is
the view shown first.

**Independent Test**: Open two topics in the list view, drag a subtopic to each kind of place (before a
row, first, last, other topic) and compare the new order with the expected order.

**Acceptance Scenarios**:

1. **Given** topic 1 has the subtopics A, B, C, D, **When** the professor drops D on the top half of the row
   of B, **Then** the order is A, D, B, C.
2. **Given** topic 1 has the subtopics A, B, C, D, **When** the professor drops A on the bottom half of the
   row of B, **Then** the order is B, A, C, D.
3. **Given** topics 1 and 2 are open, **When** the professor drops a subtopic of topic 1 on the top half of
   the first row of topic 2, **Then** it becomes 2.1 and the other subtopics of topic 2 move down by one.
4. **Given** a subtopic is being dragged, **When** the professor drops it on the area below the last row of
   an open topic, **Then** it becomes the last subtopic of that topic.
5. **Given** a subtopic is being dragged, **When** the pointer is over the subtopics of an open topic,
   **Then** the landing line shows where the subtopic will land, unless that is its current place.

---

### User Story 2 - Move a subtopic in the graph (Priority: P1)

A professor drags a subtopic node. A landing dot on the order line shows where the node will land when it is
released.

**Why this priority**: The graph view must allow the same repair as the list view.

**Independent Test**: Open two topics in the graph view, drag a subtopic node, and compare the landing dot
and its label with the place of the node after release.

**Acceptance Scenarios**:

1. **Given** topics 1 and 2 are open, **When** the professor drags 1.2 near the line between 2.1 and 2.2,
   **Then** a landing dot is shown in the middle of that line, with the label "Topic 2, position 2".
2. **Given** this landing dot is shown, **When** the professor releases the node, **Then** it becomes 2.2.
3. **Given** topic 2 is open, **When** the dot is on the line between node T2 and 2.1 and the node is
   released, **Then** it becomes 2.1.
4. **Given** topic 1 is open and followed by topic 2, **When** the dot is on the line between the last
   subtopic of topic 1 and node T2 and the node is released, **Then** it becomes the last subtopic of
   topic 1.

---

### User Story 3 - See the result at once (Priority: P2)

After the drop, the professor sees the new order and the new warnings without waiting for the server.

**Why this priority**: The professor must see whether the move repaired the order.

**Independent Test**: Slow down the connection, move a subtopic with a violated link and check that order,
numbers and warnings change before the save is finished.

**Acceptance Scenarios**:

1. **Given** 1.1 needs 2.1 and both topics are open, **When** the professor moves 1.1 to the end of topic 2,
   **Then** the warning for this link disappears before the save is finished.
2. **Given** a subtopic was dropped in an open topic in the graph, **When** the move is being saved,
   **Then** a busy indicator is shown on the moved node, and it disappears afterwards.

---

### User Story 4 - Nothing is lost when saving fails (Priority: P2)

If the move cannot be saved, the professor sees the order from before the move and a short message.

**Why this priority**: A professor must not continue with an order that was not saved.

**Independent Test**: Make the move request fail, move a subtopic in each view, normally and in full screen,
and compare the order with the order before the move.

**Acceptance Scenarios**:

1. **Given** the server rejects the move, **When** the request fails, **Then** order, numbers and warnings
   are the same as before the move, and "Move failed, nothing was changed." is shown.
2. **Given** the list or the graph is in full screen, **When** a move fails, **Then** the message is shown
   on top of the full-screen view.

### Edge Cases

- A subtopic is dropped on its own row in the list: nothing happens.
- A subtopic is dropped in the list between two rows: it lands between these two rows.
- A subtopic is dropped in the list on a closed topic or outside the subtopics of an open topic: nothing
  happens.
- A subtopic is dropped in the list at its current place (on the bottom half of the row above it or the top
  half of the row below it): nothing happens and nothing is saved.
- The pointer is far away from the order line in the graph: the nearest landing place is still marked and
  used on release.
- The subtopic is released close to where it was in the graph: its current place is not offered, so it lands
  at the nearest other place.
- Escape is pressed during a drag in the graph (not in full screen): the drag is cancelled and nothing moves.
- Another subtopic is dropped while a move is still being saved: the second move is ignored. The list then
  shows an amber message.
- A subtopic is dropped on a closed topic in the graph: it is moved, but its node and the busy indicator are
  not visible, because the topic stays closed.
- An open topic without subtopics: a subtopic can be dropped into it in both views.
- The last subtopic of a topic is moved away: the topic stays and has no subtopics.

## Requirements *(mandatory)*

### Functional Requirements

**Move in the list (F-06)**

- **FR-001** (F-06): Professors MUST be able to drag a subtopic row and drop it inside its own topic or in
  another open topic.
- **FR-002** (F-06): A subtopic dropped on the top half of another subtopic's row MUST be placed directly
  before that subtopic, and on the bottom half directly after it. A drop between two rows MUST place it
  between them. While dragging, a blue landing line MUST mark this place, except at the current place of the
  dragged subtopic.
- **FR-003** (F-06): A drop on the top half of the first row of an open topic MUST make the subtopic the first
  one, and a drop below the last row the last one.

**Move in the graph (F-07)**

- **FR-004** (F-07): While a subtopic node is dragged, one blue landing dot MUST mark the landing place that
  is nearest to the pointer.
- **FR-005** (F-07): Every open topic MUST offer a landing place before its first subtopic, between each two
  subtopics and after its last subtopic, except the current place of the dragged subtopic.
- **FR-006** (F-07): The landing dot MUST be in the middle of the order line between two nodes. After the
  last node of the graph, where no line follows, it MUST be next to or below that node.
- **FR-007** (F-07): A label next to the pointer MUST name the landing place, for example
  "Topic 2, position 3".
- **FR-008** (F-07): On release, the subtopic MUST be placed at the marked place, in the topic that this part
  of the order line belongs to. The line between the last subtopic of an open topic and the next topic node
  belongs to the open topic.
- **FR-009** (F-07): A closed topic MUST also offer one landing place, after its node. The subtopic becomes the
  first subtopic of the closed topic, or the last one if the closed topic is the last node of the graph.
- **FR-010** (F-07): AI-suggested subtopics (red nodes) MUST NOT be draggable in the graph. In the list they
  can be dragged like other subtopics.

**Move feedback (F-08)**

- **FR-011** (F-08): After a drop, the move MUST be applied in the browser at once, before the server
  answers: the subtopic is in its new topic at its new place.
- **FR-012** (F-08): The subtopics of the old and the new topic MUST be renumbered 0, 1, 2, ... without gaps.
- **FR-013** (F-08): The warnings MUST be recalculated from the new order at once, in both views.
- **FR-014** (F-08): In the graph, a busy indicator MUST be shown on the moved node while the move is being
  saved. It stays until the course has been loaded again, and is shown for at least 0.3 seconds.
- **FR-015** (F-08): While a move is being saved, further moves MUST be ignored. In the list, an amber message
  with a "!" icon MUST then be shown for 4 seconds: "The last move is still being saved. Please try again in
  a moment."

**Atomic save (F-09)**

- **FR-016** (F-09): Each move MUST be sent as one request:
  `PUT /courses/:courseId/topics/:topicId/move` with `{targetParentId, targetIndex}`. `targetIndex` is the
  place in the new topic, counted from 0 without the moved subtopic.
- **FR-017** (F-09): The server MUST do the whole move in one database transaction: new topic, new place and
  the renumbering of both topics. If any step fails, nothing changes.
- **FR-018** (F-09): A move MUST NOT change prerequisites.
- **FR-019** (F-09): After a successful save, the course MUST be loaded again from the server.

**Failure (F-10)**

- **FR-020** (F-10): If the request fails, the state from before the move MUST be restored.
- **FR-021** (F-10): The amber message "Move failed, nothing was changed." with a "!" icon MUST then be shown
  for 4 seconds, in both views.
- **FR-022** (F-10): In full screen, the message MUST be shown on top of the full-screen view.

**Separation of logic and drawing (NF-04)**

- **FR-023** (NF-04): The violation rule MUST be in its own module, without any drawing code.
- **FR-024** (NF-04): The calculation of the landing places in the graph and the move request MUST each be in
  their own module, without any drawing code.
- **FR-025** (NF-04): Applying, renumbering and restoring a move MUST be outside the components that draw the
  list and the graph. These components only pass on the subtopic, the new topic and the new place.

**Database (NF-06)**

- **FR-026** (NF-06): Moving subtopics MUST NOT need a change of the database schema. A move writes only the
  existing fields `order` and `parentTopicId`. The prerequisites stay in the existing relation
  `TopicHierarchy`.

### Key Entities

- **Topic**: a main unit of the course, with an order in the course and subtopics.
- **Subtopic**: a unit inside one topic (`parentTopicId`), with an order inside that topic (`order`) and
  prerequisites.
- **Prerequisite link**: connects one required subtopic with one dependent subtopic. It belongs to the
  subtopics, not to their places, so it stays the same after a move.

### Requirement Coverage

| SRS v2.2 | Covered by |
|----------|------------|
| F-06 | FR-001 to FR-003 |
| F-07 | FR-004 to FR-010 |
| F-08 | FR-011 to FR-015 |
| F-09 | FR-016 to FR-019 |
| F-10 | FR-020 to FR-022 |
| NF-04 | FR-023 to FR-025 |
| NF-06 | FR-026 |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In both views, a subtopic that is not AI-suggested can be moved to every other place in every open topic with one drag.
- **SC-002**: In the graph, the place after release matches the marked place in 100% of moves.
- **SC-003**: After every successful move, the subtopics of both topics are numbered without gaps or
  duplicates, also after reloading the page.
- **SC-004**: The new order and the new warnings are visible before the save is finished.
- **SC-005**: After a move the server rejects, the order, the numbers and the warnings are the same as before
  the move.
- **SC-006**: The set of prerequisite links is the same before and after any number of moves.

## Assumptions

- The list view and the graph view are for professors who manage their own course.
- Before a move, the subtopics of a topic have no duplicate order values.
- Out of scope: moving main topics, undoing a move, the toolbar button "Reglue to another topic", automatic
  scrolling while dragging, and the violation rule, badges and explanations (spec 001).
