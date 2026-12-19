import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/geist-mono/wght.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/home.css';
import './styles/graph.css';
import './styles/gate.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { useStore } from './app/store';
import { initBackend } from './lib/backend';

const root = createRoot(document.getElementById('root')!);

initBackend()
  .then(async (backend) => {
    // The window starts hidden so it never shows an unstyled frame.
    void backend.showWindow();
    await backend.onClose(() => useStore.getState().flush());
    await backend.onQuickCapture(() => {
      if (useStore.getState().phase === 'ready') useStore.getState().setCaptureOpen(true);
    });
    await useStore.getState().boot();
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  })
  .catch((error: unknown) => {
    root.render(<p style={{ padding: 24 }}>Nodara could not start: {String(error)}</p>);
  });
