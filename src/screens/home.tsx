import { useEffect, useMemo, useState } from 'react'
import { signOut } from 'firebase/auth'
import { Bell, Check, ChevronDown, ChevronRight, Download, FolderPlus, Link2, Plus, Search, Upload, X } from 'lucide-react'
import { auth, createProject, joinProject, setProjectArchived, setProjectDeleted, paperTemplates, watchEntries, isAssigned, type Entry, type Part, type Project } from '../data'
import { Appbar, Avatar, Avatars, Bar, Busy, Circle, ConfirmSheet, Field, Head, MenuSheet, Page, Rows, Sec, Skeleton, Tabs, dueText, saveDownload, safeName, shortDate, ago, agoLong, useRun, useToast, isoToday, longDate } from '../kit'
import { useNav } from '../nav'
import { displayName, isLeader, progress, useData, useNotifications } from '../store'
import { PREF, accents, isDark, readLocal, usePref, useTheme, writeLocal, type Accent, type Theme } from '../Settings'
import { useInstall } from '../install'
import { inviteCode, Sheet } from '../ui'

/* ---------- shared bits ---------- */
function PartRow({ project, part, mine, first }: { project: Project; part: Part; mine?: boolean; first?: boolean }) {
  const { push } = useNav()
  const due = dueText(part.due)
  const done = part.status === 'Approved' || part.status === 'Submitted'
  const over = !done && due.tone === 'over'
  return <button className="ri" style={first ? { borderTop: 0 } : undefined} onClick={() => push({ n: 'part', id: project.id, part: part.id })}>
    <Circle state={part.status === 'Approved' ? 'ok' : over ? 'over' : due.tone === 'soon' || !part.due ? 'todo' : 'soft'} />
    <div className="sp"><div className="ti">{part.title}</div><div className="su">{mine ? project.title : part.status}</div></div>
    <span className={'rt' + (over ? ' over' : '')}>{done && !mine ? '' : due.text}</span>
  </button>
}

function EmptyProjects() {
  const { push } = useNav()
  const steps = [['Create the project', 'Add a title and due date.'], ['Invite your group', 'Share the code or link.'], ['Assign the parts', 'Who writes what, and by when.']]
  return <>
    <div className="card" style={{ marginTop: 20, padding: '22px 18px 18px', textAlign: 'center' }}>
      <div style={{ fontWeight: 650, fontSize: 20 }}>No projects yet</div>
      <div className="mid" style={{ fontSize: 14, lineHeight: 1.5, margin: '6px auto 0', maxWidth: 270 }}>Start one for your group, or join with a code from a classmate.</div>
      <button className="btn d wide" style={{ marginTop: 18 }} onClick={() => push({ n: 'create' })}>Create project</button>
      <button className="btn wide" onClick={() => push({ n: 'join' })}>Join with a code</button>
    </div>
    <Sec title="How it works" />
    <Rows>{steps.map(([title, text], index) => <div className="ri" key={title}><span className="num">{index + 1}</span><div><div className="ti">{title}</div><div className="su">{text}</div></div></div>)}</Rows>
  </>
}

/* ---------- Today ---------- */
function useRecent() {
  const { visible, user } = useData()
  const [map, setMap] = useState<Record<string, Entry[]>>({})
  const key = visible.map(project => project.id).join(',')
  useEffect(() => {
    const stops = visible.map(project => watchEntries(project.id, 'comments', items => setMap(current => ({ ...current, [project.id]: items })), () => { /* ignore */ }))
    return () => stops.forEach(stop => stop())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return useMemo(() => visible.flatMap(project => (map[project.id] ?? []).filter(entry => entry.author !== user.uid && entry.createdAt).map(entry => ({ project, entry })))
    .sort((a, b) => b.entry.createdAt!.toMillis() - a.entry.createdAt!.toMillis()).slice(0, 5), [map, visible, user.uid])
}

export function Today() {
  const { user, visible, parts, ids, name } = useData()
  const { push } = useNav()
  const { unread } = useNotifications()
  const recent = useRecent()
  const today = isoToday()
  const week = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-') })()
  const mine = visible.flatMap(project => (parts[project.id] ?? []).filter(part => isAssigned(part, user.uid) && part.due && part.status !== 'Approved' && part.status !== 'Submitted').map(part => ({ project, part })))
    .sort((a, b) => a.part.due.localeCompare(b.part.due))
  const overdue = mine.filter(item => item.part.due < today)
  const soon = mine.filter(item => item.part.due >= today && item.part.due <= week)
  const date = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
  return <Page>
    <Head title="Today" right={<button className="circ" aria-label={unread.length ? 'Notifications, ' + unread.length + ' new' : 'Notifications'} onClick={() => push({ n: 'notifications' })} style={{ position: 'relative' }}>
      <Bell size={20} />{unread.length > 0 && <span className="nav-dot" />}</button>} />
    <div className="sub">{date}</div>
    {!ids ? <Skeleton cards={2} /> : !visible.length ? <EmptyProjects /> : <>
      {overdue.length > 0 && <><Sec title="Overdue" n={overdue.length} /><Rows>{overdue.map(({ project, part }) => <PartRow key={part.id} project={project} part={part} mine />)}</Rows></>}
      <Sec title="Due this week" n={soon.length || undefined} />
      {soon.length ? <Rows>{soon.map(({ project, part }) => <PartRow key={part.id} project={project} part={part} mine />)}</Rows> :
        <div className="card empty-note r24">{overdue.length ? 'Nothing else is due this week.' : 'You’re all caught up. Nothing is due this week.'}</div>}
      <Sec title="Recent activity" />
      {recent.length ? <Rows>{recent.map(({ project, entry }) => {
        const part = parts[project.id]?.find(item => item.id === entry.part)
        return <button className="ri top" key={entry.id} onClick={() => push({ n: 'comments', id: project.id, part: entry.part, rev: entry.revision })}>
          <Avatar name={name(project.id, entry.author)} size={30} />
          <div className="sp" style={{ fontSize: 14, lineHeight: 1.4 }}><b style={{ fontWeight: 620 }}>{name(project.id, entry.author).split(' ')[0]}</b> commented on <b style={{ fontWeight: 620 }}>{part?.title ?? 'a part'}</b>
            <div className="mid" style={{ marginTop: 2 }}>{entry.text.slice(0, 120)}</div></div>
          <span className="mid" style={{ fontSize: 12.5 }}>{ago(entry.createdAt!.toMillis())}</span>
        </button>
      })}</Rows> : <div className="card empty-note r24">Comments from your group will show up here.</div>}
    </>}
  </Page>
}

/* ---------- Projects ---------- */
type Sort = 'due' | 'name' | 'progress'
const sortNames: Record<Sort, string> = { due: 'Due soonest', name: 'Name', progress: 'Least progress' }
export function ProjectsTab() {
  const { visible, parts, members, ids } = useData()
  const { push } = useNav()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('due')
  const [menu, setMenu] = useState<'sort' | 'add' | null>(null)
  const list = visible.filter(project => (project.title + ' ' + project.description).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => sort === 'name' ? a.title.localeCompare(b.title) : sort === 'progress' ? progress(parts[a.id]).pct - progress(parts[b.id]).pct : (a.due || '9999').localeCompare(b.due || '9999'))
  return <Page>
    <Head title="Projects" right={<button className="circ ink" aria-label="New project" onClick={() => setMenu('add')}><Plus size={20} /></button>} />
    {!ids ? <><div style={{ marginTop: 16 }}><div className="field"><Search size={18} /><span>Search projects</span></div></div><Skeleton /></> : !visible.length ? <EmptyProjects /> : <>
      <div style={{ marginTop: 16 }}><label className="field"><Search size={18} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search projects" aria-label="Search projects" /></label></div>
      <div className="sortrow"><span className="mid sp">{list.length} {list.length === 1 ? 'project' : 'projects'}</span>
        <button onClick={() => setMenu('sort')}>{sortNames[sort]}<ChevronDown size={16} /></button></div>
      {list.map(project => {
        const { total, done, pct } = progress(parts[project.id])
        const names = (members[project.id] ?? []).map(member => member.name)
        return <button className="card pcard" key={project.id} onClick={() => push({ n: 'project', id: project.id })}>
          <div className="n">{project.title}</div>
          <div className="s">{[project.description, project.due && 'Due ' + shortDate(project.due)].filter(Boolean).join(' · ') || 'No due date'}</div>
          <Bar pct={pct} />
          <div className="f"><span className="mid sp">{done} of {total} parts approved</span><Avatars names={names} /></div>
        </button>
      })}
      {!list.length && <div className="empty-note">No project matches “{query}”.</div>}
    </>}
    {menu === 'sort' && <Sheet title="Sort projects" onClose={() => setMenu(null)}><div className="sheet-card">
      {(Object.keys(sortNames) as Sort[]).map(item => <button key={item} className="dropdown-opt" onClick={() => { setSort(item); setMenu(null) }}>
        <span className="sp">{sortNames[item]}</span>{sort === item && <Check size={18} />}</button>)}</div></Sheet>}
    {menu === 'add' && <MenuSheet title="Add a project" onClose={() => setMenu(null)} items={[
      { label: 'Create a project', sub: 'Start one for your group', icon: <FolderPlus size={20} />, onClick: () => push({ n: 'create' }) },
      { label: 'Join with a code', sub: 'Use a code or link from a classmate', icon: <Link2 size={20} />, onClick: () => push({ n: 'join' }) },
    ]} />}
  </Page>
}

/* ---------- My work ---------- */
export function MyWork() {
  const { user, visible, parts, ids } = useData()
  const [tab, setTab] = useState<'To do' | 'Done'>('To do')
  const all = visible.map(project => ({ project, items: (parts[project.id] ?? []).filter(part => isAssigned(part, user.uid)).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')) }))
  const isDone = (part: Part) => part.status === 'Approved' || part.status === 'Submitted'
  const todo = all.map(group => ({ ...group, items: group.items.filter(part => !isDone(part)) })).filter(group => group.items.length)
  const done = all.map(group => ({ ...group, items: group.items.filter(isDone) })).filter(group => group.items.length)
  const shown = tab === 'To do' ? todo : done
  const count = (groups: typeof todo) => groups.reduce((sum, group) => sum + group.items.length, 0)
  const { push } = useNav()
  return <Page>
    <Head title="My work" />
    <Tabs items={['To do', 'Done'] as const} on={tab} onChange={setTab} tight counts={{ 'To do': count(todo), Done: count(done) }} />
    {!ids ? <Skeleton cards={2} /> : !shown.length ? <div className="empty-note">{tab === 'To do' ? 'Nothing to do right now. New parts assigned to you will show up here.' : 'Parts you submit will show up here.'}</div> :
      shown.map(({ project, items }) => <div key={project.id}><Sec title={project.title} />
        <Rows>{items.map(part => {
          const due = dueText(part.due)
          const over = tab === 'To do' && due.tone === 'over'
          return <button className="ri" key={part.id} onClick={() => push({ n: 'part', id: project.id, part: part.id })}>
            <Circle state={part.status === 'Approved' ? 'ok' : over ? 'over' : 'todo'} />
            <div className="sp"><div className="ti">{part.title}</div><div className="su">{part.status}</div></div>
            <span className={'rt' + (over ? ' over' : '')}>{tab === 'To do' ? due.text : ''}</span>
          </button>
        })}</Rows></div>)}
  </Page>
}

/* ---------- Notifications ---------- */
export function Notifications() {
  const { items, seen, mark, unread } = useNotifications()
  const { push } = useNav()
  return <Page>
    <Appbar title="Notifications" right={unread.length ? <button className="link" style={{ width: 42, whiteSpace: 'nowrap' }} onClick={() => mark(unread.map(item => item.id))}>Read all</button> : undefined} />
    {!items.length ? <div className="empty-note">No updates yet. Assignments, approvals and review requests show up here.</div> :
      <div style={{ marginTop: 16 }}><Rows>{items.slice().reverse().map(item => <button className="ri" key={item.id} onClick={() => { mark([item.id]); push({ n: 'part', id: item.project.id, part: item.part.id }) }}>
        <span className="ico">{seen.includes(item.id) ? <Check size={18} /> : <Bell size={18} style={{ color: 'var(--hotink)' }} />}</span>
        <div className="sp"><div className="ti">{item.label}</div><div className="su">{item.part.title} · {item.project.title}</div></div>
        <ChevronRight size={16} className="mid" /></button>)}</Rows></div>}
  </Page>
}

/* ---------- Create / join ---------- */
export function CreateProject() {
  const { user } = useData()
  const { replace } = useNav()
  const { run, busy } = useRun()
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('')
  const [due, setDue] = useState('')
  const [parts, setParts] = useState<string[]>(paperTemplates[0].parts.map(item => item[0]))
  const [tpl, setTpl] = useState(paperTemplates[0].id)
  const [sheet, setSheet] = useState(false)
  const [added, setAdded] = useState('')
  const [error, setError] = useState('')
  return <Page cta foot={<div className="cta"><button className="btn d" disabled={busy} onClick={async () => {
    if (!title.trim()) { setError('Enter a project title.'); return }
    setError('')
    let id = ''
    const ok = await run(async () => { id = await createProject(user.uid, displayName(user), title.trim().slice(0, 100), subject.trim().slice(0, 300), false, true, due, parts) })
    if (ok && id) replace({ n: 'project', id })
  }}>{busy && <Busy />}Create project</button></div>}>
    <Appbar title="New project" />
    {error && <p className="error" role="alert">{error}</p>}
    <Field label="Title"><input className="inp" value={title} maxLength={100} onChange={event => setTitle(event.target.value)} placeholder="Social Media & Study Habits" autoFocus /></Field>
    <Field label="Subject or class"><input className="inp" value={subject} maxLength={300} onChange={event => setSubject(event.target.value)} placeholder="Grade 11 · Practical Research" /></Field>
    <Field label="Due date" hint="(optional)"><input className="inp" type="date" value={due} min={isoToday()} onChange={event => setDue(event.target.value)} /></Field>
    <Sec title="Start from" />
    <div className="chips tpl" style={{ marginTop: 0 }} role="group" aria-label="Paper template">{paperTemplates.map(item => <button key={item.id} className={'chip' + (tpl === item.id ? ' on' : '')} aria-pressed={tpl === item.id}
      onClick={() => { setTpl(item.id); setParts(item.parts.map(part => part[0])) }}>{item.name}</button>)}</div>
    <p className="hint">{tpl === 'blank' ? 'Add your own parts below.' : paperTemplates.find(item => item.id === tpl)?.sub + '. Each part comes with instructions and a word goal you can change later.'}</p>
    <Sec title="Parts" n={parts.length} />
    <Rows>
      {parts.map(part => <div className="ri" key={part}><span className="ti sp" style={{ fontSize: 15 }}>{part}</span>
        <button className="mid" aria-label={'Remove ' + part} onClick={() => setParts(parts.filter(item => item !== part))}><X size={18} /></button></div>)}
      <button className="ri add" onClick={() => { setAdded(''); setSheet(true) }}><Plus size={18} />Add part</button>
    </Rows>
    <p className="hint">You can add, rename or assign parts later.</p>
    {sheet && <Sheet title="Add part" onClose={() => setSheet(false)} action={<button className="link" onClick={() => {
      const name = added.trim().slice(0, 100)
      if (name && !parts.includes(name) && parts.length < 30) setParts([...parts, name])
      setSheet(false)
    }}>Add</button>}>
      <input className="sheet-input" autoFocus value={added} maxLength={100} placeholder="Part name, like Conclusion" onChange={event => setAdded(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') { const name = added.trim(); if (name && !parts.includes(name)) setParts([...parts, name]); setSheet(false) } }} />
    </Sheet>}
  </Page>
}

export function JoinProject({ code }: { code?: string }) {
  const { user } = useData()
  const { replace } = useNav()
  const { run, busy } = useRun()
  const [value, setValue] = useState(code ?? '')
  const [error, setError] = useState('')
  async function go() {
    const raw = value.trim()
    const entered = inviteCode(raw)
    const candidate = /^https?:/i.test(raw) ? entered : raw.replace(/[\s-]/g, '')
    if (!candidate) { setError('Enter an invite code or link.'); return }
    setError('')
    let id = ''
    const ok = await run(async () => { id = await joinProject(user.uid, displayName(user), candidate) })
    if (ok && id) replace({ n: 'project', id })
  }
  return <Page cta foot={<div className="cta"><button className="btn d" disabled={busy} onClick={() => void go()}>{busy && <Busy />}Join project</button></div>}>
    <Appbar title="Join a project" />
    {error && <p className="error" role="alert">{error}</p>}
    <Field label="Invite code or link"><input className="inp" value={value} onChange={event => setValue(event.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Paste the code or link" autoFocus={!code} /></Field>
    <p className="hint">Ask the project leader for the code. You’ll join as {displayName(user)}.</p>
  </Page>
}

/* ---------- Settings ---------- */
const themeNames: Record<Theme, string> = { system: 'Match my phone', light: 'Light', dark: 'Dark' }
export function SettingsTab() {
  const { user, visible } = useData()
  const { push } = useNav()
  const { theme, setTheme } = useTheme()
  const install = useInstall()
  const [help, setHelp] = useState(false)
  const [out, setOut] = useState(false)
  const [palette, setPalette] = useState(false)
  const [news, setNews] = useState(false)
  const [wipe, setWipe] = useState(false)
  const [accent, setAccent] = usePref<Accent>(PREF.accent, 'orange')
  const [calm, setCalm] = usePref<boolean>(PREF.motion, false)
  const [view, setView] = usePref<'phone' | 'page'>(PREF.view, 'phone')
  const [spell, setSpell] = usePref<boolean>(PREF.spell, false)
  const [awake, setAwake] = usePref<boolean>(PREF.awake, false)
  const draftKeys = () => Object.keys(localStorage).filter(key => key.startsWith('partpile-draft:' + user.uid + ':'))
  const [drafts, setDrafts] = useState(() => draftKeys().length)
  const dark = isDark(theme)
  const last = readLocal<number>('partpile-last-backup', 0)
  const name = displayName(user)
  return <Page>
    <Head title="Settings" />
    <div className="card" style={{ marginTop: 16, padding: '16px 18px', display: 'flex', gap: 14, alignItems: 'center' }}>
      <Avatar name={name} size={50} me />
      <div className="sp"><div style={{ fontWeight: 620, fontSize: 17, overflowWrap: 'anywhere' }}>{name}</div><div className="mid" style={{ fontSize: 13, marginTop: 2, overflowWrap: 'anywhere' }}>{user.email}</div></div>
      <button className="link" onClick={() => setOut(true)}>Sign out</button>
    </div>
    <Sec title="Appearance" />
    <Rows>
      <div className="ri" role="button" tabIndex={0} onClick={() => push({ n: 'appearance' })} onKeyDown={event => { if (event.key === 'Enter') push({ n: 'appearance' }) }}>
        <div className="sp"><div className="ti">Dark mode</div><div className="su">{theme === 'system' ? 'Match my phone · ' : ''}{dark ? 'On' : 'Off'}</div></div>
        <button className={'switch' + (dark ? ' on' : '')} role="switch" aria-checked={dark} aria-label="Dark mode" onClick={event => { event.stopPropagation(); setTheme(dark ? 'light' : 'dark') }}><i /></button>
      </div>
      <button className="ri" onClick={() => setPalette(true)}><div className="sp"><div className="ti">Accent color</div><div className="su"><span className="dot" style={{ background: accents[accent][1] }} />{accents[accent][0]}</div></div><ChevronRight size={18} className="mid" /></button>
      <div className="ri"><div className="sp"><div className="ti">Reduce motion</div><div className="su">Turn off slides and fades</div></div>
        <button className={'switch' + (calm ? ' on' : '')} role="switch" aria-checked={calm} aria-label="Reduce motion" onClick={() => setCalm(!calm)}><i /></button></div>
    </Rows>
    <Sec title="Writing" />
    <Rows>
      <div className="ri"><div className="sp"><div className="ti">Open the editor in</div><div className="su">{view === 'page' ? 'Page view, like a real sheet' : 'Phone view, easy to read'}</div></div>
        <div className="seg" style={{ margin: 0 }} role="group" aria-label="Editor view">{([['phone', 'Phone'], ['page', 'Page']] as const).map(([v, label]) =>
          <button key={v} className={view === v ? 'on' : ''} aria-pressed={view === v} onClick={() => setView(v)}>{label}</button>)}</div></div>
      <div className="ri"><div className="sp"><div className="ti">Spell check</div><div className="su">Underline misspelled words while you write</div></div>
        <button className={'switch' + (spell ? ' on' : '')} role="switch" aria-checked={spell} aria-label="Spell check" onClick={() => setSpell(!spell)}><i /></button></div>
      {'wakeLock' in navigator && <div className="ri"><div className="sp"><div className="ti">Keep screen on</div><div className="su">Stops the screen from sleeping while you write</div></div>
        <button className={'switch' + (awake ? ' on' : '')} role="switch" aria-checked={awake} aria-label="Keep screen on while writing" onClick={() => setAwake(!awake)}><i /></button></div>}
      <button className="ri" onClick={() => push({ n: 'notifications' })}><div className="sp"><div className="ti">Notifications</div><div className="su">Deadlines and comments</div></div><ChevronRight size={18} className="mid" /></button>
    </Rows>
    <Sec title="Data" />
    <Rows>
      <button className="ri" onClick={() => push({ n: 'backup' })}><div className="sp"><div className="ti">Back up my projects</div>
        <div className="su">{last ? 'Last backup ' + agoLong(last) : 'No backup yet'}</div></div>
        <span className="link">Back up now</span></button>
      <button className="ri" onClick={() => { if (install.installed) return; if (install.canInstall) void install.install().catch(() => setHelp(true)); else setHelp(true) }}>
        <div className="sp"><div className="ti">Install Partpile</div><div className="su">{install.installed ? 'Installed on this phone' : 'Open it like an app'}</div></div>{!install.installed && <ChevronRight size={18} className="mid" />}</button>
      <button className="ri" disabled={!drafts} onClick={() => setWipe(true)}><div className="sp"><div className="ti">Drafts on this phone</div><div className="su">{drafts ? drafts + (drafts === 1 ? ' draft' : ' drafts') + ' saved here' : 'Nothing saved here'}</div></div>{drafts > 0 && <span className="link">Clear</span>}</button>
    </Rows>
    <Sec title="About" />
    <Rows>
      <button className="ri" onClick={() => setNews(true)}><div className="sp"><div className="ti">What’s new</div><div className="su">Latest changes in Partpile</div></div><ChevronRight size={18} className="mid" /></button>
      <button className="ri" onClick={() => push({ n: 'help', kind: 'guide' })}><div className="sp"><div className="ti">Help and privacy</div></div><ChevronRight size={18} className="mid" /></button>
    </Rows>
    <div className="mid" style={{ textAlign: 'center', marginTop: 18, fontSize: 12 }}>Developed by Joshua Labrador</div>
    {help && <Sheet title="Install Partpile" onClose={() => setHelp(false)}><div className="sheet-card pad"><p style={{ lineHeight: 1.5, fontSize: 15, paddingTop: 14 }}>On iPhone, open Partpile in Safari, tap Share, then Add to Home Screen. On Android or desktop, open the browser menu and choose Install app.</p></div>
      <button className="btn wide" style={{ background: 'var(--surf)' }} onClick={() => setHelp(false)}>Done</button></Sheet>}
    {palette && <Sheet title="Accent color" onClose={() => setPalette(false)}><div className="sheet-card"><div className="swatches" role="group" aria-label="Accent color">{(Object.keys(accents) as Accent[]).map(key =>
      <button key={key} className={'swatch' + (accent === key ? ' on' : '')} aria-pressed={accent === key} onClick={() => { setAccent(key); setPalette(false) }}><i style={{ background: accents[key][1] }}>{accent === key && <Check size={22} />}</i>{accents[key][0]}</button>)}</div></div>
      <button className="btn wide" style={{ background: 'var(--surf)' }} onClick={() => setPalette(false)}>Done</button></Sheet>}
    {news && <Sheet title="What’s new" onClose={() => setNews(false)}><div className="sheet-card">{[
      ['Write together', 'Co-authors can type in the same part at the same time.'],
      ['Page break', 'A page break ends a whole paper and starts a new one.'],
      ['More writing tools', 'Text size, hanging indent, copy format, word count, read aloud and more.'],
      ['Margins and headers', 'Set each margin on its own, and add a header and footer to every page.'],
      ['Chat reactions', 'Tap a message to react with love, like, haha, wow, sad or angry.'],
      ['Templates and reports', 'Start from a paper template and make a teacher report PDF.'],
    ].map(([title, text]) => <div className="sheet-row top" key={title} style={{ display: 'block' }}><b>{title}</b><div className="mid" style={{ fontSize: 14, marginTop: 2 }}>{text}</div></div>)}</div>
      <button className="btn d wide" onClick={() => setNews(false)}>Done</button></Sheet>}
    {wipe && <ConfirmSheet title="Clear drafts on this phone?" text="Drafts that you haven’t submitted will be gone. Submitted work is not affected." action="Clear drafts" danger onClose={() => setWipe(false)} onConfirm={() => { draftKeys().forEach(key => localStorage.removeItem(key)); setDrafts(0) }} />}
    {out && <ConfirmSheet title="Sign out?" text="Drafts you haven’t submitted stay on this phone." action="Sign out" danger onClose={() => setOut(false)} onConfirm={async () => { if (auth) await signOut(auth) }} />}
  </Page>
}

export function Appearance() {
  const { theme, setTheme } = useTheme()
  return <Page>
    <Appbar title="Appearance" />
    <Sec title="Theme" />
    <Rows>{(Object.keys(themeNames) as Theme[]).map(item => <button className="ri" key={item} onClick={() => setTheme(item)} style={{ padding: '15px 16px' }}>
      <span className="ti sp">{themeNames[item]}</span>{theme === item && <span className="radio-dot"><Check size={20} /></span>}</button>)}</Rows>
    <p className="hint">Dark mode is easier on the eyes when you write at night.</p>
  </Page>
}

export function BackupPage() {
  const { visible } = useData()
  const { replace } = useNav()
  const say = useToast()
  const [busy, setBusy] = useState('')
  const [pick, setPick] = useState(false)
  const [importing, setImporting] = useState(false)
  const { user } = useData()
  const [last, setLast] = useState(() => readLocal<number>('partpile-last-backup', 0))
  async function backup(project: Project) {
    setBusy(project.id)
    try {
      const { exportBackup } = await import('../projectBackup')
      saveDownload(await exportBackup(project), 'partpile-' + safeName(project.title) + '.zip')
      const now = Date.now()
      writeLocal('partpile-last-backup', now)
      setLast(now)
      say('Backup saved to your phone')
    } catch (error) { say(error instanceof Error ? error.message : 'The backup could not be made.', undefined, true) } finally { setBusy('') }
  }
  async function pickFile(file: File | undefined) {
    if (!file) return
    setImporting(true)
    try {
      const { importBackup } = await import('../projectBackup')
      const id = await importBackup(user.uid, displayName(user), file)
      say('Project restored as a copy')
      replace({ n: 'project', id })
    } catch (error) { say(error instanceof Error ? error.message : 'The backup could not be imported.', undefined, true) } finally { setImporting(false) }
  }
  return <Page>
    <Appbar title="Backup" />
    <div className="card fmt-card" style={{ marginTop: 16 }}>
      <div className="t">{last ? 'Last backup ' + new Date(last).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'No backup yet'}</div>
      <div className="d">A backup saves one project’s parts, drafts, comments, sources and attached files in a ZIP file on your phone.</div>
      <button className="btn d" disabled={!visible.length || !!busy} onClick={() => visible.length === 1 ? void backup(visible[0]) : setPick(true)}>{busy ? <Busy /> : <Download size={18} />}Back up now</button>
    </div>
    <div className="card fmt-card" style={{ marginTop: 14 }}>
      <div className="t">Restore from a backup</div>
      <div className="d">Choose a Partpile ZIP file. It comes back as a separate project, so existing projects stay as they are.</div>
      <label className="btn" style={{ width: '100%', marginTop: 16, cursor: 'pointer' }}>{importing ? <Busy /> : <Upload size={18} />}Import ZIP
        <input type="file" accept=".zip,application/zip" hidden onChange={event => { void pickFile(event.target.files?.[0]); event.target.value = '' }} /></label>
    </div>
    {pick && <Sheet title="Which project?" onClose={() => setPick(false)}><div className="sheet-card">
      {visible.map(project => <button className="dropdown-opt" key={project.id} onClick={() => { setPick(false); void backup(project) }}><span className="sp">{project.title}</span></button>)}</div></Sheet>}
  </Page>
}

export function TrashPage() {
  const { visible, archived, trash, user } = useData()
  const { push } = useNav()
  const { run } = useRun()
  const say = useToast()
  const [tab, setTab] = useState<'Archived' | 'Trash'>('Archived')
  const mineArchived = archived
  return <Page>
    <Appbar title="Archive and trash" />
    <div style={{ marginTop: 0 }}><Tabs items={['Archived', 'Trash'] as const} on={tab} onChange={setTab} counts={{ Archived: mineArchived.length, Trash: trash.length }} /></div>
    {tab === 'Trash' && <p className="hint" style={{ marginTop: 14 }}>Deleted projects stay here until you restore them. Only the owner can see them.</p>}
    <div style={{ marginTop: 12 }}>
      {(tab === 'Archived' ? mineArchived : trash).length === 0 ? <div className="empty-note">{tab === 'Archived' ? 'Archived projects are kept read-only here.' : 'Trash is empty.'}</div> :
        <Rows>{(tab === 'Archived' ? mineArchived : trash).map(project => <div className="ri" key={project.id}>
          <button className="sp" style={{ textAlign: 'left' }} onClick={() => tab === 'Archived' && push({ n: 'project', id: project.id })}><div className="ti">{project.title}</div>
            <div className="su">{tab === 'Archived' ? 'Project · archived' : 'Project · in trash'}</div></button>
          {project.ownerId === user.uid && <button className="link" onClick={() => void run(async () => {
            if (tab === 'Archived') await setProjectArchived(project.id, false); else await setProjectDeleted(project.id, false)
            say(project.title + ' restored')
          }, false)}>{tab === 'Archived' ? 'Unarchive' : 'Restore'}</button>}
        </div>)}</Rows>}
    </div>
    {visible.length === 0 && false}
  </Page>
}

const guide = [
  ['Create or join a project', 'Tap + on Projects. Start one, or join with a code or link from your group.'],
  ['Assign the parts', 'Open the project, tap Add part, and choose who writes it and when it’s due.'],
  ['Write in the paper editor', 'Open your part and tap the page. Format it like a Word paper, add pictures and cite your sources.'],
  ['Submit for review', 'Tap Submit for review. You can attach PDF, Word, PowerPoint, Excel or image files.'],
  ['Review and comment', 'Leaders open a submitted part, leave comments, then approve it or ask for changes.'],
  ['Download the paper', 'From a project’s menu, tap Download to merge parts into one PDF, Word or text file.'],
]
export function HelpPage({ kind }: { kind: 'guide' | 'privacy' }) {
  const { replace } = useNav()
  return <Page>
    <Appbar title={kind === 'guide' ? 'Help and privacy' : 'Privacy'} />
    <Tabs items={['How to use', 'Privacy'] as const} on={kind === 'guide' ? 'How to use' : 'Privacy'} onChange={item => replace({ n: 'help', kind: item === 'Privacy' ? 'privacy' : 'guide' })} />
    {kind === 'guide' ? <div style={{ marginTop: 14 }}><Rows>{guide.map(([title, text], index) => <div className="ri top" key={title}><span className="num">{index + 1}</span><div><div className="ti">{title}</div><div className="su">{text}</div></div></div>)}</Rows></div> :
      <div style={{ marginTop: 14 }}><Rows>{[
        ['Account and project data', 'Google and Firebase provide sign-in. Partpile stores project names, member names, assignments, drafts, files, comments, sources and chat in Firebase. Vercel hosts the website.'],
        ['Who can see shared work', 'Project members can see shared project content. Anyone with a current invite can join after signing in. External links keep the sharing settings of their own service.'],
        ['On this phone', 'Unsent drafts, your appearance choice and read markers are saved on this phone, per account.'],
        ['Managing access', 'Owners can reset the invite, remove members, archive a project or move it to Trash, where it can be restored. You can remove your own chat messages.'],
        ['Backups', 'Backups contain research text, sources and attached files. Keep the ZIP private.'],
        ['What to share', 'Keep messages and files about schoolwork. Don’t post passwords, student IDs or private contact details.'],
      ].map(([title, text]) => <div className="ri top" key={title}><div><div className="ti">{title}</div><div className="su" style={{ lineHeight: 1.5 }}>{text}</div></div></div>)}</Rows></div>}
    <div className="mid" style={{ textAlign: 'center', marginTop: 22, fontSize: 12 }}>Developed by Joshua Labrador</div>
  </Page>
}
void longDate; void isLeader
