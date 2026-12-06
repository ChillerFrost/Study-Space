import { useEffect, useRef, useState } from 'react';
import AstronautQuotes from '../components/AstronautQuotes.jsx';
import PageHeader from '../components/PageHeader.jsx';
import QuizReady from '../components/study/QuizReady.jsx';
import QuizSession from '../components/study/QuizSession.jsx';
import SummaryView from '../components/study/SummaryView.jsx';
import {
  GENERATION_TIMEOUT_MS,
  GenerationNotConnectedError,
  GenerationTimeoutError,
  InvalidResponseError,
  generateQuiz,
  generateSummary,
} from '../services/studyGenerator.js';
import {
  QUESTION_COUNTS,
  QUIZ_FORMAT_DEFAULTS,
  SETTINGS_CHANGED_EVENT,
  hasSavedApiKey,
  loadSettings,
  saveSettingsFields,
} from '../lib/settings.js';

const QUIZ_FORMAT_OPTIONS = [
  { id: 'mixed', label: 'Multiple Choice + True/False' },
  { id: 'multiple-choice', label: 'Multiple Choice' },
  { id: 'true-false', label: 'True / False' },
  { id: 'flashcards', label: 'Flashcards' },
];

const STUDY_FORMATS = [
  { id: 'multiple-choice', label: 'Multiple Choice' },
  { id: 'true-false', label: 'True/False' },
  { id: 'flashcards', label: 'Flashcards' },
];

// Flashcards are always a six-card deck (Figma). Question counts come from
// Study defaults › Questions per quiz (default 6 = 4 MC + 2 T/F).
const FLASHCARD_COUNT = 6;

function formatCounts(formats, questionsPerQuiz) {
  const mc = formats.includes('multiple-choice');
  const tf = formats.includes('true-false');
  const counts = {};
  if (mc && tf) {
    counts['multiple-choice'] = Math.round((questionsPerQuiz * 2) / 3);
    counts['true-false'] = questionsPerQuiz - counts['multiple-choice'];
  } else if (mc) counts['multiple-choice'] = questionsPerQuiz;
  else if (tf) counts['true-false'] = questionsPerQuiz;
  if (formats.includes('flashcards')) counts.flashcards = FLASHCARD_COUNT;
  return counts;
}

function studyDefaults() {
  const settings = loadSettings();
  return {
    defaultQuizFormat: settings.defaultQuizFormat,
    formats: QUIZ_FORMAT_DEFAULTS[settings.defaultQuizFormat],
    questionsPerQuiz: settings.questionsPerQuiz,
  };
}

// AC-6.2: at least 10 non-whitespace characters.
const MIN_NOTE_CHARACTERS = 10;

// AC-11.8: shown instead when no API key is saved in Settings.
const ADD_KEY_COPY = 'Add your API key in Settings to enable AI generation.';

// AC-12.4: what went wrong, in words a student can act on. The notes stay in the box.
function errorMessage(error, kind) {
  const what = kind === 'summary' ? 'summary' : 'quiz';
  if (error instanceof GenerationTimeoutError) {
    return `The AI didn't respond within ${GENERATION_TIMEOUT_MS / 1000} seconds. Your notes are still here. Try again, or shorten them.`;
  }
  if (error instanceof InvalidResponseError) {
    return `The AI's answer couldn't be turned into a ${what}. Please try again.`;
  }
  if (error?.status === 429 || error?.status === 400) return error.message;
  if (error?.status === 502) {
    return 'The AI provider returned an error. Check your API key and model in Settings, then try again.';
  }
  return 'Generation failed. Please try again.';
}

function notConnectedMessage(error) {
  // 503 from the server names what's missing; otherwise the server itself didn't answer.
  if (error?.status === 503 && error.message) return error.message;
  return 'The Study-Space server is not running. Start it, then try again.';
}

// AC-12.2: live status while the AI works.
const PROGRESS_STEPS = [
  { after: 0, text: 'Sending your notes' },
  { after: 3, text: 'Reading your notes' },
  { after: 8, text: { quiz: 'Writing your questions', summary: 'Writing your summary' } },
  { after: 30, text: 'Still working, longer notes take more time' },
];

function progressText(kind, seconds) {
  const step = PROGRESS_STEPS.filter((item) => seconds >= item.after).at(-1);
  const text = typeof step.text === 'string' ? step.text : step.text[kind];
  return `${text}...`;
}

function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

const BREADCRUMBS = {
  setup: 'Study setup',
  'quiz-ready': 'Generated quiz',
  summary: 'Generated summary',
};

const IDLE = { status: 'idle' };

function formatPlanCaption(counts) {
  const mc = counts['multiple-choice'];
  const tf = counts['true-false'];
  const questionParts = [mc && `${mc} multiple choice`, tf && `${tf} true/false`].filter(Boolean);
  const parts = [];
  if (questionParts.length > 0) parts.push(`${(mc ?? 0) + (tf ?? 0)} questions`, questionParts.join(' + '));
  if (counts.flashcards) parts.push(`${counts.flashcards} flashcards`);
  return parts.length > 0 ? parts.join(' · ') : 'Select at least one format.';
}

export default function AiStudyToolsPage({ onBreadcrumbChange }) {
  const [notes, setNotes] = useState('');
  const [formats, setFormats] = useState(() => studyDefaults().formats);
  const [questionsPerQuiz, setQuestionsPerQuiz] = useState(() => studyDefaults().questionsPerQuiz);
  const [defaultQuizFormat, setDefaultQuizFormat] = useState(() => studyDefaults().defaultQuizFormat);
  const [defaultsError, setDefaultsError] = useState('');
  const [result, setResult] = useState(IDLE);
  const [view, setView] = useState('setup');
  const [sessionCrumb, setSessionCrumb] = useState('Generated quiz');
  const [elapsed, setElapsed] = useState(0);
  const requestRef = useRef(null);
  const counts = formatCounts(formats, questionsPerQuiz);

  const cancelRequest = () => {
    requestRef.current?.abort();
    requestRef.current = null;
  };

  // Cleared settings: back to the default study setup, dropping any old result (AC-11.9).
  // Other saves (theme, keys, ...) leave the current quiz alone.
  useEffect(() => {
    const onSettingsChanged = (event) => {
      if (!event.detail?.cleared) return;
      cancelRequest();
      const defaults = studyDefaults();
      setDefaultQuizFormat(defaults.defaultQuizFormat);
      setFormats(defaults.formats);
      setQuestionsPerQuiz(defaults.questionsPerQuiz);
      setResult(IDLE);
      setView('setup');
    };
    window.addEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);
    return () => {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);
      cancelRequest();
    };
  }, []);

  // Study defaults are saved as soon as they change and applied to the quiz setup right away.
  const changeDefaultFormat = (format) => {
    setDefaultQuizFormat(format);
    setFormats(QUIZ_FORMAT_DEFAULTS[format]);
    setDefaultsError(saveSettingsFields({ defaultQuizFormat: format }) ? '' : 'Could not save this default.');
  };

  const changeQuestionCount = (count) => {
    setQuestionsPerQuiz(count);
    setDefaultsError(saveSettingsFields({ questionsPerQuiz: count }) ? '' : 'Could not save this default.');
  };

  const noteCharacters = notes.replace(/\s/g, '').length;
  const hasNotes = noteCharacters >= MIN_NOTE_CHARACTERS;
  const hasFormats = formats.length > 0;
  const isLoading = result.status === 'loading';
  // A summary only needs notes; the study formats apply to quizzes alone.
  const canSummarize = hasNotes && !isLoading;
  const canQuiz = hasNotes && hasFormats && !isLoading;

  // Figma: each screen names itself in the breadcrumb (Study setup, Multiple choice, ...).
  useEffect(() => {
    onBreadcrumbChange?.(view === 'quiz-session' ? sessionCrumb : BREADCRUMBS[view]);
  }, [view, sessionCrumb, onBreadcrumbChange]);

  // AC-12.2: count the seconds while generating.
  useEffect(() => {
    if (!isLoading) return undefined;
    setElapsed(0);
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [isLoading]);

  const showView = (next) => {
    setView(next);
    window.scrollTo(0, 0);
  };

  // AC-6.4: any change to the inputs drops the previous result and its banner.
  // A request already running keeps going; its result is for the notes it was sent.
  const resetResult = () => setResult((current) => (current.status === 'loading' ? current : IDLE));

  const toggleFormat = (id) => {
    setFormats((current) =>
      current.includes(id) ? current.filter((format) => format !== id) : [...current, id],
    );
    // Formats only affect quizzes, so a summary result or banner stays put.
    setResult((current) =>
      current.kind === 'quiz' && current.status !== 'loading' ? IDLE : current,
    );
  };

  // AC-12.2: one request at a time; both Generate buttons are disabled while it runs.
  const run = async (kind) => {
    if (requestRef.current) return;
    if (kind === 'summary' ? !canSummarize : !canQuiz) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setResult({ status: 'loading', kind });
    showView('setup');
    try {
      const data =
        kind === 'summary'
          ? await generateSummary({ notes, signal: controller.signal })
          : await generateQuiz({ notes, formats, counts, signal: controller.signal });
      if (controller.signal.aborted) return;
      setResult({ status: 'success', kind, data });
      showView(kind === 'summary' ? 'summary' : 'quiz-ready');
    } catch (error) {
      if (controller.signal.aborted) return; // Settings changed or the page closed.
      if (error instanceof GenerationNotConnectedError) {
        setResult({ status: 'not-connected', kind, message: notConnectedMessage(error) });
      } else {
        setResult({ status: 'error', kind, message: errorMessage(error, kind) });
      }
      showView('setup');
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
    }
  };

  const backToTools = () => showView('setup');

  if (view === 'summary' && result.status === 'success') {
    return (
      <SummaryView
        summary={result.data}
        onRegenerate={() => run('summary')}
        onBack={backToTools}
      />
    );
  }

  if (view === 'quiz-ready' && result.status === 'success') {
    return (
      <QuizReady
        quiz={result.data}
        onStart={() => showView('quiz-session')}
        onRegenerate={() => run('quiz')}
      />
    );
  }

  if (view === 'quiz-session' && result.status === 'success') {
    return <QuizSession quiz={result.data} onBack={backToTools} onStageChange={setSessionCrumb} />;
  }

  const notesHint = `Add at least ${MIN_NOTE_CHARACTERS} characters of notes`;

  let summaryHint = 'From your notes';
  if (isLoading) summaryHint = result.kind === 'quiz' ? 'Wait for the quiz to finish' : '';
  else if (!hasNotes) summaryHint = notesHint;

  let quizHint = 'From your notes';
  if (isLoading) quizHint = result.kind === 'summary' ? 'Wait for the summary to finish' : '';
  else if (!hasNotes && !hasFormats) quizHint = 'Add notes and select a format';
  else if (!hasNotes) quizHint = notesHint;
  else if (!hasFormats) quizHint = 'Select a study format';

  // AC-12.2: spinner and live status next to the button that was pressed.
  const progress = (kind) =>
    isLoading && result.kind === kind ? (
      <span className="caption generate-progress" role="status">
        {progressText(kind, elapsed)}
        <span className="generate-progress-time"> {elapsed}s</span>
      </span>
    ) : null;

  const generateLabel = (kind, label) =>
    isLoading && result.kind === kind ? (
      <>
        <Spinner />
        Generating...
      </>
    ) : (
      label
    );

  const resultBanner = (kind) => {
    if (result.kind !== kind) return null;
    if (result.status === 'not-connected') {
      return (
        <div className="status-banner is-warning" role="alert">
          <span className="status-banner-label">RESULTS · NOT CONNECTED</span>
          {' — '}
          {hasSavedApiKey() ? (
            result.message
          ) : (
            <a className="status-banner-link" href="#/settings">
              {ADD_KEY_COPY}
            </a>
          )}
        </div>
      );
    }
    if (result.status === 'error') {
      return (
        <div className="status-banner is-error" role="alert">
          <span className="status-banner-label">RESULTS · ERROR</span>
          {' — '}
          {result.message}
        </div>
      );
    }
    return null;
  };

  return (
    <>
      <PageHeader
        title="AI Study Tools"
        description="Turn your notes into a focused study session."
        tag="STUDY SETUP"
      />

      <div className="ai-layout">
        <section className="panel ai-input-panel" aria-labelledby="ai-notes-title">
          <h2 className="section-title" id="ai-notes-title">
            01&nbsp; Add your notes
          </h2>
          <div className="label ai-input-label">STUDY NOTES</div>
          <label className="ai-input-heading" htmlFor="ai-notes-input">
            Your notes
          </label>
          <textarea
            id="ai-notes-input"
            className="ai-notes-input"
            placeholder="Paste or type your notes here. Summaries, quizzes and flashcards are built from this text."
            value={notes}
            onChange={(event) => {
              setNotes(event.target.value);
              resetResult();
            }}
          />
          <p className="caption ai-input-status" role="status">
            {hasNotes
              ? 'Source ready · used for all study materials'
              : `Add at least ${MIN_NOTE_CHARACTERS} characters to get started`}
          </p>
        </section>

        <div className="ai-column">
          <section className="panel ai-summary-panel" aria-labelledby="ai-summary-title">
            <h2 className="section-title" id="ai-summary-title">
              02&nbsp; Summary
            </h2>
            <p className="ai-panel-copy">Pull out the main ideas, key rules, and worked examples.</p>
            <div className="button-row">
              <button
                type="button"
                className="button button-primary"
                disabled={!canSummarize}
                aria-busy={isLoading && result.kind === 'summary'}
                onClick={() => run('summary')}
              >
                {generateLabel('summary', 'Generate Summary')}
              </button>
              {progress('summary') ?? (summaryHint && <span className="caption">{summaryHint}</span>)}
            </div>
          </section>
          {resultBanner('summary')}

          <div className="ai-quiz-row">
          <section className="panel ai-quiz-panel" aria-labelledby="ai-quiz-title">
            <h2 className="section-title" id="ai-quiz-title">
              03&nbsp; Quiz &amp; study format
            </h2>
            <fieldset className="ai-formats" aria-describedby="ai-formats-copy">
              <legend className="visually-hidden">Study format</legend>
              <p className="ai-panel-copy" id="ai-formats-copy">
                Choose one or more formats to practice.
              </p>
              <div className="ai-format-options">
                {STUDY_FORMATS.map((format) => {
                  const checked = formats.includes(format.id);
                  return (
                    <label key={format.id} className={checked ? 'ai-format is-selected' : 'ai-format'}>
                      <input
                        type="checkbox"
                        className="visually-hidden"
                        checked={checked}
                        onChange={() => toggleFormat(format.id)}
                      />
                      <span>{format.label}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <p className="caption ai-format-plan">{formatPlanCaption(counts)}</p>
            <div className="button-row">
              <button
                type="button"
                className="button button-primary"
                disabled={!canQuiz}
                aria-busy={isLoading && result.kind === 'quiz'}
                onClick={() => run('quiz')}
              >
                {generateLabel('quiz', 'Generate Quiz')}
              </button>
              {progress('quiz') ?? (!canQuiz && quizHint && <span className="caption">{quizHint}</span>)}
            </div>
          </section>

          <section className="panel ai-defaults-panel" aria-labelledby="ai-defaults-title">
            <h2 className="section-title" id="ai-defaults-title">
              Study defaults
            </h2>
            <p className="caption">Used for every new study session. Saved right away.</p>
            <label className="settings-label" htmlFor="ai-default-format">
              Default quiz format
            </label>
            <div className="settings-select-wrap">
              <select
                id="ai-default-format"
                className="settings-input settings-select"
                value={defaultQuizFormat}
                onChange={(event) => changeDefaultFormat(event.target.value)}
              >
                {QUIZ_FORMAT_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <svg className="settings-select-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>
            <label className="settings-label" htmlFor="ai-question-count">
              Questions per quiz
            </label>
            <div className="settings-select-wrap">
              <select
                id="ai-question-count"
                className="settings-input settings-select"
                value={questionsPerQuiz}
                onChange={(event) => changeQuestionCount(Number(event.target.value))}
              >
                {QUESTION_COUNTS.map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
              <svg className="settings-select-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </div>
            {defaultsError && (
              <p className="settings-hint is-error" role="alert">
                {defaultsError}
              </p>
            )}
          </section>
          </div>
          {resultBanner('quiz')}

          <AstronautQuotes />
        </div>
      </div>
    </>
  );
}
