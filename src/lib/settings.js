// Settings entered on the Settings page, kept in this browser under studyspace.settings.v1.
// No API keys are kept here: they live only in the server's .env. The browser sends which model
// to use, and the Canvas address and token.
const STORAGE_KEY = 'studyspace.settings.v1';
export const SETTINGS_CHANGED_EVENT = 'studyspace:settings-changed';

export const MAX_INSTRUCTIONS = 1000;

// Models available on the DGX Spark gateway.
export const SPARK_MODELS = [
  'qwen3.8-27b',
  'gemma4-26b-fp8',
  'qwen3-coder-next-80b-a3b',
  'qwen3-coder-30b-fp8',
];

// AC-11.3 model choices, then the school's DGX Spark models, then Custom.
// The Model dropdown only lists the options whose provider is available (availableModelOptions).
export const MODEL_OPTIONS = [
  { id: 'openai:gpt-4o', label: 'OpenAI — GPT-4o', name: 'GPT-4o', provider: 'openai', model: 'gpt-4o' },
  {
    id: 'openai:gpt-4o-mini',
    label: 'OpenAI — GPT-4o Mini',
    name: 'GPT-4o Mini',
    provider: 'openai',
    model: 'gpt-4o-mini',
  },
  {
    id: 'anthropic:claude-3-5-sonnet',
    label: 'Anthropic — Claude 3.5 Sonnet',
    name: 'Claude 3.5 Sonnet',
    provider: 'anthropic',
    model: 'claude-3-5-sonnet-latest',
  },
  ...SPARK_MODELS.map((model) => ({
    id: `spark:${model}`,
    label: `DGX Spark — ${model}`,
    name: model,
    provider: 'spark',
    model,
  })),
];

const PROVIDER_MODEL_FIELDS = {
  openai: 'openaiModel',
  anthropic: 'anthropicModel',
  spark: 'sparkModel',
};

export const QUIZ_FORMAT_DEFAULTS = {
  mixed: ['multiple-choice', 'true-false'],
  'multiple-choice': ['multiple-choice'],
  'true-false': ['true-false'],
  flashcards: ['flashcards'],
};

export const QUESTION_COUNTS = [5, 6, 10, 15, 20];

export const EMPTY_SETTINGS = {
  // LLM connection
  // '' until a model is available; the Settings page then picks the first available one.
  // Custom models are picked as 'custom:<id>'.
  llmModelOption: '',
  // [{ id, model, baseUrl }] added on the Settings page. Keys come from .env (CUSTOM_LLM_*).
  customModels: [],
  customInstructions: '',
  sparkModel: '',
  openaiModel: '',
  anthropicModel: '',
  // Canvas
  canvasBaseUrl: '',
  canvasToken: '',
  // Workspace preferences
  appearance: 'light',
  autosaveNotes: true,
  // Study defaults
  defaultQuizFormat: 'mixed',
  questionsPerQuiz: 6,
};

const CHOICES = {
  appearance: ['light', 'dark', 'system'],
  defaultQuizFormat: Object.keys(QUIZ_FORMAT_DEFAULTS),
  questionsPerQuiz: QUESTION_COUNTS,
};

const CUSTOM_PREFIX = 'custom:';

export function isHttpUrl(value) {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

// Where a custom model is served from, for display: "api.example.com/v1".
export function customModelSource(baseUrl) {
  try {
    const url = new URL(baseUrl);
    return `${url.host}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return baseUrl;
  }
}

export function newCustomModel({ model, baseUrl }) {
  const id = window.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return { id, model: model.trim(), baseUrl: baseUrl.trim() };
}

// True when the server's .env has a key for this custom model's URL (`customKeyBaseUrl` from
// /api/health). Matches the server: same origin and path, ignoring a trailing slash.
export function customModelHasServerKey(baseUrl, customKeyBaseUrl) {
  if (!customKeyBaseUrl) return false;
  try {
    const a = new URL(baseUrl);
    const b = new URL(customKeyBaseUrl);
    const path = (url) => url.pathname.replace(/\/+$/, '');
    return a.origin === b.origin && path(a) === path(b);
  } catch {
    return false;
  }
}

function cleanCustomModels(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item) =>
      item &&
      typeof item.id === 'string' &&
      typeof item.model === 'string' &&
      item.model.trim() &&
      typeof item.baseUrl === 'string' &&
      isHttpUrl(item.baseUrl),
  ).map(({ id, model, baseUrl }) => ({ id, model, baseUrl }));
}

function selectedCustomModel(settings) {
  if (!settings.llmModelOption?.startsWith(CUSTOM_PREFIX)) return null;
  const id = settings.llmModelOption.slice(CUSTOM_PREFIX.length);
  return settings.customModels.find((item) => item.id === id) ?? null;
}

// The provider for a Model dropdown choice, or null when none is picked.
export function providerForModel(optionId) {
  if (optionId?.startsWith(CUSTOM_PREFIX)) return 'custom';
  return MODEL_OPTIONS.find((item) => item.id === optionId)?.provider ?? null;
}

export function modelForSettings(settings) {
  const custom = selectedCustomModel(settings);
  if (custom) return custom.model;
  return MODEL_OPTIONS.find((item) => item.id === settings.llmModelOption)?.model ?? '';
}

export function modelLabel(settings) {
  const custom = selectedCustomModel(settings);
  if (custom) return custom.model;
  return MODEL_OPTIONS.find((item) => item.id === settings.llmModelOption)?.name ?? 'No model';
}

// Which built-in providers can be used: the ones the server's .env has keys for
// (`serverProviders`, from /api/health).
export function availableProviders(serverProviders = {}) {
  return {
    spark: Boolean(serverProviders.spark),
    openai: Boolean(serverProviders.openai),
    anthropic: Boolean(serverProviders.anthropic),
  };
}

// The Model dropdown: built-in models whose provider is available, then every added custom model.
export function availableModelOptions(settings, serverProviders) {
  const available = availableProviders(serverProviders);
  return [
    ...MODEL_OPTIONS.filter((option) => available[option.provider]),
    ...settings.customModels.map((item) => ({
      id: `${CUSTOM_PREFIX}${item.id}`,
      label: `Custom — ${item.model} (${customModelSource(item.baseUrl)})`,
      name: item.model,
      provider: 'custom',
      model: item.model,
    })),
  ];
}

// The picked option if it is still available, else the first available one ('' when none is).
export function resolveModelOption(settings, serverProviders) {
  const options = availableModelOptions(settings, serverProviders);
  if (options.some((option) => option.id === settings.llmModelOption)) return settings.llmModelOption;
  return options[0]?.id ?? '';
}

export function loadSettings() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    const settings = { ...EMPTY_SETTINGS };
    for (const [key, fallback] of Object.entries(EMPTY_SETTINGS)) {
      const value = parsed?.[key];
      if (Array.isArray(fallback) || typeof value !== typeof fallback) continue;
      if (CHOICES[key] && !CHOICES[key].includes(value)) continue;
      settings[key] = value;
    }
    settings.customModels = cleanCustomModels(parsed?.customModels);
    // Settings saved before custom models were a list held one custom model in separate fields.
    if (
      settings.customModels.length === 0 &&
      typeof parsed?.customBaseUrl === 'string' &&
      isHttpUrl(parsed.customBaseUrl) &&
      typeof parsed?.customModel === 'string' &&
      parsed.customModel.trim()
    ) {
      settings.customModels = [
        { id: 'legacy', model: parsed.customModel.trim(), baseUrl: parsed.customBaseUrl.trim() },
      ];
      if (parsed.llmModelOption === 'custom') settings.llmModelOption = `${CUSTOM_PREFIX}legacy`;
    }
    // API keys are no longer kept in the browser: remove any saved by an older version.
    const hasOldKeys =
      parsed &&
      (LEGACY_KEY_FIELDS.some((key) => key in parsed) ||
        (Array.isArray(parsed.customModels) && parsed.customModels.some((item) => item?.apiKey)));
    if (hasOldKeys) writeSettings(settings);
    return settings;
  } catch {
    return { ...EMPTY_SETTINGS };
  }
}

const LEGACY_KEY_FIELDS = ['openaiApiKey', 'anthropicApiKey', 'sparkApiKey', 'customApiKey', 'customBaseUrl', 'customModel'];

function writeSettings(settings) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage blocked: nothing can be rewritten.
  }
}

// Returns false when the browser refuses the write. `detail` goes out with the change event
// ({ cleared: true } when everything was removed).
// The selected model is also written to its provider's model field, which the server reads.
export function saveSettings(settings, detail = {}) {
  try {
    const next = {};
    for (const [key, fallback] of Object.entries(EMPTY_SETTINGS)) {
      const value = settings[key] ?? fallback;
      next[key] = typeof value === 'string' && key !== 'customInstructions' ? value.trim() : value;
    }
    next.customModels = cleanCustomModels(next.customModels);
    const provider = providerForModel(next.llmModelOption);
    if (PROVIDER_MODEL_FIELDS[provider]) next[PROVIDER_MODEL_FIELDS[provider]] = modelForSettings(next);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(SETTINGS_CHANGED_EVENT, { detail }));
    return true;
  } catch {
    return false;
  }
}

// Saves some fields right away, keeping everything else as stored. Used for choices that take
// effect immediately (appearance, study defaults, the custom model list).
export function saveSettingsFields(fields) {
  return saveSettings({ ...loadSettings(), ...fields });
}

// AC-11.9: removes everything stored under studyspace.settings.v1.
export function clearSettings() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: nothing was stored, so there is nothing to clear.
  }
  window.dispatchEvent(new CustomEvent(SETTINGS_CHANGED_EVENT, { detail: { cleared: true } }));
}

// True when a model is picked on the Settings page (a custom one must still exist). Keys are the
// server's business.
export function hasPickedModel(settings = loadSettings()) {
  const provider = providerForModel(settings.llmModelOption);
  if (provider === 'custom') return selectedCustomModel(settings) !== null;
  return provider !== null;
}

const HEADERS = {
  sparkModel: 'X-Spark-Model',
  openaiModel: 'X-OpenAI-Model',
  anthropicModel: 'X-Anthropic-Model',
  canvasBaseUrl: 'X-Canvas-Base-Url',
  canvasToken: 'X-Canvas-Token',
};

const ASCII_HEADER = /^[\x20-\x7E]+$/;

// Builds request headers. Pass `settings` to send unsaved form values (Test Connection).
// X-LLM-Provider tells the server which provider the student picked; a picked custom model also
// sends its URL and model name. No API keys are ever sent.
export function settingsHeaders(settings = loadSettings()) {
  const values = { ...settings };
  const custom = selectedCustomModel(settings);
  const fields = { ...HEADERS };
  if (custom) {
    Object.assign(values, { customBaseUrl: custom.baseUrl, customModel: custom.model });
    Object.assign(fields, { customBaseUrl: 'X-Custom-Base-Url', customModel: 'X-Custom-Model' });
  }
  const headers = {};
  for (const [key, name] of Object.entries(fields)) {
    const value = String(values[key] ?? '').trim();
    if (value && ASCII_HEADER.test(value)) headers[name] = value;
  }
  const provider = providerForModel(settings.llmModelOption);
  if (provider) headers['X-LLM-Provider'] = provider;
  return headers;
}
