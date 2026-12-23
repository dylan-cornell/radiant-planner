/// <reference types="vite/client" />
import { useState, useEffect } from 'react'

type Prompt = Event & { prompt: () => Promise<void> }
let install: Prompt | undefined
let status = 'Offline access unavailable'
const update = () => window.dispatchEvent(new Event('planner-status'))
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  install = e as Prompt
  update()
})
window.addEventListener('appinstalled', () => {
  install = undefined
  update()
})
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  status = 'Preparing offline access…'
  navigator.serviceWorker
    .register(import.meta.env.BASE_URL + 'sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      status = 'Ready offline'
      update()
    })
    .catch(() => {
      status = 'Could not confirm offline access. Reopen while connected.'
      update()
    })
}
export function OfflineStatus() {
  const [, refresh] = useState(0)
  useEffect(() => {
    const redraw = () => refresh((i) => i + 1)
    window.addEventListener('planner-status', redraw)
    return () => window.removeEventListener('planner-status', redraw)
  }, [])
  return (
    <>
      <h3>{status} · v1.3.10</h3>
      {!matchMedia('(display-mode: standalone)').matches &&
        (install ? (
          <button
            onClick={async () => {
              await install?.prompt()
              install = undefined
              update()
            }}
          >
            Install planner
          </button>
        ) : (
          <p>
            On iPhone or iPad, use Share → Add to Home Screen in Safari. On Android, choose Install app
            in the browser menu. Export a backup before switching apps or browsers.
          </p>
        ))}
    </>
  )
}
