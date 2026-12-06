import { useEffect, useRef, useState } from 'react';
import { fetchConnectionStatus } from '../services/api.js';
import { useSession } from '../lib/session.js';
import { SETTINGS_CHANGED_EVENT } from '../lib/settings.js';
import logo from '../assets/studyspace-wordmark.png';
import StarField from './StarField.jsx';

function connectionCaption(status) {
  if (!status) return 'Checking connections...';
  if (status.ai && status.canvas) return 'AI and Canvas are connected.';
  if (status.ai) return 'AI is connected. Canvas is not connected.';
  if (status.canvas) return 'Canvas is connected. AI is not connected.';
  return 'AI and Canvas are not connected.';
}

export const SECTIONS = [
  // Account sits above the WORKSPACE list.
  { id: 'account', label: 'Account', hash: '#/account', top: true },
  { id: 'notes', label: 'Notes', hash: '#/notes' },
  { id: 'ai-tools', label: 'AI Study Tools', hash: '#/ai-tools' },
  { id: 'calendar', label: 'Calendar', hash: '#/calendar' },
  { id: 'todo', label: 'To-do & Progress', hash: '#/todo' },
  // Settings lives in the sidebar footer (Figma, AC-11.1), not the main list.
  { id: 'settings', label: 'Settings', hash: '#/settings', footer: true },
];

// AC-1.2 class names, kept alongside .is-active so QA can find them.
// The visual style itself comes from .is-active (Figma values).
const ACTIVE_CLASSES = 'nav-item is-active bg-blue-50 text-blue-600 font-semibold';

function saveCaption(session) {
  if (session.mode === 'offline') return 'Offline · notes save on this computer.';
  return session.saveTo === 'cloud'
    ? `Notes save to ${session.email}.`
    : 'Notes save on this computer.';
}

const SETTINGS = SECTIONS.find((section) => section.id === 'settings');
const ACCOUNT = SECTIONS.find((section) => section.id === 'account');

// Nav buttons "float in space": the cursor nudges them the way it is moving, a spring pulls
// them back, and the nudge is capped so they never leave the sidebar.
// Physics for the floating nav buttons. Each button has its own springy "push" that runs on top of
// its CSS bob (`translate`), so the bob never stops and neighbours keep moving on their own.
const PUSH_LIMIT = { x: 12, y: 8 }; // furthest a button can be pushed, in px
const IMPULSE = 7; // how much cursor movement (px) turns into speed (px/s)
const MAX_SPEED = 240; // caps one fast swipe, in px/s
const STIFFNESS = 110; // pull back to the resting spot
const FRICTION = 11; // low enough to wobble a little before settling

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

const clampSpeed = (value) => Math.max(-MAX_SPEED, Math.min(MAX_SPEED, value));

// Soft limit: the push eases toward the limit instead of hitting a wall, so fast swipes stay smooth.
const soften = (value, limit) => limit * Math.tanh(value / limit);

function FloatingNavItem({ className, children, ...props }) {
  const ref = useRef(null);
  const motion = useRef({ x: 0, y: 0, vx: 0, vy: 0, frame: 0, last: 0 });

  useEffect(() => {
    const m = motion.current;
    return () => {
      cancelAnimationFrame(m.frame);
      m.frame = 0;
    };
  }, []);

  const step = (now) => {
    const m = motion.current;
    // Time-based, so it moves the same on 60 Hz and 120 Hz screens; long gaps don't jump.
    const dt = Math.min(0.032, (now - (m.last || now)) / 1000 || 1 / 60);
    m.last = now;
    m.vx += (-STIFFNESS * m.x - FRICTION * m.vx) * dt;
    m.vy += (-STIFFNESS * m.y - FRICTION * m.vy) * dt;
    m.x += m.vx * dt;
    m.y += m.vy * dt;

    const resting = Math.hypot(m.x, m.y) < 0.02 && Math.hypot(m.vx, m.vy) < 0.5;
    if (resting) {
      Object.assign(m, { x: 0, y: 0, vx: 0, vy: 0, frame: 0, last: 0 });
      if (ref.current) ref.current.style.transform = '';
      return;
    }
    const dx = soften(m.x, PUSH_LIMIT.x);
    const dy = soften(m.y, PUSH_LIMIT.y);
    if (ref.current) ref.current.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
    m.frame = requestAnimationFrame(step);
  };

  const onPointerMove = (event) => {
    if (event.pointerType !== 'mouse' || prefersReducedMotion()) return;
    const m = motion.current;
    m.vx = clampSpeed(m.vx + event.movementX * IMPULSE);
    m.vy = clampSpeed(m.vy + event.movementY * IMPULSE);
    if (!m.frame) m.frame = requestAnimationFrame(step);
  };

  return (
    <a ref={ref} className={className} onPointerMove={onPointerMove} {...props}>
      {children}
    </a>
  );
}

export default function Sidebar({ activeId }) {
  const { session } = useSession();
  const settingsActive = activeId === 'settings';
  const [status, setStatus] = useState(null);
  const [settingsVersion, setSettingsVersion] = useState(0);

  useEffect(() => {
    const onChange = () => setSettingsVersion((version) => version + 1);
    window.addEventListener(SETTINGS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, onChange);
  }, []);

  // Re-check on page change or new settings, so starting the server or adding keys shows up without a reload.
  useEffect(() => {
    let cancelled = false;
    fetchConnectionStatus().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, [activeId, settingsVersion]);

  return (
    <aside className="sidebar">
      <StarField variant="sidebar" />
      <div className="sidebar-brand">
        <img className="sidebar-logo" src={logo} alt="Studyspace" width="1147" height="209" />
        <div className="sidebar-tagline">Your space to study</div>
      </div>

      <nav className="sidebar-nav sidebar-account" aria-label="Account">
        <FloatingNavItem
          href={ACCOUNT.hash}
          className={activeId === ACCOUNT.id ? ACTIVE_CLASSES : 'nav-item'}
          aria-current={activeId === ACCOUNT.id ? 'page' : undefined}
        >
          <span className="nav-item-text">
            <span className="nav-item-label">{ACCOUNT.label}</span>
            <span className="nav-item-detail">
              {session?.mode === 'online' ? session.email : 'Offline · not signed in'}
            </span>
          </span>
        </FloatingNavItem>
      </nav>

      <nav className="sidebar-nav" aria-label="Workspace">
        <div className="label sidebar-nav-label">WORKSPACE</div>
        {SECTIONS.filter((section) => !section.footer && !section.top).map((section) => {
          const isActive = section.id === activeId;
          return (
            <FloatingNavItem
              key={section.id}
              href={section.hash}
              className={isActive ? ACTIVE_CLASSES : 'nav-item'}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="nav-item-label">{section.label}</span>
            </FloatingNavItem>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <a
          href={SETTINGS.hash}
          className={settingsActive ? ACTIVE_CLASSES : 'nav-item'}
          aria-current={settingsActive ? 'page' : undefined}
        >
          <span className="nav-item-label">{SETTINGS.label}</span>
        </a>
        {settingsActive && (
          <div className="sidebar-footer-text">
            <div className="caption">StudySpace · Local workspace</div>
            <div className="caption">Settings apply to this browser.</div>
          </div>
        )}
        {activeId !== 'notes' && !settingsActive && (
          <div className="sidebar-footer-text">
            <div className="caption">{saveCaption(session)}</div>
            <div className="caption" role="status">
              {connectionCaption(status)}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
