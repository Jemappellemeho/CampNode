import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { ThemeProvider } from "./ThemeContext";
import Layout from "./components/Layout";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import Profile from "./pages/Profile";
import CourseManager from "./pages/CourseManager";
import QuizGenerator from "./pages/QuizGenerator";

import Retro from "./pages/Retro";
import Quiz from "./pages/Quiz";
import PublicCourses from "./pages/PublicCourses";
import { initAuth } from "./utils/api";

function App() {
  // authReady: Warten bis initAuth() fertig ist, bevor die App gerendert wird.
  // Verhindert kurzes Aufflackern der Login-Seite beim Refresh obwohl der User eingeloggt ist.
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    // Beim App-Start: Token aus dem httpOnly Cookie wiederherstellen
    initAuth().finally(() => setAuthReady(true));
  }, []);

  if (!authReady) {
    // Kurzes Laden während der Token wiederhergestellt wird
    return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>Loading...</div>;
  }

  return (
    <ThemeProvider>
      <BrowserRouter>
        <Routes>
          {/* Auth Flow */}
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="/landing" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          {/* Authenticated Layout Wrapper */}
          <Route element={<Layout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/courses/public" element={<PublicCourses />} />
            <Route path="/profile" element={<Profile />} />
            
            <Route path="/retro/:courseId" element={<Retro />} />
            
            {/* Administrative Management */}
            <Route path="/prof/course/:courseId" element={<CourseManager />} />
            <Route path="/prof/course/:courseId/quizzes" element={<QuizGenerator />} />
            
            {/* Evaluation Module */}
            <Route path="/quiz/:topicId" element={<Quiz />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
