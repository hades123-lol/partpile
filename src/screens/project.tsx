import { useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { ArrowDown, ArrowUp, Archive, CalendarDays, Check, ChevronRight, Copy, Download, FileText, GraduationCap, Link2, MessageCircle, Plus, Search, Send, Trash2, UserPlus, Users, X, Ellipsis, ListOrdered } from 'lucide-react'
import {
  defaultPaper, getRevision, getSources, isAssigned, listRevisions, getSources as fetchSources, recentEntries, removeProjectMember, reorderParts, resetInvite, savePart, setCoLeader,
  setProjectArchived, setProjectDeleted, statuses, type Member, type Part, type Project, type Revision, type Source,
} from '../data'
import { Appbar, Avatar, Bar, Busy, Circle, ConfirmSheet, Field, MenuSheet, Page, Rows, Sec, Tabs, dueText, isoToday, longDate, saveDownload, safeName, shortDate, useRun, useToast, type MenuItem } from '../kit'
import { useNav, type Route } from '../nav'
import { displayName, isLeader, progress, useData } from '../store'
import { Sheet, safeDraftLink } from '../ui'
import { reference, referenceList } from '../citations'
import { parseDoc } from '../paper/model'
import type { ExportKind, ExportPart } from '../paper/exportDoc'

const kindExt: Record<ExportKind, string> = { pdf: 'pdf', docx: 'docx', txt: 'txt' }
import { readDraft } from '../drafts'
import { SourcesTab, MeetingsTab } from './collab'

const firstName = (name: string) => name.split(/\s+/)[0] ?? name

function whoLabel(part: Part, uid: string, members: Member[]) {
  const ids = [part.assignee, ...(part.coauthors ?? [])].filter(Boolean)
  if (!ids.length) return 'Unassigned'
  return ids.map(id => id === uid ? 'You' : firstName(members.find(member => member.id === id)?.name ?? 'Former member')).join(', ')
}
function partState(part: Part) {
  const due = dueText(part.due)
  const finished = part.status === 'Approved' || part.status === 'Submitted'
  const over = !finished && due.tone === 'over'
  return { due, over, state: (part.status === 'Approved' ? 'ok' : over ? 'over' : !part.due || due.tone === 'soon' ? 'todo' : 'soft') as 'ok' | 'over' | 'todo' | 'soft' }
}

/* ---------- project page ---------- */
const projectTabs = ['Parts', 'Chat', 'Sources', 'Meetings'] as const
export function ProjectPage({ id }: { id: string }) {
  const data = useData()
  const { push, pop, home } = useNav()
  const say = useToast()
  const { run } = useRun()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const [tab, setTab] = useState<typeof projectTabs[number]>('Parts')
  const [view, setView] = useState<'List' | 'Board'>('List')
  const [menu, setMenu] = useState(false)
  const [confirm, setConfirm] = useState<'delete' | 'archive' | null>(null)
  const parts = useMemo(() => {
    const rank = new Map(project?.partOrder?.map((value, index) => [value, index]))
    return (data.parts[id] ?? []).slice().sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9))
  }, [data.parts, id, project?.partOrder])
  const members = data.members[id] ?? []
  if (!project) return <Page><Appbar />
    <div className="empty-note">{data.ids ? 'This project isn’t available anymore. It may have been moved to Trash or you were removed.' : 'Opening project…'}</div></Page>
  const uid = data.user.uid
  const owner = project.ownerId === uid
  const writable = !project.archivedAt
  const leader = writable && isLeader(project, uid)
  const { total, done, pct } = progress(parts)
  const meta = [project.description, project.due && 'Due ' + shortDate(project.due), members.length + (members.length === 1 ? ' member' : ' members')].filter(Boolean).join(' · ')
  const items: MenuItem[] = [
    { label: 'Invite members', icon: <UserPlus size={20} />, hidden: !leader, onClick: () => push({ n: 'invite', id }) },
    { label: 'Members', icon: <Users size={20} />, onClick: () => push({ n: 'members', id }) },
    { label: 'Search project', icon: <Search size={20} />, onClick: () => push({ n: 'search', id }) },
    { label: 'Deadlines', icon: <CalendarDays size={20} />, onClick: () => push({ n: 'deadlines', id }) },
    { label: 'Defense prep', icon: <GraduationCap size={20} />, onClick: () => push({ n: 'defense', id }) },
    { label: 'Download paper', sub: 'Merge parts into PDF, Word or text', icon: <Download size={20} />, onClick: () => push({ n: 'download', id }) },
    { label: 'Teacher report', sub: 'PDF of who did which part and when', icon: <FileText size={20} />, onClick: () => void (async () => {
      try {
        say('Making the report…')
        const lists = await Promise.all(parts.map(async part => [part.id, part.latest || part.version ? await listRevisions(id, part.id) : []] as const))
        const { buildReport } = await import('../report')
        saveDownload(await buildReport({ project, parts, members, revisions: Object.fromEntries(lists) }), safeName(project.title) + ' - report.pdf')
        say('Report saved')
      } catch (error) { say(error instanceof Error ? error.message : 'The report could not be made.', undefined, true) }
    })() },
    { label: 'Reorder parts', icon: <ListOrdered size={20} />, hidden: !leader || parts.length < 2, onClick: () => push({ n: 'reorder', id }) },
    { label: 'Back up project', icon: <Copy size={20} />, onClick: () => void (async () => {
      try {
        const { exportBackup } = await import('../projectBackup')
        saveDownload(await exportBackup(project), 'partpile-' + safeName(project.title) + '.zip')
        say('Backup saved to your phone')
      } catch (error) { say(error instanceof Error ? error.message : 'The backup could not be made.', undefined, true) }
    })() },
    { label: writable ? 'Archive project' : 'Unarchive project', icon: <Archive size={20} />, hidden: !owner, onClick: () => writable ? setConfirm('archive') : void run(() => setProjectArchived(id, false), false) },
    { label: 'Delete project', icon: <Trash2 size={20} />, danger: true, hidden: !owner, onClick: () => setConfirm('delete') },
  ]
  const board = statuses.map(status => ({ status, items: parts.filter(part => part.status === status) })).filter(column => column.items.length)
  return <Page foot={<>
    {tab === 'Parts' && leader && <button className="btn d fab" onClick={() => push({ n: 'partform', id })}><Plus size={18} />Add part</button>}
  </>}>
    <Appbar right={<button className="circ" aria-label="Project menu" onClick={() => setMenu(true)}><Ellipsis size={20} /></button>} />
    <h1 className="title26">{project.title}</h1>
    <div className="meta">{meta}</div>
    {!writable && <div className="notice" style={{ marginTop: 12 }}>This project is archived. It’s read only until the owner unarchives it.</div>}
    <div className="bar-row"><Bar pct={pct} /><span>{done} of {total}</span></div>
    <Tabs items={projectTabs} on={tab} onChange={item => item === 'Chat' ? push({ n: 'chat', id }) : setTab(item)} />
    {tab === 'Parts' && <>
      {parts.length > 0 && <div className="seg" role="group" aria-label="View">{(['List', 'Board'] as const).map(item => <button key={item} className={view === item ? 'on' : ''} aria-pressed={view === item} onClick={() => setView(item)}>{item}</button>)}</div>}
      {!data.parts[id] ? <div className="empty-note">Loading parts…</div> : !parts.length ? <div className="empty-note">{leader ? 'No parts yet. Tap Add part to start assigning work.' : 'The leader hasn’t added parts yet.'}</div> :
        view === 'List' ? <div style={{ marginTop: 14 }}><Rows>{parts.map(part => {
          const { due, over, state } = partState(part)
          return <button className="ri" key={part.id} onClick={() => push({ n: 'part', id, part: part.id })}>
            <Circle state={state} />
            <div className="sp"><div className="ti">{part.title}</div><div className="su">{whoLabel(part, uid, members)} · {part.status}</div></div>
            <span className={'rt' + (over ? ' over' : '')}>{due.text}</span>
          </button>
        })}</Rows></div> :
          <div className="board">{board.map(({ status, items: list }) => <div className="col" key={status}><h3>{status}<span>{list.length}</span></h3>
            {list.map(part => {
              const { due, over } = partState(part)
              const names = [part.assignee, ...(part.coauthors ?? [])].filter(Boolean).map(value => members.find(member => member.id === value)?.name ?? '?')
              const note = part.status === 'To do' ? 'Not started' : part.status === 'Submitted' ? 'Waiting for review' : part.status === 'Needs revision' ? part.feedback.slice(0, 70) : ''
              return <button className="bc" key={part.id} onClick={() => push({ n: 'part', id, part: part.id })}>
                <div className="ti">{part.title}</div>{note && <div className="nt">{note}</div>}
                <div className="f">{names.length ? <Avatar name={names[0]} size={24} me={part.assignee === uid} /> : <span className="mid" style={{ fontSize: 12.5 }}>Unassigned</span>}<div className="sp" />
                  <span className={'d' + (over ? ' over' : due.tone === 'soon' ? ' soon' : '')}>{due.text}</span></div>
              </button>
            })}</div>)}</div>}
    </>}
    {tab === 'Sources' && <SourcesTab project={project} parts={parts} leader={leader} writable={writable} />}
    {tab === 'Meetings' && <MeetingsTab project={project} leader={leader} writable={writable} />}
    {menu && <MenuSheet title={project.title} items={items} onClose={() => setMenu(false)} />}
    {confirm === 'delete' && <ConfirmSheet title="Delete project?" text={'“' + project.title + '” will disappear for everyone in the group. You can restore it from Archive and trash.'} action="Move to trash" danger onClose={() => setConfirm(null)}
      onConfirm={async () => {
        const ok = await run(() => setProjectDeleted(id, true))
        if (ok) { home(); say('Project moved to trash', () => void run(() => setProjectDeleted(id, false), false)) }
      }} />}
    {confirm === 'archive' && <ConfirmSheet title="Archive project?" text="Groupmates can still read and download it. Editing pauses until you unarchive." action="Archive project" onClose={() => setConfirm(null)}
      onConfirm={async () => {
        const ok = await run(() => setProjectArchived(id, true))
        if (ok) say('Project archived', () => void run(() => setProjectArchived(id, false), false))
      }} />}
    {void pop}
  </Page>
}

/* ---------- part form ---------- */
export function PartForm({ id, part: partId }: { id: string; part?: string }) {
  const data = useData()
  const { pop } = useNav()
  const { run, busy } = useRun()
  const part = data.parts[id]?.find(item => item.id === partId)
  const members = data.members[id] ?? []
  const [title, setTitle] = useState(part?.title ?? '')
  const [instructions, setInstructions] = useState(part?.instructions ?? '')
  const [assignee, setAssignee] = useState(part?.assignee ?? '')
  const [coauthors, setCoauthors] = useState<string[]>(part?.coauthors ?? [])
  const [due, setDue] = useState(part?.due ?? '')
  const [words, setWords] = useState(part?.words ? String(part.words) : '')
  const [pick, setPick] = useState<null | 'assignee' | 'co'>(null)
  const [error, setError] = useState('')
  const name = (uid: string) => members.find(member => member.id === uid)?.name ?? 'Former member'
  return <Page cta foot={<div className="cta"><button className="btn d" disabled={busy} onClick={async () => {
    if (!title.trim()) { setError('Enter a part name.'); return }
    setError('')
    const ok = await run(() => savePart(id, { title: title.trim(), instructions: instructions.trim(), assignee, coauthors: coauthors.filter(value => value !== assignee), due, words: Math.min(100000, Math.max(0, Math.round(Number(words) || 0))) }, part?.id))
    if (ok) pop()
  }}>{busy && <Busy />}{part ? 'Save changes' : 'Add part'}</button></div>}>
    <Appbar title={part ? 'Edit part' : 'New part'} />
    {error && <p className="error" role="alert">{error}</p>}
    <Field label="Part name"><input className="inp" value={title} maxLength={100} onChange={event => setTitle(event.target.value)} placeholder="Introduction" autoFocus={!part} /></Field>
    <Field label="Instructions" hint="(optional)"><textarea className="inp" value={instructions} maxLength={3000} onChange={event => setInstructions(event.target.value)} placeholder="What should this part cover?" /></Field>
    <span className="lbl">Assigned to</span>
    <Rows><button className="ri" onClick={() => setPick('assignee')}>{assignee ? <Avatar name={name(assignee)} size={30} /> : null}<span className="sp ti" style={{ fontSize: 15, color: assignee ? undefined : 'var(--mid)' }}>{assignee ? name(assignee) : 'Unassigned'}</span><ChevronRight size={18} className="mid" /></button></Rows>
    <span className="lbl">Co-authors <small>(up to 2)</small></span>
    <Rows>
      {coauthors.map(value => <div className="ri" key={value}><Avatar name={name(value)} size={30} /><span className="sp ti" style={{ fontSize: 15 }}>{name(value)}</span>
        <button className="mid" aria-label={'Remove ' + name(value)} onClick={() => setCoauthors(coauthors.filter(item => item !== value))}><X size={18} /></button></div>)}
      {coauthors.length < 2 && <button className="ri add" onClick={() => setPick('co')}><Plus size={18} />Add co-author</button>}
    </Rows>
    <Field label="Due date" hint="(optional)"><input className="inp" type="date" value={due} onChange={event => setDue(event.target.value)} /></Field>
    <Field label="Word goal" hint="(optional)"><input className="inp" inputMode="numeric" value={words} maxLength={6} onChange={event => setWords(event.target.value.replace(/\D/g, ''))} placeholder="500" /></Field>
    {pick && <Sheet title={pick === 'assignee' ? 'Assign to' : 'Add co-author'} onClose={() => setPick(null)}><div className="sheet-card">
      {pick === 'assignee' && <button className="dropdown-opt" onClick={() => { setAssignee(''); setPick(null) }}><span className="sp">Unassigned</span>{!assignee && <Check size={18} />}</button>}
      {members.filter(member => pick === 'assignee' ? true : member.id !== assignee && !coauthors.includes(member.id)).map(member => <button className="dropdown-opt" key={member.id} onClick={() => {
        if (pick === 'assignee') { setAssignee(member.id); setCoauthors(coauthors.filter(value => value !== member.id)) } else setCoauthors([...coauthors, member.id])
        setPick(null)
      }}><Avatar name={member.name} size={30} /><span className="sp">{member.name}</span>{pick === 'assignee' && assignee === member.id && <Check size={18} />}</button>)}
    </div></Sheet>}
  </Page>
}

/* ---------- invite ---------- */
export function InvitePage({ id }: { id: string }) {
  const data = useData()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const say = useToast()
  const { run } = useRun()
  const { push } = useNav()
  const [svg, setSvg] = useState('')
  const [reset, setReset] = useState(false)
  const members = data.members[id] ?? []
  const url = project ? new URL(location.pathname, location.origin) : undefined
  if (url && project) url.searchParams.set('join', project.inviteCode)
  useEffect(() => {
    if (!url) return
    let alive = true
    void QRCode.toString(url.href, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(value => { if (alive) setSvg(value) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url?.href])
  if (!project || !url) return <Page><Appbar title="Invite members" /><div className="empty-note">This project isn’t available.</div></Page>
  const owner = project.ownerId === data.user.uid
  const code = project.inviteCode
  const grouped = code.match(/.{1,5}/g)?.join(' ') ?? code
  async function copy(text: string, done: string) {
    try { await navigator.clipboard.writeText(text); say(done) } catch { say('Copy didn’t work. Select the text and copy it.', undefined, true) }
  }
  function messenger() {
    const link = 'fb-messenger://share/?link=' + encodeURIComponent(url!.href)
    const shared = navigator.share ? navigator.share({ title: project!.title, text: 'Join my group on Partpile', url: url!.href }).catch(() => {}) : undefined
    if (shared) return
    window.location.href = link
    window.setTimeout(() => { if (!document.hidden) void copy(url!.href, 'Messenger didn’t open. Link copied.') }, 1500)
  }
  const roleOf = (member: Member) => member.id === project.ownerId ? 'Leader' : member.id === project.coLeader ? 'Co-leader' : 'Member'
  const rank = (member: Member) => member.id === project.ownerId ? 0 : member.id === project.coLeader ? 1 : 2
  const ordered = [...members].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  return <Page>
    <Appbar title="Invite members" />
    <div className="card" style={{ marginTop: 16, padding: 24, textAlign: 'center' }}>
      <div className="qr" aria-label="QR code for the invite link" role="img" dangerouslySetInnerHTML={svg ? { __html: svg } : undefined} />
      <div className="code" style={{ fontSize: 20 }}>{grouped}</div>
      <div className="mid" style={{ fontSize: 13, marginTop: 4 }}>Joins as a member</div>
    </div>
    <button className="btn msgr wide" style={{ marginTop: 14 }} onClick={messenger}><Send size={18} />Share on Messenger</button>
    <div className="row" style={{ marginTop: 10 }}>
      <button className="btn sp" onClick={() => void copy(code, 'Code copied')}><Copy size={18} />Copy code</button>
      <button className="btn sp" onClick={() => void copy(url.href, 'Link copied')}><Link2 size={18} />Copy link</button>
    </div>
    <Sec title="Members" n={members.length} more={<button className="more" onClick={() => push({ n: 'members', id })}>See all</button>} />
    <Rows>{ordered.slice(0, 5).map(member => <div className="mem-row" key={member.id}><Avatar name={member.name} size={32} /><b>{member.name}</b><i>{roleOf(member)}</i></div>)}</Rows>
    {owner && !project.archivedAt && <button className="btn wide" style={{ color: 'var(--danger)', marginTop: 18 }} onClick={() => setReset(true)}>Reset invite code</button>}
    {reset && <ConfirmSheet title="Reset invite code?" text="The old code and link stop working. People already in the project keep their access." action="Reset code" danger onClose={() => setReset(false)}
      onConfirm={async () => { if (await run(() => resetInvite(project))) say('New invite code ready') }} />}
  </Page>
}

/* ---------- members ---------- */
export function MembersPage({ id }: { id: string }) {
  const data = useData()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const { push } = useNav()
  const { run } = useRun()
  const say = useToast()
  const [who, setWho] = useState<Member>()
  const [removing, setRemoving] = useState<Member>()
  const members = data.members[id] ?? []
  if (!project) return <Page><Appbar title="Members" /><div className="empty-note">This project isn’t available.</div></Page>
  const owner = project.ownerId === data.user.uid && !project.archivedAt
  const roleOf = (member: Member) => member.id === project.ownerId ? 'Leader' : member.id === project.coLeader ? 'Co-leader' : 'Member'
  const rank = (member: Member) => member.id === project.ownerId ? 0 : member.id === project.coLeader ? 1 : 2
  const ordered = [...members].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  return <Page>
    <Appbar title="Members" right={isLeader(project, data.user.uid) && !project.archivedAt ? <button className="circ" aria-label="Invite members" onClick={() => push({ n: 'invite', id })}><Plus size={20} /></button> : undefined} />
    <div className="rows" style={{ marginTop: 16 }}>{ordered.map(member => {
      const editable = owner && member.id !== project.ownerId
      const inner = <><Avatar name={member.name} size={34} me={member.id === data.user.uid} /><b>{member.name}{member.id === data.user.uid ? ' (you)' : ''}</b><i>{roleOf(member)}</i>{editable && <ChevronRight size={16} className="mid" />}</>
      return editable ? <button className="mem-row" key={member.id} onClick={() => setWho(member)}>{inner}</button> : <div className="mem-row" key={member.id}>{inner}</div>
    })}</div>
    {owner && members.length > 1 && <p className="hint">Tap a member to change their role or remove them. A co-leader can assign parts and review drafts.</p>}
    {who && <Sheet title={who.name} hint={roleOf(who)} onClose={() => setWho(undefined)}><div className="sheet-card">
      {who.id === project.coLeader ?
        <button className="dropdown-opt" onClick={() => { setWho(undefined); void run(() => setCoLeader(id, ''), false).then(() => say(who.name + ' is now a member')) }}>Make member</button> :
        <button className="dropdown-opt" onClick={() => { setWho(undefined); void run(() => setCoLeader(id, who.id), false).then(() => say(who.name + ' is now co-leader')) }}>Make co-leader</button>}
      <button className="dropdown-opt" style={{ color: 'var(--danger)' }} onClick={() => { setRemoving(who); setWho(undefined) }}>Remove from project</button>
    </div><button className="btn wide" style={{ background: 'var(--surf)' }} onClick={() => setWho(undefined)}>Cancel</button></Sheet>}
    {removing && <ConfirmSheet title={'Remove ' + removing.name + '?'} text="They lose access to this project. Their submitted work and messages stay visible to the group." action="Remove from project" danger onClose={() => setRemoving(undefined)}
      onConfirm={async () => { if (await run(() => removeProjectMember(project, removing.id))) say(removing.name + ' was removed') }} />}
  </Page>
}

/* ---------- search ---------- */
type Hit = { key: string; group: 'Parts' | 'Comments' | 'Sources' | 'Chat' | 'Meetings'; title: string; text: string; route: Route }
function Highlight({ text, q }: { text: string; q: string }) {
  const at = text.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0 || !q) return <>{text}</>
  return <>{text.slice(0, at)}<mark className="hl">{text.slice(at, at + q.length)}</mark>{text.slice(at + q.length)}</>
}
export function SearchPage({ id }: { id: string }) {
  const data = useData()
  const { pop, push } = useNav()
  const [q, setQ] = useState('')
  const [corpus, setCorpus] = useState<Hit[] & { raw?: never }>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const loaded = useRef(false)
  const parts = data.parts[id] ?? []
  const load = async () => {
    if (loaded.current) return
    loaded.current = true
    setLoading(true)
    try {
      const [chat, meetings, comments, sources] = await Promise.all([recentEntries(id, 'chat'), recentEntries(id, 'meetings'), recentEntries(id, 'comments'), getSources(id)])
      const all: (Hit & { body: string })[] = []
      const nameOf = (uid: string) => data.name(id, uid)
      for (const part of parts) all.push({ key: 'p' + part.id, group: 'Parts', title: part.title, text: part.instructions || part.status, body: part.title + ' ' + part.instructions, route: { n: 'part', id, part: part.id } })
      for (let index = 0; index < parts.length; index += 6) {
        const batch = parts.slice(index, index + 6).filter(part => part.version > 0)
        const lists = await Promise.all(batch.map(part => listRevisions(id, part.id)))
        batch.forEach((part, at) => lists[at].forEach((rev: Revision) => all.push({ key: 'r' + rev.id, group: 'Parts', title: part.title + ' · Draft ' + rev.version, text: rev.text, body: rev.text + ' ' + rev.link, route: { n: 'part', id, part: part.id, tab: rev.id === part.latest ? 'Write' : 'Revisions' } })))
      }
      comments.forEach(entry => all.push({ key: 'c' + entry.id, group: 'Comments', title: nameOf(entry.author) + ' · ' + (parts.find(part => part.id === entry.part)?.title ?? 'Part'), text: entry.text, body: entry.text, route: { n: 'comments', id, part: entry.part, rev: entry.revision } }))
      sources.forEach((source: Source) => all.push({ key: 's' + source.id, group: 'Sources', title: source.title, text: reference(source), body: [source.title, source.notes, source.citation, source.link, source.apa?.creators ?? ''].join(' '), route: { n: 'sourceform', id, source: source.id } }))
      chat.forEach(entry => all.push({ key: 'm' + entry.id, group: 'Chat', title: nameOf(entry.author), text: entry.text, body: entry.text, route: { n: 'chat', id } }))
      meetings.forEach(entry => all.push({ key: 'e' + entry.id, group: 'Meetings', title: entry.title, text: entry.text, body: entry.title + ' ' + entry.text, route: { n: 'meeting', id, entry: entry.id } }))
      setCorpus(all as never)
    } catch (e) { loaded.current = false; setError(e instanceof Error ? e.message : 'Search could not load.') } finally { setLoading(false) }
  }
  const term = q.trim()
  useEffect(() => { if (term.length >= 2) void load() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [term.length >= 2])
  const hits = useMemo(() => {
    if (term.length < 2 || !corpus) return []
    const low = term.toLowerCase()
    return (corpus as unknown as (Hit & { body: string })[]).filter(item => item.body.toLowerCase().includes(low)).slice(0, 60)
  }, [corpus, term])
  const groups = ['Parts', 'Comments', 'Sources', 'Chat', 'Meetings'] as const
  function snippet(text: string) {
    const at = text.toLowerCase().indexOf(term.toLowerCase())
    if (at < 0) return text.slice(0, 120)
    const start = Math.max(0, at - 36)
    return (start ? '…' : '') + text.slice(start, start + 140)
  }
  return <Page>
    <div className="row" style={{ height: 46, gap: 12 }}>
      <label className="field sp" style={{ gap: 10 }}><Search size={18} /><input autoFocus value={q} onChange={event => setQ(event.target.value)} placeholder="Search this project" aria-label="Search this project" enterKeyHint="search" />
        {q && <button aria-label="Clear" onClick={() => setQ('')}><X size={18} /></button>}</label>
      <button style={{ fontWeight: 620, fontSize: 15 }} onClick={pop}>Cancel</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {term.length < 2 ? <p className="empty-note">Search parts, drafts, comments, sources, chat and meeting notes.</p> :
      loading || !corpus ? <p className="empty-note" role="status">Searching…</p> : !hits.length ? <p className="empty-note">No matches for “{term}”.</p> :
        groups.map(group => {
          const list = hits.filter(hit => hit.group === group)
          return list.length ? <div key={group}><Sec title={group} n={list.length} /><Rows>{list.map(hit => <button className="ri top" key={hit.key} onClick={() => push(hit.route)}>
            <div className="sp"><div className="ti" style={{ fontSize: 15 }}>{hit.title}</div><div className="su" style={{ lineHeight: 1.4 }}><Highlight text={snippet(hit.text)} q={term} /></div></div></button>)}</Rows></div> : null
        })}
  </Page>
}

/* ---------- deadlines ---------- */
export function DeadlinesPage({ id }: { id: string }) {
  const data = useData()
  const { push } = useNav()
  const parts = data.parts[id] ?? []
  const today = isoToday()
  const week = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-') })()
  const due = parts.filter(part => part.due && part.status !== 'Approved' && part.status !== 'Submitted').sort((a, b) => a.due.localeCompare(b.due))
  const groups = [
    { title: 'Overdue', list: due.filter(part => part.due < today) }, { title: 'Due this week', list: due.filter(part => part.due >= today && part.due <= week) },
    { title: 'Waiting for review', list: parts.filter(part => part.status === 'Submitted') }, { title: 'Later', list: due.filter(part => part.due > week) },
  ]
  return <Page>
    <Appbar title="Deadlines" />
    {groups.every(group => !group.list.length) && <div className="empty-note">No deadlines yet. Add due dates to parts to see them here.</div>}
    {groups.filter(group => group.list.length).map(group => <div key={group.title}><Sec title={group.title} n={group.list.length} />
      <Rows>{group.list.map(part => <button className="ri" key={part.id} onClick={() => push({ n: 'part', id, part: part.id })}>
        <Circle state={group.title === 'Overdue' ? 'over' : 'todo'} /><div className="sp"><div className="ti">{part.title}</div><div className="su">{part.status}</div></div>
        <span className={'rt' + (group.title === 'Overdue' ? ' over' : '')}>{part.due ? dueText(part.due).text : ''}</span></button>)}</Rows></div>)}
  </Page>
}

/* ---------- reorder ---------- */
export function ReorderPage({ id }: { id: string }) {
  const data = useData()
  const project = data.project(id)
  const { pop } = useNav()
  const { run, busy } = useRun()
  const rank = new Map(project?.partOrder?.map((value, index) => [value, index]))
  const [order, setOrder] = useState<Part[]>(() => (data.parts[id] ?? []).slice().sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9)))
  if (!project) return <Page><Appbar title="Reorder parts" /></Page>
  function move(index: number, by: number) {
    setOrder(current => { const next = [...current]; [next[index], next[index + by]] = [next[index + by], next[index]]; return next })
  }
  return <Page cta foot={<div className="cta"><button className="btn d" disabled={busy} onClick={async () => { if (await run(() => reorderParts(project, order.map(part => part.id)))) pop() }}>{busy && <Busy />}Save order</button></div>}>
    <Appbar title="Reorder parts" />
    <p className="hint" style={{ marginTop: 14 }}>The order here is the order of the paper when you download it.</p>
    <div style={{ marginTop: 12 }}><Rows>{order.map((part, index) => <div className="ri" key={part.id}><span className="num">{index + 1}</span><span className="ti sp" style={{ fontSize: 15 }}>{part.title}</span>
      <button className="circ sm" aria-label={'Move ' + part.title + ' up'} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
      <button className="circ sm" aria-label={'Move ' + part.title + ' down'} disabled={index === order.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button></div>)}</Rows></div>
  </Page>
}

/* ---------- download ---------- */
const kinds: { id: ExportKind; label: string }[] = [{ id: 'pdf', label: 'PDF' }, { id: 'docx', label: 'Word' }, { id: 'txt', label: 'Text' }]
export function DownloadPage({ id, part: only }: { id: string; part?: string }) {
  const data = useData()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const say = useToast()
  const [kind, setKind] = useState<ExportKind>('pdf')
  const rank = new Map(project?.partOrder?.map((value, index) => [value, index]))
  const parts = useMemo(() => (data.parts[id] ?? []).slice().sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.parts, id, project?.partOrder])
  const mineDraft = only && project ? readDraft(data.user.uid, id, only) : null
  const [picked, setPicked] = useState<string[] | undefined>(only ? [only] : undefined)
  const [useLocal, setUseLocal] = useState(false)
  const [cover, setCover] = useState(false)
  const [toc, setToc] = useState(false)
  const [refs, setRefs] = useState(false)
  const [school, setSchool] = useState('')
  const [authors, setAuthors] = useState('')
  const [course, setCourse] = useState('')
  const [date, setDate] = useState(isoToday())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!project) return <Page><Appbar title="Download" /><div className="empty-note">This project isn’t available.</div></Page>
  const ready = parts.filter(part => part.latest)
  const chosen = (picked ?? ready.map(part => part.id)).filter(value => ready.some(part => part.id === value))
  const toggle = (value: string) => setPicked(chosen.includes(value) ? chosen.filter(item => item !== value) : [...chosen, value])
  const approvedIds = ready.filter(part => part.status === 'Approved').map(part => part.id)
  const single = Boolean(only)
  async function go() {
    setBusy(true)
    setError('')
    try {
      const paper = project!.paper ?? defaultPaper
      const list = parts.filter(part => chosen.includes(part.id))
      const exportParts: ExportPart[] = await Promise.all(list.map(async part => {
        if (single && useLocal && mineDraft) return { name: part.title, doc: parseDoc(mineDraft.doc, mineDraft.text, paper) }
        const rev = await getRevision(id, part)
        const extra = [safeDraftLink(rev.link) && 'Link: ' + safeDraftLink(rev.link), ...(rev.files ?? []).map(file => 'Attached file: ' + file.name), rev.pdf && 'Attached file: ' + rev.pdf.name].filter((line): line is string => Boolean(line))
        return { name: part.title, doc: parseDoc(rev.doc, rev.text, paper), extra }
      }))
      const sources = refs ? await fetchSources(id) : []
      const { buildFile } = await import('../paper/exportDoc')
      const blob = await buildFile(kind, exportParts, {
        title: single ? list[0]?.title ?? project!.title : project!.title, format: paper, toc: toc && !single && kind === 'docx',
        cover: cover && !single ? [school, authors, course, date ? longDate(date) : ''].map(value => value.trim()).filter(Boolean) : undefined,
        references: refs ? referenceList(sources) : undefined,
      })
      saveDownload(blob, safeName(single ? list[0]?.title ?? project!.title : project!.title) + '.' + kindExt[kind])
      say('Download ready')
    } catch (e) { setError(e instanceof Error ? e.message : 'The file could not be made. Try again.') } finally { setBusy(false) }
  }
  const input = (label: string, value: string, set: (value: string) => void, type = 'text') => <Field label={label}><input className="inp" type={type} value={value} maxLength={200} onChange={event => set(event.target.value)} /></Field>
  return <Page cta foot={<div className="cta"><button className="btn d" disabled={busy || !chosen.length} onClick={() => void go()}>{busy ? <Busy /> : <Download size={18} />}{busy ? 'Making your file…' : chosen.length > 1 ? 'Download ' + chosen.length + ' parts' : 'Download'}</button></div>}>
    <Appbar title={single ? 'Download part' : 'Download paper'} />
    {error && <p className="error" role="alert">{error}</p>}
    <Sec title="Format" />
    <div className="chips" style={{ marginTop: 0 }} role="group" aria-label="File format">{kinds.map(item => <button key={item.id} className={'chip' + (kind === item.id ? ' on' : '')} aria-pressed={kind === item.id} onClick={() => setKind(item.id)}>{item.label}</button>)}</div>
    <p className="hint">{kind === 'pdf' ? 'Best for printing or sending. Each part starts on a new page.' : kind === 'docx' ? 'Opens in Word so you can keep editing.' : 'Plain text only. Pictures and formatting are left out.'}</p>
    {!single && <><Sec title="Parts" n={chosen.length + ' of ' + ready.length} more={<span className="row" style={{ marginLeft: 'auto', gap: 14 }}>
      <button className="link" onClick={() => setPicked(ready.map(part => part.id))}>All</button>
      <button className="link" disabled={!approvedIds.length} onClick={() => setPicked(approvedIds)}>Approved</button></span>} />
    <Rows>{parts.map(part => {
      const has = Boolean(part.latest)
      const on = chosen.includes(part.id)
      return <button className="ri" key={part.id} disabled={!has} onClick={() => toggle(part.id)} style={has ? undefined : { opacity: .55 }}>
        <span className={'chk' + (on ? ' ok' : '')}>{on && <Check />}</span>
        <div className="sp"><div className="ti">{part.title}</div><div className="su">{has ? part.status + ' · Draft ' + part.version : 'No draft yet'}</div></div></button>
    })}</Rows>
    {!ready.length && <p className="hint">No drafts have been submitted yet.</p>}</>}
    {single && <>{parts.filter(part => part.id === only).map(part => <div key={part.id} style={{ marginTop: 20 }}><Rows><div className="ri"><div className="sp"><div className="ti">{part.title}</div><div className="su">{part.latest ? part.status + ' · Draft ' + part.version : 'No submitted draft yet'}</div></div></div></Rows></div>)}
      {mineDraft && <><Sec title="Version" /><div className="chips" style={{ marginTop: 0 }}>
        <button className={'chip' + (!useLocal ? ' on' : '')} onClick={() => setUseLocal(false)} disabled={!ready.some(part => part.id === only)}>Submitted</button>
        <button className={'chip' + (useLocal ? ' on' : '')} onClick={() => setUseLocal(true)}>My current draft</button></div></>}</>}
    {!single && <><Sec title="Options" /><Rows>
      <div className="ri"><div className="sp"><div className="ti">Cover page</div><div className="su">Title, school, authors and date</div></div><button className={'switch' + (cover ? ' on' : '')} role="switch" aria-checked={cover} aria-label="Cover page" onClick={() => setCover(!cover)}><i /></button></div>
      {kind === 'docx' && <div className="ri"><div className="sp"><div className="ti">Table of contents</div><div className="su">Update it in Word to fill page numbers</div></div><button className={'switch' + (toc ? ' on' : '')} role="switch" aria-checked={toc} aria-label="Table of contents" onClick={() => setToc(!toc)}><i /></button></div>}
      <div className="ri"><div className="sp"><div className="ti">References</div><div className="su">Add the project’s sources at the end</div></div><button className={'switch' + (refs ? ' on' : '')} role="switch" aria-checked={refs} aria-label="References" onClick={() => setRefs(!refs)}><i /></button></div>
    </Rows>
      {cover && <>{input('School', school, setSchool)}{input('Authors', authors, setAuthors)}{input('Class or course', course, setCourse)}{input('Date', date, setDate, 'date')}</>}</>}
    {single && <><Sec title="Options" /><Rows><div className="ri"><div className="sp"><div className="ti">References</div><div className="su">Add the project’s sources at the end</div></div><button className={'switch' + (refs ? ' on' : '')} role="switch" aria-checked={refs} aria-label="References" onClick={() => setRefs(!refs)}><i /></button></div></Rows></>}
    <p className="hint">The file uses the project’s paper format. Parts follow the project order.</p>
    <div className="page-pad-bottom" />
    {void MessageCircle}{void FileText}{void Bar}
  </Page>
}
