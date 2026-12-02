import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

registerSW({
  immediate: false,
  onNeedRefresh() {
    // Do not auto-reload while user is capturing or uploading photos
  },
  onOfflineReady() {
    // Offline cache ready silently
  },
});

createRoot(document.getElementById('root')!).render(<App />);
