import { StrictMode } from 'react'; import { createRoot } from 'react-dom/client';
import '@fontsource/old-standard-tt/400.css'; import '@fontsource/atkinson-hyperlegible/400.css'; import '@fontsource/atkinson-hyperlegible/700.css'; import './ui/styles.css';
import { App } from './ui/App'; import { store } from './store';
store.load().finally(() => createRoot(document.getElementById('app')!).render(<StrictMode><App /></StrictMode>));
