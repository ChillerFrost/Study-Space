// Light / dark theme. The saved Settings › Appearance choice is applied on start and whenever
// settings change; the Settings page can preview an unsaved choice with previewTheme().
import { SETTINGS_CHANGED_EVENT, loadSettings } from './settings.js';

const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
let preview = null;

function setTheme(appearance) {
  const dark = appearance === 'dark' || (appearance === 'system' && Boolean(darkQuery?.matches));
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function applyCurrent() {
  setTheme(preview ?? loadSettings().appearance);
}

// BUG-06: show an appearance as soon as it is picked, before Save.
export function previewTheme(appearance) {
  preview = appearance;
  applyCurrent();
}

// Drop any unsaved preview and go back to the saved appearance.
export function restoreSavedTheme() {
  preview = null;
  applyCurrent();
}

export function startTheme() {
  applyCurrent();
  // Saving or clearing settings makes the stored value the truth again.
  window.addEventListener(SETTINGS_CHANGED_EVENT, restoreSavedTheme);
  darkQuery?.addEventListener?.('change', applyCurrent);
}
