import { useEffect, useRef, useState } from 'react'
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth'
import { Archive, ArrowRight, Briefcase, ClipboardList, FileText, FolderPlus, GraduationCap, Link2, LoaderCircle, LogOut, Menu, MessagesSquare, Plus, Settings, Trash2, X } from 'lucide-react'
import { auth, createProject, joinProject, setProjectDeleted, watchMembership, watchProject, watchProjects, type Project } from './data'
import { ActionForm, errorMessage, inviteCode, Logo, Modal, required, value } from './ui'
import { ProjectBoard } from './ProjectBoard'
import { SettingsPanel, useTheme, type InfoPanel } from './Settings'
import { useInstall } from './install'
import { MyWork } from './WorkTools'
import type { CollaborationView } from './Collaboration'

const projectSections = [
  { id: 'parts', title: 'Research parts', short: 'Parts', Icon: FileText },
  { id: 'chat', title: 'Chat', short: 'Chat', Icon: MessagesSquare },
  { id: 'defense', title: 'Defense', short: 'Defense', Icon: GraduationCap },
  { id: 'meetings', title: 'Meetings', short: 'Meetings', Icon: ClipboardList },
] as const

const pendingInvite = new URLSearchParams(location.search).get('join') ?? ''

export function App() {
  const [user, setUser] = useState<User | null | undefined>(auth ? undefined : null)
  const [info, setInfo] = useState<InfoPanel | null>(null)
  const theme = useTheme()
  const installation = useInstall()
  useEffect(() => auth ? onAuthStateChanged(auth, setUser) : undefined, [])
  if (!auth) return <main className="login glass">
    <Logo /><h1>Set up Partpile</h1><p>Connect Firebase to enable sign-in and shared research projects.</p>
  </main>
  if (user === undefined) return <main className="login glass"><Logo /><p role="status">Opening Partpile…</p></main>
  return <>
    {user ? <Workspace key={user.uid} user={user} onSettings={() => setInfo('settings')} /> : <SignIn onInfo={setInfo} />}
    {info && <SettingsPanel key={info} panel={info} onPanel={setInfo} {...theme} installation={installation} />}
  </>
}

function SignIn({ onInfo }: { onInfo: (panel: InfoPanel) => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function continueWithGoogle() {
    if (!auth || busy) return
    setMessage('')
    setBusy(true)
    try {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      await signInWithPopup(auth, provider)
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return <main className="login glass">
    <Logo />
    <h1>Sign in</h1>
    <p>{pendingInvite ? 'Sign in to accept your group’s invitation.' : 'Assign research parts, share drafts, and review them together.'}</p>
    <button className="button google-sign-in" type="button" disabled={busy} aria-busy={busy} onClick={() => void continueWithGoogle()}>
      {busy ? <LoaderCircle className="spin" size={18} aria-hidden="true" /> :
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
          <path fill="#4285f4" d="M43.61 24.46c0-1.36-.12-2.66-.35-3.92H24v7.43h11a9.4 9.4 0 0 1-4.08 6.15v5.1h6.61c3.86-3.56 6.08-8.8 6.08-14.76Z" />
          <path fill="#34a853" d="M24 44c5.51 0 10.13-1.83 13.51-4.78l-6.61-5.1a12.3 12.3 0 0 1-18.32-6.45H5.76v5.27A20 20 0 0 0 24 44Z" />
          <path fill="#fbbc05" d="M12.58 27.67a12 12 0 0 1 0-7.34v-5.27H5.76a20 20 0 0 0 0 17.88l6.82-5.27Z" />
          <path fill="#ea4335" d="M24 11.93c2.99 0 5.65 1.03 7.75 3.05l5.82-5.82A19.2 19.2 0 0 0 24 4 20 20 0 0 0 5.76 15.06l6.82 5.27A12 12 0 0 1 24 11.93Z" />
        </svg>}
      {busy ? 'Waiting for Google…' : 'Continue with Google'}
    </button>
    {message && <p className="error" role="alert">{message}</p>}
    <nav className="sign-in-links" aria-label="About Partpile">
      <button onClick={() => onInfo('guide')}>How to use</button>
      <button onClick={() => onInfo('privacy')}>Privacy Policy</button>
    </nav>
  </main>
}

function Workspace({ user, onSettings }: { user: User; onSettings: () => void }) {
  const [ids, setIds] = useState<string[]>()
  const [projects, setProjects] = useState<Record<string, Project | null>>({})
  const [revoked, setRevoked] = useState<string[]>([])
  const [selected, setSelected] = useState('')
  const [message, setMessage] = useState('')
  const [modal, setModal] = useState<'new' | 'join' | 'trash' | 'import' | null>(pendingInvite && new URLSearchParams(location.search).has('join') ? 'join' : null)
  const [workOpen, setWorkOpen] = useState(false)
  const [workTarget, setWorkTarget] = useState('')
  const [section, setSection] = useState<'parts' | CollaborationView>('parts')
  const [profile, setProfile] = useState(false)
  const [navigatorOpen, setNavigatorOpen] = useState(false)
  const navigator = useRef<HTMLDialogElement>(null)
  const projectMenu = useRef<HTMLButtonElement>(null)
  const availableIds = ids?.filter(id => !revoked.includes(id) && projects[id] !== null && !projects[id]?.deletedAt) ?? []
  const visibleIds = availableIds.filter(id => !projects[id]?.archivedAt)
  const archivedIds = availableIds.filter(id => projects[id]?.archivedAt)
  const trash = (ids ?? []).flatMap(id => {
    const item = projects[id]
    return item?.deletedAt && item.ownerId === user.uid ? [item] : []
  })
  const active = availableIds.includes(selected) ? selected : visibleIds[0] ?? archivedIds[0] ?? ''
  const project = projects[active]

  useEffect(() => watchProjects(user.uid, setIds, error => setMessage(errorMessage(error))), [user.uid])
  useEffect(() => active ? watchMembership(active, user.uid, () => {
    setRevoked(current => current.includes(active) ? current : [...current, active])
  }, error => setMessage(errorMessage(error))) : undefined, [active, user.uid])
  useEffect(() => {
    const watchers = ids?.map(id => watchProject(id, item => {
      setProjects(current => ({ ...current, [id]: item }))
    }, error => {
      if ('code' in error && error.code === 'permission-denied') setProjects(current => ({ ...current, [id]: null }))
      else setMessage(errorMessage(error))
    }))
    return () => watchers?.forEach(stop => stop())
  }, [ids])

  function closeProjectModal() {
    setModal(null)
    const url = new URL(location.href)
    url.searchParams.delete('join')
    if (url.href !== location.href) history.replaceState(null, '', url)
  }

  return <>
    <header className="app-header glass">
      <div className="header-start">
        <button ref={projectMenu} className="icon-button navigator-toggle" type="button" aria-label="Open project navigation"
          aria-haspopup="dialog" aria-controls="project-navigator" aria-expanded={navigatorOpen}
          onClick={() => {
            setProfile(false)
            navigator.current?.showModal()
            setNavigatorOpen(true)
          }}><Menu size={21} aria-hidden="true" /></button>
        <Logo />
      </div>
      <nav className="workspace-dock" aria-label="Workspace navigation">
        {project && projectSections.map(({ id, title, short, Icon }) => <button key={id} type="button" aria-label={title}
          aria-pressed={!workOpen && section === id} onClick={() => {
            if (workOpen || section !== id) window.scrollTo(0, 0)
            setSection(id)
            setWorkOpen(false)
            setWorkTarget('')
          }}><Icon size={19} aria-hidden="true" /> <span>{short}</span></button>)}
        <button type="button" aria-label="My Work" aria-pressed={workOpen} onClick={() => {
          window.scrollTo(0, 0)
          setWorkOpen(!workOpen)
          setWorkTarget('')
        }}>
          <Briefcase size={19} aria-hidden="true" /> <span>My Work</span>
        </button>
      </nav>
      <div className="header-actions">
        <button className="avatar" aria-label="Account" aria-expanded={profile} onClick={() => setProfile(current => !current)}>{(user.displayName || user.email || 'P').slice(0, 1).toUpperCase()}</button>
      </div>
      {profile && <div className="account-menu">
        <span>{user.displayName || user.email}</span>
        <button className="button secondary" onClick={() => { setProfile(false); onSettings() }}><Settings size={16} /> Settings</button>
        <button className="button secondary" onClick={() => { if (auth) void signOut(auth).catch(error => setMessage(errorMessage(error))) }}><LogOut size={16} /> Sign out</button>
      </div>}
    </header>
    <div className="workspace">
      <main className="main">
        {message && <p className="error" role="alert">{message}</p>}
        {workOpen ? <MyWork uid={user.uid} projects={visibleIds.flatMap(id => projects[id] ? [projects[id]] : [])} open={(id, part) => {
          setSelected(id)
          setSection('parts')
          setWorkTarget(part)
          setWorkOpen(false)
        }} /> : project ? <ProjectBoard key={project.id} project={project} uid={user.uid} initialPartId={workTarget}
          view={section} setView={setSection} /> :
          active || !ids ? !message && <p role="status">Loading projects…</p> :
            <section className="empty projects-empty glass">
              <FolderPlus size={29} aria-hidden="true" />
              <h1>Start a research project</h1>
              <p>Create a project to assign parts and collect drafts, or join your group with an invite.</p>
              <div className="button-row">
                <button className="button primary" onClick={() => setModal('new')}><Plus size={17} /> New project</button>
                <button className="button secondary" onClick={() => setModal('join')}>Join project <ArrowRight size={16} /></button>
              </div>
            </section>}
      </main>
    </div>
    <dialog id="project-navigator" className="project-drawer" aria-labelledby="project-navigator-title" ref={navigator}
      onClose={() => setNavigatorOpen(false)}
      onClick={event => { if (event.target === event.currentTarget) navigator.current?.close() }}>
      <div className="drawer-content">
        <header className="drawer-head">
          <h2 id="project-navigator-title">Projects</h2>
          <button className="icon-button" type="button" aria-label="Close project navigation" onClick={() => navigator.current?.close()}>
            <X size={19} aria-hidden="true" />
          </button>
        </header>
        <nav className="project-nav" aria-label="Your projects">
          <ul className="project-list" role="list">
            {[...visibleIds, ...archivedIds].map(id => projects[id] && <li key={id}>
              <button className="project-tab" aria-current={active === id ? 'page' : undefined}
                onClick={() => {
                  setSelected(id)
                  setSection('parts')
                  setWorkOpen(false)
                  setWorkTarget('')
                  navigator.current?.close()
                  projectMenu.current?.focus({ preventScroll: true })
                }}>{projects[id]?.archivedAt ? <Archive size={17} aria-hidden="true" /> : <FileText size={17} aria-hidden="true" />}
                  <span>{projects[id]?.title}{projects[id]?.archivedAt && <small className="archived-label">Archived</small>}</span>
                </button>
            </li>)}
          </ul>
        </nav>
        <div className="drawer-actions">
          <button className="button primary" type="button" onClick={() => { navigator.current?.close(); setModal('new') }}>
            <Plus size={17} aria-hidden="true" /> New project
          </button>
          <button className="button secondary" type="button" onClick={() => { navigator.current?.close(); setModal('join') }}>
            <Link2 size={17} aria-hidden="true" /> Join project
          </button>
          {trash.length > 0 && <button className="button secondary trash-button" type="button" onClick={() => {
            navigator.current?.close()
            setModal('trash')
          }}><Trash2 size={17} aria-hidden="true" /> Trash ({trash.length})</button>}
          <button className="button secondary trash-button" type="button" onClick={() => { navigator.current?.close(); onSettings() }}>
            <Settings size={17} aria-hidden="true" /> Settings
          </button>
          <button className="button secondary trash-button" type="button" onClick={() => { navigator.current?.close(); setModal('import') }}>
            Import project backup
          </button>
        </div>
      </div>
    </dialog>
    {modal === 'trash' && <Modal title="Project Trash" onClose={() => setModal(null)}>
      {trash.length ? <ul className="members trash-list">
        {trash.map(item => <li key={item.id}>
          <strong>{item.title}</strong>
          <ActionForm label="Restore" run={async () => { await setProjectDeleted(item.id, false); setSelected(item.id); setSection('parts'); setWorkOpen(false); setModal(null) }} />
        </li>)}
      </ul> : <p className="modal-content">Trash is empty.</p>}
    </Modal>}
    {modal === 'import' && <Modal title="Import project backup" onClose={() => setModal(null)}>
      <ActionForm label="Import as new project" run={async data => {
        const file = data.get('backup')
        if (!(file instanceof File) || !file.size) throw new Error('Choose a Partpile backup ZIP.')
        const { importBackup } = await import('./projectBackup')
        const id = await importBackup(user.uid, required(data, 'member', 'your display name'), file)
        setSelected(id)
        setSection('parts')
        setWorkOpen(false)
        setWorkTarget('')
        setModal(null)
      }}>
        <p className="tool-hint">The backup creates a separate project. Invite your group and assign the parts again after import.</p>
        <label>Backup ZIP<input type="file" name="backup" accept=".zip,application/zip" required /></label>
        <label>Your name in the copy<input name="member" maxLength={60} defaultValue={user.displayName ?? ''} required /></label>
      </ActionForm>
    </Modal>}
    {(modal === 'new' || modal === 'join') && <Modal title={modal === 'new' ? 'New project' : 'Join a project'} onClose={closeProjectModal}>
      <ActionForm label={modal === 'new' ? 'Create project' : 'Join project'} run={async data => {
        const name = required(data, 'member', 'your display name')
        const id = modal === 'new'
          ? await createProject(user.uid, name, required(data, 'title', 'a project name'), value(data, 'description'), value(data, 'template') === 'research')
          : await joinProject(user.uid, name, inviteCode(required(data, 'invite', 'an invite link or code')))
        setSelected(id)
        setSection('parts')
        setWorkOpen(false)
        setWorkTarget('')
        closeProjectModal()
      }}>
        {modal === 'new' ? <>
          <label>Project name<input name="title" maxLength={100} required placeholder="Media habits study" /></label>
          <label>Description <small>(optional)</small><textarea name="description" rows={2} maxLength={300} /></label>
          <label>Template<select name="template"><option value="blank">Blank project</option><option value="research">Research paper</option></select></label>
        </> : <label>Invite link or code<input name="invite" defaultValue={new URLSearchParams(location.search).get('join') ?? ''} maxLength={1000} autoCapitalize="none" required /></label>}
        <label>Your name in this project<input name="member" maxLength={60} defaultValue={user.displayName ?? ''} required /></label>
      </ActionForm>
    </Modal>}
  </>
}
