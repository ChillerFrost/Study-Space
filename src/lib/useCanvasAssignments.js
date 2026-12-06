// Loads Canvas assignments from the server once for the whole app (the Calendar and To-do pages
// share them). The list stays empty until Canvas is connected, and reloads when the Canvas URL or
// token changes on the Settings page.
import { useEffect, useState } from 'react';
import { CanvasNotConnectedError, fetchAssignments } from '../services/canvas.js';
import { SETTINGS_CHANGED_EVENT } from './settings.js';

// status: 'loading' | 'live' | 'not-connected' | 'error'
export function useCanvasAssignments() {
  const [state, setState] = useState({ status: 'loading', assignments: [] });
  const [settingsVersion, setSettingsVersion] = useState(0);

  useEffect(() => {
    const onChange = () => setSettingsVersion((version) => version + 1);
    window.addEventListener(SETTINGS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState((current) => ({ ...current, status: 'loading' }));
    fetchAssignments()
      .then((assignments) => {
        if (cancelled) return;
        const sorted = [...assignments].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
        setState({ status: 'live', assignments: sorted });
      })
      .catch((error) => {
        if (cancelled) return;
        if (!(error instanceof CanvasNotConnectedError)) console.error(error);
        setState({
          status: error instanceof CanvasNotConnectedError ? 'not-connected' : 'error',
          assignments: [],
        });
      });
    return () => {
      cancelled = true;
    };
  }, [settingsVersion]);

  return state;
}
