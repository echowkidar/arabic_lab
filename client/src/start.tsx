import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/amiri/arabic-700.css';
import './start.css'
import { Splash } from './components/Splash'

// The start screen inside the desktop app (built by vite.start.config.ts): it plays without a network, over the
// window in which the app is being loaded. electron/main.cjs takes it away when it is over.
const lang = new URLSearchParams(window.location.search).get('lang')
try { localStorage.setItem('arabic_lab_lang', lang ?? 'en') } catch { /* English then */ }

const over = () => (window as unknown as { electronAPI?: { startFilmOver?: () => void } }).electronAPI?.startFilmOver?.()

createRoot(document.getElementById('root')!).render(<Splash onGone={over} />)
