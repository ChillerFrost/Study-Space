// The one function the rest of the server calls to talk to a model.
// API keys come only from .env; the browser never sends one. The Settings page picks the model
// (sent as request headers), falling back to the .env model. The provider is the one picked on the Settings page (X-LLM-Provider),
// else LLM_PROVIDER in .env: "spark" (default), "openai", "anthropic", or "custom".
import 'dotenv/config';
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';

export class LLMNotConfiguredError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LLMNotConfiguredError';
  }
}

const header = (req, name) => req?.get?.(name)?.trim() || '';

const PROVIDERS = ['spark', 'openai', 'anthropic', 'custom'];

// Builds the model settings for one request. Keys and the Spark base URL are only read from .env;
// the model can come from a header. A custom base URL comes from the Settings page and is checked
// by checkCustomBaseUrl before any request is sent to it. It only gets CUSTOM_LLM_API_KEY when it
// is the CUSTOM_LLM_BASE_URL from .env, so that key can't be sent to some other server.
// A picked provider that isn't set up (e.g. a model saved before its key was removed) falls back
// to the .env provider, unless `strict` (Test Connection, which must test the picked one).
export function llmConfig(req, { strict = false } = {}) {
  const env = process.env;
  const fromEnv = (env.LLM_PROVIDER || 'spark').toLowerCase();
  const picked = header(req, 'x-llm-provider').toLowerCase();
  const config = {
    provider: PROVIDERS.includes(picked) ? picked : fromEnv,
    spark: {
      baseURL: env.LLM_BASE_URL,
      apiKey: env.LLM_API_KEY,
      model: header(req, 'x-spark-model') || env.LLM_MODEL,
    },
    openai: {
      apiKey: env.OPENAI_API_KEY,
      model: header(req, 'x-openai-model') || env.OPENAI_MODEL,
    },
    anthropic: {
      apiKey: env.ANTHROPIC_API_KEY,
      model: header(req, 'x-anthropic-model') || env.ANTHROPIC_MODEL,
    },
    custom: {
      baseURL: header(req, 'x-custom-base-url'),
      apiKey: '',
      model: header(req, 'x-custom-model'),
    },
  };
  if (sameBaseUrl(config.custom.baseURL, env.CUSTOM_LLM_BASE_URL)) config.custom.apiKey = env.CUSTOM_LLM_API_KEY || '';
  if (!strict && config.provider !== fromEnv && !llmConfigured(config)) config.provider = fromEnv;
  return config;
}

// Compares two base URLs, ignoring trailing slashes and letter case in the host.
function sameBaseUrl(a, b) {
  if (!a || !b) return false;
  try {
    const left = new URL(a);
    const right = new URL(b);
    const path = (url) => url.pathname.replace(/\/+$/, '');
    return left.origin === right.origin && path(left) === path(right);
  } catch {
    return false;
  }
}

// Which providers .env sets up, so the Settings page lists only those models. `customKeyBaseUrl`
// is the custom URL that has a key in .env ('' when none); it is an address, not a secret.
export function serverProviders() {
  const env = process.env;
  return {
    spark: Boolean(env.LLM_BASE_URL),
    openai: Boolean(env.OPENAI_API_KEY),
    anthropic: Boolean(env.ANTHROPIC_API_KEY),
    customKeyBaseUrl: env.CUSTOM_LLM_BASE_URL && env.CUSTOM_LLM_API_KEY ? env.CUSTOM_LLM_BASE_URL : '',
  };
}

// Addresses a custom base URL may not resolve to, so a deployed server can't be used to reach
// its own machine or private network. ALLOW_PRIVATE_LLM_URLS=true in .env allows them
// (for a local model server such as Ollama while running Study-Space on your own computer).
const PRIVATE_RANGES = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
]) {
  PRIVATE_RANGES.addSubnet(address, prefix, 'ipv4');
}
// (IPv4-mapped IPv6 addresses such as ::ffff:127.0.0.1 are matched by the IPv4 ranges.)
for (const [address, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
]) {
  PRIVATE_RANGES.addSubnet(address, prefix, 'ipv6');
}

async function checkCustomBaseUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new LLMNotConfiguredError('The custom model URL is not a valid URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new LLMNotConfiguredError('The custom model URL must start with https:// or http://.');
  }
  if (process.env.ALLOW_PRIVATE_LLM_URLS === 'true') return;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  let addresses;
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    throw new LLMNotConfiguredError(`Could not find the custom model server "${hostname}".`);
  }
  if (addresses.some(({ address, family }) => PRIVATE_RANGES.check(address, family === 6 ? 'ipv6' : 'ipv4'))) {
    throw new LLMNotConfiguredError(
      'The custom model URL points to a private or local address. Set ALLOW_PRIVATE_LLM_URLS=true in .env to allow it.',
    );
  }
}

const REQUIRED = {
  spark: { baseURL: 'LLM_BASE_URL in .env', model: 'a Spark model' },
  openai: { apiKey: 'OPENAI_API_KEY in .env', model: 'an OpenAI model' },
  anthropic: { apiKey: 'ANTHROPIC_API_KEY in .env', model: 'an Anthropic model' },
  custom: { baseURL: 'a custom model URL', model: 'a custom model name' },
};

function missingFields(config) {
  const required = REQUIRED[config.provider];
  if (!required) return null;
  return Object.entries(required)
    .filter(([field]) => !config[config.provider][field])
    .map(([, label]) => label);
}

export function llmConfigured(config) {
  const missing = missingFields(config);
  return Boolean(missing) && missing.length === 0;
}

function requireConfigured(config) {
  const missing = missingFields(config);
  if (!missing) throw new LLMNotConfiguredError(`Unknown LLM provider "${config.provider}"`);
  if (missing.length > 0) {
    throw new LLMNotConfiguredError(`Missing ${missing.join(', ')}. Pick a model on the Settings page and check the server's .env.`);
  }
}

export async function askLLM(system, userText, { maxTokens = 4000, config = llmConfig() } = {}) {
  requireConfigured(config);
  const { provider } = config;
  if (provider === 'custom') await checkCustomBaseUrl(config.custom.baseURL);

  if (provider === 'anthropic') {
    const client = new Anthropic({ apiKey: config.anthropic.apiKey });
    const res = await client.messages.create({
      model: config.anthropic.model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: userText }],
    });
    return res.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');
  }

  // The DGX Spark gateway and custom servers speak the OpenAI format, so the OpenAI client
  // works with their baseURL.
  const settings = config[provider];
  const client = new OpenAI({
    apiKey: settings.apiKey || 'not-needed',
    baseURL: provider === 'openai' ? undefined : settings.baseURL,
  });
  const res = await client.chat.completions.create({
    model: settings.model,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userText },
    ],
  });
  return res.choices[0]?.message?.content ?? '';
}

// Asks for JSON and parses it. Models sometimes wrap JSON in ```fences``` or add a sentence,
// so this pulls out the outermost {...} before parsing.
export async function askLLMForJSON(system, userText, options) {
  const text = await askLLM(
    `${system}\n\nRespond with a single JSON object only. No markdown, no code fences, no commentary.`,
    userText,
    options,
  );
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('Model did not return JSON');
  }
  return JSON.parse(text.slice(start, end + 1));
}
