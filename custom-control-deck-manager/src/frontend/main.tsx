import { resolveLanguage, setLanguage, t } from '../shared/language.ts';
import { Deck } from "./scenes/deck.tsx";
import "./deck.css";
import { createRoot } from 'react-dom/client';
import { createDi } from './core/di/di.ts';
import { DiProvider } from './core/di/diProvider.tsx';

const saved = localStorage.getItem('language');
const language = setLanguage(resolveLanguage(saved));
document.documentElement.lang = language;
const di = createDi();
let disposed = false;
let root: ReturnType<typeof createRoot> | undefined;
const release = () => {
  disposed = true;
  root?.unmount();
  window.removeEventListener('pagehide', release);
  void di.lifecycle.dispose().catch(() => { console.error(t('Could not release interface resources.')); });
};
window.addEventListener('pagehide', release);
import.meta.hot?.dispose(release);
try {
  await di.lifecycle.initialize();
  if (!disposed) {
    const container = document.getElementById('root');
    if (!container) throw new Error(t('Missing render target.'));
    root = createRoot(container);
    root.render(<DiProvider di={di}><Deck initialLanguage={language} /></DiProvider>);
  }
} catch {
  release();
  console.error(t('Could not start the interface.'));
}
