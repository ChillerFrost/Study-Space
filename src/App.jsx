import { useCallback, useEffect, useMemo, useState } from 'react';
import Sidebar, { SECTIONS } from './components/Sidebar.jsx';
import TopBar from './components/TopBar.jsx';
import NotesPage from './pages/NotesPage.jsx';
import AiStudyToolsPage from './pages/AiStudyToolsPage.jsx';
import CalendarPage from './pages/CalendarPage.jsx';
import TodoPage from './pages/TodoPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import AccountPage from './pages/AccountPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import StarField from './components/StarField.jsx';
import { SessionContext, loadSession, storeSession } from './lib/session.js';
import { fetchCurrentUser, logout } from './services/auth.js';
import { AuthError } from './services/api.js';
import { useCanvasAssignments } from './lib/useCanvasAssignments.js';

const DEFAULT_SECTION = SECTIONS.find((section) => section.id === 'notes');

// Old links to pages that were renamed.
const RENAMED = { '#/canvas': '#/calendar', '#canvas': '#/calendar' };

// Reads the current hash. Shorthand (#notes) and renamed pages (#/canvas) are rewritten to their
// canonical route (#/notes, #/calendar); a missing or unknown hash is rewritten to the default.
// Both use replaceState, so no dead entry is left in the browser history
// and Back/Forward keep working.
function resolveSection() {
  const hash = RENAMED[window.location.hash] ?? window.location.hash;
  const match = SECTIONS.find((section) => section.hash === hash);
  if (match && hash === window.location.hash) return match;

  const shorthand = SECTIONS.find((section) => section.hash.replace('#/', '#') === hash);
  const target = match ?? shorthand ?? DEFAULT_SECTION;
  window.history.replaceState(null, '', target.hash);
  return target;
}

export default function App() {
  const [section, setSection] = useState(resolveSection);
  const [aiBreadcrumb, setAiBreadcrumb] = useState(null);
  const [session, setSessionState] = useState(loadSession);
  // Shared by the Calendar and To-do & Progress pages.
  const canvas = useCanvasAssignments();

  const setSession = useCallback((next) => {
    storeSession(next);
    setSessionState(next);
  }, []);

  // Back to the login page. Online users are also signed out on the server.
  const signOut = useCallback(async () => {
    if (session?.mode === 'online') await logout();
    setSession(null);
  }, [session, setSession]);

  useEffect(() => {
    const onHashChange = () => setSection(resolveSection());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // A remembered online session may have expired; send the user back to log in if so.
  const token = session?.mode === 'online' ? session.token : null;
  useEffect(() => {
    if (!token) return;
    fetchCurrentUser().catch((error) => {
      if (error instanceof AuthError) setSession(null);
    });
  }, [token, setSession]);

  const sessionValue = useMemo(() => ({ session, setSession, signOut }), [session, setSession, signOut]);

  if (!session) {
    return (
      <>
        <StarField />
        <LoginPage onContinue={setSession} />
      </>
    );
  }

  // Every page stays mounted so drafts and selections survive navigation.
  return (
    <SessionContext.Provider value={sessionValue}>
      <StarField />
      <div className="shell">
        <Sidebar activeId={section.id} />
        <div className="main">
          <TopBar section={section} detail={section.id === 'ai-tools' ? aiBreadcrumb : null} />
          <main className="workspace">
            <div hidden={section.id !== 'notes'}>
              <NotesPage />
            </div>
            <div hidden={section.id !== 'ai-tools'}>
              <AiStudyToolsPage onBreadcrumbChange={setAiBreadcrumb} />
            </div>
            <div hidden={section.id !== 'calendar'}>
              <CalendarPage canvas={canvas} />
            </div>
            <div hidden={section.id !== 'todo'}>
              <TodoPage canvas={canvas} />
            </div>
            <div hidden={section.id !== 'account'}>
              <AccountPage />
            </div>
            <div hidden={section.id !== 'settings'}>
              <SettingsPage active={section.id === 'settings'} />
            </div>
          </main>
        </div>
      </div>
    </SessionContext.Provider>
  );
}
