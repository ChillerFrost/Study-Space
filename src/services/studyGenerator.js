// AI generation. These call the Study-Space server (server/index.js), which calls the
// model chosen by LLM_PROVIDER in .env. They resolve with the shapes below.
// The result screens (quiz ready, multiple choice, true/false, flashcards, summary)
// render whatever comes back; the calculus content in the Figma frames is only an example.
//
// generateSummary({ notes }) -> {
//   title?: string,                       // e.g. "Your calculus summary"
//   overview: string,                     // "The big picture"
//   sections: { heading, body }[],        // core concepts
//   reminder?: string,
//   source?: Source,
// }
//
// generateQuiz({ notes, formats, counts }) -> {
//   title: string,                        // e.g. "Calculus I: limits, derivatives & integrals"
//   questions: Question[],
//   source?: Source,
// }
//   formats: any of 'multiple-choice', 'true-false', 'flashcards'
//   counts:  { 'multiple-choice'?: number, 'true-false'?: number, flashcards?: number }
//
// Question (topic, hint and whyItMatters are optional):
//   { format: 'multiple-choice', topic, prompt, options: string[], answerIndex, explanation, hint, whyItMatters }
//   { format: 'true-false', topic, prompt, answer: boolean, explanation, hint, whyItMatters }
//   { format: 'flashcards', topic, front, back, explanation }
//
// Source: { title, course?, topicCount? }  // e.g. { title: 'Calculus I · Lecture 04', course: 'MATH 101' }

import { apiRequest, NotConnectedError, TimeoutError } from './api.js';
import { loadSettings, settingsHeaders } from '../lib/settings.js';

// The page checks `instanceof GenerationNotConnectedError` to show "RESULTS · NOT CONNECTED".
// It's thrown when the server isn't running or the LLM provider isn't configured in .env.
// GenerationTimeoutError: no answer within GENERATION_TIMEOUT_MS (AC-12.4).
export { NotConnectedError as GenerationNotConnectedError, TimeoutError as GenerationTimeoutError };

// AC-12.4: give up on a generation that takes longer than this.
export const GENERATION_TIMEOUT_MS = 90_000;

// AC-12.3: the AI answered, but nothing in it could be shown as a study card.
export class InvalidResponseError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidResponseError';
  }
}

function text(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

function optionalText(value) {
  return text(value) || undefined;
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  const word = text(value).toLowerCase();
  if (word === 'true') return true;
  if (word === 'false') return false;
  return null;
}

const FORMAT_ALIASES = {
  'multiple-choice': 'multiple-choice',
  multiple_choice: 'multiple-choice',
  multiplechoice: 'multiple-choice',
  'true-false': 'true-false',
  true_false: 'true-false',
  truefalse: 'true-false',
  flashcards: 'flashcards',
  flashcard: 'flashcards',
};

// Turns one AI item into a card the study screens can render, or null if it can't be used.
function normalizeQuestion(item) {
  if (!item || typeof item !== 'object') return null;
  const format = FORMAT_ALIASES[text(item.format).toLowerCase()];
  const extras = {
    topic: optionalText(item.topic),
    explanation: optionalText(item.explanation),
    takeaway: optionalText(item.takeaway),
  };

  if (format === 'multiple-choice') {
    const prompt = text(item.prompt);
    const options = Array.isArray(item.options) ? item.options.map(text) : [];
    const answerIndex = Number(item.answerIndex);
    const valid =
      prompt &&
      options.length >= 2 &&
      options.every(Boolean) &&
      Number.isInteger(answerIndex) &&
      answerIndex >= 0 &&
      answerIndex < options.length;
    if (!valid) return null;
    return {
      format,
      prompt,
      options,
      answerIndex,
      ...extras,
      hint: optionalText(item.hint),
      whyItMatters: optionalText(item.whyItMatters),
    };
  }

  if (format === 'true-false') {
    const prompt = text(item.prompt);
    const answer = toBoolean(item.answer);
    if (!prompt || answer === null) return null;
    return {
      format,
      prompt,
      answer,
      ...extras,
      hint: optionalText(item.hint),
      whyItMatters: optionalText(item.whyItMatters),
    };
  }

  if (format === 'flashcards') {
    const front = text(item.front);
    const back = text(item.back);
    if (!front || !back) return null;
    return { format, front, back, ...extras };
  }

  return null;
}

// AC-12.3: keep only well-formed cards in the formats that were asked for.
export function normalizeQuiz(data, formats) {
  const questions = (Array.isArray(data?.questions) ? data.questions : [])
    .map(normalizeQuestion)
    .filter((question) => question && formats.includes(question.format));
  if (questions.length === 0) {
    throw new InvalidResponseError('The AI response had no questions we could show.');
  }
  return { ...data, title: text(data.title) || 'Practice quiz', questions };
}

export function normalizeSummary(data) {
  const sections = (Array.isArray(data?.sections) ? data.sections : [])
    .map((section) => ({ heading: text(section?.heading), body: text(section?.body) }))
    .filter((section) => section.heading || section.body);
  const overview = text(data?.overview);
  if (!overview && sections.length === 0) {
    throw new InvalidResponseError('The AI response had no summary we could show.');
  }
  return {
    ...data,
    title: optionalText(data.title),
    overview,
    sections,
    reminder: optionalText(data.reminder),
  };
}

// Custom AI Instructions from Settings ride along in the request body as `instructions`.
// They are read from storage when the request is sent.
function instructions() {
  return loadSettings().customInstructions.trim() || undefined;
}

export async function generateSummary({ notes, signal }) {
  const data = await apiRequest('/summarize', {
    method: 'POST',
    body: { notes, instructions: instructions() },
    timeout: GENERATION_TIMEOUT_MS,
    signal,
  });
  return normalizeSummary(data);
}

export async function generateQuiz({ notes, formats, counts, signal }) {
  const data = await apiRequest('/quiz', {
    method: 'POST',
    body: { notes, formats, counts, instructions: instructions() },
    timeout: GENERATION_TIMEOUT_MS,
    signal,
  });
  return normalizeQuiz(data, formats);
}

// AC-11.7 Test Connection. Sends the (possibly unsaved) form values as headers to
// POST /api/llm/test, which should send a minimal completion to the provider and answer 2xx.
// Resolves 'connected', 'failed', 'offline' (the Study-Space server isn't running), or
// 'unavailable' (the server has no test endpoint yet).
export async function testConnection(settings) {
  try {
    await apiRequest('/llm/test', { method: 'POST', headers: settingsHeaders(settings), body: {} });
    return 'connected';
  } catch (error) {
    if (!(error instanceof NotConnectedError) || error.status === 503) return 'failed';
    if (error.status === 404 || error.status === 405) return 'unavailable';
    return 'offline';
  }
}
