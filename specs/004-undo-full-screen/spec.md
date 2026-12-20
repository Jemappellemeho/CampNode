# Feature Specification: Undo Move and Full Screen

**Feature Branch**: `refactor/course-manager-split` (existing branch, no new branch created)

**Created**: 2026-12-20

**Status**: Draft (documents behavior that is already implemented)

**Input**: User description: "Editor tools: Undo move and full screen. The feature already exists; the spec
describes the current behavior and covers F-11 and F-12 from SRS v2.2."

## Terms

- **Move**: one subtopic gets a new place, in its own topic or in another topic
  ([spec 003](../003-move-subtopics/spec.md)).
- **Undo**: the last move is reverted, so the subtopic goes back to the topic and place it came from.
- **Move history**: the successful moves that can still be undone, newest last.
- **Session**: the time from opening the course page until it is left or reloaded.
- **Open topic**: a topic whose subtopics are currently shown.
- **List view / graph view**: the two ways professors can display the course content.
- **Full screen**: the current view covers the whole screen, without the rest of the course page.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Undo moves (Priority: P1)

A professor presses "Undo move" to revert the last move, and presses it again to revert the one before.

**Why this priority**: A professor who tries out an order must be able to go back without remembering the old
places.

**Independent Test**: Make three moves in one view, press "Undo move" three times and compare the order after
each press with the order before the matching move.

**Acceptance Scenarios**:

1. **Given** no subtopic was moved in this session, **When** the professor looks at the "Undo move" button,
   **Then** it is disabled.
2. **Given** the professor moved A and then B, **When** they press "Undo move" once, **Then** B is back in its
   old place and A stays where it was moved to.
3. **Given** the same two moves, **When** they press it a second time after the first undo is finished,
   **Then** A is also back in its old place and the button is disabled.
4. **Given** a subtopic was moved to another topic, **When** the move is undone, **Then** it is back in its old
   topic at its old place, and the numbers and warnings are the same as before the move.

---

### User Story 2 - Undo in the other view (Priority: P1)

A professor moves a subtopic in one view, switches to the other view and undoes the move there.

**Why this priority**: Both views show the same course, so both must be able to revert the same moves.

**Independent Test**: Move a subtopic in the list, switch to the graph and undo it. Repeat the other way round.

**Acceptance Scenarios**:

1. **Given** a subtopic was moved in the list, **When** the professor switches to the graph and presses "Undo
   move", **Then** the move is reverted in both views.
2. **Given** a subtopic was moved in the graph, **When** the professor switches to the list and presses "Undo
   move", **Then** the move is reverted in both views.

---

### User Story 3 - Work in full screen (Priority: P2)

A professor opens the list or the graph in full screen to see more of the course, and closes it again.

**Why this priority**: A large course needs a lot of scrolling in the normal page.

**Independent Test**: In each view, open some topics, open full screen, move and undo a subtopic, close full
screen and check that the same topics are still open.

**Acceptance Scenarios**:

1. **Given** the list or the graph is shown, **When** the professor presses "Full screen", **Then** this view
   covers the whole screen and the button is now called "Close".
2. **Given** a view is in full screen, **When** the professor presses "Close" or Escape, **Then** the normal
   page is shown again, with the same topics open as before.
3. **Given** a view is in full screen and a move was made, **When** the professor presses "Undo move",
   **Then** the move is reverted without leaving full screen.

---

### User Story 4 - See more when topics are opened (Priority: P2)

The more topics a professor opens, the smaller the graph nodes and the list rows become.

**Why this priority**: Required and dependent subtopics are often in different topics, so several topics must
be visible together.

**Independent Test**: Open the topics of the test course one after another in each view and compare the size
of the nodes and rows after each step.

**Acceptance Scenarios**:

1. **Given** the graph is shown on a wide screen with all topics closed, **When** the professor opens five
   topics one by one, **Then** the node size goes from 100 to 95, 90, 85, 80 and 75 pixels.
2. **Given** five topics are open in the graph, **When** a sixth is opened, **Then** the node size stays the
   same.
3. **Given** one topic is open in the list, **When** a second and later a fourth topic is opened, **Then** the
   closed subtopic rows become lower each time, and the text size stays the same.
4. **Given** several topics are open, **When** the professor closes them, **Then** nodes and rows become larger
   again in the same steps.

### Edge Cases

**Undo**

- An undo cannot be saved: the order stays as it was, the message "Move failed, nothing was changed." is
  shown, and the move can still be undone later.
- "Undo move" is pressed while a move or an undo is being saved: the button is disabled, nothing happens.
- The page is reloaded or left: the move history is empty, the saved order stays.
- A move that did not change the order (a subtopic dropped in the list on the row directly below it) also
  counts as a move. Undoing it changes nothing visible.
- A moved subtopic, or the topic it came from, was deleted: undoing this move fails. It stays the newest move
  in the history, so older moves cannot be undone in this session either.
- The topic the subtopic goes back to is closed: the move is undone, but the subtopic is not visible until the
  topic is opened.

**Full screen**

- The browser refuses real full screen: the view still covers the whole browser window, and "Close" and
  Escape still work. In this case Escape does not close the view while a subtopic is being dragged, or while
  a form is open in the graph.
- The quiz editor is opened from the list in full screen: it is not visible until full screen is closed.
- A title in a graph node needs more than four lines: the rest is cut off. A single word that is wider than
  the node is hyphenated if the browser can do this, otherwise it is cut off.

## Requirements *(mandatory)*

### Functional Requirements

**Undo move (F-11)**

- **FR-001** (F-11): An "Undo move" button MUST be shown in the list view and in the graph view, also in full
  screen.
- **FR-002** (F-11): Every successful subtopic move of the session MUST be added to the move history, no matter
  in which view it was made. Failed moves MUST NOT be added.
- **FR-003** (F-11): Each press MUST revert exactly one move, the newest one in the history. The subtopic goes
  back to the topic and place it had before this move.
- **FR-004** (F-11): Both views MUST use the same move history, so a move made in one view can be undone in the
  other.
- **FR-005** (F-11): After a successful undo, the move MUST be removed from the history. An undo is not a new
  move, so it cannot be undone itself.
- **FR-006** (F-11): An undo MUST be applied, saved and, if saving fails, restored in the same way as a move
  (spec 003). In the graph, the busy indicator is shown on the node.
- **FR-007** (F-11): The button MUST be disabled while the history is empty, and while a move or an undo is
  being saved and the course is loaded again.
- **FR-008** (F-11): The move history MUST be kept when the professor switches between the views or between the
  tabs of the course page. It MUST be empty after the page is reloaded or left.
- **FR-009** (F-11): The button MUST be controlled by one setting for both views. The setting is on.

**Full screen (F-12)**

- **FR-010** (F-12): The list view and the graph view MUST each have a "Full screen" button. It opens the
  current view over the whole screen and uses the full screen of the browser if the browser allows it.
- **FR-011** (F-12): In full screen, the button MUST be called "Close" and return to the normal page. Escape
  MUST also do this.
- **FR-012** (F-12): Opening and closing full screen MUST NOT change which topics are open, the order of the
  course or the move history.
- **FR-013** (F-12): In full screen, the view MUST scroll up and down, and the page behind it MUST NOT scroll.
- **FR-014** (F-12): In full screen, "Undo move" and "Close" MUST be at the top of the view. In the graph, the
  "Add Topic" button and the "Prerequisites" switch MUST also be there. The switch between list and graph is
  only on the normal page.

**Shrinking (F-12)**

- **FR-015** (F-12): In the graph, all nodes MUST become smaller by 5% of their full size for each open topic,
  down to 75%. The full size is 100 pixels, or 70 pixels on screens narrower than 640 pixels.
- **FR-016** (F-12): In the graph, smaller nodes MUST also be placed closer together, so that more nodes fit
  in one row if the screen is wide enough: up to 6 with all topics closed, up to 8 with four or more open.
- **FR-017** (F-12): In the list, the closed subtopic rows MUST become lower in three steps: 0 to 1, 2 to 3, and
  4 or more open topics. The rows of the topics and an opened subtopic keep their size.
- **FR-018** (F-12): The text size of the titles MUST stay the same at every step, in both views.
- **FR-019** (F-12): The shrinking MUST work the same way in full screen and on the normal page.

### Key Entities

- **Move history entry**: one successful move, with the moved subtopic, the topic it came from and its old place
  in that topic. It exists only in the open page and is not saved on the server.

### Requirement Coverage

| SRS v2.2 | Covered by |
|----------|------------|
| F-11 | FR-001 to FR-009 |
| F-12 | FR-010 to FR-019 |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After any number of successful moves and the same number of undos, the order, the numbers and the
  warnings are the same as before the first move, if nothing else was changed in between.
- **SC-002**: 100% of the moves made in one view can be undone in the other view, under the same condition.
- **SC-003**: Each view can be opened in full screen with one click, and closed with one click or one key press.
- **SC-004**: After opening and closing full screen, the same topics are open as before.
- **SC-005**: With five or more open topics, the graph nodes are 25% smaller than with all topics closed, and the
  text size is the same.

## Assumptions

- The list view and the graph view are for professors who manage their own course.
- Between a move and its undo, no subtopics are added to or deleted from the affected topics. Otherwise the
  old place can be a different one.
- Out of scope: redo, undoing anything other than subtopic moves (for example moved topics, prerequisites,
  names or deleted content), the student graph, and the move itself (spec 003).
