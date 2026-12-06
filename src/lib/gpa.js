// GPA from Canvas course grades, on the usual 4.0 scale. Canvas does not know credit hours, so
// each course counts as DEFAULT_CREDITS until the student changes it on the To-do & Progress
// page; those choices are kept in this browser.
const STORAGE_KEY = 'studyspace.gpa.v1';
export const DEFAULT_CREDITS = 3;

const POINTS = {
  'A+': 4,
  A: 4,
  'A-': 3.7,
  'B+': 3.3,
  B: 3,
  'B-': 2.7,
  'C+': 2.3,
  C: 2,
  'C-': 1.7,
  'D+': 1.3,
  D: 1,
  'D-': 0.7,
  F: 0,
};

// Lowest percentage for each letter when the course has no letter grading scheme.
const SCALE = [
  [93, 'A'],
  [90, 'A-'],
  [87, 'B+'],
  [83, 'B'],
  [80, 'B-'],
  [77, 'C+'],
  [73, 'C'],
  [70, 'C-'],
  [67, 'D+'],
  [63, 'D'],
  [60, 'D-'],
  [0, 'F'],
];

function letterFromScore(score) {
  return SCALE.find(([minimum]) => score >= minimum)[1];
}

// { letter, points } for a course, or null when it doesn't count toward GPA: no grade yet, or a
// pass/fail style grade ("Pass", "Complete"). Canvas's own letter wins; without one, the
// percentage is converted.
export function courseGrade(course) {
  const canvasLetter = String(course.letter ?? '').trim().toUpperCase();
  if (canvasLetter in POINTS) return { letter: canvasLetter, points: POINTS[canvasLetter] };
  if (canvasLetter || typeof course.score !== 'number') return null;
  const letter = letterFromScore(course.score);
  return { letter, points: POINTS[letter] };
}

export function loadGpaPrefs() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveGpaPrefs(prefs) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage blocked: the choices last until the page is reloaded.
  }
}

// { credits, included } for one course. Courses without a grade are never included.
export function coursePrefs(course, prefs) {
  const saved = prefs[course.id] ?? {};
  const credits = Number.isFinite(saved.credits) && saved.credits >= 0 ? saved.credits : DEFAULT_CREDITS;
  const graded = courseGrade(course) !== null;
  return { credits, included: graded && saved.included !== false };
}

// Credit-weighted GPA and average percentage of the included courses; null values when none count.
export function computeGpa(courses, prefs) {
  let points = 0;
  let credits = 0;
  let scoreTotal = 0;
  let scoreCredits = 0;
  for (const course of courses) {
    const { credits: courseCredits, included } = coursePrefs(course, prefs);
    const grade = courseGrade(course);
    if (!included || !grade || courseCredits === 0) continue;
    points += grade.points * courseCredits;
    credits += courseCredits;
    if (typeof course.score === 'number') {
      scoreTotal += course.score * courseCredits;
      scoreCredits += courseCredits;
    }
  }
  return {
    gpa: credits > 0 ? points / credits : null,
    average: scoreCredits > 0 ? scoreTotal / scoreCredits : null,
    credits,
  };
}
