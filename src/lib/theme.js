// Light / dark theme. The saved Settings › Appearance choice is applied on start and whenever
// settings change (the Settings page saves the appearance as soon as it is picked).
import { SETTINGS_CHANGED_EVENT, loadSettings } from './settings.js';

const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');

function applyCurrent() {
  const { appearance } = loadSettings();
  const dark = appearance === 'dark' || (appearance === 'system' && Boolean(darkQuery?.matches));
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export function startTheme() {
  applyCurrent();
  window.addEventListener(SETTINGS_CHANGED_EVENT, applyCurrent);
  darkQuery?.addEventListener?.('change', applyCurrent);
}
