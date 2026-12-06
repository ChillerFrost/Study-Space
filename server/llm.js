// The one function the rest of the server calls to talk to a model.
// API keys and models come from the Settings page (sent as request headers)
// and fall back to .env. The provider is the one picked on the Settings page (X-LLM-Provider),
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

// Builds the model settings for one request. Header values win over .env values.
// The Spark base URL is only read from .env. A custom base URL comes from the Settings page and
// is checked by checkCustomBaseUrl before any request is sent to it.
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
      apiKey: header(req, 'x-spark-api-key') || env.LLM_API_KEY,
      model: header(req, 'x-spark-model') || env.LLM_MODEL,
    },
    openai: {
      apiKey: header(req, 'x-openai-api-key') || env.OPENAI_API_KEY,
      model: header(req, 'x-openai-model') || env.OPENAI_MODEL,
    },
    anthropic: {
      apiKey: header(req, 'x-anthropic-api-key') || env.ANTHROPIC_API_KEY,
      model: header(req, 'x-anthropic-model') || env.ANTHROPIC_MODEL,
    },
    custom: {
      baseURL: header(req, 'x-custom-base-url'),
      apiKey: header(req, 'x-custom-api-key'),
      model: header(req, 'x-custom-model'),
    },
  };
  if (!strict && config.provider !== fromEnv && !llmConfigured(config)) config.provider = fromEnv;
  return config;
}

// Which providers .env sets up on its own, so the Settings page can list their models even
// when the student has not entered a key. The student picks the model, so only keys are needed.
export function serverProviders() {
  const env = process.env;
  return {
    spark: Boolean(env.LLM_BASE_URL),
    openai: Boolean(env.OPENAI_API_KEY),
    anthropic: Boolean(env.ANTHROPIC_API_KEY),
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
  openai: { apiKey: 'an OpenAI API key', model: 'an OpenAI model' },
  anthropic: { apiKey: 'an Anthropic API key', model: 'an Anthropic model' },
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
    throw new LLMNotConfiguredError(`Missing ${missing.join(', ')}. Add it on the Settings page or in .env.`);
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
