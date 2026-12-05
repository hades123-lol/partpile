import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, ArrowLeft, CalendarDays, Check, ChevronRight, Clipboard, Download, Ellipsis, ExternalLink, FileText, Link2, Pencil, Plus, Search, Trash2, UserRound, Users } from 'lucide-react'
import {
  getRevision, getSources, isAssigned, resetInvite, reviewPart, savePart, setProjectArchived, setProjectDeleted, startPart, statuses, submitPart, watchMembers, watchParts, watchRevisions,
  type Member, type Part, type Project, type Revision, type Status,
} from './data'
import { ActionForm, errorMessage, Modal, required, safeDraftLink, StatusBadge, value } from './ui'
import { PartOrder, PdfInput, PdfPreview, ProjectMembers, selectedPdf, SharedSources, VersionCompare } from './ResearchTools'
import type { PdfAttachment } from './data'
import { Checklist, Collaboration, ParagraphComments, ProjectNotifications, type CollaborationView } from './Collaboration'
import { readLocal, writeLocal } from './Settings'
import { referenceList } from './citations'
import type { SubmissionOptions } from './wordExport'
import { ProjectSearch, SubmissionCheck } from './WorkTools'

const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const isoDay = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n, i) => i === 0 ? n : String(n).padStart(2, '0')).join('-')

function deadlineGroups(parts: Part[]) {
  const today = new Date()
  const todayKey = isoDay(today)
  const week = isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7))
  const due = parts.filter(part => part.due && part.status !== 'Approved' && part.status !== 'Submitted')
    .sort((a, b) => a.due.localeCompare(b.due))
  return [
    { title: 'Overdue', entries: due.filter(part => part.due < todayKey) },
    { title: 'Due soon', entries: due.filter(part => part.due >= todayKey && part.due <= week) },
    { title: 'Waiting for review', entries: parts.filter(part => part.status === 'Submitted') },
    { title: 'Later', entries: due.filter(part => part.due > week) },
  ]
}

export function ProjectBoard({ project, uid, initialPartId = '', view, setView }: {
  project: Project; uid: string; initialPartId?: string; view: 'parts' | CollaborationView; setView: (view: 'parts' | CollaborationView) => void
}) {
  const [members, setMembers] = useState<Member[]>([])
  const [parts, setParts] = useState<Part[]>()
  const [selected, setSelected] = useState(initialPartId)
  const [detailOpen, setDetailOpen] = useState(Boolean(initialPartId))
  const [mineOnly, setMineOnly] = useState(false)
  const [filter, setFilter] = useState<Status | 'all'>('all')
  const [modal, setModal] = useState<'invite' | 'new' | 'edit' | 'members' | 'sources' | 'order' | 'deadlines' | 'delete' | 'archive' | 'submission' | 'search' | 'readiness' | 'tools' | null>(null)
  const [highlight, setHighlight] = useState('')
  const [revisionFocus, setRevisionFocus] = useState('')
  const [message, setMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const detail = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLElement>(null)
  const owner = project.ownerId === uid
  const writable = !project.archivedAt
  const leader = writable && (owner || project.coLeader === uid)
  const ordered = useMemo(() => {
    const rank = new Map(project.partOrder?.map((id, index) => [id, index]))
    return parts?.slice().sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))
  }, [parts, project.partOrder])
  const approved = ordered?.filter(part => part.status === 'Approved') ?? []
  const deadlines = deadlineGroups(ordered ?? [])
  const attention = deadlines.slice(0, 3).filter(group => group.entries.length)
  const upcoming = deadlines.flatMap(group => group.entries).slice(0, 3)
  const shown = ordered?.filter(part => (!mineOnly || isAssigned(part, uid)) && (filter === 'all' || part.status === filter))
  const selectedPart = shown?.find(part => part.id === selected)
  const active = selectedPart ?? shown?.[0]
  const showingDetail = detailOpen && Boolean(selectedPart)

  useEffect(() => {
    const fail = (error: Error) => setMessage(errorMessage(error))
    const stopMembers = watchMembers(project.id, setMembers, fail)
    const stopParts = watchParts(project.id, setParts, fail)
    return () => { stopMembers(); stopParts() }
  }, [project.id])

  function openPart(id: string) {
    setView('parts')
    setRevisionFocus('')
    setSelected(id)
    setDetailOpen(true)
    if (matchMedia('(max-width: 1024px)').matches) {
      requestAnimationFrame(() => {
        detail.current?.focus({ preventScroll: true })
        detail.current?.scrollIntoView({ block: 'start' })
      })
    }
  }

  async function downloadBackup() {
    setBackingUp(true)
    setMessage('')
    try {
      const { exportBackup } = await import('./projectBackup')
      saveDownload(await exportBackup(project), 'partpile-project-backup.zip')
    } catch (error) { setMessage(errorMessage(error)) }
    finally { setBackingUp(false) }
  }

  function openUnfiltered(id: string) {
    setFilter('all')
    setMineOnly(false)
    openPart(id)
  }

  function backToParts() {
    setDetailOpen(false)
    requestAnimationFrame(() => {
      const row = list.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"].part-row')
      row?.focus({ preventScroll: true })
      list.current?.scrollIntoView({ block: 'start' })
    })
  }

  async function exportApproved(options?: Omit<SubmissionOptions, 'references'> & { includeReferences: boolean }) {
    setExporting(true)
    setMessage('')
    try {
      const [{ exportWord }, chapters, sources] = await Promise.all([
        import('./wordExport'),
        Promise.all(approved.map(async part => ({ name: part.title, draft: await getRevision(project.id, part) }))),
        options?.includeReferences ? getSources(project.id) : [],
      ])
      saveDownload(await exportWord(project.title, chapters, options && { ...options, references: referenceList(sources) }),
        options ? 'partpile-final-submission.docx' : 'partpile-approved-drafts.docx')
    } catch (error) {
      if (options) throw error
      setMessage(errorMessage(error))
    }
    finally { setExporting(false) }
  }

  return <div className="project-view" data-part-open={view === 'parts' && showingDetail}>
    <div className="project-overview">
      <header className="project-head">
        <div className="project-title">
          <h1>{project.title}</h1>
          {project.description && <p>{project.description}</p>}
          {!writable && <p className="archive-note">Archived · Read only</p>}
        </div>
        <div className="button-row project-actions">
          <button className="icon-button quick-search" aria-label="Search" title="Search project" onClick={() => setModal('search')}><Search size={19} /></button>
          <ProjectNotifications project={project.id} uid={uid} parts={ordered ?? []} leader={leader} openPart={openUnfiltered} />
          <button className="icon-button" aria-label="Project tools" title="Project tools" onClick={() => setModal('tools')}><Ellipsis size={21} /></button>
          {leader && <button className="button primary" onClick={() => setModal('new')}><Plus size={17} /> New part</button>}
        </div>
      </header>
      {view === 'parts' && parts && <div className="overview-grid">
        <section className="progress-card glass">
          <h2>Research progress</h2>
          <p className="progress-count" aria-hidden="true">{approved.length}<span> / {parts.length}</span></p>
          <div className="progress-row">
            <span>{approved.length} of {parts.length} parts approved</span>
            <progress max={parts.length || 1} value={approved.length} aria-label="Approved research parts" />
          </div>
          {attention.length > 0 && <div className="deadline-glance">
            {attention.map(({ title, entries }) => <button key={title} className="button secondary"
              onClick={() => setModal('deadlines')}>{entries.length} {title.toLowerCase()}</button>)}
          </div>}
        </section>
        <section className="up-next">
          <div className="parts-head"><h2>Coming up</h2>
            <button className="text-button" onClick={() => setModal('deadlines')}>Deadlines</button>
          </div>
          {upcoming.length ? <ul className="next-list glass">
            {upcoming.map(part => <li key={part.id}><button className="project-tab" onClick={() => openUnfiltered(part.id)}>
              <CalendarDays size={17} aria-hidden="true" /><span><strong>{part.title}</strong><small>{part.status === 'Submitted' ? 'Waiting for review' : 'Due ' + formatDue(part.due)}</small></span><ChevronRight size={15} aria-hidden="true" />
            </button></li>)}
          </ul> : <p className="tool-hint">No upcoming deadlines or drafts to review.</p>}
        </section>
      </div>}
    </div>
    {message && <p className="error" role="alert">{message}</p>}
    {view !== 'parts' ? <Collaboration key={view} project={project.id} uid={uid} view={view} members={members}
      writable={writable} leader={leader} openPart={openUnfiltered} highlight={highlight} /> : <div className="board" data-detail={Boolean(active)}>
      <section className="parts glass" aria-label="Research parts" ref={list}>
        <header className="parts-head">
          <h2>Research parts</h2>
          {leader && ordered && ordered.length > 1 && <button className="button secondary" onClick={() => setModal('order')}>Reorder</button>}
        </header>
        <div className="parts-controls">
          <div className="segment" role="group" aria-label="Filter by assignment">
            <button aria-pressed={!mineOnly} onClick={() => { setMineOnly(false); setDetailOpen(false) }}>All parts</button>
            <button aria-pressed={mineOnly} onClick={() => { setMineOnly(true); setDetailOpen(false) }}>My parts</button>
          </div>
          <select aria-label="Filter by status" value={filter} onChange={event => { setFilter(event.target.value as Status | 'all'); setDetailOpen(false) }}>
            <option value="all">All statuses</option>{statuses.map(status => <option key={status}>{status}</option>)}
          </select>
        </div>
        {!shown ? !message && <p role="status">Loading research parts…</p> : !shown.length ?
          <div className="empty">
            {filter !== 'all' ? 'No parts match this status.' : mineOnly ? 'No parts are assigned to you yet.' :
              owner ? 'Add the first research part to start assigning work.' : 'Parts will appear here when the project owner adds them.'}
          </div> :
          <div className="part-list">
            <div className="part-list-head" aria-hidden="true"><span>Part</span><span>Assigned to</span><span>Status</span></div>
            <ul>{shown.map(part => {
              const assignee = assignedNames(part, members)
              return <li key={part.id}>
                <button className="part-row" aria-pressed={active?.id === part.id} onClick={() => openPart(part.id)}>
                  <span className="part-name"><FileText size={18} aria-hidden="true" /> <strong>{part.title}</strong></span>
                  <span className="assignee">{assignee && <span className="initial" aria-hidden="true">{assignee.slice(0, 1).toUpperCase()}</span>}{assignee || 'Unassigned'}</span>
                  <StatusBadge status={part.status} />
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            })}</ul>
          </div>}
        {!!parts?.length && <div className="button-row export">
          <button className="button secondary" onClick={() => setModal('readiness')}>Final submission check</button>
          {!!approved.length && <>
          <button className="button secondary" disabled={exporting} onClick={() => void exportApproved()}><Download size={16} /> Export approved parts to Word</button>
          <button className="button secondary" disabled={exporting} onClick={() => setModal('submission')}>Build final submission</button>
          </>}
        </div>}
      </section>
      {active && <div className="detail-slot" ref={detail} tabIndex={-1} role="group" aria-label={active.title + ' details'}>
        <button className="button secondary detail-back" onClick={backToParts}><ArrowLeft size={17} /> Back to research parts</button>
        <PartDetail key={active.id + ':' + revisionFocus} project={project.id} part={active} uid={uid} leader={leader} writable={writable} members={members}
          revisionFocus={revisionFocus} onEdit={() => setModal('edit')} />
      </div>}
    </div>}
    {modal === 'tools' && <Modal title="Project tools" onClose={() => setModal(null)}>
      <div className="modal-content">
        <div className="project-tools-list">
          <button className="project-tab" onClick={() => { setHighlight(''); setModal('sources') }}><FileText size={18} /> Sources</button>
          <button className="project-tab" onClick={() => setModal('deadlines')}><CalendarDays size={18} /> Deadlines</button>
          <button className="project-tab" onClick={() => setModal('members')}><Users size={18} /> Members{members.length > 0 && <span aria-hidden="true">({members.length})</span>}</button>
          {owner && writable && <button className="project-tab" onClick={() => setModal('invite')}><Link2 size={18} /> Invite</button>}
          {owner && <button className="project-tab" disabled={backingUp} aria-busy={backingUp} onClick={() => void downloadBackup()}><Download size={18} /> {backingUp ? 'Preparing backup…' : 'Project backup'}</button>}
          {owner && <button className="project-tab" onClick={() => setModal('archive')}><Archive size={18} /> {writable ? 'Archive' : 'Unarchive'}</button>}
        </div>
        {modal === 'tools' && message && <p className="error" role="alert">{message}</p>}
        {owner && <button className="button secondary delete-project" onClick={() => setModal('delete')}><Trash2 size={17} /> Delete project</button>}
      </div>
    </Modal>}
    {modal === 'search' && <ProjectSearch project={project.id} parts={ordered ?? []} close={() => setModal(null)} open={item => {
      setModal(item.target === 'source' ? 'sources' : null)
      if (item.target === 'part') {
        openUnfiltered(item.ref)
        setRevisionFocus(item.revision ?? '')
      } else {
        setHighlight(item.ref)
        if (item.target !== 'source') { setView(item.target); setDetailOpen(false) }
      }
    }} />}
    {modal === 'readiness' && ordered && <SubmissionCheck project={project.id} parts={ordered} close={() => setModal(null)}
      open={id => { setModal(null); openUnfiltered(id) }} exportPaper={() => setModal('submission')} />}
    {modal === 'submission' && <Modal title="Build final submission" onClose={() => setModal(null)}>
      <ActionForm label="Download Word file" run={async data => {
        await exportApproved({ school: value(data, 'school'), authors: value(data, 'authors'), course: value(data, 'course'),
          date: value(data, 'date'), includeReferences: data.has('references') })
        setModal(null)
      }}>
        <p className="tool-hint">Includes {approved.length} approved parts in project order. Open the file in Word and update the table of contents to fill in the page numbers.</p>
        <label>School<input name="school" maxLength={160} /></label>
        <label>Authors<input name="authors" maxLength={240} /></label>
        <label>Class or course<input name="course" maxLength={160} /></label>
        <label>Submission date<input name="date" type="date" /></label>
        <label className="check-label"><input name="references" type="checkbox" defaultChecked /> Add references from shared sources</label>
      </ActionForm>
    </Modal>}
    {owner && modal === 'archive' && <Modal title={writable ? 'Archive project?' : 'Unarchive project?'} onClose={() => setModal(null)}>
      <ActionForm label={writable ? 'Archive project' : 'Unarchive project'} run={async () => {
        await setProjectArchived(project.id, writable)
        setModal(null)
      }}><p>{writable ? 'Groupmates can still read and export the project. Editing pauses until you unarchive it.' : 'Groupmates will be able to edit and post again.'}</p></ActionForm>
    </Modal>}
    {modal === 'invite' && <Invite project={project} close={() => setModal(null)} />}
    {owner && modal === 'delete' && <Modal title="Delete project?" onClose={() => setModal(null)}>
      <ActionForm label="Move to Trash" danger run={async () => { await setProjectDeleted(project.id, true); setModal(null) }}>
        <p><strong>{project.title}</strong> will disappear for everyone in the group. You can restore it from Trash.</p>
        <button className="button secondary" type="button" onClick={() => setModal(null)}>Cancel</button>
      </ActionForm>
    </Modal>}
    {modal === 'members' && <ProjectMembers project={project} members={members} owner={owner && writable} close={() => setModal(null)} />}
    {modal === 'sources' && <SharedSources project={project.id} parts={ordered ?? []} uid={uid} leader={leader} writable={writable} highlight={highlight} close={() => setModal(null)} />}
    {modal === 'order' && ordered && <PartOrder key={(project.partOrder ?? []).join(',')} project={project} parts={ordered} close={() => setModal(null)} />}
    {modal === 'deadlines' && <Deadlines groups={deadlines} close={() => setModal(null)} open={id => {
      setModal(null)
      openUnfiltered(id)
    }} />}
    {(modal === 'new' || (modal === 'edit' && active)) && <Modal title={modal === 'new' ? 'New research part' : 'Edit research part'} onClose={() => setModal(null)}>
      <PartForm project={project.id} part={modal === 'edit' ? active : undefined} members={members} close={() => setModal(null)} />
    </Modal>}
  </div>
}

function saveDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function assignedNames(part: Part, members: Member[]) {
  return [part.assignee, ...(part.coauthors ?? [])].map(uid => members.find(person => person.id === uid)?.name).filter(Boolean).join(', ')
}

function Deadlines({ groups, open, close }: { groups: ReturnType<typeof deadlineGroups>; open: (id: string) => void; close: () => void }) {
  return <Modal title="Project deadlines" onClose={close}>
    <div className="modal-content deadlines">
      {groups.map(({ title, entries }) => <section key={title}>
        <h3>{title} <span className="tool-hint">({entries.length})</span></h3>
        {entries.length ? <ul>{entries.map(part => <li key={part.id}>
          <button className="project-tab" onClick={() => open(part.id)}><span>{part.title}</span>
            {part.due && <time dateTime={part.due}>{formatDue(part.due)}</time>}
          </button>
        </li>)}</ul> : <p className="tool-hint">No parts.</p>}
      </section>)}
    </div>
  </Modal>
}

function formatDue(value: string) {
  const deadline = new Date(value)
  return Number.isNaN(deadline.getTime()) ? '' : dateFormat.format(deadline)
}

function Invite({ project, close }: { project: Project; close: () => void }) {
  const [copied, setCopied] = useState(false)
  const [message, setMessage] = useState('')
  const [resetting, setResetting] = useState(false)
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set('join', project.inviteCode)
  return <><Modal title="Invite groupmates" onClose={close}>
    <div className="modal-content">
      <p>Anyone with this link can join after signing in. Share it with your groupmates.</p>
      <label>Invite link<input readOnly value={url.href} onFocus={event => event.currentTarget.select()} /></label>
      <button className="button primary" onClick={async () => {
        try { await navigator.clipboard.writeText(url.href); setCopied(true); setMessage('') }
        catch { setMessage('Select the link above to copy it manually.') }
      }}><Clipboard size={16} /> {copied ? 'Link copied' : 'Copy invite link'}</button>
      <button className="button secondary" onClick={() => setResetting(true)}>Reset invite link</button>
      {message && <p role="status">{message}</p>}
    </div>
  </Modal>
    {resetting && <Modal title="Reset invite link?" onClose={() => setResetting(false)}>
      <ActionForm label="Reset invite link" run={async () => {
        await resetInvite(project)
        setCopied(false)
        setMessage('Invite reset. Copy the new link to share it.')
        setResetting(false)
      }}><p>The old link will stop working. Current members will keep their access.</p></ActionForm>
    </Modal>}
  </>
}

function PartForm({ project, part, members, close }: { project: string; part?: Part; members: Member[]; close: () => void }) {
  return <ActionForm label={part ? 'Save changes' : 'Add part'} run={async data => {
    const assignee = value(data, 'assignee')
    const coauthors = [value(data, 'coauthor1'), value(data, 'coauthor2')].filter(Boolean)
    if (coauthors.includes(assignee) || new Set(coauthors).size !== coauthors.length) throw new Error('Choose a different member for each assignment.')
    await savePart(project, {
      title: required(data, 'title', 'a part name'), instructions: value(data, 'instructions'),
      assignee, coauthors, due: value(data, 'due'),
    }, part?.id)
    close()
  }}>
    <label>Part name<input name="title" defaultValue={part?.title} required maxLength={100} placeholder="Introduction" /></label>
    <label>Instructions <small>(optional)</small><textarea name="instructions" defaultValue={part?.instructions} rows={3} maxLength={3000} /></label>
    <label>Assigned to<select name="assignee" defaultValue={part?.assignee ?? ''}><option value="">Unassigned</option>
      {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
    <div className="form-columns">
      {[0, 1].map(index => <label key={index}>Co-author {index + 1}<select name={'coauthor' + (index + 1)} defaultValue={part?.coauthors?.[index] ?? ''}>
        <option value="">None</option>{members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
      </select></label>)}
    </div>
    <label>Due date <small>(optional)</small><input name="due" type="date" defaultValue={part?.due} /></label>
  </ActionForm>
}

function PartDetail({ project, part, uid, leader, writable, members, revisionFocus, onEdit }: {
  project: string; part: Part; uid: string; leader: boolean; writable: boolean; members: Member[]; revisionFocus: string; onEdit: () => void;
}) {
  const [versions, setVersions] = useState<Revision[]>([])
  const [mode, setMode] = useState<'submit' | 'revision' | null>(null)
  const [reviewedDraft, setReviewedDraft] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [pdf, setPdf] = useState<PdfAttachment>()
  const [compareVersion, setCompareVersion] = useState('')
  const latest = versions.find(version => version.id === part.latest)
  const comparison = versions.find(version => version.id === compareVersion && version.id !== part.latest)
  const mine = writable && isAssigned(part, uid)
  const date = formatDue(part.due)
  const assignee = assignedNames(part, members)
  const authorName = (version: Revision) => members.find(member => member.id === version.author)?.name ?? 'Former member'
  const oldMatch = revisionFocus && revisionFocus !== part.latest
  function viewPdf(version: Revision) {
    if (version.pdf) setPdf({ ...version.pdf, part: part.id, revision: version.id })
  }

  useEffect(() => watchRevisions(project, part.id, setVersions, error => setMessage(errorMessage(error))), [project, part.id])
  async function act(action: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try { await action() }
    catch (error) { setMessage(errorMessage(error)) }
    finally { setBusy(false) }
  }

  return <section className="part-detail glass" aria-label={part.title}>
    <header className="detail-head"><h2>{part.title}</h2>{leader && <button className="icon-button" onClick={onEdit} aria-label="Edit part"><Pencil size={17} /></button>}</header>
    <div className="detail-meta">
      <span><UserRound size={16} aria-hidden="true" /> {assignee ? <>Assigned to <strong>{assignee}</strong></> : 'Unassigned'}</span>
      {date && <span><CalendarDays size={16} aria-hidden="true" /> Due {date}</span>}
      <StatusBadge status={part.status} />
    </div>
    {part.instructions && <div className="instructions"><h3>Instructions</h3><p>{part.instructions}</p></div>}
    <Checklist project={project} part={part.id} leader={leader} canCheck={leader || mine} />
    <div className="draft-panel">
      <div className="draft-heading"><h3>Draft</h3>{latest && <span className="version">Version {latest.version}</span>}</div>
      {latest && <p className="tool-hint">Submitted by {authorName(latest)}</p>}
      {latest ? <Draft version={latest} viewPdf={viewPdf}>
        <ParagraphComments key={latest.id} project={project} part={part.id} draft={latest} uid={uid} members={members} writable={writable} />
      </Draft> : <p className="draft">{part.latest ? 'Loading draft…' : 'No draft submitted yet.'}</p>}
    </div>
    {part.feedback && <div className="feedback"><h3>Review feedback</h3><p>{part.feedback}</p></div>}
    {versions.length > 1 && <details className="history" open={oldMatch ? true : undefined}><summary>Previous versions ({versions.length - 1})</summary>
      {versions.filter(version => version.id !== part.latest).map(version => <div key={version.id} data-match={version.id === revisionFocus}>
        <h3>Version {version.version}</h3><p className="tool-hint">Submitted by {authorName(version)}</p><Draft version={version} viewPdf={viewPdf}>
          <ParagraphComments project={project} part={part.id} draft={version} uid={uid} members={members} writable={writable} />
        </Draft>
        <button className="button secondary" onClick={() => setCompareVersion(version.id)}>Compare with latest</button>
      </div>)}
    </details>}
    {message && <p className="error" role="alert">{message}</p>}
    <div className="button-row detail-actions">
      {mine && part.status === 'To do' && <button className="button secondary" disabled={busy} onClick={() => void act(() => startPart(project, part.id))}>Mark in progress</button>}
      {mine && part.status !== 'Approved' && <button className="button primary" disabled={busy} onClick={() => setMode('submit')}>{part.latest ? 'Submit new version' : 'Submit draft'}</button>}
      {leader && part.status === 'Submitted' && <>
        <button className="button secondary" disabled={busy || !latest} onClick={() => {
          setReviewedDraft(part.latest)
          setMode('revision')
        }}>Request revision</button>
        <button className="button primary" disabled={busy || !latest} onClick={() => void act(() => reviewPart(project, part.id, part.latest, 'Approved', ''))}><Check size={17} /> Approve</button>
      </>}
    </div>
    {mine && mode === 'submit' && <DraftForm project={project} part={part.id} uid={uid} latest={latest} close={() => setMode(null)} />}
    {mode === 'revision' && <Modal title="Request revision" onClose={() => setMode(null)}>
      <ActionForm label="Send feedback" run={async data => {
        await reviewPart(project, part.id, reviewedDraft, 'Needs revision', required(data, 'feedback', 'feedback'))
        setMode(null)
      }}><label>What should change?<textarea name="feedback" rows={5} maxLength={2000} required /></label></ActionForm>
    </Modal>}
    {pdf && <PdfPreview project={project} file={pdf} close={() => setPdf(undefined)} />}
    {latest && comparison && <Modal title="Compare versions" onClose={() => setCompareVersion('')} wide>
      <div className="modal-content"><VersionCompare key={comparison.id + latest.id} current={latest} previous={comparison} /></div>
    </Modal>}
  </section>
}

function DraftForm({ project, part, uid, latest, close }: { project: string; part: string; uid: string; latest?: Revision; close: () => void }) {
  const key = ['partpile-draft', uid, project, part].join(':')
  const [draft, setDraft] = useState(() => readLocal<{ text: string; link: string } | null>(key, null) ??
    { text: latest?.text ?? '', link: latest?.link ?? '' })
  const [saved, setSaved] = useState<boolean>()
  function save(field: 'text' | 'link', input: string) {
    const next = { ...draft, [field]: input }
    setDraft(next)
    setSaved(writeLocal(key, next))
  }
  return <Modal title="Submit draft" onClose={close}>
    <ActionForm label="Submit for review" run={async data => {
      const text = draft.text.trim()
      const entered = draft.link.trim()
      const link = entered ? safeDraftLink(entered) : ''
      if (entered && !link) throw new Error('Use an HTTPS link to your draft.')
      const file = selectedPdf(data)
      if (!text && !link && !file) throw new Error('Enter draft text, add a link, or attach a PDF.')
      await submitPart(project, part, uid, text, link, file)
      writeLocal(key, null)
      close()
    }}>
      <label>Draft text<textarea rows={7} maxLength={20000} value={draft.text} onChange={event => save('text', event.target.value)} /></label>
      <label>Google Docs or other HTTPS link<input type="url" maxLength={2000} value={draft.link} onChange={event => save('link', event.target.value)} placeholder="https://docs.google.com/…" /></label>
      <PdfInput />
      <p className="tool-hint" role="status">{saved === false ? 'This browser could not autosave. Copy your text before closing.' : saved ? 'Draft text and link saved on this device.' : 'Draft text and links autosave on this device. Choose your PDF again when you return.'}</p>
    </ActionForm>
  </Modal>
}

function Draft({ version, viewPdf, children }: { version: Revision; viewPdf: (version: Revision) => void; children: React.ReactNode }) {
  const link = safeDraftLink(version.link)
  return <div className="draft">
    {children}
    {link && <a href={link} target="_blank" rel="noreferrer">Open draft link <ExternalLink size={14} /></a>}
    {version.pdf && <button className="button secondary draft-pdf" onClick={() => viewPdf(version)}><FileText size={16} /> View PDF <span>{version.pdf.name}</span></button>}
  </div>
}
