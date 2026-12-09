import './index.css';
import './lib/leaflet-setup';
import { ThemeProvider } from 'next-themes';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from './App';
import { GenesisRoot } from './lib/genesis';

const rootElement = document.getElementById('root')!;

createRoot(rootElement).render(
  <StrictMode>
    <GenesisRoot>
      <ThemeProvider
        attribute="class"
        defaultTheme="dark"
        enableSystem={false}
        disableTransitionOnChange
        storageKey="theme"
      >
        <App />
      </ThemeProvider>
    </GenesisRoot>
  </StrictMode>,
);
