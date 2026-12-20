# Solutions: Intro to Programming (Python)

All numbers are the starting numbers. They change after a move, so go by the name when you repair or reset the course.

## Starting state

### 1 Basics

- 1.1 Comments
- 1.2 What a program is
- 1.3 Running code
- 1.4 Printing output
- 1.5 Variables
- 1.6 Data types
- 1.7 User input
- 1.8 Type conversion

### 2 Operators

- 2.1 Arithmetic operators
- 2.2 Operator precedence
- 2.3 Comparison operators
- 2.4 Logical operators
- 2.5 String concatenation
- 2.6 f-strings
- 2.7 Integer division and modulo
- 2.8 Exceptions (try/except)
- 2.9 Common errors

### 3 Control Flow

- 3.1 if
- 3.2 if-else
- 3.3 elif chains
- 3.4 Nested conditions
- 3.5 while loops
- 3.6 for loops and range
- 3.7 Return values
- 3.8 break and continue
- 3.9 Nested loops

### 4 Data Structures

- 4.1 Lists
- 4.2 Indexing and slicing
- 4.3 List methods
- 4.4 Looping over a list
- 4.5 Tuples
- 4.6 Dictionaries
- 4.7 Sets
- 4.8 List comprehensions

### 5 Functions

- 5.1 Defining a function
- 5.2 Parameters and arguments
- 5.3 Default parameters
- 5.4 Scope
- 5.5 Functions calling functions
- 5.6 Lambda functions
- 5.7 Recursion

### 6 Files and Objects

- 6.1 Reading a file
- 6.2 Writing a file
- 6.3 Modules and import
- 6.4 Classes and objects
- 6.5 The constructor (__init__)
- 6.6 Attributes and methods
- 6.7 Inheritance

## Prerequisite links (49)

- 1.1 needs 1.4 (violation)
- 1.3 needs 1.2
- 1.4 needs 1.2
- 1.4 needs 1.3
- 1.5 needs 1.1
- 1.6 needs 1.5
- 1.7 needs 1.6
- 1.8 needs 1.6
- 1.8 needs 1.7
- 2.1 needs 1.6
- 2.2 needs 2.1
- 2.4 needs 2.3
- 2.6 needs 1.5
- 2.6 needs 2.5
- 2.7 needs 2.1
- 2.8 needs 5.6 (violation)
- 2.8 needs 5.7 (violation)
- 2.9 needs 2.7
- 3.1 needs 2.3
- 3.4 needs 3.3
- 3.6 needs 3.5
- 3.7 needs 5.1 (violation)
- 3.7 needs 5.2 (violation)
- 3.8 needs 3.6
- 3.9 needs 3.6
- 4.2 needs 4.1
- 4.4 needs 3.6
- 4.4 needs 4.1
- 4.4 needs 4.3
- 4.5 needs 4.4
- 4.6 needs 4.1
- 4.8 needs 4.4
- 5.1 needs 4.8
- 5.2 needs 5.1
- 5.3 needs 5.2
- 5.4 needs 1.5
- 5.4 needs 1.6
- 5.4 needs 5.3
- 5.6 needs 3.7
- 5.6 needs 5.7 (violation)
- 5.7 needs 3.7
- 6.1 needs 5.6
- 6.2 needs 6.1
- 6.3 needs 6.2
- 6.4 needs 6.3
- 6.5 needs 5.2
- 6.5 needs 6.4
- 6.6 needs 6.5
- 6.7 needs 6.6

## Violations

4 misplaced subtopics, 6 broken links.

| Misplaced subtopic | Needs (broken links only) | Broken links | Difficulty | Acceptable fix | Moves |
|---|---|---|---|---|---|
| 1.1 Comments | 1.4 Printing output | 1 | Easy: inside one topic | Drag "Comments" directly after "Printing output" in topic 1 | 1 |
| 5.6 Lambda functions | 5.7 Recursion | 1 | Easy: inside one topic (nested: 2.8 Exceptions (try/except) needs both) | Drag "Lambda functions" directly after "Recursion" in topic 5 | 1 |
| 3.7 Return values | 5.1 Defining a function; 5.2 Parameters and arguments | 2 | Medium: across topics | Drag "Return values" directly after "Parameters and arguments" in topic 5 | 1 |
| 2.8 Exceptions (try/except) | 5.6 Lambda functions; 5.7 Recursion | 2 | Hard: several prerequisites, the last one far away | Drag "Exceptions (try/except)" directly after "Lambda functions" or "Recursion", whichever comes last at that moment (topic 5) | 1 |

Nested case: in the starting state "Recursion" comes last. Once "Lambda functions" has been moved, "Lambda functions" comes last.

These are not the only possible fixes. Any order that ends with 0 violations is correct.

## Check

Checked with `findViolations` on a copy in memory (2026-12-20):

- Each fix alone removes all broken links of its subtopic and adds no new violation.
- All four fixes together end with 0 violations, in any order (24 orders checked, 4 moves in total).
