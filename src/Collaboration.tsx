import { useEffect, useRef, useState } from 'react'
import { Bell, Check, MessageSquare, Pin, PinOff, Plus, Trash2 } from 'lucide-react'
import { addChecklistItem, addEntry, assignMeetingTask, getEntry, isAssigned, pinMessage, removeChecklistItem, removeEntry, setChecklistItem, watchChecklist, watchEntries, watchPinned, type ChecklistItem, type Entry, type EntryKind, type Member, type Part, type Revision } from './data'
import { readLocal, writeLocal } from './Settings'
import { ActionForm, errorMessage, Modal, required, value } from './ui'

function useEntries(project: string, kind: EntryKind, part?: string) {
  const [entries, setEntries] = useState<Entry[]>()
  const [message, setMessage] = useState('')
  useEffect(() => watchEntries(project, kind, setEntries, error => setMessage(errorMessage(error)), part), [project, kind, part])
  return { entries, message, setMessage }
}

function person(members: Member[], uid: string) {
  return members.find(member => member.id === uid)?.name ?? 'Former member'
}

export type CollaborationView = 'chat' | 'defense' | 'meetings'
export function Collaboration({ project, uid, view, members, writable, leader, openPart, highlight }: {
  project: string; uid: string; view: CollaborationView; members: Member[]; writable: boolean; leader: boolean; openPart: (id: string) => void; highlight?: string
}) {
  const { entries, message, setMessage } = useEntries(project, view)
  const [adding, setAdding] = useState(false)
  const [task, setTask] = useState<Entry>()
  const [pinned, setPinned] = useState<Entry[]>([])
  const [matched, setMatched] = useState<Entry>()
  const chat = view === 'chat'
  const defense = view === 'defense'
  const feed = useRef<HTMLDivElement>(null)
  const followChat = useRef(true)
  const sorted = chat ? entries?.slice().reverse() : defense ? entries?.slice().sort((a, b) => a.position - b.position) : entries

  useEffect(() => {
    if (chat && feed.current && followChat.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [chat, entries])
  useEffect(() => chat ? watchPinned(project, setPinned, error => setMessage(errorMessage(error))) : undefined, [chat, project, setMessage])
  useEffect(() => {
    if (!highlight) return
    let active = true
    void getEntry(project, view, highlight).then(item => { if (active) setMatched(item) })
      .catch(error => { if (active) setMessage(errorMessage(error)) })
    return () => { active = false }
  }, [project, view, highlight, setMessage])
  function togglePin(entry: Entry) {
    void pinMessage(project, entry.id, !entry.pinned).catch(error => setMessage(errorMessage(error)))
  }

  return <section className="collab-panel glass" aria-label={chat ? 'Project chat' : defense ? 'Defense plan' : 'Meeting notes'}>
    <header className="parts-head">
      <h2>{chat ? 'Project chat' : defense ? 'Defense plan' : 'Meeting notes'}</h2>
      {!chat && writable && <button className="button primary" onClick={() => setAdding(true)}><Plus size={16} /> {defense ? 'Add speaking slot' : 'Add meeting note'}</button>}
    </header>
    {message && <p className="error" role="alert">{message}</p>}
    {matched?.id === highlight && matched && <article className="collab-entry">
      <h3>{chat ? 'Matched message' : matched.title}</h3><p className="entry-text">{matched.text}</p>
    </article>}
    {chat && pinned.length > 0 && <details className="tool-section pinned-messages" open>
      <summary>Pinned messages ({pinned.length})</summary>
      {pinned.map(entry => <article key={entry.id} className="collab-entry">
        <div className="entry-header"><strong>{person(members, entry.author)}</strong>
          {leader && <button className="icon-button entry-remove" onClick={() => togglePin(entry)} aria-label="Unpin message"><PinOff size={15} /></button>}
        </div>
        <p className="entry-text">{entry.text}</p>
      </article>)}
    </details>}
    <div className={chat ? 'chat-feed' : 'collab-feed'} ref={feed} role={chat ? 'log' : undefined} aria-label={chat ? 'Recent messages' : undefined}
      onScroll={event => {
        const node = event.currentTarget
        followChat.current = node.scrollHeight - node.scrollTop - node.clientHeight < 60
      }}>
      {!sorted ? !message && <p role="status">Loading…</p> :
        sorted.length === 0 && <p className="tool-hint">{chat ? 'No messages yet.' : defense ? 'No speaking slots yet.' : 'No meeting notes yet.'}</p>}
      {sorted?.map(entry => <article key={entry.id} className={chat ? 'chat-message' : 'collab-entry'} data-own={entry.author === uid}>
        <div className="entry-header">
          <div>{chat ? <strong>{person(members, entry.author)}</strong> : <h3>{defense ? entry.position + '. ' : ''}{entry.title}</h3>}
            {chat && entry.createdAt && <time>{entry.createdAt.toDate().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>}
          </div>
          <div className="entry-buttons">
          {chat && leader && <button className="icon-button entry-remove" type="button"
            aria-label={entry.pinned ? 'Unpin message' : 'Pin message'} onClick={() => togglePin(entry)}>{entry.pinned ? <PinOff size={15} /> : <Pin size={15} />}</button>}
          {writable && (leader || entry.author === uid) && <button className="icon-button entry-remove" type="button" aria-label={chat ? 'Remove message' : 'Remove ' + entry.title}
            onClick={() => {
              if (window.confirm(chat ? 'Remove this message?' : 'Remove this entry?')) {
                void removeEntry(project, view, entry.id).catch(error => setMessage(errorMessage(error)))
              }
            }}><Trash2 size={15} /></button>}
          </div>
        </div>
        {defense && <p className="tool-hint">{entry.assignee ? person(members, entry.assignee) : 'Unassigned'}{entry.slides && ' · Slides ' + entry.slides}</p>}
        {entry.text && <p className="entry-text">{entry.text}</p>}
        {!chat && !defense && (entry.part
          ? <button className="button secondary" onClick={() => openPart(entry.part)}>Open action item</button>
          : leader && <button className="button secondary" onClick={() => setTask(entry)}>Create action item</button>)}
      </article>)}
    </div>
    {chat && writable && <ChatComposer project={project} uid={uid} sent={() => {
      followChat.current = true
      if (feed.current) feed.current.scrollTop = feed.current.scrollHeight
    }} />}
    {adding && <Modal title={defense ? 'Add speaking slot' : 'Add meeting note'} onClose={() => setAdding(false)}>
      <ActionForm label={defense ? 'Save slot' : 'Save note'} run={async data => {
        await addEntry(project, view, uid, {
          title: required(data, 'title', 'a title'), text: value(data, 'text'), assignee: value(data, 'assignee'),
          slides: value(data, 'slides'), position: Number(value(data, 'position') || 0),
        })
        setAdding(false)
      }}>
        <label>Title<input name="title" maxLength={160} required /></label>
        {defense && <>
          <label>Speaking order<input type="number" name="position" min={1} max={999} defaultValue={Math.min(999, (sorted?.at(-1)?.position ?? 0) + 1)} required /></label>
          <Assignee members={members} />
          <label>Slides<input name="slides" maxLength={100} placeholder="4–6" /></label>
        </>}
        <label>{defense ? 'Practice questions or speaking notes' : 'Meeting notes'}<textarea name="text" rows={4} maxLength={3000} /></label>
      </ActionForm>
    </Modal>}
    {task && <Modal title="Create action item" onClose={() => setTask(undefined)}>
      <ActionForm label="Create action item" run={async data => {
        await assignMeetingTask(project, task, required(data, 'title', 'a task name'), value(data, 'assignee'), value(data, 'due'))
        setTask(undefined)
      }}>
        <label>Task name<input name="title" defaultValue={task.title.slice(0, 100)} maxLength={100} required /></label>
        <Assignee members={members} />
        <label>Due date<input name="due" type="date" /></label>
      </ActionForm>
    </Modal>}
  </section>
}

function Assignee({ members }: { members: Member[] }) {
  return <label>Assigned to<select name="assignee">
    <option value="">Unassigned</option>
    {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
  </select></label>
}

function ChatComposer({ project, uid, sent }: { project: string; uid: string; sent: () => void }) {
  const [text, setText] = useState('')
  return <div className="chat-composer">
    <ActionForm label="Send" run={async () => {
      if (!text.trim()) return
      await addEntry(project, 'chat', uid, { text: text.trim().slice(0, 1500) })
      setText('')
      sent()
    }}>
      <label>Message<textarea rows={2} value={text} onChange={event => setText(event.target.value)} required maxLength={1500} placeholder="Write a message to your group" /></label>
    </ActionForm>
  </div>
}

export function Checklist({ project, part, leader, canCheck }: { project: string; part: string; leader: boolean; canCheck: boolean }) {
  const [items, setItems] = useState<ChecklistItem[]>([])
  const [adding, setAdding] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => watchChecklist(project, part, setItems, error => setMessage(errorMessage(error))), [project, part])
  return <div className="tool-section">
    <div className="parts-head">
      <h3>Submission checklist{items.length > 0 && ' · ' + items.filter(item => item.done).length + '/' + items.length}</h3>
      {leader && <button className="button secondary" onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'Add requirement'}</button>}
    </div>
    {items.length === 0 && <p className="tool-hint">No requirements added.</p>}
    {items.map(item => <div key={item.id} className="checklist-line">
      <label><input type="checkbox" checked={item.done} disabled={!canCheck}
        onChange={event => void setChecklistItem(project, part, item.id, event.target.checked).catch(error => setMessage(errorMessage(error)))} />{item.title}</label>
      {leader && <button type="button" className="icon-button" aria-label={'Remove ' + item.title}
        onClick={() => void removeChecklistItem(project, part, item.id).catch(error => setMessage(errorMessage(error)))}><Trash2 size={15} /></button>}
    </div>)}
    {adding && <ActionForm label="Add requirement" run={async data => {
      await addChecklistItem(project, part, required(data, 'title', 'a requirement'))
      setAdding(false)
    }}><label>Requirement<input name="title" placeholder="Has citations" required maxLength={140} /></label></ActionForm>}
    {message && <p className="error" role="alert">{message}</p>}
  </div>
}

export function ParagraphComments({ project, part, draft, uid, members, writable }: {
  project: string; part: string; draft: Revision; uid: string; members: Member[]; writable: boolean
}) {
  const { entries, message, setMessage } = useEntries(project, 'comments', part)
  const [paragraph, setParagraph] = useState<number>()
  const paragraphs = draft.text.split(/\r?\n/).map(text => text.trim()).filter(Boolean)
  if (!paragraphs.length) return null
  return <div className="paragraphs">
    {message && <p className="error" role="alert">{message}</p>}
    {paragraphs.map((text, index) => {
      const comments = entries?.filter(entry => entry.revision === draft.id && entry.paragraph === index)
        .sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0))
      return <div key={index} className="paragraph-line">
        <p>{text}</p>
        {(writable || !!comments?.length) && <button className="button secondary" aria-expanded={paragraph === index}
          onClick={() => setParagraph(paragraph === index ? undefined : index)}>
          <MessageSquare size={15} /> {comments?.length ? 'Comments (' + comments.length + ')' : 'Comment'}
          <span className="visually-hidden">{' on paragraph ' + (index + 1)}</span>
        </button>}
        {paragraph === index && <div className="comment-thread">
          {comments?.map(comment => <article key={comment.id} className="collab-entry">
            <strong>{person(members, comment.author)}</strong>
            <p className="entry-text">{comment.text}</p>
          </article>)}
          {writable && <ActionForm label="Post comment" run={async data => {
            await addEntry(project, 'comments', uid, { text: required(data, 'comment', 'a comment'), part, revision: draft.id, paragraph: index })
            setParagraph(undefined)
          }}><label>Comment<textarea name="comment" rows={2} required maxLength={1500} /></label></ActionForm>}
        </div>}
      </div>
    })}
  </div>
}

export function ProjectNotifications({ project, uid, parts, leader, openPart }: {
  project: string; uid: string; parts: Part[]; leader: boolean; openPart: (id: string) => void
}) {
  const key = 'partpile-notifications:' + uid + ':' + project
  const [seen, setSeen] = useState(() => readLocal<string[]>(key, []))
  const [open, setOpen] = useState(false)
  const items = parts.flatMap(part => {
    const messages: { id: string; part: Part; label: string }[] = []
    if (isAssigned(part, uid)) {
      messages.push({ id: part.id + ':assignment', part, label: 'Assigned to you' })
      if (part.status === 'Needs revision' || part.status === 'Approved') {
        messages.push({ id: [part.id, part.version, part.status].join(':'), part, label: part.status === 'Approved' ? 'Draft approved' : 'Revision requested' })
      }
    }
    if (leader && part.status === 'Submitted') messages.push({ id: part.id + ':review:' + part.version, part, label: 'Draft waiting for review' })
    return messages
  })
  const unread = items.filter(item => !seen.includes(item.id))
  function mark(ids: string[]) {
    const next = [...new Set([...seen, ...ids])]
    writeLocal(key, next)
    setSeen(next)
  }
  return <>
    <button className="icon-button notification-toggle" aria-label={unread.length ? 'Notifications, ' + unread.length + ' unread' : 'Notifications'}
      title="Notifications" onClick={() => setOpen(true)}><Bell size={18} aria-hidden="true" />
      {unread.length > 0 && <strong className="notification-count" aria-hidden="true">{Math.min(unread.length, 99)}</strong>}
    </button>
    {open && <Modal title="Project notifications" onClose={() => setOpen(false)}>
      <div className="modal-content">
        {!items.length && <p>No project updates yet.</p>}
        {items.map(item => <button key={item.id} className="project-tab notification-row" onClick={() => {
          mark([item.id])
          setOpen(false)
          openPart(item.part.id)
        }}>
          {seen.includes(item.id) ? <Check size={16} /> : <Bell size={16} />}
          <span><strong>{item.label}</strong><small>{item.part.title}</small></span>
        </button>)}
        {!!unread.length && <button className="button secondary" onClick={() => mark(unread.map(item => item.id))}>Mark all read</button>}
      </div>
    </Modal>}
  </>
}
