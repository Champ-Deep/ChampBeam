import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { SessionScope } from './components/SessionScope'
import { Toaster } from './components/ui/sonner'
import { ConfirmProvider } from './components/ui/ConfirmDialog'
import App from './App'
import { initTheme } from './hooks/useTheme'
import { initPostHog } from './lib/posthog'
import './index.css'
import './workspace.css'
import './product-refresh.css'
import './components/org/org.css'

const hostname = window.location.hostname
if (hostname === 'lakeb2b.com' || hostname.endsWith('.lakeb2b.com')) {
  document.querySelector('link[rel="icon"][type="image/svg+xml"]')?.setAttribute('href', '/lakeb2b-favicon.svg')
  document.querySelector('link[rel="icon"][sizes]')?.setAttribute('href', '/lakeb2b-favicon.ico')
  document.querySelector('link[rel="apple-touch-icon"]')?.remove()
  document.title = 'LakeB2B Share'
}

// Theme the document before React mounts so the first paint is correct.
initTheme()

// Product analytics. A no-op unless VITE_POSTHOG_KEY is set at build time.
initPostHog()

// VITE_APP_MODE=intranet builds the invite-only, review-gated file transfer app instead of ChampBeam.
const INTRANET = import.meta.env.VITE_APP_MODE === 'intranet'
const IntranetApp = React.lazy(() => import('./intranet/IntranetApp'))

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root element missing')

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <SessionScope>
      <BrowserRouter>
        <ConfirmProvider>
          {INTRANET ? <React.Suspense fallback={<p role="status">Loading…</p>}><IntranetApp /></React.Suspense> : <App />}
        </ConfirmProvider>
        <Toaster position="top-right" duration={4000} />
      </BrowserRouter>
    </SessionScope>
  </React.StrictMode>,
)
