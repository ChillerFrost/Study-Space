import { useEffect, useMemo, useState } from 'react';
import Banner from '../components/Banner.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { parseDateKey, toDateKey } from '../lib/calendar.js';
import { assignmentStatus, courseHue, formatDueTime, safeLink } from '../lib/assignments.js';
import { computeGpa, courseGrade, coursePrefs, loadGpaPrefs, saveGpaPrefs } from '../lib/gpa.js';
import { SETTINGS_CHANGED_EVENT } from '../lib/settings.js';
import { CanvasNotConnectedError, fetchGrades } from '../services/canvas.js';

// Unsubmitted work this many days past due still shows as overdue (Canvas's "missing" always does).
const OVERDUE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

function dayLabel(dateKey, todayKey, tomorrowKey) {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === tomorrowKey) return 'Tomorrow';
  return parseDateKey(dateKey).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}

// The year a class belongs to: from its term name ("Fall 2025"), else when the term ended.
function courseYear(course) {
  const fromName = /\b(19|20)\d{2}\b/.exec(course.term ?? '');
  if (fromName) return fromName[0];
  const ended = course.termEndAt ? new Date(course.termEndAt) : null;
  return ended && !Number.isNaN(ended.getTime()) ? String(ended.getFullYear()) : 'Other';
}

function formatGpa(value) {
  return value === null ? '—' : value.toFixed(2);
}

function formatPercent(value) {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

// Loads course grades; reloads when the Canvas settings change.
function useCanvasGrades() {
  const [state, setState] = useState({ status: 'loading', grades: [] });
  const [settingsVersion, setSettingsVersion] = useState(0);

  useEffect(() => {
    const onChange = () => setSettingsVersion((version) => version + 1);
    window.addEventListener(SETTINGS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, onChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState((current) => ({ ...current, status: 'loading' }));
    fetchGrades()
      .then((grades) => {
        if (!cancelled) setState({ status: 'live', grades });
      })
      .catch((error) => {
        if (cancelled) return;
        if (!(error instanceof CanvasNotConnectedError)) console.error(error);
        setState({ status: error instanceof CanvasNotConnectedError ? 'not-connected' : 'error', grades: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [settingsVersion]);

  return state;
}

function TodoItem({ assignment }) {
  const link = safeLink(assignment.url);
  const status = assignmentStatus(assignment);
  const time = formatDueTime(assignment.dueAt);
  const content = (
    <>
      <span className="todo-item-main">
        <span className="assignment-course">
          {assignment.courseCode} · {assignment.courseName}
        </span>
        <span className="todo-item-title">{assignment.title}</span>
      </span>
      <span className="todo-item-meta">
        <span>{time && `Due ${time}`}</span>
        {assignment.pointsPossible !== null && <span>{assignment.pointsPossible} pts</span>}
        <span className={`assignment-status is-${status.id}`}>{status.label}</span>
      </span>
    </>
  );
  const props = {
    className: `todo-item is-${status.id}`,
    style: { '--course-hue': courseHue(assignment.courseCode) },
  };
  return (
    <li>
      {link ? (
        <a {...props} href={link} target="_blank" rel="noopener noreferrer">
          {content}
          <span className="visually-hidden"> (opens Canvas in a new tab)</span>
        </a>
      ) : (
        <div {...props}>{content}</div>
      )}
    </li>
  );
}

// Only one year of classes is open at a time. `defaultKey` is open until the student picks one;
// clicking the open section closes it.
function useAccordion(defaultKey) {
  const [chosen, setChosen] = useState(undefined);
  const openKey = chosen === undefined ? defaultKey : chosen;
  const toggle = (key) => setChosen(openKey === key ? null : key);
  return [openKey, toggle];
}

function AccordionSection({ id, title, meta, open, onToggle, children }) {
  return (
    <div className={open ? 'accordion is-open' : 'accordion'}>
      <h3 className="accordion-heading">
        <button
          type="button"
          id={`${id}-button`}
          className="accordion-button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={onToggle}
        >
          <span className="accordion-title">{title}</span>
          <span className="caption">{meta}</span>
        </button>
      </h3>
      {open && (
        <div className="accordion-body" id={`${id}-body`} role="region" aria-labelledby={`${id}-button`}>
          {children}
        </div>
      )}
    </div>
  );
}

function countLabel(count, noun, plural = `${noun}s`) {
  return `${count} ${count === 1 ? noun : plural}`;
}

function TodoPanel({ status, assignments }) {
  const [showDone, setShowDone] = useState(false);
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const todayKey = toDateKey(today.getFullYear(), today.getMonth(), today.getDate());
  const tomorrowKey = toDateKey(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate());

  const { overdue, upcomingDays, doneCount, todoCount } = useMemo(() => {
    const now = Date.now();
    const overdueList = [];
    const days = new Map();
    let done = 0;
    let todo = 0;
    for (const assignment of assignments) {
      const due = new Date(assignment.dueAt).getTime();
      const finished = assignment.submitted || assignment.excused;
      if (due < now) {
        if (!finished && (assignment.missing || now - due < OVERDUE_DAYS * DAY_MS)) overdueList.push(assignment);
        continue;
      }
      if (finished) done += 1;
      else todo += 1;
      if (finished && !showDone) continue;
      days.set(assignment.dueDate, [...(days.get(assignment.dueDate) ?? []), assignment]);
    }
    return { overdue: overdueList, upcomingDays: [...days], doneCount: done, todoCount: todo };
  }, [assignments, showDone]);

  // Overdue first, then one section per day.
  const groups = [
    ...(overdue.length > 0 ? [{ key: 'overdue', title: 'Overdue', items: overdue }] : []),
    ...upcomingDays.map(([dateKey, items]) => ({
      key: dateKey,
      title: dayLabel(dateKey, todayKey, tomorrowKey),
      items,
    })),
  ];

  let subtitle = 'Loading assignments...';
  if (status === 'live') {
    subtitle = `${todoCount} upcoming to do${overdue.length ? ` · ${overdue.length} overdue` : ''}`;
  } else if (status !== 'loading') {
    subtitle = 'Canvas not connected';
  }

  return (
    <section className="panel todo-panel" aria-labelledby="todo-title">
      <div className="todo-header">
        <div>
          <h2 className="section-title" id="todo-title">
            To-Do
          </h2>
          <p className="caption" role="status">
            {subtitle}
          </p>
        </div>
        <label className="todo-show-done">
          <input type="checkbox" checked={showDone} onChange={() => setShowDone(!showDone)} />
          Show submitted ({doneCount})
        </label>
      </div>

      <div className="todo-list">
        {groups.map((group) => (
          <div className="todo-group" key={group.key}>
            <h3 className={group.key === 'overdue' ? 'todo-group-title is-overdue' : 'todo-group-title'}>
              {group.title}
            </h3>
            <ul className="todo-items">
              {group.items.map((assignment) => (
                <TodoItem key={assignment.id} assignment={assignment} />
              ))}
            </ul>
          </div>
        ))}
        {status === 'live' && groups.length === 0 && <p className="caption">Nothing left to do. Nice work!</p>}
      </div>
    </section>
  );
}

function ProgressPanel() {
  const { status, grades } = useCanvasGrades();
  const [prefs, setPrefs] = useState(loadGpaPrefs);

  const updatePrefs = (courseId, change) => {
    setPrefs((current) => {
      const next = { ...current, [courseId]: { ...current[courseId], ...change } };
      saveGpaPrefs(next);
      return next;
    });
  };

  // Classes by year (newest first), then by term inside each year (current term first).
  // [{ year, courses, terms: [[termName, courses]] }]
  const years = useMemo(() => {
    const ordered = [...grades].sort((a, b) => {
      if (a.state !== b.state) return a.state === 'active' ? -1 : 1;
      return String(b.termEndAt ?? '').localeCompare(String(a.termEndAt ?? ''));
    });
    const byYear = new Map();
    for (const course of ordered) {
      const year = courseYear(course);
      if (!byYear.has(year)) byYear.set(year, new Map());
      const terms = byYear.get(year);
      const name = course.state === 'active' ? `Current · ${course.term ?? 'This term'}` : course.term ?? 'Past classes';
      terms.set(name, [...(terms.get(name) ?? []), course]);
    }
    return [...byYear]
      .sort(([a], [b]) => (a === 'Other' ? 1 : b === 'Other' ? -1 : b.localeCompare(a)))
      .map(([year, terms]) => ({ year, terms: [...terms], courses: [...terms.values()].flat() }));
  }, [grades]);

  // The year with current classes starts open.
  const defaultYear = years.find((group) => group.courses.some((course) => course.state === 'active'))?.year ?? years[0]?.year;
  const [openYear, toggleYear] = useAccordion(defaultYear);

  const overall = computeGpa(grades, prefs);
  const current = computeGpa(grades.filter((course) => course.state === 'active'), prefs);
  const past = computeGpa(grades.filter((course) => course.state === 'completed'), prefs);

  return (
    <section className="panel progress-panel" aria-labelledby="progress-title">
      <h2 className="section-title" id="progress-title">
        Progress
      </h2>
      <p className="caption">{status === 'loading' ? 'Loading grades...' : status === 'live' ? 'Grades from Canvas' : 'Canvas not connected'}</p>

      <div className="gpa-summary">
        <div className="gpa-main">
          <span className="label">Overall GPA</span>
          <span className="gpa-value">{formatGpa(overall.gpa)}</span>
          <span className="caption">
            {formatPercent(overall.average)} average · {overall.credits} credits
          </span>
        </div>
        <div className="gpa-split">
          <div>
            <span className="label">This term</span>
            <span className="gpa-small">{formatGpa(current.gpa)}</span>
          </div>
          <div>
            <span className="label">Past terms</span>
            <span className="gpa-small">{formatGpa(past.gpa)}</span>
          </div>
        </div>
      </div>

      <div className="gpa-courses">
        {years.map(({ year, terms, courses: yearCourses }) => {
          const yearGpa = computeGpa(yearCourses, prefs);
          return (
            <AccordionSection
              key={year}
              id={`gpa-${year}`}
              title={year}
              meta={`${countLabel(yearCourses.length, 'class', 'classes')} · GPA ${formatGpa(yearGpa.gpa)}`}
              open={openYear === year}
              onToggle={() => toggleYear(year)}
            >
              <div className="gpa-year-body">
                {terms.map(([term, courses]) => (
                  <div key={term} className="gpa-term">
                    <h3 className="todo-group-title">{term}</h3>
                    <ul className="gpa-course-list">
                      {courses.map((course) => {
                        const grade = courseGrade(course);
                        const { credits, included } = coursePrefs(course, prefs);
                        return (
                          <li key={course.id} className={included ? 'gpa-course' : 'gpa-course is-excluded'}>
                            <input
                              type="checkbox"
                              checked={included}
                              disabled={!grade}
                              aria-label={`Count ${course.courseCode} in GPA`}
                              onChange={() => updatePrefs(course.id, { included: !included })}
                            />
                            <span className="gpa-course-name" title={course.courseName}>
                              <span className="gpa-course-code">{course.courseCode}</span>
                              <span className="caption">{course.score === null ? 'No grade' : `${course.score.toFixed(1)}%`}</span>
                            </span>
                            <span className="gpa-course-letter">{grade?.letter ?? '—'}</span>
                            <label className="gpa-course-credits">
                              <input
                                type="number"
                                min="0"
                                max="12"
                                step="0.5"
                                value={credits}
                                aria-label={`${course.courseCode} credit hours`}
                                onChange={(event) => {
                                  const value = Number(event.target.value);
                                  if (Number.isFinite(value) && value >= 0 && value <= 12) updatePrefs(course.id, { credits: value });
                                }}
                              />
                              <span className="caption">cr</span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </AccordionSection>
          );
        })}
      </div>
      <p className="caption gpa-note">
        Canvas doesn&rsquo;t share credit hours, so each class counts as 3 until you change it. Current
        classes use your grade so far. Untick a class to leave it out.
      </p>
    </section>
  );
}

export default function TodoPage({ canvas }) {
  return (
    <>
      <PageHeader title="To-do & Progress" description="What's due next, and how your grades add up." />
      <div className="todo-layout">
        <TodoPanel status={canvas.status} assignments={canvas.assignments} />
        <ProgressPanel />
      </div>
      {canvas.status === 'not-connected' && (
        <Banner heading="Canvas is not connected." headingClassName="banner-title">
          Add your Canvas base URL and API token on the Settings page (or CANVAS_BASE_URL and
          CANVAS_API_TOKEN in .env) to load your assignments and grades.
        </Banner>
      )}
    </>
  );
}
