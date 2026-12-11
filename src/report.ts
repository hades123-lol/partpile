import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { countWords } from './paper/model'
import type { Member, Part, Project, Revision } from './data'

/** One PDF a teacher can read: who did which part, when it came in, and how long it is. */
export type ReportInput = { project: Project; parts: Part[]; members: Member[]; revisions: Record<string, Revision[]>; school?: string; course?: string; now?: Date }

const smart: Record<string, string> = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '•': '-', '·': '-', '→': '->' }
/** The built in PDF fonts only know Western letters, so anything else becomes a question mark. */
export const pdfSafe = (value: string) => Array.from(value.replace(/[‘’“”–—…•·→]/g, ch => smart[ch] ?? ch).replace(/\s+/g, ' ')).map(ch => {
  const code = ch.codePointAt(0) ?? 63
  return code >= 32 && code < 127 || code >= 160 && code < 256 ? ch : '?'
}).join('').trim()

const when = (stamp: { toDate?: () => Date } | null | undefined) => {
  const date = stamp?.toDate?.()
  return date ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''
}
const day = (iso: string) => {
  const date = new Date(iso + 'T00:00:00')
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export async function buildReport(input: ReportInput): Promise<Blob> {
  const { project, parts, members, revisions } = input
  const pdf = await PDFDocument.create()
  pdf.setTitle(pdfSafe(project.title) + ' - contribution report')
  pdf.setProducer('Partpile')
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const W = 595.28, H = 841.89, M = 48
  const ink = rgb(0.1, 0.1, 0.12), mute = rgb(0.42, 0.42, 0.47), line = rgb(0.86, 0.86, 0.89), accent = rgb(0.31, 0.27, 0.9)
  const pages: PDFPage[] = []
  let page!: PDFPage
  let y = 0
  const newPage = () => { page = pdf.addPage([W, H]); pages.push(page); y = H - M }
  newPage()
  const nameOf = (uid: string) => pdfSafe(members.find(item => item.id === uid)?.name ?? 'Former member') || 'Member'
  const wrap = (text: string, font: PDFFont, size: number, width: number) => {
    const out: string[] = []
    let current = ''
    for (const word of pdfSafe(text).split(' ')) {
      let piece = word
      while (piece && font.widthOfTextAtSize(piece, size) > width) {
        let cut = piece.length
        while (cut > 1 && font.widthOfTextAtSize(piece.slice(0, cut), size) > width) cut--
        if (current) { out.push(current); current = '' }
        out.push(piece.slice(0, cut)); piece = piece.slice(cut)
      }
      const next = current ? current + ' ' + piece : piece
      if (piece && font.widthOfTextAtSize(next, size) > width) { out.push(current); current = piece } else current = next
    }
    if (current) out.push(current)
    return out.length ? out : ['']
  }
  const need = (height: number) => { if (y - height < M + 20) newPage() }
  const text = (value: string, x: number, size: number, font: PDFFont, color = ink) => page.drawText(pdfSafe(value), { x, y, size, font, color })

  // ---- numbers
  const rows = parts.map(part => {
    const list = (revisions[part.id] ?? []).slice().sort((a, b) => a.version - b.version)
    const latest = list.find(item => item.id === part.latest) ?? list[list.length - 1]
    const words = latest ? countWords(latest.text) : 0
    return { part, list, latest, words,
      first: when(list[0]?.createdAt), last: when(list[list.length - 1]?.createdAt),
      people: [part.assignee, ...(part.coauthors ?? [])].filter(Boolean) as string[] }
  })
  const totalWords = rows.reduce((sum, row) => sum + row.words, 0)
  const approved = parts.filter(part => part.status === 'Approved').length
  const submitted = rows.filter(row => row.latest).length

  // ---- header
  text('Contribution report', M, 11, bold, accent); y -= 26
  for (const lineText of wrap(project.title, bold, 22, W - 2 * M)) { text(lineText, M, 22, bold); y -= 27 }
  const meta = [input.course, input.school, project.description && project.description.slice(0, 120), project.due && 'Due ' + day(project.due),
    'Made ' + (input.now ?? new Date()).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })].filter(Boolean).join('  |  ')
  for (const lineText of wrap(meta, regular, 10, W - 2 * M)) { text(lineText, M, 10, regular, mute); y -= 14 }
  y -= 10

  // ---- stat strip
  const stats: [string, string][] = [[String(parts.length), 'Parts'], [approved + ' of ' + parts.length, 'Approved'], [String(submitted), 'Submitted'], [totalWords.toLocaleString('en-US'), 'Words'], [String(members.length), 'Members']]
  const cell = (W - 2 * M) / stats.length
  page.drawRectangle({ x: M, y: y - 44, width: W - 2 * M, height: 44, borderColor: line, borderWidth: 1, color: rgb(0.97, 0.97, 0.99) })
  stats.forEach(([value, label], index) => {
    const x = M + index * cell + 12
    page.drawText(pdfSafe(value), { x, y: y - 20, size: 14, font: bold, color: ink })
    page.drawText(label, { x, y: y - 35, size: 8.5, font: regular, color: mute })
  })
  y -= 70

  // ---- members
  const heading = (label: string) => { need(60); text(label, M, 13, bold); y -= 8; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: line }); y -= 16 }
  heading('Who did what')
  const columns = [{ x: M, w: 170, label: 'Member' }, { x: M + 175, w: 90, label: 'Role' }, { x: M + 270, w: 70, label: 'Parts' }, { x: M + 345, w: 70, label: 'Drafts sent' }, { x: M + 420, w: 80, label: 'Words' }]
  const head = () => { columns.forEach(col => { page.drawText(col.label, { x: col.x, y, size: 8.5, font: bold, color: mute }) }); y -= 14 }
  head()
  const roleOf = (uid: string) => uid === project.ownerId ? 'Leader' : uid === project.coLeader ? 'Co-leader' : 'Member'
  const ordered = members.slice().sort((a, b) => ['Leader', 'Co-leader', 'Member'].indexOf(roleOf(a.id)) - ['Leader', 'Co-leader', 'Member'].indexOf(roleOf(b.id)))
  for (const member of ordered) {
    const mine = rows.filter(row => row.people.includes(member.id))
    const sent = rows.reduce((sum, row) => sum + row.list.filter(item => item.author === member.id).length, 0)
    const words = mine.reduce((sum, row) => sum + (row.latest?.author === member.id || row.people.length === 1 ? row.words : 0), 0)
    const nameLines = wrap(nameOf(member.id), regular, 10, columns[0].w)
    need(nameLines.length * 13 + 8)
    nameLines.forEach((lineText, index) => { page.drawText(lineText, { x: columns[0].x, y: y - index * 13, size: 10, font: index ? regular : bold, color: ink }) })
    ;[roleOf(member.id), String(mine.length), String(sent), words ? words.toLocaleString('en-US') : '-'].forEach((value, index) => {
      page.drawText(value, { x: columns[index + 1].x, y, size: 10, font: regular, color: ink })
    })
    y -= nameLines.length * 13 + 5
    page.drawLine({ start: { x: M, y: y + 2 }, end: { x: W - M, y: y + 2 }, thickness: .5, color: line })
    y -= 6
  }
  y -= 12

  // ---- parts
  heading('Parts')
  for (const row of rows) {
    const { part } = row
    const who = row.people.length ? row.people.map(nameOf).join(', ') : 'Not assigned'
    const goal = part.words ? ' of ' + part.words.toLocaleString('en-US') + ' goal' : ''
    const detail = [
      'Status: ' + part.status + (part.version ? ' (draft ' + part.version + ')' : ''),
      row.latest ? 'Words: ' + row.words.toLocaleString('en-US') + goal : part.words ? 'Word goal: ' + part.words.toLocaleString('en-US') : '',
      row.first ? 'First sent: ' + row.first : '', row.last && row.last !== row.first ? 'Latest: ' + row.last : '',
      part.due ? 'Due: ' + day(part.due) : '',
    ].filter(Boolean).join('   |   ')
    const titleLines = wrap(part.title, bold, 11, W - 2 * M - 10)
    const whoLines = wrap('Assigned to ' + who, regular, 9.5, W - 2 * M - 10)
    const detailLines = wrap(detail, regular, 9, W - 2 * M - 10)
    const feedback = part.status === 'Needs revision' && part.feedback ? wrap('Feedback: ' + part.feedback.slice(0, 240), regular, 9, W - 2 * M - 10) : []
    const height = titleLines.length * 14 + whoLines.length * 12.5 + detailLines.length * 12 + feedback.length * 12 + 16
    need(height)
    const top = y + 10
    page.drawRectangle({ x: M, y: top - height + 2, width: 3, height: height - 6, color: part.status === 'Approved' ? rgb(0.13, 0.6, 0.35) : part.status === 'Needs revision' ? rgb(0.85, 0.35, 0.2) : accent })
    for (const lineText of titleLines) { page.drawText(lineText, { x: M + 10, y, size: 11, font: bold, color: ink }); y -= 14 }
    for (const lineText of whoLines) { page.drawText(lineText, { x: M + 10, y, size: 9.5, font: regular, color: ink }); y -= 12.5 }
    for (const lineText of detailLines) { page.drawText(lineText, { x: M + 10, y, size: 9, font: regular, color: mute }); y -= 12 }
    for (const lineText of feedback) { page.drawText(lineText, { x: M + 10, y, size: 9, font: regular, color: rgb(0.65, 0.25, 0.12) }); y -= 12 }
    y -= 14
  }
  if (!rows.length) { text('No parts yet.', M, 10, regular, mute); y -= 14 }

  // ---- footers
  pages.forEach((item, index) => {
    item.drawText('Made with Partpile', { x: M, y: 26, size: 8, font: regular, color: mute })
    const label = 'Page ' + (index + 1) + ' of ' + pages.length
    item.drawText(label, { x: W - M - regular.widthOfTextAtSize(label, 8), y: 26, size: 8, font: regular, color: mute })
  })
  const bytes = await pdf.save()
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}
