import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Download, FileText, MessageCircle, Pencil, Plus, Send, Upload, X, Ellipsis, Image as ImageIcon, File as FileIcon } from 'lucide-react'
import {
  addChecklistItem, addEntry, defaultPaper, getLiveState, getRevision, isAssigned, loadFile, loadPdf, removeChecklistItem, reviewPart, setChecklistItem, setPaperFormat, setResolved, startPart, submitPart, uploadFiles, watchChecklist, watchEntries, watchRevisions, watchSources,
  fileCount, fileLimit, filesTotalLimit, docLimit, type ChecklistItem, type Entry, type FileInfo, type Revision,
} from '../data'
import { Appbar, Avatar, Bar, Busy, Circle, ConfirmSheet, Field, MenuSheet, Page, Rows, Sec, Tabs, ago, dueText, extOf, fileSize, shortDate, trackSync, useRun, useToast } from '../kit'
import { useNav, type PartTab } from '../nav'
import { displayName, isLeader, useData, useNotifications } from '../store'
import { Sheet, safeDraftLink } from '../ui'
import { inText } from '../citations'
import { countWords, parseDoc, plainText, type PaperDoc, type PaperImage } from '../paper/model'
import { useLive } from '../paper/live'
import { PREF, readLocal } from '../Settings'
import { PaperView } from '../paper/Frame'
import { PaperEditor, type CiteSource } from '../paper/PaperEditor'
import { readDraft, writeDraft } from '../drafts'
import { FileViewer, downloadFile, isPdf } from './files'

/** Files picked on the Write tab, carried to the Submit page. */
const stash = new Map<string, File[]>()
const allowed = /\.(pdf|docx?|pptx?|xlsx?|png|jpe?g|webp|gif|heic)$/i

function useRevisions(id: string, part: string) {
  const [versions, setVersions] = useState<Revision[]>()
  useEffect(() => watchRevisions(id, part, setVersions, () => setVersions([])), [id, part])
  return versions
}
function useChecklist(id: string, part: string) {
  const [items, setItems] = useState<ChecklistItem[]>()
  useEffect(() => watchChecklist(id, part, setItems, () => setItems([])), [id, part])
  return items
}
function useComments(id: string, part: string) {
  const [entries, setEntries] = useState<Entry[]>()
  useEffect(() => watchEntries(id, 'comments', setEntries, () => setEntries([]), part), [id, part])
  return entries
}
const paragraphsOf = (rev?: Revision) => (rev?.text ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
const when = (rev: Revision) => rev.createdAt ? rev.createdAt.toDate().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Just now'

function FileRows({ project, part, rev }: { project: string; part: string; rev: Revision }) {
  const [view, setView] = useState<{ name: string; type: string; load: () => Promise<Uint8Array> }>()
  const say = useToast()
  const files: (FileInfo & { load: () => Promise<Uint8Array> })[] = [
    ...(rev.files ?? []).map((file, slot) => ({ ...file, load: () => loadFile(project, part, rev.id, slot, file) })),
    ...(rev.pdf ? [{ ...rev.pdf, type: 'application/pdf', load: () => loadPdf(project, { ...rev.pdf!, part, revision: rev.id }) }] : []),
  ]
  if (!files.length) return null
  return <>
    <Sec title="Attached files" n={files.length} />
    <Rows>{files.map((file, index) => <div className="ri" key={index}>
      <span className="ext">{extOf(file.name, file.type)}</span>
      <div className="sp" style={{ minWidth: 0 }}><div className="ti" style={{ fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</div><div className="su">{fileSize(file.size)}</div></div>
      <button className="link" onClick={() => setView(file)}>Open</button>
      <button className="link" onClick={() => void downloadFile(file.name, file.type, file.load).catch(() => say('The file could not be downloaded.', undefined, true))}>Download</button>
    </div>)}</Rows>
    {view && <FileViewer name={view.name} type={view.type} load={view.load} onClose={() => setView(undefined)} />}
  </>
}

/* ---------- part page ---------- */
export function PartPage({ id, part: partId, tab: first }: { id: string; part: string; tab?: PartTab }) {
  const data = useData()
  const { push } = useNav()
  const say = useToast()
  const { run, busy } = useRun()
  const { items: notes, mark } = useNotifications()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const part = data.parts[id]?.find(item => item.id === partId)
  const versions = useRevisions(id, partId)
  const checklist = useChecklist(id, partId)
  const comments = useComments(id, partId)
  const [tab, setTab] = useState<PartTab>(first ?? 'Write')
  const [menu, setMenu] = useState(false)
  const [changes, setChanges] = useState(false)
  const [approve, setApprove] = useState(false)
  const [adding, setAdding] = useState(false)
  const [item, setItem] = useState('')
  const [rev, setRev] = useState<Revision>()
  const [picked, setPicked] = useState<number>()
  const [attach, setAttach] = useState(false)
  const uid = data.user.uid
  useEffect(() => { mark(notes.filter(note => note.part.id === partId).map(note => note.id)) /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [partId, notes.length])
  const paper = project?.paper ?? defaultPaper
  const latest = versions?.find(version => version.id === part?.latest)
  const mine = Boolean(project && part && !project.archivedAt && isAssigned(part, uid))
  const local = mine ? readDraft(uid, id, partId) : null
  const shownDoc = useMemo<PaperDoc>(() => local ? parseDoc(local.doc, local.text, paper) : parseDoc(latest?.doc, latest?.text ?? '', paper),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [local?.doc, local?.text, local?.at, latest?.id, paper])
  const shownText = local ? local.text : latest?.text ?? ''
  if (!project || !part) return <Page><Appbar />
    <div className="empty-note">{data.parts[id] ? 'This part isn’t available.' : 'Opening…'}</div></Page>
  const leader = !project.archivedAt && isLeader(project, uid)
  const members = data.members[id] ?? []
  const names = [part.assignee, ...(part.coauthors ?? [])].filter(Boolean).map(value => value === uid ? 'You' : (members.find(member => member.id === value)?.name ?? 'Former member').split(' ')[0])
  const due = dueText(part.due)
  const words = countWords(shownText)
  const goal = part.words ?? 0
  const openComments = (comments ?? []).filter(entry => !entry.resolved).length
  const sub = mine ? [names.join(', '), part.status === 'Submitted' || part.status === 'Approved' || part.status === 'Needs revision' ? part.status : '', part.due ? 'Due ' + due.text.toLowerCase().replace(/^(\d+) days ago$/, '$1 days ago') : ''].filter(Boolean).join(' · ') :
    [names.join(', ') || 'Unassigned', part.status, latest ? 'Draft ' + latest.version : ''].filter(Boolean).join(' · ')
  const done = (checklist ?? []).filter(entry => entry.done).length
  const canCheck = leader || mine
  const hasDraft = Boolean(shownText.trim()) || shownDoc.images.length > 0
  const submitText = part.status === 'Needs revision' || part.status === 'Submitted' ? 'Submit new draft' : 'Submit for review'
  const foot = mine && part.status !== 'Approved' && tab === 'Write' ? <div className="cta-col">
    <div className="wc"><span>{words}{goal ? ' / ' + goal : ''} {words === 1 && !goal ? 'word' : 'words'}</span>{goal > 0 && <Bar pct={words / goal * 100} over={words > goal} />}</div>
    <div className="row" style={{ gap: 8 }}>
      <button className="btn fixed" aria-label="Attach files" onClick={() => setAttach(true)}><Upload size={20} /></button>
      <button className="btn d sp" disabled={busy} onClick={() => push({ n: 'submit', id, part: partId })}>{submitText}</button></div>
  </div> : leader && part.status === 'Submitted' && !mine ? <div className="cta">
    <button className="btn" onClick={() => setChanges(true)}>Request changes</button>
    <button className="btn d" onClick={() => setApprove(true)}>Approve</button></div> : undefined
  const menuItems = [
    { label: 'Download this part', icon: <Download size={20} />, hidden: !part.latest && !local, onClick: () => push({ n: 'download', id, part: partId }) },
    { label: 'Comments', icon: <MessageCircle size={20} />, onClick: () => push({ n: 'comments', id, part: partId }) },
    { label: 'Edit part', icon: <Pencil size={20} />, hidden: !leader, onClick: () => push({ n: 'partform', id, part: partId }) },
    { label: 'Mark as in progress', icon: <Check size={20} />, hidden: !(mine && part.status === 'To do'), onClick: () => void run(() => startPart(id, partId), false) },
  ]
  const reviewing = leader && part.status === 'Submitted'
  return <Page cta={Boolean(foot) && !(mine && tab === 'Write')} fill={false} foot={foot}>
    <Appbar title={part.title} right={<div className="pair">
      <button className="circ" aria-label={openComments ? 'Comments, ' + openComments + ' open' : 'Comments'} onClick={() => push({ n: 'comments', id, part: partId })}><MessageCircle size={20} />{openComments > 0 && <span className="count">{openComments}</span>}</button>
      <button className="circ" aria-label="More" onClick={() => setMenu(true)}><Ellipsis size={20} /></button></div>} />
    <div className="row" style={{ marginTop: 10, fontSize: 13, gap: 8 }}>
      <span className="mid sp">{sub}</span>
      {mine && local && <span className="mid" style={{ display: 'flex', gap: 4, alignItems: 'center' }}><Check size={14} style={{ color: 'var(--ok)' }} />Saved</span>}
    </div>
    {part.status === 'Needs revision' && part.feedback && <div className="notice" style={{ marginTop: 12 }}><span><b>Changes requested.</b> {part.feedback}</span></div>}
    {mine ? <>
      <Tabs items={['Write', 'Checklist', 'Revisions'] as const} on={tab} onChange={setTab} tight />
      {tab === 'Write' && <>
        {part.instructions && <div className="card note-card"><b>Instructions</b><p>{part.instructions}</p></div>}
        <button className="card draft-card" onClick={() => push({ n: 'write', id, part: partId })} aria-label="Open the paper editor">
          {hasDraft ? <div className="draft-clip"><PaperView zoom="phone" toggle={false} html={shownDoc.html} images={shownDoc.images} format={shownDoc.format} /></div> :
            <div className="draft-empty">Nothing written yet.<br />Your draft will show here.</div>}
        </button>
        {part.status !== 'Approved' && <button className="btn d wide" onClick={() => push({ n: 'write', id, part: partId })}><Pencil size={18} />{hasDraft ? 'Continue writing' : 'Start writing'}</button>}
        {part.status === 'Approved' && <p className="hint">This part is approved. You can still download it from the menu.</p>}
      </>}
      {tab === 'Checklist' && <ChecklistView checklist={checklist} done={done} canCheck={canCheck} leader={leader} id={id} part={partId} onAdd={() => setAdding(true)} />}
      {tab === 'Revisions' && <RevisionsView versions={versions} part={part} onOpen={setRev} id={id} />}
    </> : <>
      {part.instructions && <><Sec title="Instructions" /><div className="card" style={{ padding: 16, lineHeight: 1.5, fontSize: 14.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{part.instructions}</div></>}
      <div className="card review-card" style={{ marginTop: 14 }}>
        {latest ? <PaperView html={shownDoc.html} images={shownDoc.images} format={shownDoc.format} onPick={setPicked} picked={picked} /> : <div className="draft-empty">No draft submitted yet.</div>}
        {picked !== undefined && !project.archivedAt && <div style={{ padding: '4px 4px 12px' }}><button className="btn d sm wide" style={{ marginTop: 0 }} onClick={() => push({ n: 'comments', id, part: partId, rev: latest?.id, paragraph: picked })}><MessageCircle size={16} />Comment on this paragraph</button></div>}
      </div>
      {latest && !picked && picked !== 0 && <p className="hint" style={{ textAlign: 'center' }}>Tap a paragraph to comment on it.</p>}
      {latest?.note && <><Sec title="Note from the writer" /><div className="card" style={{ padding: 16, lineHeight: 1.5, fontSize: 14.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{latest.note}</div></>}
      {latest && safeDraftLink(latest.link) && <><Sec title="Link" /><Rows><a className="ri" href={safeDraftLink(latest.link)} target="_blank" rel="noreferrer"><span className="ti sp" style={{ fontSize: 14.5, overflowWrap: 'anywhere' }}>{safeDraftLink(latest.link)}</span><span className="link">Open</span></a></Rows></>}
      {latest && <FileRows project={id} part={partId} rev={latest} />}
      <Sec title="Checklist" n={checklist?.length ? done + ' of ' + checklist.length : undefined} />
      <ChecklistView checklist={checklist} done={done} canCheck={canCheck} leader={leader} id={id} part={partId} onAdd={() => setAdding(true)} bare />
      <Sec title="Revisions" n={versions?.length || undefined} />
      <RevisionsView versions={versions} part={part} onOpen={setRev} id={id} bare />
      {reviewing && <div className="page-pad-bottom" />}
    </>}
    {menu && <MenuSheet title={part.title} items={menuItems} onClose={() => setMenu(false)} />}
    {attach && <AddFileSheet onClose={() => setAttach(false)} onFiles={files => { stash.set(partId, [...(stash.get(partId) ?? []), ...files]); setAttach(false); push({ n: 'submit', id, part: partId }) }} />}
    {adding && <Sheet title="Add checklist item" onClose={() => setAdding(false)} action={<button className="link" disabled={!item.trim()} onClick={() => {
      const title = item.trim().slice(0, 140)
      setItem(''); setAdding(false)
      void trackSync(addChecklistItem(id, partId, title)).catch(() => say('The item couldn’t be added.', undefined, true))
    }}>Add</button>}>
      <input className="sheet-input" autoFocus value={item} maxLength={140} placeholder="Has citations" onChange={event => setItem(event.target.value)} />
    </Sheet>}
    {changes && <ChangesSheet onClose={() => setChanges(false)} onSend={async text => { if (await run(() => reviewPart(id, partId, part.latest, 'Needs revision', text))) { say('Changes requested'); setChanges(false) } }} />}
    {approve && <ConfirmSheet title="Approve this draft?" text="The part is marked approved and goes into the final paper." action="Approve" onClose={() => setApprove(false)}
      onConfirm={async () => { if (await run(() => reviewPart(id, partId, part.latest, 'Approved', ''))) say(part.title + ' approved') }} />}
    {rev && <RevisionSheet id={id} part={partId} rev={rev} latest={latest} mine={mine} paper={paper} onClose={() => setRev(undefined)} />}
  </Page>
}

function ChecklistView({ checklist, done, canCheck, leader, id, part, onAdd, bare }: { checklist?: ChecklistItem[]; done: number; canCheck: boolean; leader: boolean; id: string; part: string; onAdd: () => void; bare?: boolean }) {
  const say = useToast()
  const fail = () => say('That didn’t save. Try again.', undefined, true)
  return <>
    {!bare && <div className="mid" style={{ fontSize: 13, margin: '14px 2px 0' }}>{checklist?.length ? done + ' of ' + checklist.length + ' done' : 'No requirements yet'}</div>}
    <div style={{ marginTop: bare ? 0 : 10 }}><Rows>
      {(checklist ?? []).map(entry => <div className="ri" key={entry.id}>
        <button disabled={!canCheck} aria-pressed={entry.done} aria-label={(entry.done ? 'Uncheck ' : 'Check ') + entry.title} onClick={() => void trackSync(setChecklistItem(id, part, entry.id, !entry.done)).catch(fail)}>
          <span className={'chk' + (entry.done ? ' ok' : '')}>{entry.done && <Check />}</span></button>
        <span className="sp" style={{ fontSize: 15, ...(entry.done ? { color: 'var(--mid)', textDecoration: 'line-through' } : {}) }}>{entry.title}</span>
        {leader && <button className="mid" aria-label={'Remove ' + entry.title} onClick={() => void trackSync(removeChecklistItem(id, part, entry.id)).catch(fail)}><X size={17} /></button>}</div>)}
      {leader && <button className="ri add" onClick={onAdd}><Plus size={18} />Add item</button>}
      {!leader && !checklist?.length && <div className="ri"><span className="mid" style={{ fontSize: 14 }}>The leader adds what this part must include.</span></div>}
    </Rows></div>
  </>
}

function RevisionsView({ versions, part, onOpen, id, bare }: { versions?: Revision[]; part: { latest: string; id: string }; onOpen: (rev: Revision) => void; id: string; bare?: boolean }) {
  const { push } = useNav()
  const data = useData()
  return <>
    <div style={{ marginTop: bare ? 0 : 16 }}>
      {!versions ? <div className="empty-note">Loading…</div> : !versions.length ? <div className="card empty-note r24">Nothing submitted yet.</div> :
        <Rows>{versions.map(rev => <div className="ri" key={rev.id}>
          <button className="sp" style={{ textAlign: 'left' }} onClick={() => onOpen(rev)}><div className="ti">Draft {rev.version}</div>
            <div className="su">{when(rev)} · {countWords(rev.text)} words · {data.name(id, rev.author).split(' ')[0]}</div></button>
          {rev.id === part.latest ? <span className="rt">Current</span> : <button className="link" onClick={() => push({ n: 'compare', id, part: part.id, rev: rev.id })}>Compare</button>}
        </div>)}</Rows>}
    </div>
    {!bare && <p className="hint">Every time you submit, Partpile saves a draft you can compare or restore.</p>}
  </>
}

function RevisionSheet({ id, part, rev, latest, mine, paper, onClose }: { id: string; part: string; rev: Revision; latest?: Revision; mine: boolean; paper: typeof defaultPaper; onClose: () => void }) {
  const data = useData()
  const say = useToast()
  const doc = useMemo(() => parseDoc(rev.doc, rev.text, paper), [rev, paper])
  const restore = () => {
    writeDraft(data.user.uid, id, part, { doc: rev.doc ?? '', text: rev.text, at: Date.now() })
    say('Draft ' + rev.version + ' is now your working draft')
    onClose()
  }
  return <Sheet title={'Draft ' + rev.version} hint={when(rev) + ' · ' + data.name(id, rev.author)} tall onClose={onClose}>
    <div className="tools-scroll"><div className="card review-card" style={{ margin: 0 }}><PaperView html={doc.html} images={doc.images} format={doc.format} /></div>
      <FileRows project={id} part={part} rev={rev} /></div>
    {mine && rev.id !== latest?.id && <button className="btn d wide" onClick={restore}>Restore as my draft</button>}
  </Sheet>
}

function AddFileSheet({ onClose, onFiles }: { onClose: () => void; onFiles: (files: File[]) => void }) {
  return <Sheet title="Add a file" onClose={onClose}>
    <div className="sheet-card">
      <label className="item-row" style={{ cursor: 'pointer' }}><span className="ico"><FileIcon size={22} /></span><div><b>Choose a file</b><em>PDF, Word, PowerPoint, Excel</em></div>
        <input type="file" hidden multiple accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,image/*" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ''; if (files.length) onFiles(files) }} /></label>
      <label className="item-row" style={{ cursor: 'pointer' }}><span className="ico"><ImageIcon size={22} /></span><div><b>Photo library</b><em>Pictures of handwritten work</em></div>
        <input type="file" hidden multiple accept="image/*" onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ''; if (files.length) onFiles(files) }} /></label>
    </div>
    <button className="btn wide" style={{ background: 'var(--surf)' }} onClick={onClose}>Cancel</button>
  </Sheet>
}

function ChangesSheet({ onClose, onSend }: { onClose: () => void; onSend: (text: string) => Promise<void> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  return <Sheet title="Request changes" onClose={onClose} action={<button className="link" disabled={!text.trim() || busy} onClick={async () => { setBusy(true); await onSend(text.trim().slice(0, 2000)); setBusy(false) }}>{busy ? 'Sending…' : 'Send'}</button>}>
    <div className="sheet-card pad"><span className="sheet-label">What should change?</span>
      <textarea className="sheet-input" style={{ height: 130, padding: 12, resize: 'none', lineHeight: 1.4 }} autoFocus value={text} maxLength={2000} onChange={event => setText(event.target.value)} placeholder="Be specific so the writer knows what to fix." /></div>
  </Sheet>
}

/* ---------- write (full-screen editor) ---------- */
export function WritePage({ id, part: partId }: { id: string; part: string }) {
  const data = useData()
  const { pop } = useNav()
  const say = useToast()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const part = data.parts[id]?.find(item => item.id === partId)
  const [initial, setInitial] = useState<PaperDoc>()
  const [seed, setSeed] = useState<{ rev: number; html: string; images: PaperImage[] } | null>(null)
  const [error, setError] = useState('')
  const [sources, setSources] = useState<CiteSource[]>([])
  const started = useRef(false)
  const uid = data.user.uid
  // Parts with co-authors share one live draft, so two or three people can write at the same time.
  const shared = !!part && (part.coauthors?.length ?? 0) > 0
  const live = useLive({ project: id, part: partId, uid, name: data.name(id, uid), enabled: shared && !!initial, seed })
  // Optional: keep the screen awake while the editor is open.
  useEffect(() => {
    if (!readLocal<boolean>(PREF.awake, false) || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined
    let gone = false
    const ask = () => { void navigator.wakeLock.request('screen').then(item => { if (gone) void item.release(); else lock = item }).catch(() => { /* not allowed right now */ }) }
    const again = () => { if (document.visibilityState === 'visible') ask() }
    ask()
    document.addEventListener('visibilitychange', again)
    return () => { gone = true; document.removeEventListener('visibilitychange', again); void lock?.release() }
  }, [])
  useEffect(() => watchSources(id, list => setSources(list.map(source => ({ id: source.id, title: source.title, citation: inText(source) }))), () => { /* ignore */ }), [id])
  useEffect(() => {
    if (started.current || !project || !part) return
    started.current = true
    const paper = project.paper ?? defaultPaper
    const saved = readDraft(uid, id, partId)
    const fromRevision = () => {
      if (part.latest) getRevision(id, part).then(rev => setInitial(parseDoc(rev.doc, rev.text, paper))).catch(e => setError(e instanceof Error ? e.message : 'The draft could not be opened.'))
      else setInitial(parseDoc(undefined, '', paper))
    }
    if (part.status === 'To do' && isAssigned(part, uid)) void trackSync(startPart(id, partId)).catch(() => { /* not critical */ })
    if (!shared) {
      if (saved) setInitial(parseDoc(saved.doc, saved.text, paper))
      else fromRevision()
      return
    }
    getLiveState(id, partId).then(state => {
      const shown = state ? parseDoc(state.doc, '', paper) : null
      // The shared draft wins, unless this phone has newer writing that never reached it.
      if (state && shown && !(saved && saved.at > state.at && saved.text.trim() !== plainText(shown.html).trim())) {
        setSeed({ rev: state.rev, html: shown.html, images: shown.images })
        setInitial({ ...shown, format: paper })
      } else if (saved) setInitial(parseDoc(saved.doc, saved.text, paper))
      else fromRevision()
    }).catch(() => { if (saved) setInitial(parseDoc(saved.doc, saved.text, paper)); else fromRevision() })
  }, [project, part, id, partId, uid, shared])
  useEffect(() => { if (live.notice) { say(live.notice); live.clearNotice() } }, [live, say])
  if (!project || !part) return <Page><Appbar /><div className="empty-note">{data.parts[id] ? 'This part isn’t available.' : 'Opening…'}</div></Page>
  if (project.archivedAt || !isAssigned(part, uid) || part.status === 'Approved') return <Page><Appbar title={part.title} /><div className="empty-note">{part.status === 'Approved' ? 'This part is approved, so it can’t be edited.' : 'Only the people assigned to this part can edit it.'}</div></Page>
  if (error) return <Page><Appbar title={part.title} /><p className="error" role="alert">{error}</p></Page>
  if (!initial) return <Page><Appbar title={part.title} /><div className="empty-note" role="status">Opening your draft…</div></Page>
  const here = live.writers.map(w => w.name.split(' ')[0] + ' ¶' + (w.block + 1))
  const sub = 'Draft ' + (part.version + 1)
    + (here.length ? ' · ' + here.join(', ') : shared ? ' · Shared' : '')
    + (shared && live.status === 'offline' ? ' · Offline' : '')
  return <PaperEditor title={part.title} sub={sub} initial={initial} format={initial.format} sources={sources}
    onClose={pop} bind={live.bind}
    onDraft={(doc, text) => { writeDraft(uid, id, partId, { doc, text, at: Date.now() }); if (shared) live.changed(doc) }}
    onFormat={format => { void trackSync(setPaperFormat(id, format)).catch(() => say('The paper format couldn’t be saved for the group.', undefined, true)) }} />
}

/* ---------- submit ---------- */
export function SubmitPage({ id, part: partId }: { id: string; part: string }) {
  const data = useData()
  const { pop } = useNav()
  const say = useToast()
  const { run, busy } = useRun()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const part = data.parts[id]?.find(item => item.id === partId)
  const versions = useRevisions(id, partId)
  const [files, setFiles] = useState<File[]>(() => stash.get(partId) ?? [])
  const [link, setLink] = useState('')
  const [note, setNote] = useState('')
  const [sheet, setSheet] = useState(false)
  const [error, setError] = useState('')
  const [stage, setStage] = useState<'idle' | 'uploading' | 'failed'>('idle')
  const [prog, setProg] = useState<[number, number]>([0, 1])
  const revisionRef = useRef('')
  const doneRef = useRef(0)
  useEffect(() => { stash.delete(partId) }, [partId])
  if (!project || !part) return <Page><Appbar title="Submit" /><div className="empty-note">This part isn’t available.</div></Page>
  const uid = data.user.uid
  const local = readDraft(uid, id, partId)
  const latest = versions?.find(item => item.id === part.latest)
  const text = (local ? local.text : latest?.text ?? '').trim()
  const body = local ? local.doc : latest?.doc ?? ''
  const words = countWords(text)
  function add(more: File[]) {
    const next = [...files]
    for (const file of more) {
      if (!allowed.test(file.name)) { setError(file.name + ' isn’t a supported file type.'); continue }
      if (file.size > fileLimit) { setError(file.name + ' is larger than 25 MB.'); continue }
      if (next.length >= fileCount) { setError('You can attach up to ' + fileCount + ' files.'); break }
      next.push(file)
    }
    if (next.reduce((sum, file) => sum + file.size, 0) > filesTotalLimit) { setError('Attached files can total up to 50 MB.'); return }
    setFiles(next)
    setSheet(false)
  }
  async function finishUpload(revision: string, from: number) {
    setStage('uploading')
    setError('')
    try {
      await trackSync(uploadFiles(id, partId, revision, files, (done, total) => { doneRef.current = done; setProg([done, total]) }, from))
      say('Submitted for review')
      pop()
    } catch (e) {
      setStage('failed')
      setError((e instanceof Error ? e.message : 'The upload stopped.') + ' Your draft is submitted, but the files are not all uploaded. Stay on this screen and try again.')
    }
  }
  async function submit() {
    if (revisionRef.current) { await finishUpload(revisionRef.current, doneRef.current); return }
    const entered = link.trim()
    const safe = entered ? safeDraftLink(entered) : ''
    if (entered && !safe) { setError('Use an HTTPS link, like a Google Docs link.'); return }
    if (!text && !safe && !files.length) { setError('Write something in the paper, add a link or attach a file first.'); return }
    if (text.length > 20000) { setError('The paper is too long to submit. Shorten it or split it into another part.'); return }
    if (body.length > docLimit) { setError('The paper is too large to submit. Remove or shrink a picture.'); return }
    setError('')
    let created = ''
    const ok = await run(async () => { created = await submitPart(id, partId, uid, text, safe, files, body, note.trim().slice(0, 1000)) })
    if (!ok || !created) return
    writeDraft(uid, id, partId, null)
    revisionRef.current = created
    if (files.length) await finishUpload(created, 0)
    else { say('Submitted for review'); pop() }
  }
  return <Page cta foot={<div className="cta"><button className="btn d" disabled={busy || !versions || stage === 'uploading'} onClick={() => void submit()}>{(busy || stage === 'uploading') && <Busy />}{stage === 'uploading' ? 'Uploading ' + Math.round(prog[0] / prog[1] * 100) + '%' : stage === 'failed' ? 'Try upload again' : 'Submit for review'}</button></div>}>
    <Appbar title={'Submit ' + part.title} />
    {error && <p className="error" role="alert">{error}</p>}
    {stage === 'uploading' && <div className="card" style={{ marginTop: 12, padding: 16 }}><div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 10 }}>Uploading your files…</div><Bar pct={prog[0] / prog[1] * 100} /><div className="mid" style={{ fontSize: 13, marginTop: 8 }}>Keep this screen open until it finishes.</div></div>}
    <div className="card" style={{ marginTop: 16, padding: '16px 18px' }}>
      <div style={{ fontWeight: 600, fontSize: 15.5 }}>Draft {part.version + 1}</div>
      <div className="mid" style={{ fontSize: 13, marginTop: 3 }}>{words} {words === 1 ? 'word' : 'words'} · {text ? 'Ready to submit' : 'No text yet'}</div>
    </div>
    <Sec title="Attach files" n={files.length || undefined} />
    <Rows>
      {files.map((file, index) => <div className="ri" key={index}>
        <span className="ext">{extOf(file.name, file.type)}</span>
        <div className="sp" style={{ minWidth: 0 }}><div className="ti" style={{ fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</div><div className="su">{fileSize(file.size)}</div></div>
        {!revisionRef.current && <button className="mid" aria-label={'Remove ' + file.name} onClick={() => setFiles(files.filter((_, at) => at !== index))}><X size={18} /></button>}</div>)}
      {files.length < fileCount && !revisionRef.current && <button className="ri add" onClick={() => setSheet(true)}><Plus size={18} />Add file</button>}
    </Rows>
    <p className="hint">PDF, Word, PowerPoint, Excel or images. Up to 25 MB each.</p>
    <Field label="Link" hint="(optional)"><input className="inp" type="url" value={link} maxLength={2000} autoCapitalize="none" onChange={event => setLink(event.target.value)} placeholder="Paste a link, like Google Docs" /></Field>
    <Field label="Note for reviewers" hint="(optional)"><textarea className="inp" style={{ minHeight: 92 }} value={note} maxLength={1000} onChange={event => setNote(event.target.value)} placeholder="Tell them what to check" /></Field>
    {sheet && <AddFileSheet onClose={() => setSheet(false)} onFiles={add} />}
  </Page>
}

/* ---------- comments ---------- */
export function CommentsPage({ id, part: partId, rev: revId, paragraph: start }: { id: string; part: string; rev?: string; paragraph?: number }) {
  const data = useData()
  const { run } = useRun()
  const say = useToast()
  const project = data.project(id) ?? data.archived.find(item => item.id === id)
  const part = data.parts[id]?.find(item => item.id === partId)
  const versions = useRevisions(id, partId)
  const comments = useComments(id, partId)
  const [text, setText] = useState('')
  const [index, setIndex] = useState(start ?? 0)
  const [pick, setPick] = useState(false)
  if (!project || !part) return <Page><Appbar title="Comments" /><div className="empty-note">This part isn’t available.</div></Page>
  const uid = data.user.uid
  const writable = !project.archivedAt
  const target = versions?.find(item => item.id === (revId ?? part.latest))
  const lines = paragraphsOf(target)
  const open = (comments ?? []).filter(entry => !entry.resolved).sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0))
  const resolved = (comments ?? []).filter(entry => entry.resolved).sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0))
  const quote = (entry: Entry) => paragraphsOf(versions?.find(item => item.id === entry.revision))[entry.paragraph]
  function send() {
    const body = text.trim().slice(0, 1500)
    if (!body || !target) return
    setText('')
    void trackSync(addEntry(id, 'comments', uid, { text: body, part: partId, revision: target.id, paragraph: Math.min(index, Math.max(0, lines.length - 1)) }))
      .catch(() => { setText(body); say('The comment didn’t send. Try again.', undefined, true) })
  }
  const card = (entry: Entry, first: boolean) => {
    const q = quote(entry)
    const label = versions?.find(item => item.id === entry.revision)
    return <div className="ri top" key={entry.id} style={first ? { borderTop: 0 } : undefined}>
      <Avatar name={data.name(id, entry.author)} size={30} me={entry.author === uid} />
      <div className="sp"><div className="row"><b style={{ fontWeight: 620, fontSize: 14.5 }} className="sp">{data.name(id, entry.author)}</b><span className="mid" style={{ fontSize: 12.5 }}>{entry.createdAt ? ago(entry.createdAt.toMillis()) : ''}</span></div>
        {q && <div className="quote">{q.length > 140 ? q.slice(0, 140) + '…' : q}</div>}
        <div style={{ fontSize: 15, lineHeight: 1.4, marginTop: 6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{entry.text}</div>
        <div className="row mid" style={{ marginTop: 6, fontSize: 12.5, gap: 12 }}>{label && <span>Draft {label.version}</span>}
          {writable && <button className="link" style={{ marginLeft: 'auto' }} onClick={() => void trackSync(setResolved(id, entry.id, !entry.resolved)).catch(() => say('That didn’t save.', undefined, true))}>{entry.resolved ? 'Reopen' : 'Resolve'}</button>}</div>
      </div></div>
  }
  const current = lines[Math.min(index, Math.max(0, lines.length - 1))]
  return <Page foot={writable ? <div className="cta-col">
    {target && lines.length > 0 && <button className="chip" onClick={() => setPick(true)}>On: “{(current ?? '').slice(0, 48)}{(current ?? '').length > 48 ? '…' : ''}” <ChevronDown size={14} style={{ verticalAlign: -2 }} /></button>}
    <div className="composer">
      <textarea className="box" rows={1} value={text} disabled={!target} maxLength={1500} placeholder={target ? 'Add a comment' : 'Comments open after a draft is submitted'} aria-label="Add a comment"
        onChange={event => { setText(event.target.value); event.target.style.height = 'auto'; event.target.style.height = Math.min(120, event.target.scrollHeight) + 'px' }} />
      <button className="circ ink" aria-label="Send comment" disabled={!text.trim() || !target} onClick={send}><Send size={20} /></button></div></div> : undefined}
    cta>
    <Appbar title="Comments" />
    {!comments ? <div className="empty-note">Loading…</div> : !comments.length ? <div className="empty-note">No comments yet. Pick a paragraph below and write the first one.</div> : <>
      <Sec title="Open" n={open.length} />
      {open.length ? <Rows>{open.map((entry, at) => card(entry, at === 0))}</Rows> : <div className="card empty-note r24">Everything is resolved.</div>}
      {resolved.length > 0 && <><Sec title="Resolved" n={resolved.length} /><Rows dim>{resolved.map((entry, at) => card(entry, at === 0))}</Rows></>}
    </>}
    <div className="page-pad-bottom" />
    {pick && <Sheet title="Comment on" tall onClose={() => setPick(false)}><div className="tools-scroll"><div className="sheet-card">
      {lines.map((line, at) => <button className="dropdown-opt" key={at} style={{ alignItems: 'flex-start' }} onClick={() => { setIndex(at); setPick(false) }}>
        <span className="sp" style={{ fontWeight: 500, fontSize: 14.5, lineHeight: 1.4 }}>{line.length > 160 ? line.slice(0, 160) + '…' : line}</span>{index === at && <Check size={18} />}</button>)}</div></div></Sheet>}
  </Page>
}

/* ---------- compare ---------- */
export function ComparePage({ id, part: partId, rev: revId }: { id: string; part: string; rev: string }) {
  const versions = useRevisions(id, partId)
  const data = useData()
  const part = data.parts[id]?.find(item => item.id === partId)
  const previous = versions?.find(item => item.id === revId)
  const current = versions?.find(item => item.id === part?.latest)
  const [changes, setChanges] = useState<{ value: string; added?: boolean; removed?: boolean }[]>()
  useEffect(() => {
    if (!previous || !current) return
    let alive = true
    void (async () => {
      try {
        const { diffWordsWithSpace } = await import('diff')
        const result = diffWordsWithSpace(previous.text, current.text, { timeout: 400 }) ?? []
        if (alive) setChanges(result)
      } catch { if (alive) setChanges([{ value: previous.text, removed: true }, { value: current.text, added: true }]) }
    })()
    return () => { alive = false }
  }, [previous, current])
  return <Page>
    <Appbar title="Compare drafts" />
    {!versions ? <div className="empty-note">Loading…</div> : !previous || !current ? <div className="empty-note">These drafts aren’t available.</div> : <>
      <div className="meta">Draft {previous.version} → Draft {current.version} · <span style={{ color: 'var(--ok)' }}>added</span> · <span style={{ color: 'var(--danger)' }}>removed</span></div>
      <div className="card" style={{ marginTop: 14, padding: 18 }}><div className="cmp">{!changes ? 'Comparing…' : !changes.length ? 'No text in these drafts.' :
        changes.map((change, at) => change.added ? <ins key={at}>{change.value}</ins> : change.removed ? <del key={at}>{change.value}</del> : <span key={at}>{change.value}</span>)}</div></div>
      {(previous.link !== current.link || (previous.files?.length ?? 0) !== (current.files?.length ?? 0)) && <p className="hint">Links or attached files changed between these drafts.</p>}
    </>}
  </Page>
}
void shortDate; void FileText; void Circle; void displayName
