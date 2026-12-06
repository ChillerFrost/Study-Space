// Lets the Settings page set AI API keys, which are written to the server's .env file (the only
// place keys are kept) and applied right away. Only allowed from the computer running the server,
// so visitors to a deployed copy can't replace or remove its keys.
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError } from './auth.js';

const ENV_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');

// The .env variables the Settings page may set, and how each value is checked.
const KEY_PATTERN = /^[\x21-\x7E]{8,500}$/;
const UNSAFE_IN_ENV = /[#"'`\\$]/;
const EDITABLE = {
  OPENAI_API_KEY: 'key',
  ANTHROPIC_API_KEY: 'key',
  CUSTOM_LLM_API_KEY: 'key',
  CUSTOM_LLM_BASE_URL: 'url',
};

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

// True for requests from this computer (directly, or through the Vite dev server). With
// `trust proxy`, a request through a host's proxy has the real client address in req.ip.
export function canEditKeys(req) {
  return LOOPBACK.has(req.ip);
}

function checkValue(name, value) {
  if (value === '') return value;
  if (typeof value !== 'string') throw new HttpError(400, `${name} must be text`);
  const text = value.trim();
  if (EDITABLE[name] === 'url') {
    let url;
    try {
      url = new URL(text);
    } catch {
      throw new HttpError(400, 'The custom model URL is not a valid URL');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new HttpError(400, 'The custom model URL must start with https:// or http://');
    }
    if (UNSAFE_IN_ENV.test(text) || /\s/.test(text)) throw new HttpError(400, 'The custom model URL has characters .env cannot hold');
    return text;
  }
  if (!KEY_PATTERN.test(text) || UNSAFE_IN_ENV.test(text)) {
    throw new HttpError(400, 'That does not look like an API key (8+ characters, no spaces or quotes)');
  }
  return text;
}

// Sets or clears ('' ) the given variables in .env and in this running server.
// `updates` is { VARIABLE: value }; only EDITABLE variables are accepted.
export async function updateEnvKeys(updates) {
  const entries = Object.entries(updates ?? {});
  if (entries.length === 0) throw new HttpError(400, 'Nothing to change');
  const values = {};
  for (const [name, value] of entries) {
    if (!(name in EDITABLE)) throw new HttpError(400, `${name} can't be changed from Settings`);
    values[name] = checkValue(name, value);
  }

  let text = '';
  try {
    text = await readFile(ENV_PATH, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const lines = text.split('\n');
  for (const [name, value] of Object.entries(values)) {
    const index = lines.findIndex((line) => new RegExp(`^\\s*(export\\s+)?${name}\\s*=`).test(line));
    const line = `${name}=${value}`;
    if (index === -1) {
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.splice(lines.length - 1, 0, line);
      else lines.push(line);
    } else {
      lines[index] = line;
    }
  }
  // Write a copy, then swap it in, so a crash mid-write can't leave .env half written.
  const temporary = `${ENV_PATH}.tmp`;
  await writeFile(temporary, lines.join('\n'), { mode: 0o600 });
  await rename(temporary, ENV_PATH);

  for (const [name, value] of Object.entries(values)) {
    if (value) process.env[name] = value;
    else delete process.env[name];
  }
}
