import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initLandingAuthBridge} from './lib/landingAuth';

if (
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  (window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1')
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', {scope: '/'}).catch(() => {
      // Ignore service worker registration errors in unsupported preview contexts
    });
  });
}

initLandingAuthBridge();
createRoot(document.getElementById('root')!).render(<App />);
