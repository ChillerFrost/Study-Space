// Server-side Canvas API client. The token stays on the server and never reaches the browser.
// CANVAS_BASE_URL should include /api/v1, e.g. https://yourschool.instructure.com/api/v1
import 'dotenv/config';

export class CanvasNotConfiguredError extends Error {
  constructor(message = 'Missing Canvas base URL or API token. Add them on the Settings page or in .env.') {
    super(message);
    this.name = 'CanvasNotConfiguredError';
  }
}

const header = (req, name) => req?.get?.(name)?.trim() || '';

// Canvas settings for one request: the Settings page (request headers) wins over .env.
export function canvasConfig(req) {
  return {
    baseUrl: header(req, 'x-canvas-base-url') || process.env.CANVAS_BASE_URL || '',
    token: header(req, 'x-canvas-token') || process.env.CANVAS_API_TOKEN || '',
  };
}

export function canvasConfigured(config) {
  return Boolean(config.baseUrl && config.token);
}

function canvasBase(config) {
  let url;
  try {
    url = new URL(config.baseUrl);
  } catch {
    throw new CanvasNotConfiguredError('Canvas base URL is not a valid URL.');
  }
  if (url.protocol !== 'https:') throw new CanvasNotConfiguredError('Canvas base URL must start with https://');
  return url.href.replace(/\/+$/, '');
}

export async function canvasGet(path, config) {
  if (!canvasConfigured(config)) throw new CanvasNotConfiguredError();
  const res = await fetch(`${canvasBase(config)}${path}`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!res.ok) throw new Error(`Canvas error ${res.status} on ${path}`);
  return res.json();
}

const MAX_PAGES = 10;

// The URL of the next page from Canvas's Link header, only if it is on the same Canvas server
// (the token is sent with it).
function nextPage(res, base) {
  const match = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') ?? '');
  if (!match) return null;
  try {
    const next = new URL(match[1]);
    return next.origin === new URL(base).origin ? next.href : null;
  } catch {
    return null;
  }
}

// Like canvasGet for list endpoints, but follows Canvas's pages (up to MAX_PAGES of them).
export async function canvasGetAll(path, config) {
  if (!canvasConfigured(config)) throw new CanvasNotConfiguredError();
  const base = canvasBase(config);
  const items = [];
  let url = `${base}${path}`;
  for (let page = 0; url && page < MAX_PAGES; page += 1) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${config.token}` } });
    if (!res.ok) throw new Error(`Canvas error ${res.status} on ${path}`);
    items.push(...(await res.json()));
    url = nextPage(res, base);
  }
  return items;
}

// "ART 1020: Digital Imaging Fundamentals (0) (10287-202710)" -> "ART 1020", so it fits calendar cells.
function shortCourseCode(code) {
  const match = /^[A-Za-z]{2,5}\s*-?\s*\d{3,4}[A-Za-z]?/.exec(code.trim());
  return match ? match[0] : code.split(':')[0].trim();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const DESCRIPTION_LENGTH = 400;

// Canvas descriptions are HTML. The browser only gets a short plain-text preview.
function plainText(html) {
  const text = String(html ?? '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#39|[a-z]+);/gi, (entity, name) => ENTITIES[name.toLowerCase()] ?? entity)
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > DESCRIPTION_LENGTH ? `${text.slice(0, DESCRIPTION_LENGTH).trimEnd()}…` : text;
}

// Every dated assignment from all active courses (past and upcoming), in the shape the Calendar
// and To-do pages expect. dueAt is an ISO timestamp; the browser turns it into a local date.
export async function getUpcomingAssignments(config) {
  const courses = await canvasGetAll('/courses?enrollment_state=active&per_page=100', config);
  const perCourse = await Promise.all(
    courses
      .filter((course) => course.id && course.name)
      .map(async (course) => {
        try {
          const assignments = await canvasGetAll(
            `/courses/${course.id}/assignments?include[]=submission&order_by=due_at&per_page=100`,
            config,
          );
          return assignments
            .filter((assignment) => assignment.due_at)
            .map((assignment) => {
              const submission = assignment.submission ?? {};
              return {
                id: `${course.id}-${assignment.id}`,
                courseCode: shortCourseCode(course.course_code ?? course.name),
                courseName: course.name,
                title: assignment.name,
                dueAt: assignment.due_at,
                url: assignment.html_url,
                pointsPossible: assignment.points_possible ?? null,
                submitted: Boolean(submission.submitted_at) || submission.workflow_state === 'graded',
                missing: Boolean(submission.missing),
                excused: Boolean(submission.excused),
                score: submission.score ?? null,
                description: plainText(assignment.description),
              };
            });
        } catch {
          // One course without assignment access shouldn't hide the others.
          return [];
        }
      }),
  );
  return perCourse.flat();
}

// Grades for current and finished courses. Current courses use the grade so far (ungraded work
// is ignored); finished courses use the final grade. `letter` is the school's letter grade when
// the course has a grading scheme, else null.
export async function getGrades(config) {
  const query = 'include[]=total_scores&include[]=term&per_page=100';
  const [active, completed] = await Promise.all([
    canvasGetAll(`/courses?enrollment_state=active&${query}`, config),
    canvasGetAll(`/courses?enrollment_state=completed&${query}`, config).catch(() => []),
  ]);
  const seen = new Set();
  const grades = [];
  for (const [state, courses] of [
    ['active', active],
    ['completed', completed],
  ]) {
    for (const course of courses) {
      const enrollment = course.enrollments?.find((item) => item.type === 'student');
      if (!course.id || !course.name || !enrollment || seen.has(course.id)) continue;
      seen.add(course.id);
      const finished = state === 'completed';
      grades.push({
        id: String(course.id),
        courseCode: shortCourseCode(course.course_code ?? course.name),
        courseName: course.name,
        term: course.term?.name ?? null,
        termEndAt: course.term?.end_at ?? course.end_at ?? null,
        state,
        score: (finished ? enrollment.computed_final_score : null) ?? enrollment.computed_current_score ?? null,
        letter: (finished ? enrollment.computed_final_grade : null) ?? enrollment.computed_current_grade ?? null,
      });
    }
  }
  return grades;
}
