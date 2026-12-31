import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-700.css';
import '@fontsource/amiri/arabic-400.css';
import '@fontsource/amiri/arabic-700.css';
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/common/ErrorBoundary'
import { Splash } from './components/Splash'
import { LabNetworkNotice } from './components/LabNetworkNotice'
import { applyTheme, getTheme } from './services/theme'
import { arrive } from './services/labNetwork'

// The sign-in and settings that came along from the other address first: everything below reads them.
void arrive().then(() => {
  applyTheme(getTheme())

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
      <LabNetworkNotice />
      <Splash />
    </StrictMode>,
  )
})
