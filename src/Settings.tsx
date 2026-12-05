import { useEffect, useState } from 'react'
import { Modal } from './ui'
import type { useInstall } from './install'

export type InfoPanel = 'settings' | 'privacy' | 'guide'
type Theme = 'system' | 'light' | 'dark'

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : JSON.parse(value) as T
  } catch { return fallback }
}

export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch { return false }
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => readLocal('partpile-theme', 'system'))
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    writeLocal('partpile-theme', theme)
  }, [theme])
  return { theme, setTheme }
}

export function SettingsPanel({ panel, onPanel, theme, setTheme, installation }: {
  panel: InfoPanel; onPanel: (panel: InfoPanel | null) => void; theme: Theme; setTheme: (theme: Theme) => void
  installation: ReturnType<typeof useInstall>
}) {
  const [installHelp, setInstallHelp] = useState(false)
  const title = { settings: 'Settings', privacy: 'Privacy Policy', guide: 'How to use' }[panel]
  return <Modal title={title} onClose={() => onPanel(null)} wide={panel !== 'settings'}>
    {panel === 'settings' ? <div className="modal-content">
      <label>Appearance<select value={theme} onChange={event => setTheme(event.target.value as Theme)}>
        <option value="system">Use device setting</option><option value="light">Light</option><option value="dark">Dark</option>
      </select></label>
      <section className="tool-section">
        <h3>Install Partpile</h3>
        {installation.installed ? <p className="tool-hint">Partpile is installed.</p> :
          <button className="button primary" onClick={() => {
            if (installation.canInstall) void installation.install().catch(() => setInstallHelp(true))
            else setInstallHelp(!installHelp)
          }}>Install Partpile</button>}
        {installHelp && <p className="tool-hint">On iPhone or iPad, open Partpile in Safari and choose Share → Add to Home Screen. On Android or desktop, look for Install in Chrome or Edge’s browser menu.</p>}
      </section>
      <div className="button-row">
        <button className="button secondary" onClick={() => onPanel('guide')}>How to use</button>
        <button className="button secondary" onClick={() => onPanel('privacy')}>Privacy Policy</button>
      </div>
    </div> : <div className="modal-content help-content">
      {panel === 'privacy' ? <>
        <section><h3>Account and project data</h3><p>Google and Firebase Authentication provide sign-in and your account profile. Partpile stores project names, member names, assignments, drafts, PDFs, comments, sources, and chat in Firebase. Vercel hosts the website.</p></section>
        <section><h3>Who can see shared work</h3><p>Project members can see shared project content. Anyone with a current invite link can attempt to join after signing in. External links keep the sharing permissions of their original service.</p></section>
        <section><h3>On this device</h3><p>Unsent draft text, appearance preferences, and read notification markers are stored in this browser. Draft autosave is per browser and per account. Submitted drafts and files are stored in the group workspace.</p></section>
        <section><h3>Managing access and content</h3><p>Owners can reset invites, remove members, archive projects, or move them to Trash. Trash keeps the project available for restoration. You can remove your own chat messages. For help with project access or shared content, contact your project owner.</p></section>
        <section><h3>Downloaded backups</h3><p>Project backups contain research text, sources, and attached PDFs. Keep the ZIP private and share it only with people who should have access to the work.</p></section>
        <section><h3>What to share</h3><p>Keep messages and files related to schoolwork. Avoid posting passwords, student IDs, private contact details, or confidential records.</p></section>
      </> : <ol>
        <li>Sign in with Google. Open the menu to create a project or join with an invite.</li>
        <li>Use the Research paper template or add your own parts. Assign members, set deadlines, and add checklist items.</li>
        <li>Open a part to submit text, a link, or a PDF. Use draft comments to give feedback on specific paragraphs.</li>
        <li>Use Chat for group updates, Defense for speaking assignments, and Meetings for notes and action items.</li>
        <li>Add sources and check references before building and exporting the approved paper to Word.</li>
        <li>Open My Work to view your assignments across projects. Use Search inside a project to find its drafts, notes, sources, and recent chat messages.</li>
        <li>From Settings, install Partpile. Shared work still needs an internet connection.</li>
      </ol>}
      <button className="button secondary" onClick={() => onPanel('settings')}>Back to settings</button>
    </div>}
  </Modal>
}
