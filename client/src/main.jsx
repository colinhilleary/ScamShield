import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';

import App from './App.jsx';
import { AuthProvider } from './auth/AuthContext.jsx';
// Self-hosted fonts (no third-party requests): Public Sans for reading, Source Serif 4 for headings.
import '@fontsource-variable/public-sans';
import '@fontsource-variable/source-serif-4';
import './styles/site.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
