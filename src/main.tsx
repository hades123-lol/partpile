import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import './style.css'
import { App } from './App'

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Partpile install setup failed', error))
  })
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
