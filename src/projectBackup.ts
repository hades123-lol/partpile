import JSZip from 'jszip'
import {
  addChecklistItem, addSource, createProject, getSources, listChecklist, listParts, listRevisions, loadPdf,
  fileLimit, loadFile, publishImportedProject, reorderParts, reviewPart, savePart, setChecklistItem, setProjectDeleted,
  startPart, statuses, submitPart, type CitationFields, type PdfAttachment, type Project, type Status,
} from './data'
import { safeDraftLink } from './ui'

const bundleLimit = 40 * 1024 * 1024
const metadataLimit = 5 * 1024 * 1024
const projectLimit = 100
const attachmentLimit = 100
type Attachment = { path: string; name: string; size: number }
type SavedDraft = { text: string; link: string; pdf?: Attachment; doc?: string; files?: Attachment[] }
type SavedPart = {
  id: string; title: string; instructions: string; due: string; status: Status; feedback: string;
  checklist: { title: string; done: boolean }[]; drafts: SavedDraft[];
}
type SavedSource = { title: string; citation: string; notes: string; link: string; part: string; apa?: CitationFields; pdf?: Attachment }
type Backup = { format: 'partpile-v1'; title: string; description: string; parts: SavedPart[]; sources: SavedSource[] }

export async function exportBackup(project: Project) {
  const [parts, sources] = await Promise.all([listParts(project.id), getSources(project.id)])
  if (parts.length > projectLimit || sources.length > 250) throw new Error('This project exceeds the backup limit of 100 parts or 250 sources.')
  const zip = new JSZip()
  let total = 0
  let attachments = 0
  async function attach(file: { name: string; size: number }, load: () => Promise<Uint8Array>, prefix = 'pdf/', suffix = '.pdf'): Promise<Attachment> {
    if (attachments >= attachmentLimit || total + file.size > bundleLimit - metadataLimit) throw new Error('This project exceeds the file backup limit.')
    const path = prefix + attachments++ + suffix
    total += file.size
    zip.file(path, await load())
    return { path, name: file.name, size: file.size }
  }
  const backup: Backup = { format: 'partpile-v1', title: project.title, description: project.description, parts: [], sources: [] }
  const rank = new Map(project.partOrder?.map((id, index) => [id, index]))
  parts.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))
  for (const part of parts) {
    const [checklist, revisions] = await Promise.all([listChecklist(project.id, part.id), listRevisions(project.id, part.id)])
    if (checklist.length > 100 || revisions.length > 100) throw new Error('A part exceeds the backup limit of 100 drafts or requirements.')
    const drafts: SavedDraft[] = []
    for (const draft of revisions) {
      const { text, link, doc } = draft
      const saved: SavedDraft = { text, link, ...(doc && { doc }) }
      if (draft.pdf) { const info: PdfAttachment = { ...draft.pdf, part: part.id, revision: draft.id }; saved.pdf = await attach(info, () => loadPdf(project.id, info)) }
      if (draft.files?.length) {
        saved.files = []
        for (const [slot, info] of draft.files.entries()) saved.files.push(await attach(info, () => loadFile(project.id, part.id, draft.id, slot, info), 'files/', '.bin'))
      }
      drafts.push(saved)
    }
    backup.parts.push({ id: part.id, title: part.title, instructions: part.instructions, due: part.due,
      status: part.status, feedback: part.feedback, checklist: checklist.map(({ title, done }) => ({ title, done })), drafts })
  }
  for (const source of sources) {
    const { title, citation, notes, link, part, apa } = source
    backup.sources.push({ title, citation, notes, link, part, apa,
      pdf: source.pdf && await attach(source.pdf, () => loadPdf(project.id, { ...source.pdf!, source: source.id })) })
  }
  const metadata = new TextEncoder().encode(JSON.stringify(backup))
  if (metadata.length > metadataLimit) throw new Error('The project has too much text for a single backup.')
  zip.file('project.json', metadata)
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
}

const invalid = () => new Error('This ZIP is not a supported Partpile backup or exceeds its limits.')
function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid()
  return input as Record<string, unknown>
}
function string(input: unknown, limit: number, required = false) {
  if (typeof input !== 'string' || input.length > limit || (required && !input.trim())) throw invalid()
  return input
}
function array(input: unknown, limit: number): unknown[] {
  if (!Array.isArray(input) || input.length > limit) throw invalid()
  return input
}
function url(input: unknown) {
  const value = string(input, 2000)
  if (value && !safeDraftLink(value)) throw invalid()
  return value
}

type ZipStream = {
  on(event: 'data', listener: (bytes: Uint8Array) => void): ZipStream
  on(event: 'end' | 'error', listener: () => void): ZipStream
  pause(): void
  resume(): void
}

async function readEntry(zip: JSZip, path: string, max: number) {
  const entry = zip.file(path) as (JSZip.JSZipObject & { internalStream(type: 'uint8array'): ZipStream }) | null
  if (!entry) throw invalid()
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const chunks: Uint8Array[] = []
    let length = 0
    const stream = entry.internalStream('uint8array')
    stream.on('data', (bytes: Uint8Array) => {
      length += bytes.length
      if (length > max) { stream.pause(); reject(invalid()) }
      else chunks.push(bytes)
    }).on('error', () => reject(invalid())).on('end', () => {
      const bytes = new Uint8Array(length)
      let offset = 0
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
      resolve(bytes)
    }).resume()
  })
}

async function readBackup(file: File) {
  if (!file.size || file.size > bundleLimit) throw invalid()
  const zip = await JSZip.loadAsync(await file.arrayBuffer()).catch(() => { throw invalid() })
  if (Object.keys(zip.files).length > attachmentLimit + 3) throw invalid()
  const root = object(JSON.parse(new TextDecoder().decode(await readEntry(zip, 'project.json', metadataLimit))))
  if (root.format !== 'partpile-v1') throw invalid()
  const files = new Map<string, File>()
  const pending = new Map<string, Attachment>()
  const parsedFile = (input: unknown, pattern: RegExp) => {
    if (input === undefined) return undefined
    const value = object(input)
    const path = string(value.path, 30)
    const { size } = value
    if (!pattern.test(path) || pending.has(path) ||
      typeof size !== 'number' || !Number.isInteger(size) || size <= 0 || size > fileLimit) throw invalid()
    const attachment = { path, size, name: string(value.name, 160, true) }
    pending.set(path, attachment)
    return attachment
  }
  const parsedPdf = (input: unknown) => parsedFile(input, /^pdf\/\d{1,3}\.pdf$/)
  const ids = new Set<string>()
  const parts = array(root.parts, projectLimit).map((input): SavedPart => {
    const part = object(input)
    const id = string(part.id, 40, true)
    const due = string(part.due, 10)
    const status = part.status as Status
    if (ids.has(id) || !statuses.includes(status) || (due && !/^\d{4}-\d{2}-\d{2}$/.test(due))) throw invalid()
    ids.add(id)
    const drafts = array(part.drafts, 100).map(input => {
      const draft = object(input)
      const files = draft.files === undefined ? undefined : array(draft.files, 3).map(item => parsedFile(item, /^files\/\d{1,3}\.bin$/)!)
      const value = { text: string(draft.text, 20000), link: url(draft.link), pdf: parsedPdf(draft.pdf),
        ...(draft.doc !== undefined && { doc: string(draft.doc, 800_000) }), ...(files?.length && { files }) }
      if (!value.text && !value.link && !value.pdf && !value.files) throw invalid()
      return value
    })
    if ((status === 'Approved' || status === 'Needs revision' || status === 'Submitted') !== (drafts.length > 0)) throw invalid()
    return { id, title: string(part.title, 100, true), instructions: string(part.instructions, 3000), due, status,
      feedback: string(part.feedback, 2000), drafts, checklist: array(part.checklist, 100).map(input => {
        const value = object(input)
        if (typeof value.done !== 'boolean') throw invalid()
        return { title: string(value.title, 140, true), done: value.done }
      }) }
  })
  const sources = array(root.sources, 250).map((input): SavedSource => {
    const source = object(input)
    const part = string(source.part, 40)
    if (part && !ids.has(part)) throw invalid()
    const value = source.apa === undefined ? null : object(source.apa)
    const apa = value ? { creators: string(value.creators, 240), publisher: string(value.publisher, 160), year: string(value.year, 4) } : undefined
    if (apa?.year && !/^\d{4}$/.test(apa.year)) throw invalid()
    return { title: string(source.title, 160, true), citation: string(source.citation, 1500), notes: string(source.notes, 3000),
      link: url(source.link), part, apa, pdf: parsedPdf(source.pdf) }
  })
  const total = [...pending.values()].reduce((sum, file) => sum + file.size, 0)
  if (pending.size > attachmentLimit || total > bundleLimit - metadataLimit) throw invalid()
  for (const attachment of pending.values()) {
    const bytes = await readEntry(zip, attachment.path, attachment.size)
    const isPdf = attachment.path.startsWith('pdf/')
    if (bytes.length !== attachment.size || (isPdf && new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-')) throw invalid()
    files.set(attachment.path, new File([bytes], attachment.name, { type: isPdf ? 'application/pdf' : guessType(attachment.name) }))
  }
  return { title: string(root.title, 100, true), description: string(root.description, 300), parts, sources, files }
}

function guessType(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', xls: 'application/vnd.ms-excel',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', txt: 'text/plain' } as Record<string, string>)[ext] ?? 'application/octet-stream'
}

export async function importBackup(uid: string, name: string, file: File) {
  const backup = await readBackup(file).catch(() => { throw invalid() })
  const title = backup.title.slice(0, 93) + ' (copy)'
  const id = await createProject(uid, name, title, backup.description, false, false)
  const parts = new Map<string, string>()
  const attachment = (pdf?: Attachment) => pdf && backup.files.get(pdf.path)
  try {
    for (const part of backup.parts) {
      const { title, instructions, due } = part
      const fields = { title, instructions, due, assignee: uid }
      const next = await savePart(id, fields)
      parts.set(part.id, next)
      for (const item of part.checklist) {
        const itemId = await addChecklistItem(id, next, item.title)
        if (item.done) await setChecklistItem(id, next, itemId, true)
      }
      let latest = ''
      for (const draft of part.drafts) {
        const files = [attachment(draft.pdf), ...(draft.files ?? []).map(item => attachment(item))].filter((item): item is File => Boolean(item))
        latest = await submitPart(id, next, uid, draft.text, draft.link, files, draft.doc ?? '')
      }
      if (part.status === 'Approved' || part.status === 'Needs revision') {
        await reviewPart(id, next, latest, part.status, part.feedback)
      }
      if (part.status === 'In progress') await startPart(id, next)
      await savePart(id, { ...fields, assignee: '' }, next)
    }
    for (const source of backup.sources) {
      const { pdf, apa, ...fields } = source
      await addSource(id, uid, { ...fields, part: parts.get(fields.part) ?? '', ...(apa && { apa }) }, attachment(pdf))
    }
    if (parts.size) await reorderParts({ id, title, description: backup.description, ownerId: uid, inviteCode: '' }, [...parts.values()])
    await publishImportedProject(uid, id)
  } catch (error) {
    await setProjectDeleted(id, true).catch(() => {})
    throw error
  }
  return id
}
