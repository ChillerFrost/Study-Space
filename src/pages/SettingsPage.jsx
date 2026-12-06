import { useEffect, useRef, useState } from 'react';
import PageHeader from '../components/PageHeader.jsx';
import SecretInput from '../components/SecretInput.jsx';
import {
  EMPTY_SETTINGS,
  MAX_INSTRUCTIONS,
  SETTINGS_CHANGED_EVENT,
  availableModelOptions,
  clearSettings,
  customModelSource,
  isHttpUrl,
  loadSettings,
  modelLabel,
  newCustomModel,
  resolveModelOption,
  saveSettingsFields,
} from '../lib/settings.js';
import { fetchConnectionStatus } from '../services/api.js';
import { testConnection } from '../services/studyGenerator.js';

const INSTRUCTIONS_PLACEHOLDER =
  'e.g. Always respond in bullet points. Focus on exam-style questions. Keep answers under 100 words.';

const TEST_MESSAGES = {
  idle: 'Not tested yet',
  testing: 'Testing...',
  failed: '❌ Connection failed — check your API key, URL and model selection',
  offline: '❌ Connection failed — the Study-Space server is not running',
  unavailable: 'Connection test is not available on the server yet',
};

const TOAST_MS = 3000;
const STORAGE_ERROR = 'Could not save. Browser storage is blocked or full.';
const EMPTY_DRAFT = { baseUrl: '', apiKey: '', model: '' };

// The fields Save Settings writes. Appearance and Canvas belong to the Account page, and study
// defaults to AI Study Tools, so a stale copy here never overwrites what they saved.
const OWNED_FIELDS = ['llmModelOption', 'customModels', 'openaiApiKey', 'anthropicApiKey', 'customInstructions', 'autosaveNotes'];

function Select({ id, value, onChange, children, className = '' }) {
  return (
    <div className={`settings-select-wrap ${className}`}>
      <select id={id} className="settings-input settings-select" value={value} onChange={onChange}>
        {children}
      </select>
      <svg className="settings-select-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </div>
  );
}

export default function SettingsPage() {
  const [form, setForm] = useState(loadSettings);
  const [syncKey, setSyncKey] = useState(0);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [draftSync, setDraftSync] = useState(0);
  const [draftError, setDraftError] = useState('');
  const [testState, setTestState] = useState('idle');
  const [toast, setToast] = useState('');
  const [saveError, setSaveError] = useState('');
  const [aiOnline, setAiOnline] = useState(false);
  // Which providers the server's .env sets up; null until /api/health answers.
  const [serverProviders, setServerProviders] = useState(null);
  const dialogRef = useRef(null);
  const toastTimer = useRef(null);

  // The Model dropdown only offers models whose provider has a key (here or in .env), plus the
  // custom models that were added.
  const modelOptions = availableModelOptions(form, serverProviders ?? {});
  const resolvedModel = resolveModelOption(form, serverProviders ?? {});
  const instructionsLength = form.customInstructions.length;
  const instructionsTooLong = instructionsLength > MAX_INSTRUCTIONS;
  const canTest = Boolean(form.llmModelOption) && testState !== 'testing';
  const canSave = !instructionsTooLong;
  const draftUrlInvalid = draft.baseUrl.trim() !== '' && !isHttpUrl(draft.baseUrl);
  const canAddModel = isHttpUrl(draft.baseUrl) && draft.model.trim() !== '';

  // Load fresh values into the form (Cancel).
  const reload = () => {
    setForm(loadSettings());
    setSyncKey((key) => key + 1);
    setTestState('idle');
  };

  useEffect(() => {
    let cancelled = false;
    const check = () =>
      fetchConnectionStatus().then((status) => {
        if (cancelled) return;
        setAiOnline(status.ai);
        setServerProviders(status.providers);
      });
    check();
    window.addEventListener(SETTINGS_CHANGED_EVENT, check);
    return () => {
      cancelled = true;
      window.removeEventListener(SETTINGS_CHANGED_EVENT, check);
    };
  }, []);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // Keep the picked model one of the available ones: when its key is removed or its custom model
  // deleted (or none was picked yet), switch to the first available model, or to none.
  useEffect(() => {
    if (serverProviders === null || resolvedModel === form.llmModelOption) return;
    setForm((current) => ({ ...current, llmModelOption: resolvedModel }));
    setTestState('idle');
  }, [serverProviders, resolvedModel, form.llmModelOption]);

  const update = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setSaveError('');
    if (['llmModelOption', 'openaiApiKey', 'anthropicApiKey'].includes(key)) setTestState('idle');
  };

  const showToast = (message) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), TOAST_MS);
  };

  // These take effect right away, so they are saved without waiting for Save Settings.
  const saveNow = (fields) => {
    setForm((current) => ({ ...current, ...fields }));
    if (!saveSettingsFields(fields)) setSaveError(STORAGE_ERROR);
  };

  const updateDraft = (key, value) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setDraftError('');
  };

  const addCustomModel = () => {
    if (!canAddModel) return;
    const baseUrl = draft.baseUrl.trim();
    const model = draft.model.trim();
    if (form.customModels.some((item) => item.baseUrl === baseUrl && item.model === model)) {
      setDraftError('That model from that URL is already added.');
      return;
    }
    const added = newCustomModel(draft);
    saveNow({ customModels: [...form.customModels, added] });
    // Pick the new model in the dropdown; Save Settings makes it the model AI tools use.
    update('llmModelOption', `custom:${added.id}`);
    setDraft(EMPTY_DRAFT);
    setDraftSync((key) => key + 1);
    showToast(`Added ${model}`);
  };

  const removeCustomModel = (id) => {
    saveNow({ customModels: form.customModels.filter((item) => item.id !== id) });
  };

  const save = (event) => {
    event.preventDefault();
    if (!canSave) return;
    const fields = Object.fromEntries(OWNED_FIELDS.map((key) => [key, form[key]]));
    if (saveSettingsFields(fields)) {
      setForm(loadSettings());
      showToast('Settings saved successfully');
    } else {
      setSaveError(STORAGE_ERROR);
    }
  };

  const runTest = async () => {
    if (!canTest) return;
    setTestState('testing');
    setTestState(await testConnection(form));
  };

  const confirmClear = () => {
    clearSettings();
    dialogRef.current?.close();
    setForm({ ...EMPTY_SETTINGS });
    setSyncKey((key) => key + 1);
    setTestState('idle');
    showToast('Settings cleared');
  };

  const testMessage =
    testState === 'connected'
      ? `✅ Connected — ${modelLabel(form)} is responding`
      : TEST_MESSAGES[testState];

  return (
    <>
      <PageHeader
        title="Settings"
        description="Make StudySpace work the way you study."
        tag="PREFERENCES & AI"
      />

      {/* AC-11.6 warning banner */}
      <div className="settings-warning" role="note">
        <p className="settings-warning-title">
          <span aria-hidden="true">⚠️ </span>
          Your API keys are stored in your browser&rsquo;s local storage. Do not use this on a shared or
          public computer.
        </p>
        <p className="settings-warning-copy">
          Use a personal key with spending limits. Your provider may charge for AI requests.
        </p>
      </div>

      <form className="settings-form" onSubmit={save} noValidate>
        <section className="panel settings-card settings-main" aria-labelledby="settings-llm-title">
          <div className="settings-card-header">
            <h2 className="settings-card-title" id="settings-llm-title">
              AI &amp; workspace
            </h2>
            <span className={aiOnline ? 'settings-chip is-online' : 'settings-chip'}>
              {aiOnline ? 'AI TOOLS ONLINE' : 'AI TOOLS OFFLINE'}
            </span>
          </div>
          <p className="settings-copy">Bring your own key to power quizzes and summaries.</p>

          <div className="settings-card-columns">
            <div className="settings-card-column">
              <label className="settings-label" htmlFor="settings-openai-key">
                ChatGPT (OpenAI) API key
              </label>
              <SecretInput
                id="settings-openai-key"
                label="ChatGPT API key"
                value={form.openaiApiKey}
                syncKey={syncKey}
                placeholder={serverProviders?.openai ? 'Uses the server .env key when blank' : 'sk-...'}
                onChange={(value) => update('openaiApiKey', value)}
              />

              <label className="settings-label" htmlFor="settings-anthropic-key">
                Claude (Anthropic) API key
              </label>
              <SecretInput
                id="settings-anthropic-key"
                label="Claude API key"
                value={form.anthropicApiKey}
                syncKey={syncKey}
                placeholder={serverProviders?.anthropic ? 'Uses the server .env key when blank' : 'sk-ant-...'}
                onChange={(value) => update('anthropicApiKey', value)}
              />

              <div className="settings-divider" />
              <div className="settings-label-row">
                <span className="settings-label">Custom models</span>
                <span className="caption">OpenAI-compatible APIs</span>
              </div>
              {form.customModels.length === 0 ? (
                <p className="settings-hint">No custom models added yet.</p>
              ) : (
                <ul className="custom-model-list" aria-label="Added custom models">
                  {form.customModels.map((item) => (
                    <li key={item.id} className="custom-model">
                      <span className="custom-model-text">
                        <span className="custom-model-name">{item.model}</span>
                        <span className="caption">
                          from {customModelSource(item.baseUrl)} · {item.apiKey ? 'key saved' : 'no key'}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="settings-button is-danger custom-model-remove"
                        aria-label={`Remove ${item.model} from ${customModelSource(item.baseUrl)}`}
                        onClick={() => removeCustomModel(item.id)}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="custom-model-add">
                <label className="settings-label" htmlFor="settings-custom-url">
                  URL
                </label>
                <input
                  id="settings-custom-url"
                  className={draftUrlInvalid ? 'settings-input is-invalid' : 'settings-input'}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://api.example.com/v1"
                  value={draft.baseUrl}
                  aria-invalid={draftUrlInvalid}
                  onChange={(event) => updateDraft('baseUrl', event.target.value)}
                />
                <label className="settings-label" htmlFor="settings-custom-key">
                  API key
                </label>
                <SecretInput
                  id="settings-custom-key"
                  label="custom model API key"
                  value={draft.apiKey}
                  syncKey={draftSync}
                  placeholder="Leave blank if the server doesn't need one"
                  onChange={(value) => updateDraft('apiKey', value)}
                />
                <label className="settings-label" htmlFor="settings-custom-model">
                  Model name
                </label>
                <input
                  id="settings-custom-model"
                  className="settings-input"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="e.g. llama3.1:8b"
                  value={draft.model}
                  onChange={(event) => updateDraft('model', event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addCustomModel();
                    }
                  }}
                />
                <div className="settings-test-row">
                  <button type="button" className="settings-button" disabled={!canAddModel} onClick={addCustomModel}>
                    Add Model
                  </button>
                  <span className={draftError || draftUrlInvalid ? 'settings-hint is-error' : 'settings-hint'} role="status">
                    {draftError ||
                      (draftUrlInvalid
                        ? 'Enter a full URL starting with https:// or http://.'
                        : 'The base URL usually ends in /v1. Added models are saved right away.')}
                  </span>
                </div>
              </div>
            </div>

            <div className="settings-card-column">
              <label className="settings-label" htmlFor="settings-model">
                Model
              </label>
              <Select
                id="settings-model"
                value={form.llmModelOption}
                onChange={(event) => update('llmModelOption', event.target.value)}
              >
                {modelOptions.length === 0 && <option value="">No models available</option>}
                {modelOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Select>
              <p className="settings-hint">
                {modelOptions.length === 0
                  ? 'Add a ChatGPT or Claude API key, or a custom model, to choose a model.'
                  : 'Only models you have a key for, or have added, are listed.'}
              </p>

              <div className="settings-label-row">
                <label className="settings-label" htmlFor="settings-instructions">
                  Custom AI Instructions
                </label>
                <span className="caption">Optional</span>
              </div>
              <textarea
                id="settings-instructions"
                className={instructionsTooLong ? 'settings-input settings-textarea is-invalid' : 'settings-input settings-textarea'}
                placeholder={INSTRUCTIONS_PLACEHOLDER}
                value={form.customInstructions}
                aria-invalid={instructionsTooLong}
                aria-describedby="settings-instructions-count"
                onChange={(event) => update('customInstructions', event.target.value)}
              />
              <div className="settings-hint-row">
                <span className="settings-hint">Used for both Generate Quiz and Generate Summary.</span>
                <span
                  id="settings-instructions-count"
                  className={instructionsTooLong ? 'settings-hint is-error' : 'settings-hint'}
                >
                  {instructionsLength.toLocaleString('en-US')} / {MAX_INSTRUCTIONS.toLocaleString('en-US')}
                </span>
              </div>
              {instructionsTooLong && (
                <p className="settings-hint is-error" role="alert">
                  Instructions are over the {MAX_INSTRUCTIONS.toLocaleString('en-US')} character limit.
                  Shorten them to save.
                </p>
              )}

              <div className="settings-test-row">
                <button type="button" className="settings-button" disabled={!canTest} onClick={runTest}>
                  Test Connection
                </button>
                <span className={`settings-test-status is-${testState}`} role="status" aria-live="polite">
                  {testMessage}
                </span>
              </div>
              <p className="settings-hint settings-test-hint">Test your model before using AI generation.</p>

              <div className="settings-divider" />
              <div className="settings-toggle-row">
                <div>
                  <div className="settings-label" id="settings-autosave-label">
                    Autosave notes
                  </div>
                  <p className="settings-hint" id="settings-autosave-hint">
                    Keep your latest edits in this browser.
                  </p>
                </div>
                <label className="switch-row settings-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    className="switch-input"
                    checked={form.autosaveNotes}
                    aria-labelledby="settings-autosave-label"
                    aria-describedby="settings-autosave-hint"
                    onChange={() => update('autosaveNotes', !form.autosaveNotes)}
                  />
                  <span className="switch" aria-hidden="true" />
                </label>
              </div>

              <div className="settings-divider" />
              <div className="settings-label">Local data &amp; reset</div>
              <p className="settings-hint">Remove your saved keys, custom models and preferences.</p>
              <div className="settings-test-row">
                <button
                  type="button"
                  className="settings-button is-danger"
                  onClick={() => dialogRef.current?.showModal()}
                >
                  Clear Settings
                </button>
                <span className="caption">Confirmation required</span>
              </div>
            </div>
          </div>
        </section>

        <section className="panel settings-savebar">
          <div>
            <h2 className="settings-savebar-title">Your preferences, your workspace.</h2>
            <p className="settings-hint">
              {saveError || 'Saved locally on this device. No changes to your notes.'}
            </p>
          </div>
          <div className="settings-savebar-actions">
            <button type="button" className="settings-button" onClick={reload}>
              Cancel
            </button>
            <button type="submit" className="settings-button is-primary" disabled={!canSave}>
              Save Settings
            </button>
          </div>
        </section>
      </form>

      <p className="settings-footnote">
        Your notes and study materials stay unchanged when you update these preferences.
      </p>

      <dialog
        ref={dialogRef}
        className="settings-dialog"
        aria-labelledby="settings-dialog-title"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current.close();
        }}
      >
        <h2 className="settings-card-title" id="settings-dialog-title">
          Clear all settings?
        </h2>
        <p className="settings-copy">
          This removes your saved API keys, custom models, model choice, custom instructions, Canvas
          connection and preferences from this browser. Your notes and account are not affected.
        </p>
        <div className="settings-dialog-actions">
          <button type="button" className="settings-button" onClick={() => dialogRef.current?.close()}>
            Cancel
          </button>
          <button type="button" className="settings-button is-danger-filled" onClick={confirmClear}>
            Clear Settings
          </button>
        </div>
      </dialog>

      {toast && (
        <div className="toast" role="status">
          <span aria-hidden="true">✓ </span>
          {toast}
        </div>
      )}
    </>
  );
}
