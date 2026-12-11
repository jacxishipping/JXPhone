import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Prevent third-party browser extensions (e.g. MetaMask inpage.js) from
// surfacing unhandled extension rejections as application errors.
function isExtensionNoise(reason: unknown, filename?: string): boolean {
  if (filename && /^(chrome|moz|safari-web)-extension:\/\//i.test(filename)) {
    return true;
  }
  const stack =
    reason && typeof reason === 'object' && 'stack' in reason && typeof reason.stack === 'string'
      ? reason.stack
      : '';
  const message =
    reason && typeof reason === 'object' && 'message' in reason && typeof reason.message === 'string'
      ? reason.message
      : typeof reason === 'string'
        ? reason
        : '';
  return (
    /^(chrome|moz|safari-web)-extension:\/\//i.test(stack) ||
    stack.includes('chrome-extension://') ||
    /Failed to connect to MetaMask/i.test(message)
  );
}

window.addEventListener(
  'unhandledrejection',
  (event) => {
    if (isExtensionNoise(event.reason)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);

window.addEventListener(
  'error',
  (event) => {
    if (isExtensionNoise(event.error ?? event.message, event.filename)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);

createRoot(document.getElementById('root')!).render(<App />);
