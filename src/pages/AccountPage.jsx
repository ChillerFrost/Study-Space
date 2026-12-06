import { useEffect, useState } from 'react';
import PageHeader from '../components/PageHeader.jsx';
import SecretInput from '../components/SecretInput.jsx';
import { useSession } from '../lib/session.js';
import { SETTINGS_CHANGED_EVENT, loadSettings, saveSettingsFields } from '../lib/settings.js';
import { fetchConnectionStatus } from '../services/api.js';
import { changePassword } from '../services/auth.js';

const APPEARANCE_OPTIONS = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

const MIN_PASSWORD_LENGTH = 8;
const EMPTY_PASSWORDS = { current: '', next: '', confirm: '' };

// Settings › Account: who is signed in, and changing the password (online accounts only).
function PasswordForm() {
  const [passwords, setPasswords] = useState(EMPTY_PASSWORDS);
  const [state, setState] = useState({ status: 'idle', message: '' });

  const tooShort = passwords.next.length > 0 && passwords.next.length < MIN_PASSWORD_LENGTH;
  const mismatch = passwords.confirm.length > 0 && passwords.confirm !== passwords.next;
  const canSubmit =
    passwords.current && passwords.next.length >= MIN_PASSWORD_LENGTH && passwords.confirm === passwords.next && state.status !== 'saving';

  const set = (key, value) => {
    setPasswords((current) => ({ ...current, [key]: value }));
    if (state.status !== 'saving') setState({ status: 'idle', message: '' });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    setState({ status: 'saving', message: 'Changing password...' });
    try {
      await changePassword(passwords.current, passwords.next);
      setPasswords(EMPTY_PASSWORDS);
      setState({ status: 'done', message: 'Password changed. Other devices were signed out.' });
    } catch (error) {
      setState({ status: 'error', message: error.message || 'Could not change your password.' });
    }
  };

  return (
    <form className="settings-password" onSubmit={submit} noValidate>
      <div className="settings-label">Change password</div>
      <label className="visually-hidden" htmlFor="settings-password-current">
        Current password
      </label>
      <input
        id="settings-password-current"
        type="password"
        className="settings-input"
        autoComplete="current-password"
        placeholder="Current password"
        value={passwords.current}
        onChange={(event) => set('current', event.target.value)}
      />
      <label className="visually-hidden" htmlFor="settings-password-new">
        New password
      </label>
      <input
        id="settings-password-new"
        type="password"
        className={tooShort ? 'settings-input is-invalid' : 'settings-input'}
        autoComplete="new-password"
        placeholder={`New password (at least ${MIN_PASSWORD_LENGTH} characters)`}
        value={passwords.next}
        aria-invalid={tooShort}
        onChange={(event) => set('next', event.target.value)}
      />
      <label className="visually-hidden" htmlFor="settings-password-confirm">
        Confirm new password
      </label>
      <input
        id="settings-password-confirm"
        type="password"
        className={mismatch ? 'settings-input is-invalid' : 'settings-input'}
        autoComplete="new-password"
        placeholder="Confirm new password"
        value={passwords.confirm}
        aria-invalid={mismatch}
        onChange={(event) => set('confirm', event.target.value)}
      />
      <div className="settings-test-row">
        <button type="submit" className="settings-button" disabled={!canSubmit}>
          Change Password
        </button>
        <span
          className={state.status === 'error' || mismatch ? 'settings-hint is-error' : 'settings-hint'}
          role="status"
          aria-live="polite"
        >
          {mismatch ? 'The new passwords don’t match.' : state.message}
        </span>
      </div>
    </form>
  );
}

function canvasFields(settings) {
  return { canvasBaseUrl: settings.canvasBaseUrl, canvasToken: settings.canvasToken };
}

// The Account tab: who is signed in, password, theme and the Canvas connection.
export default function AccountPage() {
  const { session, signOut } = useSession();
  const isOnline = session?.mode === 'online';
  const [appearance, setAppearance] = useState(() => loadSettings().appearance);
  const [canvas, setCanvas] = useState(() => canvasFields(loadSettings()));
  const [canvasSync, setCanvasSync] = useState(0);
  const [canvasMessage, setCanvasMessage] = useState({ error: false, text: '' });
  // What the server uses when no URL is saved here: { baseUrl from .env, connected }.
  const [server, setServer] = useState({ baseUrl: '', connected: false });
  const savedBaseUrl = loadSettings().canvasBaseUrl;
  const currentBaseUrl = savedBaseUrl || server.baseUrl;

  useEffect(() => {
    let cancelled = false;
    const check = () =>
      fetchConnectionStatus().then((status) => {
        if (!cancelled) setServer({ baseUrl: status.canvasBaseUrl, connected: status.canvas });
      });
    check();
    window.addEventListener(SETTINGS_CHANGED_EVENT, check);
    return () => {
      cancelled = true;
      window.removeEventListener(SETTINGS_CHANGED_EVENT, check);
    };
  }, []);

  // Settings › Clear Settings (or another tab) changed what is stored: show it here too.
  useEffect(() => {
    const onChange = (event) => {
      const settings = loadSettings();
      setAppearance(settings.appearance);
      if (event.detail?.cleared) {
        setCanvas(canvasFields(settings));
        setCanvasSync((key) => key + 1);
      }
    };
    window.addEventListener(SETTINGS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, onChange);
  }, []);

  const changeAppearance = (value) => {
    setAppearance(value);
    saveSettingsFields({ appearance: value });
  };

  const updateCanvas = (key, value) => {
    setCanvas((current) => ({ ...current, [key]: value }));
    setCanvasMessage({ error: false, text: '' });
  };

  const saveCanvas = (event) => {
    event.preventDefault();
    const saved = saveSettingsFields(canvas);
    setCanvasMessage(
      saved
        ? { error: false, text: 'Canvas connection saved.' }
        : { error: true, text: 'Could not save. Browser storage is blocked or full.' },
    );
  };

  return (
    <>
      <PageHeader title="Account" description="Your sign-in, theme and Canvas connection." tag="ACCOUNT" />

      <div className="account-layout">
        <section className="panel settings-card" aria-labelledby="account-user-title">
          <h2 className="settings-card-title" id="account-user-title">
            Sign-in
          </h2>
          <div className="settings-label">Email</div>
          <p className="settings-account-email">{isOnline ? session.email : 'Not signed in (working offline)'}</p>
          <p className="settings-hint">
            {isOnline
              ? `Notes save to ${session.saveTo === 'cloud' ? 'your account (cloud)' : 'this computer (local)'}.`
              : 'Notes save only to this computer.'}
          </p>
          {isOnline && <PasswordForm />}
          <button type="button" className="settings-button settings-account-button" onClick={signOut}>
            {isOnline ? 'Sign out' : 'Sign in or create an account'}
          </button>
        </section>

        <div className="account-column">
          <section className="panel settings-card" aria-labelledby="account-appearance-title">
            <h2 className="settings-card-title" id="account-appearance-title">
              Appearance
            </h2>
            <fieldset className="settings-fieldset">
              <legend className="visually-hidden">Theme</legend>
              <div className="segmented">
                {APPEARANCE_OPTIONS.map((option) => (
                  <label
                    key={option.id}
                    className={appearance === option.id ? 'segmented-option is-selected' : 'segmented-option'}
                  >
                    <input
                      type="radio"
                      name="appearance"
                      className="visually-hidden"
                      checked={appearance === option.id}
                      onChange={() => changeAppearance(option.id)}
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="settings-hint">Applies to every page right away.</p>
          </section>

          <form className="panel settings-card" aria-labelledby="account-canvas-title" onSubmit={saveCanvas} noValidate>
            <h2 className="settings-card-title" id="account-canvas-title">
              Canvas connection
            </h2>
            <p className="settings-copy">
              Create a token in Canvas under Account &rsaquo; Settings &rsaquo; New Access Token.
            </p>
            <label className="settings-label" htmlFor="account-canvas-url">
              Canvas base URL
            </label>
            <input
              id="account-canvas-url"
              className="settings-input"
              autoComplete="off"
              spellCheck={false}
              placeholder={server.baseUrl || 'https://yourschool.instructure.com/api/v1'}
              value={canvas.canvasBaseUrl}
              aria-describedby="account-canvas-current"
              onChange={(event) => updateCanvas('canvasBaseUrl', event.target.value)}
            />
            <p className="settings-hint" id="account-canvas-current">
              {currentBaseUrl ? (
                <>
                  Current: <strong className="account-canvas-url">{currentBaseUrl}</strong>
                  {savedBaseUrl ? ' (saved here)' : ' (from the server .env)'}
                  {server.connected ? ' · Connected' : ' · Not connected'}
                </>
              ) : (
                'No Canvas URL is set yet.'
              )}
            </p>
            <label className="settings-label" htmlFor="account-canvas-token">
              Canvas API token
            </label>
            <SecretInput
              id="account-canvas-token"
              label="Canvas token"
              value={canvas.canvasToken}
              syncKey={canvasSync}
              placeholder="Uses the server .env value when blank"
              onChange={(value) => updateCanvas('canvasToken', value)}
            />
            <div className="settings-test-row">
              <button type="submit" className="settings-button is-primary">
                Save Canvas Connection
              </button>
              <span className={canvasMessage.error ? 'settings-hint is-error' : 'settings-hint'} role="status">
                {canvasMessage.text}
              </span>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
