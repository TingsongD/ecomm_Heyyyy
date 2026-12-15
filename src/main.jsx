import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import '@fontsource/outfit/700.css';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/700.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Admin from './Admin.jsx';
import { isNative, loadToken, startNative } from './native.js';
import './styles.css';

// The apps restore their sign-in before the first call to the server.
Promise.all([loadToken(), startNative()]).catch(() => {}).finally(() => {
  createRoot(document.getElementById('root')).render(!isNative && location.pathname.startsWith('/admin') ? <Admin /> : <App />);
});
