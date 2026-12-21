import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import './index.css'
import {
  API_BASE_URL,
  PUBLIC_PATHS,
  SESSION_INVALID_DETAIL,
  clearSession,
  isSignedIn,
  refreshSession,
  removeLegacySession,
  setLoginNotice,
} from './utils/session'

const apiOrigin = new URL(API_BASE_URL, window.location.href).origin
const onPublicPage = () => PUBLIC_PATHS.some((path) => path.test(window.location.pathname))

const requestUrl = (input) => {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url
    return new URL(raw, window.location.href)
  } catch {
    return null
  }
}

const goToLogin = (notice) => {
  clearSession()
  setLoginNotice(notice)
  if (!/^\/(login)?$/.test(window.location.pathname)) {
    window.location.assign('/login')
  }
}

// Every call to our API carries the login cookie, so the login works in every tab.
const originalFetch = window.fetch.bind(window)
window.fetch = async (input, init = {}) => {
  const url = requestUrl(input)
  const toApi = url?.origin === apiOrigin
  const options = toApi && !init.credentials ? { ...init, credentials: 'include' } : init
  const response = await originalFetch(input, options)

  if (toApi && (response.status === 401 || response.status === 403)) {
    const detail = await response.clone().json().then(data => data?.detail).catch(() => null)
    if (response.status === 403 && detail === 'User account is inactive' && isSignedIn()) {
      goToLogin('Your account is inactive. Please contact your admin.')
    } else if (
      response.status === 401
      && detail === SESSION_INVALID_DETAIL
      && !url.pathname.endsWith('/auth/me')
      && !onPublicPage()
    ) {
      goToLogin(isSignedIn() ? 'Your session has expired. Please sign in again.' : '')
    }
  }
  return response
}

// Signing in or out in one tab updates the others
window.addEventListener('storage', (event) => {
  if (event.key !== 'hirex.session' && event.key !== null) return
  if (!isSignedIn() && !onPublicPage()) {
    window.location.assign('/login')
  } else if (isSignedIn() && /^\/(login)?$/.test(window.location.pathname)) {
    window.location.assign('/dashboard')
  }
})

removeLegacySession()
// Confirm this tab's login with the backend (picks up the cookie from other tabs)
if (!onPublicPage()) {
  refreshSession().then((session) => {
    if (!session && !/^\/(login|register)?$/.test(window.location.pathname)) {
      window.location.assign('/login')
    }
  })
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
