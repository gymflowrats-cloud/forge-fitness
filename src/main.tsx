import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/index.css';
import App from './App';
import { restoreLook, setTheme } from './lib/theme';
import { captureAuthReturn } from './services/authReturn';
import { handleAuthRedirect } from './services/googleHealth';
import { ACTIVE_KEY, activeDbName, db } from './db/db';
import { captureInstallPrompt } from './lib/install';

// Returning from account sign-in or an email link? Take it out of the address before anything else reads it.
captureAuthReturn();
// Returning from connecting Fitbit? Store the token and clean the URL before the router reads it.
handleAuthRedirect();

// Another tab changed account: follow it, so this one can't keep showing or changing the previous person's data.
window.addEventListener('storage', (e) => {
  if (e.key === ACTIVE_KEY && activeDbName() !== db.name) location.reload();
});

setTheme('system');
restoreLook();
captureInstallPrompt();

// Ask iOS/Chrome to keep our IndexedDB around (best effort).
if (navigator.storage?.persist) {
  navigator.storage.persisted().then((p) => (p ? null : navigator.storage.persist())).catch(() => {});
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
