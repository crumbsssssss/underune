import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/outfit';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/pages.css';
import { App } from './App';
import { bootstrap, useApp } from './store';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

bootstrap().catch((err) => {
  console.error('Underune failed to start', err);
  useApp.getState().toast('error', 'Underune could not finish starting', String(err?.message ?? err));
});
/* Made by Crumbs + 21kid */
