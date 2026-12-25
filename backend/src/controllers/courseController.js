const { forEditor } = require("../services/quizRevisionService");
// Course controller.
// Handles course CRUD, topic sources, and RAG ingestion triggers.
const prisma = require("../utils/prisma");
const crypto = require("crypto"); // Built-in Node module for generating random codes
const axios = require("axios");
const { tryScrapeUrl } = require("../services/scraperService");
const { parsePdfDocument } = require("../services/pdfService");
const aiService = require("../services/aiService");
const { moveSubtopic, TopicMoveError } = require("../services/topicOrderService");


async function fetchWikiText(wikidataId, preferredLang = "en") {
  try {
    const entityUrl = `https://www.wikidata.org/wiki/Special:EntityData/${wikidataId}.json`;
    const entityRes = await axios.get(entityUrl, { headers: { "User-Agent": "WissenGraph/1.0" } });
    const entity = entityRes.data.entities[wikidataId];
    // Prefer the teacher-selected wiki language first, then fall back to the other supported language.
    const normalizedLang = preferredLang === "de" ? "de" : "en";
    const preferredWikiKey = `${normalizedLang}wiki`;
    const fallbackWikiKey = normalizedLang === "en" ? "dewiki" : "enwiki";
    const wikiTitle = entity.sitelinks?.[preferredWikiKey]?.title || entity.sitelinks?.[fallbackWikiKey]?.title;
    if (!wikiTitle) return null;
    const lang = entity.sitelinks?.[preferredWikiKey] ? normalizedLang : normalizedLang === "en" ? "de" : "en";
    const wikiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&titles=${encodeURIComponent(wikiTitle)}&format=json&origin=*`;
    const wikiRes = await axios.get(wikiUrl, { headers: { "User-Agent": "CampNode/1.0" } });
    const pages = wikiRes.data.query.pages;
    const pageId = Object.keys(pages)[0];
    return pages[pageId].extract || null;
  } catch (err) { 
    console.error(`[Debug] fetchWikiText error for ${wikidataId}:`, err.message);
    return null; 
  }
}

// Create a new course
exports.createCourse = async (req, res) => {
  try {
    const { title, description } = req.body;

    // The instructor ID comes from the JWT token via authMiddleware
    // This ensures we know exactly who is making the request
    const instructorId = req.user.userId;

    if (req.user.role !== "PROFESSOR") {
      return res.status(403).json({ error: "Only professors can create courses." });
    }

    // Generate a random 6-character join code (e.g., "A3F9C1")
    const joinCode = crypto.randomBytes(3).toString("hex").toUpperCase();

    const course = await prisma.course.create({
      data: {
        title,
        description,
        joinCode,
        isPublic: req.body.isPublic ?? true,
        instructorId,
      },
    });

    res.status(201).json({ message: "Course created successfully", course });
  } catch (error) {
    res.status(500).json({ error: "Error creating course" });
  }
};

// Fetch all courses the user is allowed to see: public courses plus their own and enrolled courses.
// B9: previously this returned *every* course (including other professors' private ones) to any logged-in user.
exports.getAllCourses = async (req, res) => {
  try {
    const userId = req.user.userId || req.user.id;

    const courses = await prisma.course.findMany({
      where: {
        OR: [
          { isPublic: true },
          { instructorId: userId },
          { students: { some: { id: userId } } },
        ],
      },
      // We also fetch instructor details (without fetching their password)
      include: {
        instructor: {
          select: {
            id: true,
            email: true,
            role: true,
          },
        },
      },
    });

    res.status(200).json(courses);
  } catch (error) {
    console.error("Error fetching courses:", error);
    res.status(500).json({ error: "Error fetching courses" });
  }
};

// Fetch public courses for the discovery page.
exports.getPublicCourses = async (req, res) => {
  try {
    const userId = req.user.userId;

    const courses = await prisma.course.findMany({
      where: { isPublic: true },
      orderBy: { createdAt: "desc" },
      include: {
        instructor: {
          select: {
            id: true,
            email: true,
            role: true,
          },
        },
        students: {
          where: { id: userId },
          select: { id: true },
        },
        _count: {
          select: {
            students: true,
            topics: true,
          }
        }
      }
    });

    const formattedCourses = courses.map((course) => ({
      ...course,
      joined: course.students.length > 0,
      students: undefined,
    }));

    res.status(200).json(formattedCourses);
  } catch (error) {
    console.error("Error fetching public courses:", error);
    res.status(500).json({ error: "Error fetching public courses" });
  }
};

// Join a course as a student
exports.joinCourse = async (req, res) => {
  try {
    const { joinCode } = req.body;
    const userId = req.user.userId; // From JWT token

    // 1. Find the course by join code (ignore case)
    const course = await prisma.course.findUnique({
      where: { joinCode: joinCode.toUpperCase() },
      // Include students to check if the user is already enrolled
      include: { students: true }
    });

    if (!course) {
      return res.status(404).json({ error: "Course not found with this code." });
    }

    // 2. Check if the user is already enrolled
    const isAlreadyEnrolled = course.students.some(student => student.id === userId);
    
    if (isAlreadyEnrolled) {
      return res.status(400).json({ error: "You are already enrolled in this course." });
    }

    // 3. Add the student to the course (saving the many-to-many relationship in Prisma)
    await prisma.course.update({
      where: { id: course.id },
      data: {
        students: {
          connect: { id: userId }
        }
      }
    });

    res.status(200).json({ message: "Successfully joined the course!", courseId: course.id });
  } catch (error) {
    console.error("Error joining course:", error);
    res.status(500).json({ error: "An error occurred while joining." });
  }
};

// Join a public course without using a code from the discovery page.
exports.joinPublicCourse = async (req, res) => {
  try {
    const userId = req.user.userId;
    const { id } = req.params;

    const course = await prisma.course.findUnique({
      where: { id },
      include: { students: { select: { id: true } } }
    });

    if (!course || !course.isPublic) {
      return res.status(404).json({ error: "Public course not found." });
    }

    if (course.students.some((student) => student.id === userId)) {
      return res.status(400).json({ error: "You are already enrolled in this course." });
    }

    await prisma.course.update({
      where: { id },
      data: {
        students: {
          connect: { id: userId }
        }
      }
    });

    res.status(200).json({ message: "Successfully joined public course.", courseId: id });
  } catch (error) {
    console.error("Error joining public course:", error);
    res.status(500).json({ error: "An error occurred while joining the public course." });
  }
};

// Leave a public course so it can be joined again later from the discovery page.
exports.leavePublicCourse = async (req, res) => {
  try {
    const userId = req.user.userId;
    const { id } = req.params;

    const course = await prisma.course.findUnique({
      where: { id },
      include: { students: { select: { id: true } } }
    });

    if (!course || !course.isPublic) {
      return res.status(404).json({ error: "Public course not found." });
    }

    if (!course.students.some((student) => student.id === userId)) {
      return res.status(400).json({ error: "You are not enrolled in this public course." });
    }

    await prisma.course.update({
      where: { id },
      data: {
        students: {
          disconnect: { id: userId }
        }
      }
    });

    res.status(200).json({ message: "Successfully left public course.", courseId: id });
  } catch (error) {
    console.error("Error leaving public course:", error);
    res.status(500).json({ error: "An error occurred while leaving the public course." });
  }
};

// Get a single course with all its related data (topics, students, etc.)
exports.getCourseById = async (req, res) => {
  try {
    const { id } = req.params; // ID from URL, e.g., /api/courses/123
    const userId = req.user.userId || req.user.id;
    const course = await prisma.course.findUnique({
      where: { id },
      include: {
        instructor: { select: { id: true, email: true, role: true } },
        topics: {
          where: { parentTopicId: null }, // Only fetch root topics first
          orderBy: { order: 'asc' },
          include: {
            quizzes: {
              orderBy: { createdAt: "desc" }
            },
            prerequisites: { select: { id: true, name: true } },
            subtopics: {
              orderBy: { order: 'asc' },
              include: {
                quizzes: {
                  orderBy: { createdAt: "desc" }
                },
                prerequisites: { select: { id: true, name: true } }
              }
            }
          }
        },
        // Include each student's course-scoped progress so the professor view can reuse existing progress logic.
        students: {
          select: {
            id: true,
            email: true,
            progress: {
              where: {
                topic: {
                  OR: [
                    { courseId: id },
                    { parentTopic: { courseId: id } }
                  ]
                }
              },
              select: {
                topicId: true,
                completed: true,
              }
            }
          }
        }
      }
    });

    if (!course) return res.status(404).json({ error: "Course not found" });

    // B2 (IDOR): only the course owner or an enrolled student may view a course.
    // The full student roster (emails + per-student progress) is sensitive and must not
    // leak to other logged-in users.
    const isOwner = course.instructorId === userId;
    const isEnrolled = course.students.some((student) => student.id === userId);
    if (!isOwner && !isEnrolled) {
      // Don't reveal the existence of private courses to outsiders.
      return res.status(course.isPublic ? 403 : 404).json({ error: "Access denied" });
    }

    // B4: students must not receive the correct quiz answers embedded in the topic tree.
    // Keep only the quiz id (used by the UI to show the "Quiz" button and to open the player);
    // the full question/answer payload stays for the owner who edits quizzes.
    const sanitizeQuizzes = (quizzes) =>
      isOwner
        ? quizzes.map(forEditor)
        : (quizzes || []).map((quiz) => ({ id: quiz.id, topicId: quiz.topicId, createdAt: quiz.createdAt }));

    // Map Prisma schema relations to what the frontend expects
    const formattedCourse = {
      ...course,
      // Only the professor needs the student roster; hide it from enrolled students.
      students: isOwner ? course.students : undefined,
      topics: course.topics.map(t => ({
        ...t,
        quizzes: sanitizeQuizzes(t.quizzes),
        subtopics: (t.subtopics || []).map(st => ({
          ...st,
          quizzes: sanitizeQuizzes(st.quizzes),
        })) // Prevents frontend from crashing on topic.subtopics.map
      }))
    };

    res.json(formattedCourse);
  } catch (error) {
    console.error("Error fetching course by ID:", error);
    res.status(500).json({ error: "Error fetching course" });
  }
};

// Update course title, description, and visibility (only for the course owner)
exports.updateCourse = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, isPublic } = req.body;

    if (req.user.role !== "PROFESSOR") {
      return res.status(403).json({ error: "Only professors can edit courses" });
    }

    // Only the course owner can update course settings.
    const course = await prisma.course.findUnique({ where: { id } });
    if (!course) {
      return res.status(404).json({ error: "Course not found" });
    }
    if (course.instructorId !== req.user.userId) {
      return res.status(403).json({ error: "This is not your course" });
    }

    const updatedCourse = await prisma.course.update({
      where: { id },
      data: { 
        ...(title !== undefined && { title }), 
        ...(description !== undefined && { description }), 
        ...(isPublic !== undefined && { isPublic }) 
      }
    });

    res.json({ message: "Course updated successfully", course: updatedCourse });
  } catch (error) {
    res.status(500).json({ error: "Error updating course" });
  }
};

// Delete a course - topics remain intact (caching strategy)
exports.deleteCourse = async (req, res) => {
  try {
    const { id } = req.params;

    if (req.user.role !== "PROFESSOR") {
      return res.status(403).json({ error: "Only professors can delete courses" });
    }

    const course = await prisma.course.findUnique({ where: { id } });

    if (!course) {
      return res.status(404).json({ error: "Course not found" });
    }

    // Ensure users can only delete their own courses
    if (course.instructorId !== req.user.userId) {
      return res.status(403).json({ error: "This is not your course" });
    }

    // Disconnect topics from the course instead of deleting them.
    // This allows quizzes and Wikipedia contents to be reused in future courses!
    await prisma.topic.updateMany({
      where: { courseId: id },
      data: { courseId: null }
    });

    // Now safely delete the course
    await prisma.course.delete({ where: { id } });

    res.json({ message: "Course deleted successfully" });
  } catch (error) {
    console.error("Error deleting course:", error.message);
    res.status(500).json({ error: "Error deleting course" });
  }
};

// Fetch all courses related to the logged-in user (either as Professor or Student)
exports.getMyCourses = async (req, res) => {
  try {
    const userId = req.user.userId;

    const courses = await prisma.course.findMany({
      where: {
        OR: [
          // Courses created by the user (if Professor)
          { instructorId: userId },

          // Courses the user is enrolled in (if Student)
          {
            students: {
              some: {
                id: userId,
              },
            },
          },
        ],
      },
      // Include count summaries for the dashboard UI
      include: {
        _count: {
          select: {
            students: true, 
            topics: true,  
          }
        },
        topics: {
          where: { parentTopicId: null },
          select: {
            id: true,
            name: true,
            aiSuggested: true,
            subtopics: {
              select: {
                id: true,
                name: true,
                aiSuggested: true
              }
            }
          }
        }
      }
    });

    res.json(courses);
  } catch (err) {
    console.error("getMyCourses failed:", err);
    res.status(500).json({ error: "Failed to load your courses" });
  }
};

// Add a topic or subtopic to a course
exports.addTopic = async (req, res) => {
  try {
    const { name, description, parentTopicId, order, aiSuggested, wikidataId, sourceUrl, articleUrl, videoUrl, podcastUrl, language } = req.body;
    // Multipart form fields may arrive as strings, so Prisma order must be normalized.
    const normalizedOrder = Number.isFinite(Number(order)) ? Number(order) : 0;
    
    if (req.user.role !== "PROFESSOR") {
      return res.status(403).json({ error: "Only professors can add topics" });
    }

    // Only the course owner can add topics here.
    const courseCheck = await prisma.course.findUnique({ where: { id: req.params.id } });
    if (!courseCheck) {
      return res.status(404).json({ error: "Course not found" });
    }
    if (courseCheck.instructorId !== req.user.userId) {
      return res.status(403).json({ error: "This is not your course" });
    }

    let content = null;
    // articleUrl stays as an external source pointer only.
    // Uploaded PDFs are parsed in memory and not stored as files.
    const sourceLink = sourceUrl || articleUrl || null;
    let resolvedArticleUrl = sourceLink;

    // Prefer uploaded PDF text over linked sources.
    if (req.file) {
      const parsedPdf = await parsePdfDocument(req.file.buffer, { fileName: req.file.originalname });
      content = parsedPdf.text;
      resolvedArticleUrl = null;
    } else if (sourceLink) {
      // Save the topic even when a website blocks scraping.
      content = await tryScrapeUrl(sourceLink);
    } else if (wikidataId) {
      console.log("Fetching WikiText on create for:", wikidataId);
      // This keeps the stored source text aligned with the language chosen in the course modal.
      const wikiText = await fetchWikiText(wikidataId, language);
      if (wikiText) content = wikiText;
    }

    // Save topic metadata plus extracted source text.
    const topic = await prisma.topic.create({
      data: {
        name,
        description,
        courseId: req.params.id,
        parentTopicId: parentTopicId || null,
        order: normalizedOrder,
        aiSuggested: aiSuggested || false,
        wikidataId: wikidataId || null,
        articleUrl: resolvedArticleUrl,
        videoUrl: videoUrl || null,
        podcastUrl: podcastUrl || null,
        content: content,
      },
    });
    
    console.log(`[Debug] Topic created in DB. ID: ${topic.id}, CourseID: ${topic.courseId}`);
    console.log(`[Debug] Content status: ${content ? "Has content (length: " + content.length + ")" : "No content"}`);
    
    // Send clean source text to RAG after the topic exists.
    if (topic.courseId && content) {
      console.log(`[Debug] Triggering RAG ingestion for course: ${topic.courseId}`);
      aiService.ingestToRAG(topic.courseId, topic.name, content);
    } else {
      console.log("[Debug] Skipping RAG ingestion: missing courseId or content");
    }

    res.status(201).json(topic);
  } catch (err) {
    console.error("Error creating topic:", err);
    res.status(500).json({ error: "Failed to create topic" });
  }
};

// Update a specific topic (useful for saving podcast/video links and reordering)
exports.updateTopic = async (req, res) => {
  try {
    const { name, description, order, parentTopicId, videoUrl, articleUrl, podcastUrl, aiSuggested, sourceUrl } = req.body;
    // Keep reorder updates numeric for Prisma.
    const normalizedOrder = order !== undefined && Number.isFinite(Number(order)) ? Number(order) : undefined;
    
    if (req.user.role !== "PROFESSOR") {
      return res.status(403).json({ error: "Only professors can edit topics" });
    }

    const currentTopic = await prisma.topic.findUnique({
      where: { id: req.params.topicId }
    });

    // Start from existing source data and replace only when a new source is provided.
    let nextContent = currentTopic?.content || undefined;
    let nextArticleUrl = currentTopic?.articleUrl || null;
    const sourceLink = sourceUrl || articleUrl || null;

    // Uploaded files replace article links.
    if (req.file) {
      const parsedPdf = await parsePdfDocument(req.file.buffer, { fileName: req.file.originalname });
      nextContent = parsedPdf.text;
      nextArticleUrl = null;
    } else if (sourceLink) {
      // Keep existing content if the new linked page blocks scraping.
      nextContent = await tryScrapeUrl(sourceLink) || nextContent;
      nextArticleUrl = sourceLink;
    } else if (articleUrl !== undefined) {
      nextArticleUrl = articleUrl || null;
    }

    // Patch only fields submitted by the client.
    const topic = await prisma.topic.update({
      where: { id: req.params.topicId },
      data: {
        ...(name !== undefined && { name }),
        ...(description !== undefined && { description }),
        ...(normalizedOrder !== undefined && { order: normalizedOrder }),
        ...(parentTopicId !== undefined && { parentTopicId }),
        ...(videoUrl !== undefined && { videoUrl }),
        ...((articleUrl !== undefined || sourceUrl !== undefined || req.file) && { articleUrl: nextArticleUrl }),
        ...(podcastUrl !== undefined && { podcastUrl }),
        ...(aiSuggested !== undefined && { aiSuggested }),
        ...(nextContent !== undefined && { content: nextContent }),
      },
    });
    if (topic.courseId && nextContent) {
      // RAG receives clean text only.
      aiService.ingestToRAG(topic.courseId, topic.name, nextContent);
    }

    res.json(topic);
  } catch (err) {
    console.error("Error updating topic:", err);
    res.status(500).json({ error: "Failed to update topic" });
  }
};

// Move a subtopic into another topic (or to another slot in its own topic).
// One request -> one transaction: the subtopic gets its new parent and index, and both the
// old and the new topic come back renumbered 0..n-1. On any error nothing is written, and
// the client reloads the course and shows a message.
exports.moveSubtopic = async (req, res) => {
  try {
    const { id: courseId, topicId } = req.params;
    const { targetParentId, targetIndex } = req.body;

    if (req.user.role !== "PROFESSOR") {
      return res.status(403).json({ error: "Only professors can move subtopics" });
    }

    // Only the course owner may restructure the curriculum.
    const course = await prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, instructorId: true },
    });
    if (!course) {
      return res.status(404).json({ error: "Course not found" });
    }
    if (course.instructorId !== (req.user.userId || req.user.id)) {
      return res.status(403).json({ error: "This is not your course" });
    }

    const result = await moveSubtopic({
      courseId,
      subtopicId: topicId,
      targetParentId,
      targetIndex,
    });

    res.json(result);
  } catch (err) {
    // Validation problems are the expected case and carry their own status.
    if (err instanceof TopicMoveError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error("Error moving subtopic:", err);
    res.status(500).json({ error: "Failed to move subtopic" });
  }
};

// Delete a specific topic or subtopic
exports.deleteTopic = async (req, res) => {
  try {
    const { topicId } = req.params;

    if (req.user.role !== "PROFESSOR") {
      return res.status(403).json({ error: "Only professors can delete topics" });
    }

    // Delete the selected topic together with its direct subtopics and dependent records.
    const subtopics = await prisma.topic.findMany({
      where: { parentTopicId: topicId },
      select: { id: true }
    });

    const topicIdsToDelete = [topicId, ...subtopics.map((subtopic) => subtopic.id)];

    await prisma.$transaction([
      prisma.progress.deleteMany({
        where: { topicId: { in: topicIdsToDelete } }
      }),
      prisma.quiz.deleteMany({
        where: { topicId: { in: topicIdsToDelete } }
      }),
      prisma.topic.deleteMany({
        where: { id: { in: topicIdsToDelete } }
      })
    ]);

    res.json({ message: "Topic deleted successfully" });
  } catch (err) {
    console.error("Error deleting topic:", err);
    res.status(500).json({ error: "Failed to delete topic" });
  }
};
