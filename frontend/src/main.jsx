import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import './index.css'

const originalFetch = window.fetch.bind(window)
window.fetch = async (...args) => {
  const response = await originalFetch(...args)
  if (response.status === 403 && sessionStorage.getItem('accessToken')) {
    const detail = await response.clone().json().then(data => data?.detail).catch(() => null)
    if (detail === 'User account is inactive') {
      sessionStorage.clear()
      sessionStorage.setItem('loginNotice', 'Your account is inactive. Please contact your admin.')
      window.location.assign('/login')
    }
  }
  return response
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
