import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Banner from '../components/Banner.jsx';
import PageHeader from '../components/PageHeader.jsx';
import {
  WEEKDAYS,
  buildMonthCells,
  formatDueDate,
  formatMonth,
  toDateKey,
} from '../lib/calendar.js';
import { assignmentStatus, courseHue, formatDueTime, safeLink } from '../lib/assignments.js';

// A day shows up to MAX_VISIBLE assignment boxes. With more than that, it shows one fewer box
// and a "+N more" line in the last slot, which opens the full list for the day.
const MAX_VISIBLE = 5;
const POPOVER_GAP = 6;
const POPOVER_WIDTH = 340;

function AssignmentDetails({ assignment, onBack }) {
  const link = safeLink(assignment.url);
  const time = formatDueTime(assignment.dueAt);
  const status = assignmentStatus(assignment);
  return (
    <div className="day-popover-details">
      {onBack && (
        <button type="button" className="day-popover-back" onClick={onBack}>
          ‹ All assignments this day
        </button>
      )}
      <span className="assignment-course">
        {assignment.courseCode} · {assignment.courseName}
      </span>
      <h4 className="day-popover-assignment-title">{assignment.title}</h4>
      <dl className="day-popover-facts">
        <div>
          <dt>Due</dt>
          <dd>
            {formatDueDate(assignment.dueDate)}
            {time && ` at ${time}`}
          </dd>
        </div>
        {assignment.pointsPossible !== null && (
          <div>
            <dt>Points</dt>
            <dd>
              {assignment.score !== null ? `${assignment.score} / ` : ''}
              {assignment.pointsPossible}
            </dd>
          </div>
        )}
        <div>
          <dt>Status</dt>
          <dd className={`assignment-status is-${status.id}`}>{status.label}</dd>
        </div>
      </dl>
      {assignment.description && <p className="day-popover-description">{assignment.description}</p>}
      {link && (
        <a className="day-popover-open" href={link} target="_blank" rel="noopener noreferrer">
          Open in Canvas
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      )}
    </div>
  );
}

// Click-to-open panel for one day: the scrollable list of everything due, or one assignment's
// details (opened from a box on the calendar, or from the list).
function DayPopover({ dateKey, assignments, assignmentId, fromList, position, onShowAssignment, onClose }) {
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.focus();
  }, [assignmentId]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose({ restoreFocus: true });
    };
    // Clicks inside a day are handled by the day itself, so it can toggle or switch.
    const onMouseDown = (event) => {
      if (!ref.current?.contains(event.target) && !event.target.closest('.calendar-day')) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [onClose]);

  const selected = assignments.find((assignment) => assignment.id === assignmentId);
  const count = assignments.length;
  return (
    <div
      ref={ref}
      className="day-popover"
      role="dialog"
      aria-labelledby="day-popover-title"
      tabIndex={-1}
      style={position}
    >
      <div className="day-popover-header">
        <div>
          <h4 className="day-popover-title" id="day-popover-title">
            {formatDueDate(dateKey)}
          </h4>
          <div className="caption">{count === 0 ? 'Nothing due' : `${count} due`}</div>
        </div>
        <button
          type="button"
          className="day-popover-close"
          aria-label="Close"
          onClick={() => onClose({ restoreFocus: true })}
        >
          ×
        </button>
      </div>
      {selected ? (
        <AssignmentDetails
          assignment={selected}
          onBack={fromList ? () => onShowAssignment(null) : null}
        />
      ) : count === 0 ? (
        <p className="caption day-popover-empty">No assignments are due on this day.</p>
      ) : (
        <ul className="day-popover-list">
          {assignments.map((assignment) => {
            const time = formatDueTime(assignment.dueAt);
            const status = assignmentStatus(assignment);
            return (
              <li key={assignment.id}>
                <button
                  type="button"
                  className="day-popover-item"
                  style={{ '--course-hue': courseHue(assignment.courseCode) }}
                  onClick={() => onShowAssignment(assignment.id)}
                >
                  <span className="assignment-course">{assignment.courseCode}</span>
                  <span className="day-popover-item-title">{assignment.title}</span>
                  <span className="caption">
                    {time && `Due ${time} · `}
                    <span className={`assignment-status is-${status.id}`}>{status.label}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function CalendarPage({ canvas }) {
  const { status, assignments } = canvas;
  const isLive = status === 'live';
  const byDate = useMemo(() => {
    const map = new Map();
    assignments.forEach((assignment) => {
      map.set(assignment.dueDate, [...(map.get(assignment.dueDate) ?? []), assignment]);
    });
    return map;
  }, [assignments]);

  const [visibleMonth, setVisibleMonth] = useState(() => {
    const today = new Date();
    return { year: today.getFullYear(), month: today.getMonth() };
  });
  // { key, assignmentId, fromList, position } | null
  const [popover, setPopover] = useState(null);
  const gridRef = useRef(null);
  const openerRef = useRef(null);

  const today = new Date();
  const todayKey = toDateKey(today.getFullYear(), today.getMonth(), today.getDate());

  const closePopover = useCallback(({ restoreFocus = false } = {}) => {
    setPopover(null);
    if (restoreFocus) openerRef.current?.focus();
  }, []);

  // Opens the popover next to the day: below it in the top half of the month, above it lower down.
  const open = (key, opener, assignmentId = null) => {
    if (popover?.key === key && popover.assignmentId === assignmentId) {
      setPopover(null);
      return;
    }
    const grid = gridRef.current;
    const cell = opener.closest('.calendar-day');
    const width = Math.min(POPOVER_WIDTH, grid.clientWidth);
    const left = Math.max(0, Math.min(cell.offsetLeft, grid.clientWidth - width));
    const position =
      cell.offsetTop + cell.offsetHeight / 2 < grid.clientHeight / 2
        ? { left, top: cell.offsetTop + cell.offsetHeight + POPOVER_GAP }
        : { left, bottom: grid.clientHeight - cell.offsetTop + POPOVER_GAP };
    openerRef.current = opener;
    setPopover({ key, assignmentId, fromList: false, position: { ...position, width } });
  };

  const showAssignment = (assignmentId) => {
    setPopover((current) => current && { ...current, assignmentId, fromList: assignmentId !== null });
  };

  const { year, month } = visibleMonth;

  const shiftMonth = (delta) => {
    setPopover(null);
    const next = new Date(year, month + delta, 1);
    setVisibleMonth({ year: next.getFullYear(), month: next.getMonth() });
  };

  const goToToday = () => {
    setPopover(null);
    setVisibleMonth({ year: today.getFullYear(), month: today.getMonth() });
  };

  return (
    <div className="calendar-page">
      <PageHeader title="Calendar" description="Assignments from your Canvas courses, by due date." />

      <section className="panel calendar-panel">
        <div className="calendar-header">
          <div>
            <h2 className="calendar-month" aria-live="polite">
              {formatMonth(year, month)}
            </h2>
            <p className="caption calendar-subtitle">
              {status === 'loading' ? 'Loading assignments...' : isLive ? 'Due dates from Canvas' : 'Canvas not connected'}
            </p>
          </div>
          <div className="calendar-nav">
            <button type="button" className="calendar-today" onClick={goToToday}>
              Today
            </button>
            <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
              ‹
            </button>
            <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)}>
              ›
            </button>
          </div>
        </div>

        <div className="calendar-weekdays" aria-hidden="true">
          {WEEKDAYS.map((weekday) => (
            <div key={weekday}>{weekday}</div>
          ))}
        </div>

        <div className="calendar-grid" ref={gridRef}>
          {buildMonthCells(year, month).map(({ key, day, inMonth }) => {
            const due = byDate.get(key) ?? [];
            const overflow = due.length > MAX_VISIBLE;
            const shown = overflow ? due.slice(0, MAX_VISIBLE - 1) : due;
            const classes = ['calendar-day'];
            if (!inMonth) classes.push('is-other-month');
            if (due.length > 0) classes.push('has-assignment');
            if (key === todayKey) classes.push('is-today');
            if (popover?.key === key) classes.push('is-selected');

            return (
              // Clicking the empty part of a day opens its list; the buttons inside are the
              // keyboard-reachable ways in.
              <div
                key={key}
                className={classes.join(' ')}
                onClick={(event) => {
                  if (event.target === event.currentTarget) open(key, event.currentTarget.querySelector('button'));
                }}
              >
                <button
                  type="button"
                  className="calendar-day-number"
                  aria-haspopup="dialog"
                  aria-expanded={popover?.key === key && popover.assignmentId === null}
                  aria-label={`${formatDueDate(key)}, ${due.length === 0 ? 'nothing due' : `${due.length} due`}`}
                  onClick={(event) => open(key, event.currentTarget)}
                >
                  {day}
                </button>
                {shown.map((assignment) => {
                  const done = assignment.submitted || assignment.excused;
                  return (
                    <button
                      type="button"
                      key={assignment.id}
                      className={done ? 'calendar-chip is-done' : 'calendar-chip'}
                      style={{ '--course-hue': courseHue(assignment.courseCode) }}
                      aria-haspopup="dialog"
                      title={`${assignment.courseCode}: ${assignment.title}`}
                      onClick={(event) => open(key, event.currentTarget, assignment.id)}
                    >
                      {done && <span aria-label="Submitted">✓ </span>}
                      {assignment.title}
                    </button>
                  );
                })}
                {overflow && (
                  <button
                    type="button"
                    className="calendar-more"
                    aria-haspopup="dialog"
                    onClick={(event) => open(key, event.currentTarget)}
                  >
                    +{due.length - shown.length} more
                  </button>
                )}
              </div>
            );
          })}
          {popover && (
            <DayPopover
              dateKey={popover.key}
              assignments={byDate.get(popover.key) ?? []}
              assignmentId={popover.assignmentId}
              fromList={popover.fromList}
              position={popover.position}
              onShowAssignment={showAssignment}
              onClose={closePopover}
            />
          )}
        </div>
      </section>

      {status === 'not-connected' && (
        <Banner heading="Canvas is not connected." headingClassName="banner-title">
          Add your Canvas base URL and API token on the Settings page (or CANVAS_BASE_URL and
          CANVAS_API_TOKEN in .env), and start the server (npm run server) to load your real assignments.
        </Banner>
      )}
      {status === 'error' && (
        <Banner heading="Couldn't load Canvas assignments." headingClassName="banner-title">
          Check the server log for the Canvas error.
        </Banner>
      )}
    </div>
  );
}
