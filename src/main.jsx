import './fonts.css';
import './styles.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Support from './Support.jsx';
import { isNative, loadToken, startNative, hideSplash } from './native.js';

const root = createRoot(document.getElementById('root'));

// The dashboard is its own download, so visitors do not carry it, and it is left out of the phone apps altogether.
if (import.meta.env.MODE !== 'app' && !isNative && location.pathname.startsWith('/admin')) {
  import('./Admin.jsx').then(({ default: Admin }) => root.render(<Admin />));
} else {
  startNative();
  // The apps restore their sign-in before the first call to the server.
  const restore = () => loadToken().then(() => root.render(<App />)).catch(() => {
    hideSplash();
    root.render(<main className="onboard"><section className="onboard-card">
      <p>Could not read your saved sign-in. Your profile has not been replaced.</p>
      <button className="btn primary" onClick={restore}>Try again</button>
      <Support />
    </section></main>);
  });
  restore();
}
