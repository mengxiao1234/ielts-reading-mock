import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { installDesktopStorage } from './lib/desktop'
import './styles/tokens.css'
import './styles/base.css'
import './styles/app.css'
import './styles/views.css'

/**
 * Must run before the first render: `usePersistentState` reads storage inside a
 * `useState` initialiser, and in the desktop build the truth lives in
 * `storage.json` (see `electron/store.cjs`) rather than in `localStorage`.
 * In a browser this is a no-op.
 */
const desktopStorage = installDesktopStorage()
if (desktopStorage.installed || desktopStorage.error) {
  // Handy for support ("where is my progress?") and for the packaged-app smoke test.
  ;(window as unknown as { __ieltsDesktopStorage?: unknown }).__ieltsDesktopStorage =
    desktopStorage
}

const container = document.getElementById('root')
if (!container) {
  throw new Error('Root container #root was not found in index.html')
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
