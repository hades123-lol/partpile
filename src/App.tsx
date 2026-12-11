import { useEffect, useState } from 'react'
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, type User } from 'firebase/auth'
import { Folder, House, ListChecks, Settings as Gear } from 'lucide-react'
import { auth } from './data'
import { errorMessage } from './ui'
import { NavProvider, leaving, useNav, type Route, type Tab } from './nav'
import { DataProvider, useNotifications } from './store'
import { Busy, ToastProvider, useOnline, useSyncing } from './kit'
import { ThemeContext, useThemeState } from './Settings'
import { Today, ProjectsTab, MyWork, SettingsTab, Notifications, CreateProject, JoinProject, Appearance, BackupPage, TrashPage, HelpPage } from './screens/home'
import { ProjectPage, PartForm, InvitePage, MembersPage, SearchPage, DownloadPage, DeadlinesPage, ReorderPage } from './screens/project'
import { SourceForm, MeetingForm, MeetingPage, DefensePage, DefenseForm, ChatPage } from './screens/collab'
import { PartPage, WritePage, SubmitPage, CommentsPage, ComparePage } from './screens/part'

const params = new URLSearchParams(location.search)
const pendingInvite = params.get('join')

export function App() {
  const themeState = useThemeState()
  const [user, setUser] = useState<User | null | undefined>(auth ? undefined : null)
  useEffect(() => auth ? onAuthStateChanged(auth, setUser) : undefined, [])
  return <ThemeContext.Provider value={themeState}>
    <div className="app">
      {!auth ? <div className="center"><img className="appicon" src="/icons/icon-192.png" alt="" />
        <div className="wordmark">Partpile</div>
        <p className="mid" style={{ marginTop: 14, fontSize: 15, lineHeight: 1.5 }}>Connect Firebase to turn on sign-in and shared research projects.</p></div> :
        user === undefined ? <Splash /> : user ? <ToastProvider><DataProvider key={user.uid} user={user}>
          <NavProvider initial={pendingInvite ? { n: 'join', code: pendingInvite } : undefined}><Shell /></NavProvider>
        </DataProvider></ToastProvider> : <SignIn />}
    </div>
  </ThemeContext.Provider>
}

function Splash() {
  return <div className="center" role="status" aria-label="Opening Partpile">
    <img className="appicon" src="/icons/icon-192.png" alt="" style={{ width: 96, height: 96, borderRadius: 26 }} />
    <div className="wordmark" style={{ fontSize: 44, marginTop: 18 }}>Partpile</div>
    <div className="splash-bar" style={{ overflow: 'hidden', borderRadius: 3 }}><div className="bar"><i /></div></div>
  </div>
}

function SignIn() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function go() {
    if (!auth || busy) return
    setMessage('')
    setBusy(true)
    try {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      await signInWithPopup(auth, provider)
    } catch (error) { setMessage(errorMessage(error)) } finally { setBusy(false) }
  }
  return <div className="signin">
    <div className="hero">
      <img className="appicon" src="/icons/icon-192.png" alt="" />
      <h1 className="wordmark" style={{ fontWeight: 400 }}>Partpile</h1>
      <p className="tag">{pendingInvite ? 'Sign in to join your group’s project.' : 'Write your group research together, one part at a time.'}</p>
    </div>
    {message && <p className="error" role="alert" style={{ marginBottom: 12 }}>{message}</p>}
    <button className="btn d" disabled={busy} aria-busy={busy} onClick={() => void go()}>
      {busy ? <Busy /> : <b style={{ fontWeight: 700, fontSize: 17 }}>G</b>}{busy ? 'Waiting for Google…' : 'Continue with Google'}
    </button>
    <p className="fine">Use your school or personal Google account.</p>
  </div>
}

const tabs: { id: Tab; label: string; Icon: typeof House }[] = [
  { id: 'today', label: 'Today', Icon: House }, { id: 'projects', label: 'Projects', Icon: Folder },
  { id: 'work', label: 'My work', Icon: ListChecks }, { id: 'settings', label: 'Settings', Icon: Gear },
]

/** New pages slide in from the right once, when they open. */
function slideIn(el: HTMLDivElement | null) {
  if (!el || el.dataset.in) return
  el.dataset.in = '1'
  el.classList.add('enter')
  const done = () => el.classList.remove('enter')
  el.addEventListener('animationend', done, { once: true })
  window.setTimeout(done, 500)
}

function Shell() {
  const { stack, tab, setTab } = useNav()
  const online = useOnline()
  const syncing = useSyncing()
  const { unread } = useNotifications()
  const top = stack.at(-1)
  const showNav = !top || top.n === 'project'
  const active: Tab = top ? 'projects' : tab
  useEffect(() => {
    if (!pendingInvite) return
    const url = new URL(location.href)
    url.searchParams.delete('join')
    history.replaceState(history.state, '', url)
  }, [])
  useEffect(() => {
    // A copy of the closing page slides out to the right while the real one is already gone.
    leaving.hook = () => {
      const layers = Array.from(document.querySelectorAll<HTMLElement>('.app > .layer:not([hidden])'))
      const top = layers.at(-1)
      if (!top || top.classList.contains('ghost')) return
      const ghost = top.cloneNode(true) as HTMLElement
      ghost.classList.remove('enter')
      ghost.classList.add('ghost')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'))
      top.parentElement?.appendChild(ghost)
      const from = top.querySelectorAll<HTMLElement>('.scroll, .paper-scroll, .tools-scroll')
      const to = ghost.querySelectorAll<HTMLElement>('.scroll, .paper-scroll, .tools-scroll')
      from.forEach((el, k) => { if (to[k]) to[k].scrollTop = el.scrollTop })
      window.setTimeout(() => ghost.remove(), 340)
    }
    return () => { leaving.hook = null }
  }, [])
  return <>
    <div className="layer" hidden={stack.length > 0}>
      <div className="tabfade" key={tab}>
        {tab === 'today' && <Today />}{tab === 'projects' && <ProjectsTab />}{tab === 'work' && <MyWork />}{tab === 'settings' && <SettingsTab />}
      </div>
    </div>
    {stack.map((route, index) => <div className="layer" key={index + route.n} hidden={index < stack.length - 1} ref={slideIn}><Screen route={route} /></div>)}
    {showNav && <nav className="nav" aria-label="Main">
      {tabs.map(({ id, label, Icon }) => <button key={id} className={active === id ? 'on' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => setTab(id)}>
        <Icon />{label}{id === 'work' && unread.length > 0 && <span className="b" aria-label="New updates" />}
      </button>)}
    </nav>}
    {!online && <div className="pill-top" role="status"><span className="sp">You’re offline. Changes will sync later.</span></div>}
    {online && syncing && <div className="pill-top small" role="status"><Busy />Syncing…</div>}
  </>
}

function Screen({ route }: { route: Route }) {
  switch (route.n) {
    case 'project': return <ProjectPage id={route.id} />
    case 'part': return <PartPage id={route.id} part={route.part} tab={route.tab} />
    case 'write': return <WritePage id={route.id} part={route.part} />
    case 'submit': return <SubmitPage id={route.id} part={route.part} />
    case 'comments': return <CommentsPage id={route.id} part={route.part} rev={route.rev} paragraph={route.paragraph} />
    case 'compare': return <ComparePage id={route.id} part={route.part} rev={route.rev} />
    case 'partform': return <PartForm id={route.id} part={route.part} />
    case 'create': return <CreateProject />
    case 'join': return <JoinProject code={route.code} />
    case 'invite': return <InvitePage id={route.id} />
    case 'members': return <MembersPage id={route.id} />
    case 'search': return <SearchPage id={route.id} />
    case 'download': return <DownloadPage id={route.id} part={route.part} />
    case 'chat': return <ChatPage id={route.id} />
    case 'defense': return <DefensePage id={route.id} />
    case 'defenseform': return <DefenseForm id={route.id} />
    case 'deadlines': return <DeadlinesPage id={route.id} />
    case 'reorder': return <ReorderPage id={route.id} />
    case 'sourceform': return <SourceForm id={route.id} source={route.source} />
    case 'meetingform': return <MeetingForm id={route.id} />
    case 'meeting': return <MeetingPage id={route.id} entry={route.entry} />
    case 'notifications': return <Notifications />
    case 'appearance': return <Appearance />
    case 'backup': return <BackupPage />
    case 'trash': return <TrashPage />
    case 'help': return <HelpPage kind={route.kind} />
  }
}
