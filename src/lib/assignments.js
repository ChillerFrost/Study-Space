// Small helpers shared by the Calendar and To-do & Progress pages.

// Only real web links from Canvas are shown, never javascript: or other schemes.
export function safeLink(url) {
  try {
    return ['https:', 'http:'].includes(new URL(url).protocol) ? url : null;
  } catch {
    return null;
  }
}

export function formatDueTime(dueAt) {
  if (!dueAt) return '';
  return new Date(dueAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// { id, label } describing where the student is with an assignment.
export function assignmentStatus(assignment, now = Date.now()) {
  if (assignment.excused) return { id: 'excused', label: 'Excused' };
  if (assignment.submitted) return { id: 'submitted', label: 'Submitted' };
  if (assignment.missing) return { id: 'missing', label: 'Missing' };
  if (new Date(assignment.dueAt).getTime() < now) return { id: 'late', label: 'Not submitted' };
  return { id: 'todo', label: 'To do' };
}

// A steady colour per course (a hue for the CSS --course-hue variable), like Canvas's course colours.
export function courseHue(courseCode) {
  let hash = 0;
  for (const char of courseCode) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}
