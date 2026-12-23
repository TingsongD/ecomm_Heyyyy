import './fonts.css';
import './styles.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { isNative, loadToken, startNative } from './native.js';

const root = createRoot(document.getElementById('root'));

// The dashboard is its own download, so visitors do not carry it, and it is left out of the phone apps altogether.
if (import.meta.env.MODE !== 'app' && !isNative && location.pathname.startsWith('/admin')) {
  import('./Admin.jsx').then(({ default: Admin }) => root.render(<Admin />));
} else {
  startNative();
  // The apps restore their sign-in before the first call to the server.
  loadToken().catch(() => {}).finally(() => root.render(<App />));
}
