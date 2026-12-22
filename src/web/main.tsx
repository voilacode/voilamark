import React from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider } from '@voilajsx/uikit/theme-provider';
import '@voilajsx/uikit/styles';
import './styles/index.css';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider theme="voilamark" mode="light" detectSystem={false} storageKey="vm-theme">
      <App />
    </ThemeProvider>
  </React.StrictMode>,
);
