import { useEffect, useState } from 'react'

interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function standalone() {
  return matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function useInstall() {
  const [prompt, setPrompt] = useState<InstallPrompt>()
  const [installed, setInstalled] = useState(standalone)
  useEffect(() => {
    const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt) }
    const onInstalled = () => { setInstalled(true); setPrompt(undefined) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])
  return {
    canInstall: Boolean(prompt),
    installed,
    async install() {
      if (!prompt) return
      setPrompt(undefined)
      const result = await prompt.prompt()
      if (result.outcome === 'accepted') setInstalled(true)
    },
  }
}
