import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth } from 'firebase/auth'
import {
  Bytes, collection, connectFirestoreEmulator, deleteDoc, deleteField, doc, getDoc, getDocs, getFirestore, limit, onSnapshot, orderBy, query, where,
  runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch, type DocumentData, type Timestamp,
} from 'firebase/firestore'

const env = import.meta.env
const emulator = env.DEV && env.VITE_USE_FIREBASE_EMULATOR === 'true'
const options = emulator
  ? { apiKey: 'demo-key', authDomain: 'demo-partpile.firebaseapp.com', projectId: 'demo-partpile', appId: 'demo-partpile' }
  : {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    }
const app = Object.values(options).every(Boolean) ? initializeApp(options) : null
export const auth = app ? getAuth(app) : null
const database = app ? getFirestore(app) : null
if (emulator && auth && database) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(database, '127.0.0.1', 8080)
}

function db() {
  if (!database) throw new Error('Partpile is waiting for Firebase setup.')
  return database
}

export const statuses = ['To do', 'In progress', 'Submitted', 'Needs revision', 'Approved'] as const
export type Status = typeof statuses[number]
export type PartFields = { title: string; instructions: string; assignee: string; coauthors?: string[]; due: string; words?: number }
export type HeaderFooter = { text: string; align: 'left' | 'center' | 'right'; dist?: number }
export type PaperFormat = {
  font: string; size: number; line: number; after: number; indent: boolean
  margin: number
  /** Per side margins in inches. When missing, every side uses `margin`. */
  sides?: { t: number; b: number; l: number; r: number }
  /** Text printed at the top or bottom of every page. `{page}` and `{pages}` are replaced with numbers. */
  header?: HeaderFooter
  footer?: HeaderFooter
  page: 'Short' | 'A4' | 'Legal'; orientation: 'portrait' | 'landscape'; numbers: 'none' | 'top-right' | 'bottom-center'
  /** Only while writing on a phone: one long page this many pixels wide. Never saved. */
  view?: number
}
export const defaultPaper: PaperFormat = { font: 'Times New Roman', size: 12, line: 2, after: 0, indent: true, margin: 1, page: 'Short', orientation: 'portrait', numbers: 'top-right' }
export type Project = { id: string; title: string; description: string; due?: string; ownerId: string; inviteCode: string; coLeader?: string; partOrder?: string[]; paper?: PaperFormat; deletedAt?: Timestamp | null; archivedAt?: Timestamp | null }
export type Member = { id: string; name: string }
export type Part = PartFields & {
  id: string; status: Status; latest: string; version: number; feedback: string
}
export type Revision = {
  id: string; author: string; text: string; link: string; version: number; createdAt: Timestamp | null; pdf?: PdfInfo
  doc?: string; files?: FileInfo[]; note?: string
}
export type PdfInfo = { name: string; size: number }
export type FileInfo = { name: string; size: number; type: string }
export type CitationFields = { creators: string; year: string; publisher: string }
export type Source = { id: string; author: string; title: string; citation: string; notes: string; link: string; part: string; pdf?: PdfInfo; apa?: CitationFields }
export type EntryKind = 'chat' | 'defense' | 'meetings' | 'comments'
export type EntryFields = {
  title: string; text: string; assignee: string; slides: string; position: number;
  part: string; revision: string; paragraph: number;
}
export type Entry = EntryFields & { id: string; author: string; createdAt: Timestamp | null; pinned?: boolean; resolved?: boolean; reactions?: Record<string, string> }
export const reactionKinds = [
  { id: 'heart', emoji: '❤️', label: 'Love' }, { id: 'like', emoji: '👍', label: 'Like' }, { id: 'haha', emoji: '😂', label: 'Haha' },
  { id: 'wow', emoji: '😮', label: 'Wow' }, { id: 'sad', emoji: '😢', label: 'Sad' }, { id: 'angry', emoji: '😡', label: 'Angry' },
] as const
export type ChecklistItem = { id: string; title: string; done: boolean }
export const isAssigned = (part: Part, uid: string) => part.assignee === uid || (part.coauthors?.includes(uid) ?? false)
export const pdfLimit = 5 * 1024 * 1024
export const fileLimit = 25 * 1024 * 1024
export const fileCount = 3
export const filesTotalLimit = 50 * 1024 * 1024
export const docLimit = 800_000
const pdfChunkSize = 512 * 1024
const researchTemplate = [
  ['Introduction', 'Explain the topic, research question, and purpose of the study.'],
  ['Review of Related Literature', 'Summarize relevant sources and identify the gap your study addresses.'],
  ['Methodology', 'Describe the research design, participants, and data collection process.'],
  ['Results', 'Present the findings and explain how they answer the research question.'],
  ['References', 'List the sources cited in your paper using the required citation style.'],
] as const
export const templateParts: string[] = researchTemplate.map(([name]) => name)
/** Starting points for a new project: part names, with instructions and a word goal for each. */
export type PaperTemplate = { id: string; name: string; sub: string; parts: readonly (readonly [string, string, number])[] }
export const paperTemplates: PaperTemplate[] = [
  { id: 'research', name: 'Research paper', sub: 'Introduction to References', parts: [
    ['Introduction', 'Explain the topic, research question, and purpose of the study.', 400],
    ['Review of Related Literature', 'Summarize relevant sources and identify the gap your study addresses.', 700],
    ['Methodology', 'Describe the research design, participants, and data collection process.', 500],
    ['Results', 'Present the findings and explain how they answer the research question.', 500],
    ['References', 'List the sources cited in your paper using the required citation style.', 0]] },
  { id: 'chapters', name: 'Thesis chapters 1–5', sub: 'Five chapters and references', parts: [
    ['Chapter 1: The Problem and Its Background', 'Introduce the problem, background, objectives, scope and significance.', 1200],
    ['Chapter 2: Review of Related Literature', 'Present related studies and literature that support your study.', 1500],
    ['Chapter 3: Methodology', 'Explain the research design, respondents, instruments and procedures.', 1000],
    ['Chapter 4: Results and Discussion', 'Present and interpret the data gathered.', 1500],
    ['Chapter 5: Summary, Conclusions and Recommendations', 'Summarize the findings, state conclusions and give recommendations.', 800],
    ['References', 'List the sources cited in your paper using the required citation style.', 0]] },
  { id: 'lab', name: 'Lab report', sub: 'Objective to Conclusion', parts: [
    ['Objective', 'State what the experiment wants to find out.', 100],
    ['Materials and Procedure', 'List the materials and describe the steps you followed.', 300],
    ['Data and Observations', 'Show your results, tables and observations.', 300],
    ['Analysis', 'Explain what the data means and where errors may have come from.', 400],
    ['Conclusion', 'Answer the objective using your results.', 150]] },
  { id: 'case', name: 'Case study', sub: 'Background to Recommendations', parts: [
    ['Background', 'Describe the subject or organization and the situation.', 300],
    ['Problem Statement', 'State the main problem or question the case raises.', 200],
    ['Analysis', 'Analyze the causes and the options using facts from the case.', 600],
    ['Solutions and Recommendations', 'Propose what should be done and why.', 400],
    ['References', 'List the sources cited in your paper using the required citation style.', 0]] },
  { id: 'blank', name: 'Blank', sub: 'Start with no parts', parts: [] },
]
const partInfo = new Map<string, readonly [string, number]>(paperTemplates.flatMap(item => item.parts.map(([name, text, words]) => [name, [text, words]] as const)))
type Fail = (error: Error) => void
const projectRef = (id: string) => doc(db(), 'projects', id)
const memberRef = (id: string, uid: string) => doc(projectRef(id), 'members', uid)
const projectIndex = (uid: string) => collection(db(), 'users', uid, 'projects')
const partRef = (id: string, part: string) => doc(projectRef(id), 'parts', part)
const sourcesRef = (id: string) => collection(projectRef(id), 'sources')
const revisionRef = (id: string, part: string, revision: string) => doc(partRef(id, part), 'revisions', revision)
const row = <T,>(item: { id: string; data: () => DocumentData }) => ({ ...item.data(), id: item.id }) as T

export function watchProjects(uid: string, done: (ids: string[]) => void, fail: Fail) {
  return onSnapshot(query(projectIndex(uid), orderBy('joinedAt', 'asc')), { includeMetadataChanges: true },
    value => done(value.docs.filter(item => !item.metadata.hasPendingWrites).map(item => item.id)), fail)
}
export function watchProject(id: string, done: (project: Project | null) => void, fail: Fail) {
  return onSnapshot(projectRef(id), { includeMetadataChanges: true }, value => {
    if (!value.metadata.hasPendingWrites) done(value.exists() ? row<Project>(value) : null)
  }, fail)
}
export function watchMembers(id: string, done: (members: Member[]) => void, fail: Fail) {
  return onSnapshot(query(collection(projectRef(id), 'members'), orderBy('name')), value => done(value.docs.map(row<Member>)), fail)
}
export function watchMembership(id: string, uid: string, removed: () => void, fail: Fail) {
  return onSnapshot(memberRef(id, uid), { includeMetadataChanges: true }, snapshot => {
    if (!snapshot.metadata.fromCache && !snapshot.exists()) removed()
  }, fail)
}
export function watchParts(id: string, done: (parts: Part[]) => void, fail: Fail) {
  return onSnapshot(query(collection(projectRef(id), 'parts'), orderBy('createdAt')), value => done(value.docs.map(row<Part>)), fail)
}
export async function listParts(id: string) {
  return (await getDocs(query(collection(projectRef(id), 'parts'), orderBy('createdAt')))).docs.map(row<Part>)
}
export async function listRevisions(id: string, part: string) {
  return (await getDocs(query(collection(partRef(id, part), 'revisions'), orderBy('version')))).docs.map(row<Revision>)
}
export async function listChecklist(id: string, part: string) {
  return (await getDocs(query(collection(partRef(id, part), 'checklist'), orderBy('createdAt')))).docs.map(row<ChecklistItem>)
}
export function watchRevisions(id: string, part: string, done: (versions: Revision[]) => void, fail: Fail) {
  return onSnapshot(query(collection(partRef(id, part), 'revisions'), orderBy('version', 'desc')), value => done(value.docs.map(row<Revision>)), fail)
}

export async function getRevision(id: string, part: Part) {
  const item = await getDoc(doc(partRef(id, part.id), 'revisions', part.latest))
  if (!item.exists()) throw new Error('An approved draft is unavailable. Try again.')
  return row<Revision>(item)
}

function initialPart(fields: PartFields) {
  return { ...fields, status: 'To do', latest: '', version: 0, feedback: '', createdAt: serverTimestamp() }
}

export async function createProject(uid: string, name: string, title: string, description: string, template = false, publish = true, due = '', extraParts: string[] = []) {
  const project = doc(collection(db(), 'projects'))
  const invite = doc(collection(db(), 'invites'))
  const batch = writeBatch(db())
  const wanted: readonly (readonly [string, string])[] = template ? researchTemplate : extraParts.map(item => [item, partInfo.get(item)?.[0] ?? ''] as const)
  const partOrder = wanted.map(([title, instructions]) => {
    const part = doc(collection(project, 'parts'))
    const words = template ? 0 : partInfo.get(title)?.[1] ?? 0
    batch.set(part, initialPart({ title, instructions, assignee: '', due: '', ...(words > 0 && { words }) }))
    return part.id
  })
  batch.set(project, { title, description, ...(due && { due }), ownerId: uid, inviteCode: invite.id, createdAt: serverTimestamp(), partOrder })
  batch.set(invite, { projectId: project.id, createdAt: serverTimestamp() })
  batch.set(memberRef(project.id, uid), { name, inviteCode: invite.id, joinedAt: serverTimestamp() })
  if (publish) batch.set(doc(projectIndex(uid), project.id), { joinedAt: serverTimestamp() })
  await batch.commit()
  return project.id
}

export function publishImportedProject(uid: string, project: string) {
  return setDoc(doc(projectIndex(uid), project), { joinedAt: serverTimestamp() })
}

export async function joinProject(uid: string, name: string, inviteCode: string) {
  if (!/^[A-Za-z0-9]{20}$/.test(inviteCode)) throw new Error('Enter a valid invite link or code.')
  const invite = await getDoc(doc(db(), 'invites', inviteCode))
  if (!invite.exists()) throw new Error('This invite was not found.')
  const id: string = invite.data().projectId
  const index = doc(projectIndex(uid), id)
  if ((await getDoc(index)).exists()) {
    if ((await getDoc(projectRef(id))).data()?.deletedAt) throw new Error('This project is in Trash.')
    return id
  }
  const batch = writeBatch(db())
  batch.set(memberRef(id, uid), { name, inviteCode, joinedAt: serverTimestamp() })
  batch.set(index, { joinedAt: serverTimestamp() })
  await batch.commit()
  return id
}

export async function savePart(project: string, fields: PartFields, id?: string) {
  const part = id ? partRef(project, id) : doc(collection(projectRef(project), 'parts'))
  if (id) await updateDoc(part, fields)
  else await setDoc(part, initialPart(fields))
  return part.id
}

export function setCoLeader(project: string, uid: string) {
  return updateDoc(projectRef(project), { coLeader: uid })
}

export function setProjectDeleted(project: string, deleted: boolean) {
  return updateDoc(projectRef(project), { deletedAt: deleted ? serverTimestamp() : null })
}

export function setProjectArchived(project: string, archived: boolean) {
  return updateDoc(projectRef(project), { archivedAt: archived ? serverTimestamp() : null })
}

export async function resetInvite(project: Project) {
  const ref = projectRef(project.id)
  const next = doc(collection(db(), 'invites'))
  await runTransaction(db(), async transaction => {
    const current = (await transaction.get(ref)).data()
    if (!current || current.inviteCode !== project.inviteCode) throw new Error('The invite was already updated. Open Invite again.')
    transaction.set(next, { projectId: project.id, createdAt: serverTimestamp() })
    transaction.update(ref, { inviteCode: next.id })
    transaction.delete(doc(db(), 'invites', project.inviteCode))
  })
}

export function removeProjectMember(project: Project, uid: string) {
  const batch = writeBatch(db())
  batch.delete(memberRef(project.id, uid))
  batch.delete(doc(projectIndex(uid), project.id))
  batch.set(doc(projectRef(project.id), 'removedMembers', uid), { removedAt: serverTimestamp() })
  if (uid === project.coLeader) batch.update(projectRef(project.id), { coLeader: '' })
  return batch.commit()
}

export function watchEntries(project: string, kind: EntryKind, done: (entries: Entry[]) => void, fail: Fail, part?: string) {
  const items = collection(projectRef(project), kind)
  const feed = part ? query(items, where('part', '==', part)) : query(items, orderBy('createdAt', 'desc'), limit(80))
  return onSnapshot(feed, snapshot => done(snapshot.docs.map(row<Entry>)), fail)
}
export function watchPinned(project: string, done: (entries: Entry[]) => void, fail: Fail) {
  return onSnapshot(query(collection(projectRef(project), 'chat'), where('pinned', '==', true)),
    snapshot => done(snapshot.docs.map(row<Entry>)), fail)
}
/** One reaction per person on a chat message. Pass null to take yours back. */
export function setReaction(project: string, entry: string, uid: string, kind: string | null) {
  return updateDoc(doc(projectRef(project), 'chat', entry), { ['reactions.' + uid]: kind ?? deleteField() })
}
export function pinMessage(project: string, entry: string, pinned: boolean) {
  return updateDoc(doc(projectRef(project), 'chat', entry), { pinned })
}
export async function recentEntries(project: string, kind: 'chat' | 'meetings' | 'comments') {
  return (await getDocs(query(collection(projectRef(project), kind), orderBy('createdAt', 'desc'), limit(200)))).docs.map(row<Entry>)
}
export async function getEntry(project: string, kind: EntryKind, id: string) {
  const item = await getDoc(doc(projectRef(project), kind, id))
  return item.exists() ? row<Entry>(item) : undefined
}

export function addEntry(project: string, kind: EntryKind, author: string, fields: Partial<EntryFields>) {
  return setDoc(doc(collection(projectRef(project), kind)), {
    title: '', text: '', assignee: '', slides: '', position: 0, part: '', revision: '', paragraph: 0,
    ...fields, author, createdAt: serverTimestamp(),
  })
}

export function setResolved(project: string, id: string, resolved: boolean) {
  return updateDoc(doc(projectRef(project), 'comments', id), { resolved })
}

export function watchGoing(project: string, entry: string, done: (going: Record<string, boolean>) => void, fail: Fail) {
  return onSnapshot(collection(projectRef(project), 'meetings', entry, 'going'),
    snapshot => done(Object.fromEntries(snapshot.docs.map(item => [item.id, Boolean(item.data().going)]))), fail)
}
export function setGoing(project: string, entry: string, uid: string, going: boolean) {
  return setDoc(doc(projectRef(project), 'meetings', entry, 'going', uid), { going })
}

export function removeEntry(project: string, kind: EntryKind, id: string) {
  return deleteDoc(doc(projectRef(project), kind, id))
}

export function watchChecklist(project: string, part: string, done: (items: ChecklistItem[]) => void, fail: Fail) {
  return onSnapshot(query(collection(partRef(project, part), 'checklist'), orderBy('createdAt')),
    snapshot => done(snapshot.docs.map(row<ChecklistItem>)), fail)
}

export async function addChecklistItem(project: string, part: string, title: string) {
  const item = doc(collection(partRef(project, part), 'checklist'))
  await setDoc(item, { title, done: false, createdAt: serverTimestamp() })
  return item.id
}

export function setChecklistItem(project: string, part: string, item: string, done: boolean) {
  return updateDoc(doc(partRef(project, part), 'checklist', item), { done })
}

export function removeChecklistItem(project: string, part: string, item: string) {
  return deleteDoc(doc(partRef(project, part), 'checklist', item))
}

export async function assignMeetingTask(project: string, entry: Entry, title: string, assignee: string, due: string) {
  const meeting = doc(projectRef(project), 'meetings', entry.id)
  const task = doc(collection(projectRef(project), 'parts'))
  return runTransaction(db(), async transaction => {
    const snapshot = await transaction.get(meeting)
    if (!snapshot.exists() || snapshot.data().part) throw new Error('This meeting note already has an action item or was removed.')
    transaction.set(task, initialPart({ title, instructions: entry.text.slice(0, 3000), assignee, due }))
    transaction.update(meeting, { part: task.id })
    return task.id
  })
}

export function reorderParts(project: Project, order: string[]) {
  return runTransaction(db(), async transaction => {
    const ref = projectRef(project.id)
    const current = (await transaction.get(ref)).data()?.partOrder ?? []
    if (JSON.stringify(current) !== JSON.stringify(project.partOrder ?? [])) throw new Error('The research order changed. Try again.')
    transaction.update(ref, { partOrder: order })
  })
}
export function startPart(project: string, part: string) {
  return updateDoc(partRef(project, part), { status: 'In progress' })
}
export async function submitPart(project: string, part: string, uid: string, text: string, link: string, files: File[] = [], body = '', note = '') {
  const ref = partRef(project, part)
  const revision = doc(collection(ref, 'revisions'))
  const chosen = files.filter(file => file.size > 0)
  if (chosen.length > fileCount) throw new Error('Attach up to ' + fileCount + ' files.')
  if (chosen.reduce((sum, file) => sum + file.size, 0) > filesTotalLimit) throw new Error('Attached files can total up to 50 MB.')
  for (const file of chosen) if (file.size > fileLimit) throw new Error(file.name + ' is larger than 25 MB.')
  if (body.length > docLimit) throw new Error('This paper is too large to submit. Remove or shrink a picture.')
  const infos: FileInfo[] = chosen.map(file => ({ name: file.name.slice(0, 160), size: file.size, type: (file.type || 'application/octet-stream').slice(0, 100) }))
  await runTransaction(db(), async transaction => {
    const value = (await transaction.get(ref)).data()
    if (!value || (value.assignee !== uid && !value.coauthors?.includes(uid))) throw new Error('This part is no longer assigned to you.')
    if (value.status === 'Approved') throw new Error('This part has already been approved.')
    const version = value.version + 1
    transaction.set(revision, {
      author: uid, text, link, version, createdAt: serverTimestamp(),
      ...(body && { doc: body }), ...(note && { note }), ...(infos.length && { files: infos }),
    })
    transaction.update(ref, { latest: revision.id, version, status: 'Submitted', feedback: '' })
  })
  return revision.id
}

/** Files are stored in 512 KiB pieces, written in small batches after the draft is saved. `from` resumes a failed upload. */
export async function uploadFiles(project: string, part: string, revision: string, files: File[], progress: (done: number, total: number) => void, from = 0) {
  const chosen = files.filter(file => file.size > 0)
  const slots = chosen.map(file => Math.ceil(file.size / pdfChunkSize))
  const total = slots.reduce((sum, count) => sum + count, 0)
  const perBatch = 8
  const base = revisionRef(project, part, revision)
  let done = 0
  for (const [slot, file] of chosen.entries()) {
    for (let start = 0; start < slots[slot]; start += perBatch) {
      const end = Math.min(slots[slot], start + perBatch)
      if (done + (end - start) <= from) { done += end - start; continue }
      const batch = writeBatch(db())
      for (let index = start; index < end; index++) {
        const bytes = new Uint8Array(await file.slice(index * pdfChunkSize, (index + 1) * pdfChunkSize).arrayBuffer())
        batch.set(doc(base, 'fileChunks', String(slot), 'parts', String(index)), { data: Bytes.fromUint8Array(bytes) })
      }
      await batch.commit()
      done += end - start
      progress(done, total)
    }
  }
  return total
}

export async function loadFile(project: string, part: string, revision: string, slot: number, info: FileInfo) {
  const ref = doc(partRef(project, part), 'revisions', revision)
  const count = Math.ceil(info.size / pdfChunkSize)
  if (count < 1 || info.size > fileLimit) throw new Error('This file didn’t finish uploading. Ask the writer to submit it again.')
  const chunks = await Promise.all(Array.from({ length: count }, (_, index) => getDoc(doc(ref, 'fileChunks', String(slot), 'parts', String(index)))))
  const output = new Uint8Array(info.size)
  let offset = 0
  for (const chunk of chunks) {
    const bytes = (chunk.data()?.data as Bytes | undefined)?.toUint8Array()
    if (!bytes || offset + bytes.length > output.length) throw new Error('This file didn’t finish uploading. Ask the writer to submit it again.')
    output.set(bytes, offset)
    offset += bytes.length
  }
  if (offset !== output.length) throw new Error('This file didn’t finish uploading. Ask the writer to submit it again.')
  return output
}

export function setPaperFormat(project: string, paper: PaperFormat) {
  return updateDoc(projectRef(project), { paper })
}

async function preparePdf(file?: File) {
  if (!file?.size) return
  if (file.size > pdfLimit) throw new Error('Choose a PDF up to 5 MiB.')
  if (await file.slice(0, 5).text() !== '%PDF-') throw new Error('Choose a valid PDF file.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const chunks = Array.from({ length: Math.ceil(bytes.length / pdfChunkSize) }, (_, index) =>
    Bytes.fromUint8Array(bytes.subarray(index * pdfChunkSize, (index + 1) * pdfChunkSize)))
  return { info: { name: file.name.slice(0, 160), size: file.size }, chunks }
}

export function watchSources(project: string, done: (sources: Source[]) => void, fail: Fail) {
  return onSnapshot(query(sourcesRef(project), orderBy('createdAt', 'desc')), value => done(value.docs.map(row<Source>)), fail)
}

export async function getSources(project: string) {
  const snapshot = await getDocs(sourcesRef(project))
  return snapshot.docs.map(row<Source>)
}

type SourceFields = Pick<Source, 'title' | 'citation' | 'notes' | 'link' | 'part' | 'apa'>

export async function addSource(project: string, uid: string, fields: SourceFields, file?: File) {
  const pdf = await preparePdf(file)
  const ref = doc(sourcesRef(project))
  const batch = writeBatch(db())
  batch.set(ref, { ...fields, author: uid, createdAt: serverTimestamp(), ...(pdf && { pdf: pdf.info }) })
  pdf?.chunks.forEach((data, index) => batch.set(doc(ref, 'pdfChunks', String(index)), { data }))
  await batch.commit()
}

export function updateSource(project: string, id: string, fields: SourceFields) {
  return updateDoc(doc(sourcesRef(project), id), fields)
}
export async function removeSource(project: string, source: Source) {
  const ref = doc(sourcesRef(project), source.id)
  const chunks = await getDocs(collection(ref, 'pdfChunks'))
  const batch = writeBatch(db())
  chunks.forEach(chunk => batch.delete(chunk.ref))
  batch.delete(ref)
  await batch.commit()
}

export type PdfAttachment = PdfInfo & ({ source: string } | { part: string; revision: string })

export async function loadPdf(project: string, attachment: PdfAttachment) {
  const ref = 'source' in attachment ? doc(sourcesRef(project), attachment.source) :
    doc(partRef(project, attachment.part), 'revisions', attachment.revision)
  const count = Math.ceil(attachment.size / pdfChunkSize)
  if (count < 1 || attachment.size > pdfLimit) throw new Error('The PDF could not be opened.')
  const chunks = await Promise.all(Array.from({ length: count }, (_, index) => getDoc(doc(ref, 'pdfChunks', String(index)))))
  const output = new Uint8Array(attachment.size)
  let offset = 0
  for (const chunk of chunks) {
    const bytes = (chunk.data()?.data as Bytes | undefined)?.toUint8Array()
    if (!bytes || offset + bytes.length > output.length) throw new Error('The PDF could not be opened.')
    output.set(bytes, offset)
    offset += bytes.length
  }
  if (offset !== output.length) throw new Error('The PDF could not be opened.')
  return output
}
export function reviewPart(project: string, part: string, draft: string, status: 'Approved' | 'Needs revision', feedback: string) {
  const ref = partRef(project, part)
  return runTransaction(db(), async transaction => {
    const value = (await transaction.get(ref)).data()
    if (!value || value.latest !== draft || value.status !== 'Submitted') throw new Error('The submission changed. Review the latest version first.')
    transaction.update(ref, { status, feedback })
  })
}

/* ---------- live co-writing ---------- */
export type LiveState = { doc: string; rev: number; by: string; at: number }
export type LiveWriter = { id: string; name: string; at: number; block: number }
const liveDoc = (project: string, part: string, id: string) => doc(collection(partRef(project, part), 'live'), id)

/** Watches the shared draft and who else is writing it right now. */
export function watchLive(project: string, part: string, done: (state: LiveState | null, writers: LiveWriter[]) => void, fail: Fail) {
  return onSnapshot(collection(partRef(project, part), 'live'), value => {
    let state: LiveState | null = null
    const writers: LiveWriter[] = []
    for (const item of value.docs) {
      const data = item.data()
      if (item.id === 'state') state = { doc: String(data.doc ?? ''), rev: Number(data.rev) || 0, by: String(data.by ?? ''), at: Number(data.at) || 0 }
      else if (item.id.startsWith('who-')) writers.push({ id: item.id.slice(4), name: String(data.name ?? ''), at: Number(data.at) || 0, block: Number(data.block) || 0 })
    }
    done(state, writers)
  }, fail)
}

/**
 * Reads the shared draft and, if `next` returns something, saves it as the next version in one step.
 * Another writer saving at the same moment makes Firestore run this again with their version.
 */
export async function syncLive(
  project: string, part: string, uid: string,
  next: (remote: LiveState | null) => string | null,
): Promise<LiveState | null> {
  const ref = liveDoc(project, part, 'state')
  return runTransaction(db(), async transaction => {
    const snapshot = await transaction.get(ref)
    const remote: LiveState | null = snapshot.exists()
      ? { doc: String(snapshot.data().doc ?? ''), rev: Number(snapshot.data().rev) || 0, by: String(snapshot.data().by ?? ''), at: Number(snapshot.data().at) || 0 }
      : null
    const doc = next(remote)
    if (doc === null) return remote
    const saved: LiveState = { doc, rev: (remote?.rev ?? 0) + 1, by: uid, at: Date.now() }
    transaction.set(ref, saved)
    return saved
  })
}

export async function setWriting(project: string, part: string, uid: string, name: string, block: number) {
  await setDoc(liveDoc(project, part, 'who-' + uid), { name, at: Date.now(), block })
}
export async function stopWriting(project: string, part: string, uid: string) {
  await deleteDoc(liveDoc(project, part, 'who-' + uid))
}
export async function getLiveState(project: string, part: string): Promise<LiveState | null> {
  const snapshot = await getDoc(liveDoc(project, part, 'state'))
  if (!snapshot.exists()) return null
  const data = snapshot.data()
  return { doc: String(data.doc ?? ''), rev: Number(data.rev) || 0, by: String(data.by ?? ''), at: Number(data.at) || 0 }
}
