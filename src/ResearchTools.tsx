import { lazy, Suspense, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ExternalLink, FileText, Plus } from 'lucide-react'
import { addSource, removeProjectMember, removeSource, reorderParts, setCoLeader, updateSource, watchSources, type Member, type Part, type PdfAttachment, type Project, type Revision, type Source } from './data'
import { citationGaps, reference, referenceList } from './citations'
import { ActionForm, errorMessage, Modal, required, safeDraftLink, value } from './ui'

const PdfViewer = lazy(() => import('./PdfViewer'))

export function PdfPreview({ project, file, close }: { project: string; file: PdfAttachment; close: () => void }) {
  return <Modal title={file.name} onClose={close} wide>
    <Suspense fallback={<p className="modal-content" role="status">Opening PDF…</p>}>
      <PdfViewer project={project} attachment={file} />
    </Suspense>
  </Modal>
}

export function PdfInput() {
  return <label>PDF file <small>Optional · up to 5 MiB</small><input name="pdf" type="file" accept="application/pdf,.pdf" /></label>
}

export function selectedPdf(data: FormData) {
  const file = data.get('pdf')
  return file instanceof File && file.size > 0 ? file : undefined
}

export function ProjectMembers({ project, members, owner, close }: { project: Project; members: Member[]; owner: boolean; close: () => void }) {
  const [removing, setRemoving] = useState<Member>()
  return <><Modal title="Project members" onClose={close}>
    <ul className="members">
      {members.map(member => <li key={member.id}>{member.name}
        <div className="member-actions">
          {member.id === project.ownerId ? <span>Owner</span> : member.id === project.coLeader && <span>Co-leader</span>}
          {owner && member.id !== project.ownerId && <button className="button secondary" type="button"
            onClick={() => setRemoving(member)} aria-label={'Remove ' + member.name}>Remove</button>}
        </div>
      </li>)}
    </ul>
    {owner && members.some(member => member.id !== project.ownerId) && <ActionForm label="Save co-leader" run={async data => {
      await setCoLeader(project.id, value(data, 'coLeader'))
      close()
    }}>
      <label>Co-leader<select name="coLeader" defaultValue={project.coLeader ?? ''}>
        <option value="">No co-leader</option>
        {members.filter(member => member.id !== project.ownerId).map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
      </select></label>
      <p className="tool-hint">The co-leader can assign parts, review drafts, and reorder the paper.</p>
    </ActionForm>}
  </Modal>
    {removing && <Modal title="Remove project member?" onClose={() => setRemoving(undefined)}>
      <ActionForm label="Remove member" danger run={async () => { await removeProjectMember(project, removing.id); setRemoving(undefined) }}>
        <p>{removing.name} will lose access to this project. Their submitted work and messages stay visible to the group.</p>
      </ActionForm>
    </Modal>}
  </>
}

export function PartOrder({ project, parts, close }: { project: Project; parts: Part[]; close: () => void }) {
  const [order, setOrder] = useState(parts)
  function move(index: number, direction: number) {
    setOrder(previous => {
      const next = [...previous]
      const target = index + direction
      const part = next[index]
      next[index] = next[target]
      next[target] = part
      return next
    })
  }
  return <Modal title="Reorder research parts" onClose={close}>
    <ActionForm label="Save order" run={async () => {
      await reorderParts(project, order.map(part => part.id))
      close()
    }}>
      <ol className="reorder-list">
        {order.map((part, index) => <li key={part.id}>
          <span>{index + 1}. {part.title}</span>
          <button className="icon-button" type="button" disabled={index === 0} onClick={() => move(index, -1)}
            aria-label={'Move ' + part.title + ' up'}><ArrowUp size={16} /></button>
          <button className="icon-button" type="button" disabled={index === order.length - 1} onClick={() => move(index, 1)}
            aria-label={'Move ' + part.title + ' down'}><ArrowDown size={16} /></button>
        </li>)}
      </ol>
    </ActionForm>
  </Modal>
}

export function SharedSources({ project, parts, uid, leader, writable, close, highlight }: {
  project: string; parts: Part[]; uid: string; leader: boolean; writable: boolean; close: () => void; highlight?: string
}) {
  const [sources, setSources] = useState<Source[]>()
  const [form, setForm] = useState(false)
  const [editing, setEditing] = useState<Source>()
  const [pdf, setPdf] = useState<PdfAttachment>()
  const [removing, setRemoving] = useState<Source>()
  const [message, setMessage] = useState('')
  const [references, setReferences] = useState(false)
  useEffect(() => watchSources(project, setSources, error => setMessage(errorMessage(error))), [project])

  return <>
    <Modal title="Shared sources" onClose={close} wide>
      <div className="modal-content">
        {message && <p className="error" role="alert">{message}</p>}
        {!sources ? !message && <p role="status">Loading sources…</p> : !sources.length && <p>No sources added yet.</p>}
        {sources?.slice().sort((a, b) => Number(b.id === highlight) - Number(a.id === highlight)).map(source => {
          const link = safeDraftLink(source.link)
          return <article className="source-entry" data-match={source.id === highlight} key={source.id}>
            <h3>{source.title}</h3>
            {source.part && <p className="tool-hint">{parts.find(part => part.id === source.part)?.title}</p>}
            <p>{reference(source)}</p>
            {!!citationGaps(source).length && <p className="tool-hint">Check missing details · {citationGaps(source).join(', ')}</p>}
            {source.notes && <p>{source.notes}</p>}
            <div className="button-row">
              {link && <a className="button secondary" href={link} target="_blank" rel="noreferrer">Open source <ExternalLink size={14} /></a>}
              {source.pdf && <button className="button secondary" onClick={() => setPdf({ ...source.pdf!, source: source.id })}>
                <FileText size={16} /> View PDF
              </button>}
              {writable && (leader || source.author === uid) && <button className="button secondary" onClick={() => {
                setEditing(source)
                setForm(true)
              }} aria-label={'Edit ' + source.title}>Edit</button>}
              {writable && (leader || source.author === uid) && <button className="button secondary" onClick={() => setRemoving(source)} aria-label={'Remove ' + source.title}>Remove</button>}
            </div>
          </article>
        })}
        <div className="button-row">
          {writable && <button className="button primary" onClick={() => { setEditing(undefined); setForm(true) }}><Plus size={16} /> Add source</button>}
          {!!sources?.length && <button className="button secondary" onClick={() => setReferences(true)}>APA reference list</button>}
        </div>
      </div>
    </Modal>
    {form && <Modal title={editing ? 'Edit source' : 'Add a source'} onClose={() => setForm(false)}>
      <ActionForm label="Save source" run={async data => {
        const entry = value(data, 'link')
        const link = safeDraftLink(entry)
        if (entry && !link) throw new Error('Use an HTTPS link to your source.')
        const fields = {
          title: required(data, 'title', 'a title'), citation: value(data, 'citation'), notes: value(data, 'notes'),
          part: value(data, 'part'), link,
          apa: { creators: value(data, 'creators'), year: value(data, 'year'), publisher: value(data, 'publisher') },
        }
        if (editing) await updateSource(project, editing.id, fields)
        else await addSource(project, uid, fields, selectedPdf(data))
        setForm(false)
      }}>
        <label>Title<input name="title" required maxLength={160} defaultValue={editing?.title} /></label>
        <label>Authors <small>Last name, initials</small><input name="creators" maxLength={240} placeholder="Dela Cruz, A." defaultValue={editing?.apa?.creators} /></label>
        <div className="form-columns">
          <label>Year<input name="year" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} placeholder="2026" defaultValue={editing?.apa?.year} /></label>
          <label>Publisher or site<input name="publisher" maxLength={160} defaultValue={editing?.apa?.publisher} /></label>
        </div>
        <label>Full citation <small>Optional · replaces the generated entry</small><textarea name="citation" maxLength={1500} rows={2} defaultValue={editing?.citation} /></label>
        <label>Source URL<input name="link" type="url" maxLength={2000} defaultValue={editing?.link} /></label>
        <label>Research part<select name="part" defaultValue={editing?.part ?? ''}><option value="">General source</option>
          {parts.map(part => <option key={part.id} value={part.id}>{part.title}</option>)}
        </select></label>
        <label>Notes<textarea name="notes" maxLength={3000} rows={2} defaultValue={editing?.notes} /></label>
        {!editing && <PdfInput />}
      </ActionForm>
    </Modal>}
    {pdf && <PdfPreview project={project} file={pdf} close={() => setPdf(undefined)} />}
    {references && <Modal title="APA reference list" onClose={() => setReferences(false)} wide>
      <div className="modal-content">
        <p className="tool-hint">Check the generated references against your school’s requirements, especially journal volume, issue, and page numbers.</p>
        <label>References<textarea readOnly rows={9} value={referenceList(sources ?? []).join('\n\n')} /></label>
      </div>
    </Modal>}
    {removing && <Modal title="Remove source?" onClose={() => setRemoving(undefined)}>
      <ActionForm label="Remove source" run={async () => { await removeSource(project, removing); setRemoving(undefined) }}>
        <p>{removing.title} will be removed for everyone in this project.</p>
      </ActionForm>
    </Modal>}
  </>
}

export function VersionCompare({ current, previous }: { current: Revision; previous: Revision }) {
  const [changes, setChanges] = useState<Awaited<ReturnType<typeof compare>>>()
  useEffect(() => {
    let alive = true
    void compare(previous.text, current.text).then(result => { if (alive) setChanges(result) })
    return () => { alive = false }
  }, [current.text, previous.text])
  return <div className="version-comparison">
    <p className="tool-hint">Version {previous.version} → {current.version} · <ins>Added</ins> · <del>Removed</del></p>
    <div className="version-text">{!changes ? 'Comparing text…' : !changes.length ? 'No draft text in these versions.' :
      changes.map((change, index) => change.added ? <ins key={index}>{change.value}</ins> :
        change.removed ? <del key={index}>{change.value}</del> : <span key={index}>{change.value}</span>)}</div>
    {previous.link !== current.link && <p className="tool-hint">Draft link changed.</p>}
    {(previous.pdf || current.pdf) && <p className="tool-hint">Compare PDF attachments by opening each version.</p>}
  </div>
}

async function compare(before: string, after: string) {
  try {
    const { diffWordsWithSpace } = await import('diff')
    return diffWordsWithSpace(before, after, { timeout: 300 }) ?? [{ value: before, removed: true }, { value: after, added: true }]
  } catch {
    return [{ value: before, removed: true }, { value: after, added: true }]
  }
}
