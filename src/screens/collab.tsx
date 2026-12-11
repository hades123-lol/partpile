import { lookupDoi } from '../doi'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, Copy, File as FileIcon, MapPin, Pin, PinOff, Plus, Send, Trash2, Users, Video } from 'lucide-react'
import {
  addEntry, addSource, assignMeetingTask, loadPdf, pinMessage, removeEntry, reactionKinds, removeSource, setGoing, setReaction, setResolved, updateSource, watchEntries, watchGoing, watchPinned, watchSources,
  type Entry, type Part, type Project, type Source,
} from '../data'
import { Appbar, Avatar, Avatars, Busy, ConfirmSheet, Field, MenuSheet, Page, Rows, Sec, clock, dayLabel, dueText, isoToday, longDate, shortDate, trackSync, useRun, useToast } from '../kit'
import { useNav } from '../nav'
import { isLeader, useData } from '../store'
import { Sheet, safeDraftLink } from '../ui'
import { citationGaps, reference, referenceList } from '../citations'
import { FileViewer } from './files'

function useEntries(project: string, kind: 'chat' | 'meetings' | 'defense') {
  const [entries, setEntries] = useState<Entry[]>()
  const [error, setError] = useState('')
  useEffect(() => watchEntries(project, kind, setEntries, e => setError(e.message)), [project, kind])
  return { entries, error }
}

/* ---------- sources ---------- */
function useSources(id: string) {
  const [sources, setSources] = useState<Source[]>()
  useEffect(() => watchSources(id, setSources, () => setSources([])), [id])
  return sources
}

export function SourcesTab({ project, writable }: { project: Project; parts: Part[]; leader: boolean; writable: boolean }) {
  const sources = useSources(project.id)
  const { push } = useNav()
  const say = useToast()
  return <>
    <div className="row" style={{ margin: '18px 2px 8px' }}><b className="sp" style={{ fontWeight: 650, fontSize: 15 }}>{sources ? sources.length + (sources.length === 1 ? ' source' : ' sources') : 'Sources'}</b>
      {!!sources?.length && <button className="link" onClick={async () => {
        try { await navigator.clipboard.writeText(referenceList(sources).join('\n\n')); say('APA list copied') } catch { say('Copy didn’t work on this browser.', undefined, true) }
      }}>Copy APA list</button>}</div>
    {!sources ? <div className="empty-note">Loading sources…</div> : !sources.length ? <div className="empty-note">No sources yet. Add the articles and websites your group will cite.</div> :
      <Rows>{sources.map(source => <button className="ri top" key={source.id} onClick={() => push({ n: 'sourceform', id: project.id, source: source.id })}>
        <div className="sp"><div className="ti" style={{ fontSize: 15, lineHeight: 1.3 }}>{source.title}</div><div className="su" style={{ lineHeight: 1.4 }}>{reference(source)}</div>
          {citationGaps(source).length > 0 && <div className="su" style={{ color: 'var(--warn)' }}>Missing: {citationGaps(source).join(', ')}</div>}</div>
        {source.pdf && <span className="ico" style={{ marginTop: 2 }}><FileIcon size={18} /></span>}</button>)}</Rows>}
    {writable && <button className="btn d fab" onClick={() => push({ n: 'sourceform', id: project.id })}><Plus size={18} />Add source</button>}
  </>
}

export function SourceForm({ id, source: sourceId }: { id: string; source?: string }) {
  const data = useData()
  const sources = useSources(id)
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const source = sourceId ? sources?.find(item => item.id === sourceId) : undefined
  const parts = data.parts[id] ?? []
  const { pop } = useNav()
  const { run, busy } = useRun()
  const uid = data.user.uid
  const editable = Boolean(project && !project.archivedAt && (!source || isLeader(project, uid) || source.author === uid))
  const loadedFor = useRef('')
  const [f, setF] = useState({ title: '', creators: '', year: '', publisher: '', link: '', citation: '', notes: '', part: '' })
  const [file, setFile] = useState<File>()
  const [pick, setPick] = useState(false)
  const [remove, setRemove] = useState(false)
  const [viewing, setViewing] = useState(false)
  const [error, setError] = useState('')
  const [doi, setDoi] = useState('')
  const [looking, setLooking] = useState(false)
  const [found, setFound] = useState(false)
  async function fill() {
    setLooking(true); setError(''); setFound(false)
    try {
      const result = await lookupDoi(doi)
      setF(current => ({ ...current, ...result }))
      setFound(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'The DOI couldn’t be looked up.') } finally { setLooking(false) }
  }
  useEffect(() => {
    if (source && loadedFor.current !== source.id) {
      loadedFor.current = source.id
      setF({ title: source.title, creators: source.apa?.creators ?? '', year: source.apa?.year ?? '', publisher: source.apa?.publisher ?? '', link: source.link, citation: source.citation, notes: source.notes, part: source.part })
    }
  }, [source])
  const set = (key: keyof typeof f) => (event: { target: { value: string } }) => setF(current => ({ ...current, [key]: event.target.value }))
  if (sourceId && !sources) return <Page><Appbar title="Source" /><div className="empty-note">Loading…</div></Page>
  if (sourceId && !source) return <Page><Appbar title="Source" /><div className="empty-note">This source was removed.</div></Page>
  async function save() {
    if (!f.title.trim()) { setError('Enter a title.'); return }
    const link = f.link.trim() ? safeDraftLink(f.link.trim()) : ''
    if (f.link.trim() && !link) { setError('Use an HTTPS link for the source.'); return }
    if (f.year && !/^\d{4}$/.test(f.year)) { setError('Use a 4-digit year, like 2024.'); return }
    setError('')
    const fields = { title: f.title.trim(), citation: f.citation.trim(), notes: f.notes.trim(), part: f.part, link, apa: { creators: f.creators.trim(), year: f.year.trim(), publisher: f.publisher.trim() } }
    const ok = await run(() => source ? updateSource(id, source.id, fields) : addSource(id, uid, fields, file))
    if (ok) pop()
  }
  const partName = parts.find(part => part.id === f.part)?.title
  const pdfName = source?.pdf?.name ?? file?.name
  return <Page cta foot={editable ? <div className="cta"><button className="btn d" disabled={busy} onClick={() => void save()}>{busy && <Busy />}{source ? 'Save source' : 'Add source'}</button></div> : undefined}>
    <Appbar title={source ? (editable ? 'Edit source' : 'Source') : 'Add source'} />
    {error && <p className="error" role="alert">{error}</p>}
    {!source && editable && <div className="card note-card" style={{ marginTop: 6 }}>
      <b>Have a DOI?</b>
      <p>Paste it and we’ll fill in the title, authors, year and journal.</p>
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <input className="inp sp" style={{ margin: 0 }} value={doi} onChange={event => setDoi(event.target.value)} placeholder="10.1234/abcd or doi.org link" autoCapitalize="none" autoCorrect="off" inputMode="url" aria-label="DOI" />
        <button type="button" className="btn d sm" disabled={!doi.trim() || looking} onClick={() => void fill()}>{looking ? <Busy /> : 'Fill in'}</button>
      </div>
      {found && <p className="mid" style={{ marginTop: 8 }}>Filled in from the DOI. Check it against the paper before you save.</p>}
    </div>}
    <fieldset disabled={!editable || busy} style={{ border: 0, padding: 0, minWidth: 0 }}>
      <Field label="Title"><input className="inp" value={f.title} maxLength={160} onChange={set('title')} placeholder="Study habits of senior high students" autoFocus={!source} /></Field>
      <Field label="Authors" hint="Last name, initials"><input className="inp" value={f.creators} maxLength={240} onChange={set('creators')} placeholder="Reyes, L., & Cruz, J." /></Field>
      <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
        <div style={{ width: 120 }}><Field label="Year"><input className="inp" inputMode="numeric" maxLength={4} value={f.year} onChange={set('year')} placeholder="2024" /></Field></div>
        <div className="sp"><Field label="Publisher or site"><input className="inp" value={f.publisher} maxLength={160} onChange={set('publisher')} /></Field></div>
      </div>
      <Field label="Link" hint="(optional)"><input className="inp" type="url" value={f.link} maxLength={2000} onChange={set('link')} placeholder="https://" autoCapitalize="none" /></Field>
      <span className="lbl">Used in</span>
      <Rows><button className="ri" type="button" onClick={() => setPick(true)}><span className="ti sp" style={{ fontSize: 15, color: partName ? undefined : 'var(--mid)' }}>{partName ?? 'General source'}</span><ChevronRight size={18} className="mid" /></button></Rows>
      <Field label="Full citation" hint="(optional, replaces the generated one)"><textarea className="inp" value={f.citation} maxLength={1500} onChange={set('citation')} /></Field>
      <Field label="Notes" hint="(optional)"><textarea className="inp" value={f.notes} maxLength={3000} onChange={set('notes')} placeholder="What is useful in this source?" /></Field>
      {(!source || source.pdf) && <><span className="lbl">PDF copy <small>(optional, up to 5 MB)</small></span>
        <Rows>{source?.pdf ? <button type="button" className="ri" onClick={() => setViewing(true)}><span className="ext">PDF</span><span className="ti sp" style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{pdfName}</span><span className="link">Open</span></button> :
          <label className="ri add" style={{ cursor: 'pointer' }}><Plus size={18} />{file ? file.name : 'Attach a PDF'}<input type="file" accept="application/pdf,.pdf" hidden onChange={event => setFile(event.target.files?.[0])} /></label>}</Rows></>}
    </fieldset>
    {source && editable && <button className="btn wide" style={{ color: 'var(--danger)', marginTop: 20 }} onClick={() => setRemove(true)}>Remove source</button>}
    {source && !editable && <p className="hint">{reference(source)}</p>}
    {pick && <Sheet title="Used in" onClose={() => setPick(false)}><div className="sheet-card">
      <button className="dropdown-opt" onClick={() => { setF({ ...f, part: '' }); setPick(false) }}><span className="sp">General source</span>{!f.part && <Check size={18} />}</button>
      {parts.map(part => <button className="dropdown-opt" key={part.id} onClick={() => { setF({ ...f, part: part.id }); setPick(false) }}><span className="sp">{part.title}</span>{f.part === part.id && <Check size={18} />}</button>)}</div></Sheet>}
    {remove && source && <ConfirmSheet title="Remove source?" text="It will be removed for everyone in this project." action="Remove source" danger onClose={() => setRemove(false)}
      onConfirm={async () => { if (await run(() => removeSource(id, source))) pop() }} />}
    {viewing && source?.pdf && <FileViewer name={source.pdf.name} type="application/pdf" load={() => loadPdf(id, { ...source.pdf!, source: source.id })} onClose={() => setViewing(false)} />}
  </Page>
}

/* ---------- chat ---------- */
export function ChatPage({ id }: { id: string }) {
  const data = useData()
  const { push } = useNav()
  const say = useToast()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const { entries, error } = useEntries(id, 'chat')
  const [pinned, setPinned] = useState<Entry[]>([])
  const [text, setText] = useState('')
  const [menu, setMenu] = useState<Entry>()
  const end = useRef<HTMLDivElement>(null)
  const uid = data.user.uid
  const messages = useMemo(() => entries?.slice().reverse() ?? [], [entries])
  useEffect(() => watchPinned(id, setPinned, () => { /* ignore */ }), [id])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [messages.length])
  const writable = Boolean(project && !project.archivedAt)
  const leader = Boolean(project && writable && isLeader(project, uid))
  function send() {
    const body = text.trim().slice(0, 1500)
    if (!body) return
    setText('')
    void trackSync(addEntry(id, 'chat', uid, { text: body })).catch(() => { setText(body); say('The message didn’t send. Try again.', undefined, true) })
  }
  function react(entry: Entry, kind: string) {
    if (!writable) return
    void trackSync(setReaction(id, entry.id, uid, entry.reactions?.[uid] === kind ? null : kind)).catch(() => say('That didn’t work. Try again.', undefined, true))
  }
  let lastDay = ''
  return <Page foot={writable ? <div className="composer">
    <textarea className="box" rows={1} value={text} maxLength={1500} placeholder="Message the group" aria-label="Message" onChange={event => { setText(event.target.value); event.target.style.height = 'auto'; event.target.style.height = Math.min(120, event.target.scrollHeight) + 'px' }} />
    <button className="circ ink" aria-label="Send" disabled={!text.trim()} onClick={send}><Send size={20} /></button></div> : undefined}>
    <Appbar title="Group chat" right={<button className="circ" aria-label="Members" onClick={() => push({ n: 'members', id })}><Users size={20} /></button>} />
    {error && <p className="error" role="alert">{error}</p>}
    {pinned[0] && <div className="notice" style={{ marginTop: 12 }}><Pin size={16} style={{ flex: 'none', marginTop: 2 }} /><span>{pinned[0].text.slice(0, 160)}</span></div>}
    {!entries ? <div className="empty-note">Loading messages…</div> : !messages.length && <div className="empty-note">No messages yet. Say hi to your group.</div>}
    <div className="chat" role="log" style={{ paddingBottom: 70 }}>
      {messages.map((entry, index) => {
        const ms = entry.createdAt?.toMillis() ?? Date.now()
        const label = dayLabel(ms)
        const header = label !== lastDay ? <div className="day">{label}</div> : null
        lastDay = label
        const mine = entry.author === uid
        const who = data.name(id, entry.author)
        const before = messages[index - 1]
        const after = messages[index + 1]
        const near = (a?: Entry, b?: Entry) => Boolean(a && b && a.author === b.author && Math.abs((a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0)) < 5 * 60_000 && dayLabel(a.createdAt?.toMillis() ?? 0) === dayLabel(b.createdAt?.toMillis() ?? 0))
        const first = !near(before, entry)
        const last = !near(entry, after)
        const counts = reactionKinds.map(kind => ({ ...kind, n: Object.values(entry.reactions ?? {}).filter(value => value === kind.id).length })).filter(kind => kind.n > 0)
        const mineKind = entry.reactions?.[uid]
        return <div key={entry.id}>{header}
          <div className={'bub' + (mine ? ' me' : '') + (first ? '' : ' cont') + (last ? ' end' : '')}>
            {!mine && (last ? <Avatar name={who} size={28} /> : <span className="av-gap" />)}
            <div className="in">
              {!mine && first && <div className="who">{who} · {clock(ms)}</div>}
              {entry.pinned && <div className="pin">Pinned</div>}
              <button className="tx" onClick={() => setMenu(entry)}>{entry.text}</button>
              {counts.length > 0 && <div className="reacts">{counts.map(kind => <button key={kind.id} className={'rx' + (mineKind === kind.id ? ' mine' : '')} aria-label={kind.label + ', ' + kind.n + (mineKind === kind.id ? ', yours. Tap to remove' : '')} disabled={!writable}
                onClick={() => react(entry, kind.id)}><span>{kind.emoji}</span>{kind.n > 1 && <b>{kind.n}</b>}</button>)}</div>}
              {mine && last && <div className="when">{clock(ms)}</div>}
            </div></div></div>
      })}
      <div ref={end} />
    </div>
    {menu && <MenuSheet title="Message" onClose={() => setMenu(undefined)} top={writable ? <div className="react-bar" role="group" aria-label="React to this message">{reactionKinds.map(kind =>
      <button key={kind.id} className={menu.reactions?.[uid] === kind.id ? 'on' : ''} aria-label={kind.label} aria-pressed={menu.reactions?.[uid] === kind.id} onClick={() => { react(menu, kind.id); setMenu(undefined) }}>{kind.emoji}</button>)}</div> : undefined} items={[
      { label: 'Copy text', icon: <Copy size={20} />, onClick: () => void navigator.clipboard?.writeText(menu.text).then(() => say('Copied')).catch(() => say('Copy didn’t work.', undefined, true)) },
      { label: menu.pinned ? 'Unpin message' : 'Pin message', icon: menu.pinned ? <PinOff size={20} /> : <Pin size={20} />, hidden: !leader, onClick: () => void trackSync(pinMessage(id, menu.id, !menu.pinned)).catch(() => say('That didn’t work. Try again.', undefined, true)) },
      { label: 'Remove message', icon: <Trash2 size={20} />, danger: true, hidden: !writable || (menu.author !== uid && !leader), onClick: () => void trackSync(removeEntry(id, 'chat', menu.id)).catch(() => say('That didn’t work. Try again.', undefined, true)) },
    ]} />}
  </Page>
}

/* ---------- meetings ---------- */
const split = (entry: Entry) => {
  const [when, ...place] = (entry.slides || '').split('|')
  return { when: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when) ? when : '', place: place.join('|') }
}
const isLink = (text: string) => /^https:\/\/[^\s]+$/.test(text)
const whenMs = (when: string) => new Date(when).getTime()
const whenText = (when: string) => {
  const date = new Date(when)
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) + ' · ' + date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function NextMeeting({ project, entry }: { project: string; entry: Entry }) {
  const data = useData()
  const { push } = useNav()
  const [going, setGoingState] = useState<Record<string, boolean>>({})
  const members = data.members[project] ?? []
  const say = useToast()
  useEffect(() => watchGoing(project, entry.id, setGoingState, () => { /* ignore */ }), [project, entry.id])
  const { when, place } = split(entry)
  const uid = data.user.uid
  const yes = members.filter(member => going[member.id] === true)
  const rsvp = (value: boolean) => void trackSync(setGoing(project, entry.id, uid, value)).catch(() => say('That didn’t save. Try again.', undefined, true))
  return <div className="card" style={{ padding: 18 }}>
    <button style={{ display: 'block', width: '100%', textAlign: 'left' }} onClick={() => push({ n: 'meeting', id: project, entry: entry.id })}>
      <div style={{ fontWeight: 650, fontSize: 18 }}>{whenText(when)}</div>
      <div className="mid" style={{ fontSize: 14, marginTop: 4 }}>{entry.title}</div>
      {place && (isLink(place) ? <a className="btn d" style={{ marginTop: 12 }} href={place} target="_blank" rel="noopener noreferrer"><Video size={18} />Join call</a>
        : <div className="row mid" style={{ marginTop: 8, fontSize: 14, gap: 8 }}><MapPin size={16} />{place}</div>)}
    </button>
    <div className="row" style={{ marginTop: 14, gap: 10 }}><div className="mid sp" style={{ fontSize: 13 }}>{yes.length} of {members.length} {yes.length === 1 ? 'is' : 'are'} going</div><Avatars names={yes.map(member => member.name)} /></div>
    <div className="row" style={{ marginTop: 16 }}>
      <button className={'btn sp' + (going[uid] === true ? ' d' : '')} style={{ height: 46 }} aria-pressed={going[uid] === true} onClick={() => rsvp(true)}>I’m going</button>
      <button className={'btn sp' + (going[uid] === false ? ' d' : '')} style={{ height: 46 }} aria-pressed={going[uid] === false} onClick={() => rsvp(false)}>Can’t make it</button>
    </div>
  </div>
}

export function MeetingsTab({ project, writable }: { project: Project; leader: boolean; writable: boolean }) {
  const { entries } = useEntries(project.id, 'meetings')
  const { push } = useNav()
  const now = Date.now()
  const upcoming = (entries ?? []).filter(entry => { const { when } = split(entry); return when && whenMs(when) >= now - 3_600_000 }).sort((a, b) => whenMs(split(a).when) - whenMs(split(b).when))
  const past = (entries ?? []).filter(entry => !upcoming.includes(entry)).sort((a, b) => (whenMs(split(b).when) || b.createdAt?.toMillis() || 0) - (whenMs(split(a).when) || a.createdAt?.toMillis() || 0))
  return <>
    {!entries ? <div className="empty-note">Loading meetings…</div> : <>
      <Sec title="Next meeting" />
      {upcoming[0] ? <NextMeeting project={project.id} entry={upcoming[0]} /> : <div className="card empty-note r24">No meeting planned. Tap Add meeting to set a time and place.</div>}
      {upcoming.length > 1 && <><Sec title="Later" n={upcoming.length - 1} /><Rows>{upcoming.slice(1).map(entry => <button className="ri" key={entry.id} onClick={() => push({ n: 'meeting', id: project.id, entry: entry.id })}>
        <div className="sp"><div className="ti">{whenText(split(entry).when)}</div><div className="su">{entry.title}</div></div><ChevronRight size={16} className="mid" /></button>)}</Rows></>}
      <Sec title="Past meetings" />
      {past.length ? <Rows>{past.map(entry => {
        const { when } = split(entry)
        const label = when ? shortDate(when.slice(0, 10)) : entry.createdAt ? shortDate(new Date(entry.createdAt.toMillis()).toISOString().slice(0, 10)) : ''
        return <button className="ri" key={entry.id} onClick={() => push({ n: 'meeting', id: project.id, entry: entry.id })}>
          <div className="sp"><div className="ti">{label} · {entry.title}</div><div className="su">{entry.part ? 'Has an action item' : entry.text ? entry.text.slice(0, 60) : 'No notes'}</div></div><ChevronRight size={16} className="mid" /></button>
      })}</Rows> : <div className="card empty-note r24">Meetings you add will be listed here.</div>}
    </>}
    {writable && <button className="btn d fab" onClick={() => push({ n: 'meetingform', id: project.id })}><Plus size={18} />Add meeting</button>}
  </>
}

export function MeetingForm({ id }: { id: string }) {
  const { user } = useData()
  const { pop } = useNav()
  const { run, busy } = useRun()
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(isoToday())
  const [time, setTime] = useState('16:00')
  const [place, setPlace] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  return <Page cta foot={<div className="cta"><button className="btn d" disabled={busy} onClick={async () => {
    if (!title.trim()) { setError('Enter what the meeting is about.'); return }
    if (!date || !time) { setError('Pick a date and time.'); return }
    setError('')
    if (await run(() => addEntry(id, 'meetings', user.uid, { title: title.trim().slice(0, 160), text: notes.trim().slice(0, 3000), slides: (`${date}T${time}|${place.trim().slice(0, 70)}`).slice(0, 100) }))) pop()
  }}>{busy && <Busy />}Add meeting</button></div>}>
    <Appbar title="New meeting" />
    {error && <p className="error" role="alert">{error}</p>}
    <Field label="What is it about?"><input className="inp" value={title} maxLength={160} onChange={event => setTitle(event.target.value)} placeholder="Planning the parts" autoFocus /></Field>
    <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
      <div className="sp"><Field label="Date"><input className="inp" type="date" value={date} onChange={event => setDate(event.target.value)} /></Field></div>
      <div style={{ width: 130 }}><Field label="Time"><input className="inp" type="time" value={time} onChange={event => setTime(event.target.value)} /></Field></div>
    </div>
    <Field label="Place" hint="(optional)"><input className="inp" value={place} maxLength={70} inputMode="url" autoCapitalize="none" onChange={event => setPlace(event.target.value)} placeholder="School library, or a Meet or Zoom link" />
      <a className="link" style={{ display: 'inline-block', marginTop: 8 }} href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer">Make a Google Meet link</a></Field>
    <Field label="Notes" hint="(optional)"><textarea className="inp" value={notes} maxLength={3000} onChange={event => setNotes(event.target.value)} placeholder="Agenda or what you decided" /></Field>
  </Page>
}

export function MeetingPage({ id, entry: entryId }: { id: string; entry: string }) {
  const data = useData()
  const { entries } = useEntries(id, 'meetings')
  const { push, pop } = useNav()
  const { run } = useRun()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const entry = entries?.find(item => item.id === entryId)
  const [task, setTask] = useState(false)
  const [remove, setRemove] = useState(false)
  if (!entries) return <Page><Appbar title="Meeting" /><div className="empty-note">Loading…</div></Page>
  if (!entry || !project) return <Page><Appbar title="Meeting" /><div className="empty-note">This meeting was removed.</div></Page>
  const uid = data.user.uid
  const leader = !project.archivedAt && isLeader(project, uid)
  const { when, place } = split(entry)
  const part = data.parts[id]?.find(item => item.id === entry.part)
  return <Page>
    <Appbar title="Meeting" />
    <h1 className="title26">{entry.title}</h1>
    {when && <div className="meta">{whenText(when)}</div>}
    {place && (isLink(place) ? <a className="link" style={{ marginTop: 6, display: 'inline-flex', gap: 6, alignItems: 'center' }} href={place} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}><Video size={16} />Join call</a>
      : <div className="row mid" style={{ marginTop: 6, fontSize: 14, gap: 8 }}><MapPin size={16} />{place}</div>)}
    <Sec title="Notes" />
    <div className="card" style={{ padding: 18, whiteSpace: 'pre-wrap', lineHeight: 1.5, fontSize: 15, overflowWrap: 'anywhere' }}>{entry.text || <span className="mid">No notes were added.</span>}</div>
    <Sec title="Action item" />
    {entry.part ? <Rows><button className="ri" onClick={() => push({ n: 'part', id, part: entry.part })}><div className="sp"><div className="ti">{part?.title ?? 'Open action item'}</div><div className="su">{part?.status ?? ''}</div></div><ChevronRight size={16} className="mid" /></button></Rows> :
      leader ? <button className="btn wide" style={{ marginTop: 0 }} onClick={() => setTask(true)}><Plus size={18} />Create action item</button> : <div className="card empty-note r24">The leader can turn this meeting into a task.</div>}
    {!project.archivedAt && (entry.author === uid || leader) && <button className="btn wide" style={{ color: 'var(--danger)', marginTop: 24 }} onClick={() => setRemove(true)}>Remove meeting</button>}
    {task && <TaskSheet project={id} entry={entry} onClose={() => setTask(false)} />}
    {remove && <ConfirmSheet title="Remove meeting?" action="Remove meeting" danger onClose={() => setRemove(false)} onConfirm={async () => { if (await run(() => removeEntry(id, 'meetings', entry.id))) pop() }} />}
  </Page>
}

function TaskSheet({ project, entry, onClose }: { project: string; entry: Entry; onClose: () => void }) {
  const data = useData()
  const { run, busy } = useRun()
  const say = useToast()
  const [title, setTitle] = useState(entry.title.slice(0, 100))
  const [assignee, setAssignee] = useState('')
  const [due, setDue] = useState('')
  const members = data.members[project] ?? []
  return <Sheet title="Create action item" onClose={onClose} action={<button className="link" disabled={busy || !title.trim()} onClick={async () => {
    if (await run(() => assignMeetingTask(project, entry, title.trim(), assignee, due))) { say('Action item created'); onClose() }
  }}>{busy ? 'Saving…' : 'Create'}</button>}>
    <div className="sheet-card pad">
      <span className="sheet-label">Task name</span><input className="sheet-input" value={title} maxLength={100} onChange={event => setTitle(event.target.value)} />
      <span className="sheet-label">Assigned to</span>
      <div className="chips" style={{ marginTop: 0 }}><button className={'chip' + (!assignee ? ' on' : '')} onClick={() => setAssignee('')}>Unassigned</button>
        {members.map(member => <button key={member.id} className={'chip' + (assignee === member.id ? ' on' : '')} onClick={() => setAssignee(member.id)}>{member.name}</button>)}</div>
      <span className="sheet-label">Due date</span><input className="sheet-input" type="date" value={due} onChange={event => setDue(event.target.value)} />
    </div>
  </Sheet>
}

/* ---------- defense ---------- */
export function DefensePage({ id }: { id: string }) {
  const data = useData()
  const { push } = useNav()
  const { entries } = useEntries(id, 'defense')
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const [open, setOpen] = useState<Entry>()
  const { run } = useRun()
  const list = useMemo(() => (entries ?? []).slice().sort((a, b) => a.position - b.position), [entries])
  if (!project) return <Page><Appbar title="Defense prep" /></Page>
  const uid = data.user.uid
  const writable = !project.archivedAt
  const leader = writable && isLeader(project, uid)
  const days = project.due ? Math.max(0, Math.round((new Date(project.due + 'T00:00').getTime() - new Date(isoToday() + 'T00:00').getTime()) / 86_400_000)) : undefined
  const ready = list.filter(entry => entry.resolved).length
  return <Page foot={writable ? <button className="btn d fab" style={{ bottom: 'calc(30px + env(safe-area-inset-bottom))' }} onClick={() => push({ n: 'defenseform', id })}><Plus size={18} />Add question</button> : undefined}>
    <Appbar title="Defense prep" />
    {days !== undefined && <div className="card" style={{ marginTop: 16, padding: 18 }}><div className="big">{days} {days === 1 ? 'day' : 'days'}</div><div className="mid" style={{ fontSize: 14, marginTop: 2 }}>Project due {longDate(project.due!)}</div></div>}
    <Sec title="Questions to prepare" n={list.length ? ready + ' of ' + list.length : undefined} />
    {!entries ? <div className="empty-note">Loading…</div> : !list.length ? <div className="card empty-note r24">Add the questions your panel may ask, and who will answer each one.</div> :
      <Rows>{list.map(entry => <div className="ri top" key={entry.id}>
        <button aria-label={entry.resolved ? 'Mark not ready' : 'Mark ready'} aria-pressed={Boolean(entry.resolved)} disabled={!writable} onClick={() => void run(() => setResolved(id, entry.id, !entry.resolved), false)}>
          <span className={'chk' + (entry.resolved ? ' ok' : '')}>{entry.resolved && <Check />}</span></button>
        <button className="sp" style={{ textAlign: 'left' }} onClick={() => setOpen(entry)}><div className="ti" style={{ fontSize: 15, lineHeight: 1.35 }}>{entry.title}</div>
          <div className="su">{entry.assignee ? (entry.assignee === uid ? 'You' : data.name(id, entry.assignee)) + ' answers' : 'No one assigned'} · {entry.resolved ? 'Ready' : 'Not ready'}</div></button></div>)}</Rows>}
    {open && <Sheet title={open.title} onClose={() => setOpen(undefined)}><div className="sheet-card pad">
      <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, paddingTop: 14, overflowWrap: 'anywhere' }}>{open.text || <span className="mid">No notes yet.</span>}</p></div>
      {writable && (open.author === uid || leader) && <button className="btn wide" style={{ color: 'var(--danger)', background: 'var(--surf)' }} onClick={() => { const target = open; setOpen(undefined); void run(() => removeEntry(id, 'defense', target.id), false) }}>Remove question</button>}
    </Sheet>}
  </Page>
}

export function DefenseForm({ id }: { id: string }) {
  const data = useData()
  const { pop } = useNav()
  const { run, busy } = useRun()
  const { entries } = useEntries(id, 'defense')
  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const members = data.members[id] ?? []
  const next = Math.min(999, ((entries ?? []).reduce((max, entry) => Math.max(max, entry.position), 0)) + 1)
  return <Page cta foot={<div className="cta"><button className="btn d" disabled={busy || !entries} onClick={async () => {
    if (!title.trim()) { setError('Enter the question.'); return }
    setError('')
    if (await run(() => addEntry(id, 'defense', data.user.uid, { title: title.trim().slice(0, 160), text: notes.trim().slice(0, 3000), assignee, position: next }))) pop()
  }}>{busy && <Busy />}Add question</button></div>}>
    <Appbar title="New question" />
    {error && <p className="error" role="alert">{error}</p>}
    <Field label="Question"><textarea className="inp" value={title} maxLength={160} onChange={event => setTitle(event.target.value)} placeholder="Why did you choose this research design?" autoFocus /></Field>
    <span className="lbl">Who answers</span>
    <div className="chips" style={{ marginTop: 0 }}><button className={'chip' + (!assignee ? ' on' : '')} onClick={() => setAssignee('')}>No one yet</button>
      {members.map(member => <button key={member.id} className={'chip' + (assignee === member.id ? ' on' : '')} onClick={() => setAssignee(member.id)}>{member.id === data.user.uid ? 'You' : member.name}</button>)}</div>
    <Field label="Answer notes" hint="(optional)"><textarea className="inp" value={notes} maxLength={3000} onChange={event => setNotes(event.target.value)} style={{ minHeight: 140 }} /></Field>
  </Page>
}
void dueText; void FileIcon
