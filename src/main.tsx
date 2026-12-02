import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './styles/global.css';
import { App } from './App';
// After App: the page stylesheets it pulls in must come first, so the phone overrides win at equal specificity.
import './styles/mobile.css';
import './styles/titleStyle.css';
import './styles/motion.css';
import './styles/pressMotion.css';
import './styles/boxMotion.css';
import { initBoxMotion } from './lib/motion/boxMotion';
import { initPressMotion } from './lib/motion/pressMotion';
import { initFatalCache } from './lib/fatal/fatalCache';
import { initUserData } from './lib/storage/userData';
import { IS_WEB } from './lib/platform/platform';
import { startCloudSync } from './lib/sync/syncRuntime';
import { browserStorage } from './lib/storage/browserStorage';
import { applyTheme, readThemePreference } from './lib/theme/themePreference';

// theme-boot.js already set html[data-theme] before the first paint; this also tints the theme-color meta tag.
applyTheme(readThemePreference(browserStorage()));
initPressMotion();
initBoxMotion();

// The PWA keeps the app shell and the data for offline use (web/sw.template.js, emitted by vite.web.config.ts).
if (IS_WEB && 'serviceWorker' in navigator) {
  // A new version of the app takes over: reload once so the page and the cached shell match.
  const hadController = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) window.location.reload(); });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err: unknown) => console.error('No se pudo registrar el service worker:', err));
  });
}

// The saved choices are read before the first render, so the hooks start from them (see lib/userData).
// The squads the app computed earlier (desktop: userData/fatal-squads-cache.json) are loaded at the same time.
void Promise.all([initUserData(), initFatalCache()]).finally(() => {
  // Cloud sync (see lib/cloudSync): starts in the background; values from the cloud reach the hooks live.
  startCloudSync();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
