import { useEffect, useState } from 'react'
import { ArrowRight, CalendarDays, FileText, Search } from 'lucide-react'
import { getSources, isAssigned, listChecklist, listRevisions, recentEntries, watchParts, type Part, type Project, type Source } from './data'
import { citationGaps } from './citations'
import { ActionForm, errorMessage, Modal, required, StatusBadge } from './ui'

export function MyWork({ uid, projects, open }: {
  uid: string; projects: Project[]; open: (project: string, part: string) => void
}) {
  const [parts, setParts] = useState<Record<string, Part[]>>({})
  const [errors, setErrors] = useState<string[]>([])
  const projectIds = projects.map(project => project.id).join(',')
  useEffect(() => {
    const stops = projectIds.split(',').filter(Boolean).map(id => watchParts(id,
      items => setParts(current => ({ ...current, [id]: items })),
      () => setErrors(current => [...current, id])))
    return () => stops.forEach(stop => stop())
  }, [projectIds])
  const work = projects.flatMap(project => (parts[project.id] ?? [])
    .filter(part => isAssigned(part, uid) && part.status !== 'Approved').map(part => ({ project, part })))
  work.sort((a, b) => (a.part.due || '9999').localeCompare(b.part.due || '9999'))
  const loading = projects.some(project => !parts[project.id] && !errors.includes(project.id))
  return <section className="glass collab-panel" aria-label="My Work">
    <header className="parts-head"><h1>My Work</h1><CalendarDays size={23} aria-hidden="true" /></header>
    <p className="tool-hint">Open assignments across your active projects, sorted by deadline.</p>
    {loading && <p role="status">Loading assignments…</p>}
    {projects.some(project => errors.includes(project.id)) && <p className="error" role="status">Some projects could not be loaded.</p>}
    {!loading && !work.length && <p>No open assignments. Start or join a project from the menu.</p>}
    <ul className="project-list work-list">
      {work.map(({ project, part }) => <li key={project.id + ':' + part.id}>
        <button className="project-tab" onClick={() => open(project.id, part.id)}>
          <FileText size={17} aria-hidden="true" />
          <span><strong>{part.title}</strong><small>{project.title}{part.due && ' · Due ' + part.due}</small></span>
          <StatusBadge status={part.status} />
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      </li>)}
    </ul>
  </section>
}

type Result = { id: string; category: string; title: string; excerpt: string; target: 'part' | 'source' | 'chat' | 'meetings'; ref: string; revision?: string }
export function ProjectSearch({ project, parts, close, open }: {
  project: string; parts: Part[]; close: () => void; open: (item: Result) => void
}) {
  const [results, setResults] = useState<Result[]>()
  return <Modal title="Search project" onClose={close} wide>
    <ActionForm label="Search" run={async form => {
      const raw = required(form, 'query', 'a word or phrase').toLocaleLowerCase()
      const matches = (text: string) => text.toLocaleLowerCase().includes(raw)
      const [chat, meetings, sources] = await Promise.all([recentEntries(project, 'chat'), recentEntries(project, 'meetings'), getSources(project)])
      const hits: Result[] = []
      function add(item: Omit<Result, 'excerpt'>, fields: string[]) {
        const match = fields.find(matches)
        if (!match) return
        const start = Math.max(0, match.toLocaleLowerCase().indexOf(raw) - 32)
        hits.push({ ...item, excerpt: (start ? '…' : '') + match.slice(start, start + 180) })
      }
      for (const part of parts) {
        add({ id: part.id, category: 'Research part', title: part.title, target: 'part', ref: part.id }, [part.title, part.instructions])
      }
      for (let index = 0; index < parts.length; index += 6) {
        const batch = parts.slice(index, index + 6).filter(part => part.version > 0)
        const versions = await Promise.all(batch.map(part => listRevisions(project, part.id)))
        batch.forEach((part, position) => versions[position].forEach(draft => add({
          id: draft.id, category: 'Draft', title: part.title + ' · v' + draft.version, target: 'part', ref: part.id, revision: draft.id,
        }, [draft.text, draft.link, draft.pdf?.name ?? ''])))
      }
      sources.forEach(item => add({ id: item.id, category: 'Source', title: item.title, target: 'source', ref: item.id },
        [item.title, item.notes, item.citation, item.link, item.pdf?.name ?? '']))
      chat.forEach(item => add({ id: item.id, category: 'Chat', title: 'Chat message', target: 'chat', ref: item.id }, [item.text]))
      meetings.forEach(item => add({ id: item.id, category: 'Meeting', title: item.title, target: 'meetings', ref: item.id }, [item.title, item.text]))
      setResults(hits.slice(0, 80))
    }}>
      <label>Search terms<input name="query" maxLength={100} required placeholder="Search words or a phrase" /></label>
      <p className="tool-hint">Searches drafts, sources, and the latest 200 chat messages and meeting notes.</p>
    </ActionForm>
    {results && <div className="modal-content search-results">
      <p role="status">{results.length ? results.length + ' results shown' : 'No matches found.'}</p>
      {results.map(item => <button className="project-tab notification-row" key={item.category + item.id} onClick={() => open(item)}>
        <Search size={16} aria-hidden="true" /><span><strong>{item.title}</strong><small>{item.category} · {item.excerpt}</small></span>
      </button>)}
    </div>}
  </Modal>
}

export function SubmissionCheck({ project, parts, close, open, exportPaper }: {
  project: string; parts: Part[]; close: () => void; open: (id: string) => void; exportPaper: () => void
}) {
  const [checks, setChecks] = useState<{ missing: [Part, string[]][]; sources: Source[] }>()
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    async function inspect() {
      const missing: [Part, string[]][] = []
      for (let index = 0; index < parts.length; index += 8) {
        const batch = parts.slice(index, index + 8)
        const rows = await Promise.all(batch.map(part => listChecklist(project, part.id)))
        batch.forEach((part, offset) => {
          const outstanding = rows[offset].filter(item => !item.done).map(item => item.title)
          if (outstanding.length) missing.push([part, outstanding])
        })
      }
      const sources = (await getSources(project)).filter(item => citationGaps(item).length)
      if (active) setChecks({ missing, sources })
    }
    void inspect().catch(error => { if (active) setMessage(errorMessage(error)) })
    return () => { active = false }
  }, [project, parts])
  const unapproved = parts.filter(part => part.status !== 'Approved')
  return <Modal title="Final submission check" onClose={close} wide>
    <div className="modal-content help-content">
      {message && <p role="alert" className="error">{message}</p>}
      {!checks && !message && <p role="status">Checking requirements and references…</p>}
      <section><h3>Parts awaiting approval ({unapproved.length})</h3>
        {unapproved.map(part => <button className="project-tab" key={part.id} onClick={() => open(part.id)}>{part.title}<StatusBadge status={part.status} /></button>)}
      </section>
      {checks && <>
        <section><h3>Unchecked requirements ({checks.missing.reduce((count, [, rows]) => count + rows.length, 0)})</h3>
          {checks.missing.map(([part, items]) => <button className="project-tab notification-row" key={part.id} onClick={() => open(part.id)}>
            <span><strong>{part.title}</strong><small>{items.join(' · ')}</small></span>
          </button>)}
        </section>
        <section><h3>References with missing details ({checks.sources.length})</h3>
          {checks.sources.map(source => <p key={source.id}>{source.title} · {citationGaps(source).join(', ')}</p>)}
        </section>
        {!unapproved.length && !checks.missing.length && !checks.sources.length && parts.length > 0 && <p>All checks passed.</p>}
      </>}
      <button className="button primary" disabled={!parts.some(part => part.status === 'Approved')} onClick={exportPaper}>Build final submission</button>
    </div>
  </Modal>
}
