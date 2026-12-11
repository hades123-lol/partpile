import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from 'pdf-lib'
import {
  AlignmentType, Document, Footer, Header, HeadingLevel, ImageRun, LevelFormat, Packer, PageNumber, PageOrientation, Paragraph, ShadingType, TableOfContents,
  TextRun, TabStopType, HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, TextWrappingType, type ParagraphChild,
} from 'docx'
import type { PaperFormat } from '../data'
import { layoutPages } from './layout'
import { bakeImage } from './images'
import { GAP, LINE_FACTOR, fillTokens, hfCollides, pageSize, sanitizeHtml, sides, type PaperDoc, type PaperImage } from './model'

export type ExportPart = { name: string; doc: PaperDoc; extra?: string[] }
export type ExportOptions = {
  title: string; format: PaperFormat
  cover?: string[]; toc?: boolean; references?: string[]
}
export type ExportKind = 'pdf' | 'docx' | 'txt'

type Run = { t: string; b?: boolean; i?: boolean; u?: boolean; s?: boolean; color?: string; bg?: string; sup?: boolean; sub?: boolean; href?: string; img?: string }
type Block = { tag: 'p' | 'h1' | 'h2' | 'h3' | 'li' | 'pb'; ordered?: boolean; n?: number; list?: number; runs: Run[]; align?: string; left: number; hang?: boolean; center?: boolean }

/* ---------- html -> blocks ---------- */
function runsOf(node: Node, base: Run, out: Run[]) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const t = (child.textContent ?? '').replace(/ /g, ' ')
      if (t) out.push({ ...base, t })
      continue
    }
    if (!(child instanceof HTMLElement)) continue
    const next: Run = { ...base }
    const tag = child.tagName
    if (tag === 'IMG') { out.push({ t: '', img: child.getAttribute('data-img') ?? '' }); continue }
    if (tag === 'BR') { out.push({ t: '\n' }); continue }
    if (tag === 'B' || tag === 'STRONG') next.b = true
    if (tag === 'I' || tag === 'EM') next.i = true
    if (tag === 'U') next.u = true
    if (tag === 'S') next.s = true
    if (tag === 'SUP') next.sup = true
    if (tag === 'SUB') next.sub = true
    if (tag === 'A') next.href = child.getAttribute('href') ?? undefined
    const st = child.style
    if (st.fontWeight === '700' || st.fontWeight === 'bold') next.b = true
    if (st.fontStyle === 'italic') next.i = true
    if (/underline/.test(st.textDecoration)) next.u = true
    if (/line-through/.test(st.textDecoration)) next.s = true
    if (st.color) next.color = st.color
    if (st.backgroundColor) next.bg = st.backgroundColor
    if (st.verticalAlign === 'super') next.sup = true
    if (st.verticalAlign === 'sub') next.sub = true
    runsOf(child, next, out)
  }
}

export function parseBlocks(html: string): Block[] {
  const root = document.createElement('div')
  root.innerHTML = sanitizeHtml(html)
  const blocks: Block[] = []
  let listId = 0
  const one = (el: HTMLElement, extra: Partial<Block>) => {
    const runs: Run[] = []
    runsOf(el, {} as Run, runs)
    const ml = parseInt(el.style.marginLeft || '0', 10) || 0
    const hang = el.tagName === 'P' && el.style.textIndent === '-48px'
    blocks.push({ tag: el.tagName.toLowerCase() as Block['tag'], runs, align: el.style.textAlign || undefined, left: hang ? Math.max(0, ml - 48) : ml, ...(hang && { hang }), ...extra })
  }
  for (const child of Array.from(root.children) as HTMLElement[]) {
    if (child.classList.contains('pb')) { blocks.push({ tag: 'pb', runs: [], left: 0 }); continue }
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      const ordered = child.tagName === 'OL'
      listId++
      Array.from(child.children).forEach((li, i) => one(li as HTMLElement, { ordered, n: i + 1, list: listId, tag: 'li' }))
      continue
    }
    one(child, {})
  }
  return blocks
}

/** Which page each block starts on, as it appears in the editor (used to place pictures). */
export function measurePages(html: string, format: PaperFormat) {
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none'
  const { w } = pageSize(format)
  const mg = sides(format)
  host.innerHTML = `<div class="paper-root" style="width:${w}px;padding:${mg.t}px ${mg.r}px ${mg.b}px ${mg.l}px;box-sizing:border-box;font-family:'${format.font}',serif;font-size:${format.size}pt;line-height:${format.line * LINE_FACTOR};--after:${format.after * (96 / 72)}px;--indent:${format.indent ? 48 : 0}px;position:relative"></div>`
  document.body.append(host)
  const root = host.firstElementChild as HTMLElement
  root.innerHTML = sanitizeHtml(html)
  layoutPages(root, format)
  const pages: number[] = []
  root.querySelectorAll<HTMLElement>('[data-page]').forEach(el => { if (!el.hasAttribute('data-cont')) pages.push(Number(el.getAttribute('data-page'))) })
  host.remove()
  return pages
}

/* ---------- text ---------- */
export function buildText(parts: ExportPart[], options: ExportOptions) {
  const out: string[] = [options.title, '']
  if (options.cover?.length) out.push(...options.cover, '')
  for (const part of parts) {
    out.push(part.name, '')
    for (const b of parseBlocks(part.doc.html)) {
      if (b.tag === 'pb') continue
      const text = b.runs.map(r => (r.img ? '[picture]' : r.t)).join('')
      if (b.tag === 'li') out.push((b.ordered ? `${b.n}. ` : '• ') + text)
      else out.push(text)
    }
    if (part.extra?.length) out.push('', ...part.extra)
    out.push('')
  }
  if (options.references?.length) out.push('References', '', ...options.references)
  return new Blob([out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'], { type: 'text/plain;charset=utf-8' })
}

/* ---------- PDF ---------- */
const hex = (value: string | undefined, fallback = rgb(0, 0, 0)) => {
  if (!value) return fallback
  const long = /^#([0-9a-f]{6})/i.exec(value)
  if (long) return rgb(parseInt(long[1].slice(0, 2), 16) / 255, parseInt(long[1].slice(2, 4), 16) / 255, parseInt(long[1].slice(4, 6), 16) / 255)
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value)
  if (short) return rgb(parseInt(short[1] + short[1], 16) / 255, parseInt(short[2] + short[2], 16) / 255, parseInt(short[3] + short[3], 16) / 255)
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value)
  return m ? rgb(Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255) : fallback
}

type Fonts = Record<'r' | 'b' | 'i' | 'bi', PDFFont>
async function loadFonts(pdf: PDFDocument, family: string): Promise<Fonts> {
  const serif = family === 'Times New Roman' || family === 'Georgia' || family === 'Cambria'
  const f = serif
    ? [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic]
    : [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique]
  const [r, b, i, bi] = await Promise.all(f.map(name => pdf.embedFont(name)))
  return { r, b, i, bi }
}

function winAnsi(font: PDFFont, text: string) {
  const set = new Set(font.getCharacterSet())
  const map: Record<string, string> = { '₱': 'P', '→': '->', '←': '<-', '✓': 'v', '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '√': 'sqrt', '∑': 'sum', 'π': 'pi', 'α': 'a', 'β': 'b', 'γ': 'g', 'μ': 'u', 'σ': 's', 'Ω': 'Ohm' }
  let out = ''
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 63
    out += set.has(code) ? ch : map[ch] ?? (/\s/.test(ch) ? ' ' : '?')
  }
  return out
}

type Token = { text: string; run: Run; font: PDFFont; size: number; width: number; space: boolean; img?: PaperImage; ih?: number }

export async function buildPdf(parts: ExportPart[], options: ExportOptions): Promise<Blob> {
  const format = options.format
  const pdf = await PDFDocument.create()
  pdf.setTitle(options.title)
  pdf.setProducer('Partpile')
  const fonts = await loadFonts(pdf, format.font)
  const { w, h } = pageSize(format)
  const PW = w * 0.75
  const PH = h * 0.75
  const mg = sides(format)
  const MT = mg.t * 0.75, MB = mg.b * 0.75, ML = mg.l * 0.75, MR = mg.r * 0.75
  const base = format.size
  const lineMul = format.line * LINE_FACTOR
  const pages: PDFPage[] = []
  let page!: PDFPage
  let y = 0
  const newPage = () => { page = pdf.addPage([PW, PH]); pages.push(page); y = PH - MT; return page }

  const images = new Map<string, { img: Awaited<ReturnType<PDFDocument['embedPng']>>; w: number; h: number }>()
  const embed = async (image: PaperImage) => {
    const cached = images.get(image.src)
    if (cached) return cached
    const png = image.src.startsWith('data:image/png') || image.src.startsWith('data:image/webp')
    let embedded
    if (png && image.src.startsWith('data:image/png')) embedded = await pdf.embedPng(image.src)
    else if (image.src.startsWith('data:image/jpeg')) embedded = await pdf.embedJpg(image.src)
    else { const baked = await bakeImage({ ...image, opacity: 1 }); embedded = await pdf.embedPng(baked.data) }
    const item = { img: embedded, w: image.w, h: image.h }
    images.set(image.src, item)
    return item
  }

  const drawFloating = async (doc: PaperDoc, relPage: number, startPage: number, layer: 'behind' | 'front') => {
    for (const image of doc.images.filter(i => i.layer === layer && i.page === relPage)) {
      const target = pages[Math.min(pages.length - 1, startPage + relPage)]
      if (!target) continue
      const { img } = await embed(image)
      target.drawImage(img, { x: image.x * 0.75, y: PH - (image.y + image.h) * 0.75, width: image.w * 0.75, height: image.h * 0.75, opacity: image.opacity })
    }
  }

  const fontFor = (run: Run, bold: boolean) => fonts[bold || run.b ? (run.i ? 'bi' : 'b') : (run.i ? 'i' : 'r')]

  async function drawBlock(block: Block, doc: PaperDoc, number?: string) {
    const headSize = block.tag === 'h1' ? base * 1.33 : block.tag === 'h2' ? base * 1.17 : base
    const heading = /^h[1-3]$/.test(block.tag)
    const left = block.left * 0.75 + (block.tag === 'li' ? 36 : 0) + (block.hang ? 36 : 0)
    const align = block.align ?? (block.tag === 'h1' || block.center ? 'center' : 'left')
    const first = block.tag === 'p' && format.indent && !block.hang ? 36 : block.hang ? -36 : 0
    const width = PW - ML - MR - left
    // tokens
    const tokens: (Token | 'br')[] = []
    for (const run of block.runs) {
      if (run.img) {
        const image = doc.images.find(i => i.id === run.img && i.layer === 'inline')
        if (image) tokens.push({ text: '', run, font: fonts.r, size: base, width: Math.min(image.w * 0.75, width), space: false, img: image, ih: image.h * 0.75 * Math.min(1, width / (image.w * 0.75)) })
        continue
      }
      if (run.t === '\n') { tokens.push('br'); continue }
      const font = fontFor(run, heading)
      const size = (heading ? headSize : base) * (run.sup || run.sub ? 0.7 : 1)
      for (const piece of run.t.split(/(\s+)/)) {
        if (!piece) continue
        const text = winAnsi(font, piece)
        const space = /^\s+$/.test(piece)
        tokens.push({ text: space ? ' ' : text, run, font, size, width: font.widthOfTextAtSize(space ? ' ' : text, size), space })
      }
    }
    if (number) {
      const font = fonts.r
      tokens.unshift({ text: number + ' ', run: {} as Run, font, size: base, width: font.widthOfTextAtSize(number + ' ', base), space: false })
    }
    // lines
    const lines: Token[][] = [[]]
    let used = 0
    const lineWidth = () => width - (lines.length === 1 ? first : 0)
    for (const token of tokens) {
      if (token === 'br') { lines.push([]); used = 0; continue }
      const line = lines[lines.length - 1]
      if (token.space && line.length === 0) continue
      if (!token.space && used + token.width > lineWidth() && line.length) {
        while (line.length && line[line.length - 1].space) line.pop()
        lines.push([]); used = 0
      }
      lines[lines.length - 1].push(token)
      used += token.width
    }
    const lh0 = (heading ? headSize : base) * lineMul
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li]
      while (line.length && line[line.length - 1].space) line.pop()
      const imgH = Math.max(0, ...line.map(t => t.ih ?? 0))
      const lh = Math.max(lh0, imgH + 2)
      if (y - lh < MB) { await drawFloating(doc, relPageOf(), startPageOf(), 'front'); newPage(); await drawFloating(doc, relPageOf(), startPageOf(), 'behind') }
      const size = heading ? headSize : base
      const baseline = y - (lh - size * 1.11) / 2 - size * 0.89
      const total = line.reduce((s, t) => s + t.width, 0)
      const avail = width - (li === 0 ? first : 0)
      let x = ML + left + (li === 0 ? first : 0)
      let gap = 0
      if (align === 'center') x += (avail - total) / 2
      else if (align === 'right') x += avail - total
      else if (align === 'justify' && li < lines.length - 1) {
        const spaces = line.filter(t => t.space).length
        if (spaces) gap = (avail - total) / spaces
      }
      for (const t of line) {
        const tw = t.width + (t.space ? gap : 0)
        if (t.img) {
          const { img } = await embed(t.img)
          page.drawImage(img, { x, y: y - lh + 1, width: t.width, height: t.ih ?? 0, opacity: t.img.opacity })
        } else if (!t.space || t.run.bg || t.run.u) {
          const raise = t.run.sup ? size * 0.35 : t.run.sub ? -size * 0.12 : 0
          if (t.run.bg) page.drawRectangle({ x, y: baseline - size * 0.22, width: tw, height: size * 1.1, color: hex(t.run.bg) })
          if (!t.space) page.drawText(t.text, { x, y: baseline + raise, size: t.size, font: t.font, color: hex(t.run.color) })
          if (t.run.u) page.drawLine({ start: { x, y: baseline - 1.5 }, end: { x: x + tw, y: baseline - 1.5 }, thickness: Math.max(0.5, size / 24), color: hex(t.run.color) })
          if (t.run.s) page.drawLine({ start: { x, y: baseline + size * 0.3 }, end: { x: x + tw, y: baseline + size * 0.3 }, thickness: Math.max(0.5, size / 24), color: hex(t.run.color) })
        }
        x += tw
      }
      y -= lh
    }
    y -= format.after
  }

  let partStart = 0
  let currentRel = 0
  const relPageOf = () => currentRel
  const startPageOf = () => partStart

  // cover
  if (options.cover?.length) {
    newPage()
    y = PH * 0.62
    const fake: PaperDoc = { v: 1, html: '', images: [], format }
    const block = (text: string, tag: Block['tag'] = 'p'): Block => ({ tag, runs: [{ t: text }], left: 0, align: 'center', center: true })
    await drawBlock(block(options.title, 'h1'), fake)
    for (const line of options.cover) await drawBlock(block(line), fake)
  }

  const partNumbers: number[] = []
  for (const part of parts) {
    if (!pages.length || pages.length) newPage()
    partStart = pages.length - 1
    partNumbers.push(partStart)
    currentRel = 0
    await drawFloating(part.doc, 0, partStart, 'behind')
    await drawBlock({ tag: 'h1', runs: [{ t: part.name }], left: 0, center: true }, part.doc)
    const blocks = parseBlocks(part.doc.html)
    const pageOfBlock = part.doc.images.some(i => i.layer !== 'inline') ? measurePages(part.doc.html, format) : []
    const rows = pdfRows(blocks)
    let bi = 0
    for (const row of rows) {
      if (row.block.tag === 'pb') {
        await drawFloating(part.doc, currentRel, partStart, 'front')
        currentRel += 1
        newPage()
        await drawFloating(part.doc, currentRel, partStart, 'behind')
        bi++
        continue
      }
      const target = pageOfBlock[bi]
      if (typeof target === 'number' && target > currentRel) {
        for (; currentRel < target; currentRel++) { await drawFloating(part.doc, currentRel, partStart, 'front'); newPage(); await drawFloating(part.doc, currentRel + 1, partStart, 'behind') }
      }
      await drawBlock(row.block, part.doc, row.marker)
      bi++
    }
    for (const line of part.extra ?? []) await drawBlock({ tag: 'p', runs: [{ t: line }], left: 0 }, part.doc)
    for (let r = currentRel; r <= Math.max(0, ...part.doc.images.map(i => i.page)); r++) {
      while (pages.length <= partStart + r) newPage()
      await drawFloating(part.doc, r, partStart, 'front')
    }
    currentRel = Math.max(currentRel, 0)
  }
  void partNumbers

  if (options.references?.length) {
    newPage()
    const fake: PaperDoc = { v: 1, html: '', images: [], format }
    await drawBlock({ tag: 'h1', runs: [{ t: 'References' }], left: 0, center: true }, fake)
    for (const text of options.references) await drawBlock({ tag: 'p', runs: [{ t: text }], left: 0, hang: true }, fake)
  }

  // page numbers, header and footer
  {
    const startAt = options.cover?.length ? 1 : 0
    pages.forEach((p, i) => {
      if (i < startAt) return
      const size = base
      const no = i + 1 - startAt, total = pages.length - startAt
      const topY = (dist?: number) => dist != null ? PH - dist * 72 - size : PH - MT / 2 - size / 2
      const botY = (dist?: number) => dist != null ? dist * 72 : MB / 2 - size / 2
      if (format.numbers !== 'none') {
        const label = String(no)
        const width = fonts.r.widthOfTextAtSize(label, size)
        if (format.numbers === 'bottom-center') p.drawText(label, { x: (PW - width) / 2, y: botY(format.footer?.dist), size, font: fonts.r })
        else p.drawText(label, { x: PW - MR - width, y: topY(format.header?.dist), size, font: fonts.r })
      }
      for (const where of ['header', 'footer'] as const) {
        const item = format[where]
        if (!item) continue
        const label = Array.from(fillTokens(item.text, no, total)).map(ch => { try { fonts.r.encodeText(ch); return ch } catch { return '?' } }).join('')
        const width = fonts.r.widthOfTextAtSize(label, size)
        const x = item.align === 'left' ? ML : item.align === 'right' ? PW - MR - width : (PW - width) / 2
        const lift = hfCollides(format, where) ? size * 1.6 : 0
        p.drawText(label, { x, y: where === 'header' ? topY(item.dist) - lift : botY(item.dist) + lift, size, font: fonts.r })
      }
    })
  }
  const bytes = await pdf.save()
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}

function pdfRows(blocks: Block[]) {
  const counters = new Map<number, number>()
  return blocks.map(block => {
    if (block.tag !== 'li') return { block, marker: undefined as string | undefined }
    const n = (counters.get(block.list ?? 0) ?? 0) + 1
    counters.set(block.list ?? 0, n)
    return { block, marker: block.ordered ? n + '.' : '-' }
  })
}

/* ---------- Word ---------- */
const hexColor = (value?: string) => {
  if (!value) return undefined
  const long = /^#([0-9a-f]{6})/i.exec(value)
  if (long) return long[1].toUpperCase()
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value)
  if (!m) return undefined
  return [m[1], m[2], m[3]].map(v => Number(v).toString(16).padStart(2, '0')).join('').toUpperCase()
}

export async function buildDocx(parts: ExportPart[], options: ExportOptions): Promise<Blob> {
  const format = options.format
  const font = format.font
  const size = format.size * 2
  const { w, h } = pageSize(format)
  const landscape = format.orientation === 'landscape'
  const twip = (px: number) => Math.round(px * 15)
  const children: (Paragraph | TableOfContents)[] = []
  const orderedRefs: number[] = []
  let listCounter = 0
  const mk = (data: Uint8Array, wpx: number, hpx: number, floating?: { x: number; y: number; behind: boolean }) => new ImageRun({
    type: 'png', data, transformation: { width: Math.round(wpx), height: Math.round(hpx) },
    ...(floating ? {
      floating: {
        horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: Math.round(floating.x * 9525) },
        verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: Math.round(floating.y * 9525) },
        behindDocument: floating.behind, allowOverlap: true, wrap: { type: TextWrappingType.NONE }, lockAnchor: true,
      },
    } : {}),
  })
  const cache = new Map<string, Uint8Array>()
  const bytes = async (image: PaperImage) => {
    const key = image.id + image.src.length + image.opacity
    let data = cache.get(key)
    if (!data) { data = (await bakeImage({ ...image, crop: { l: 0, t: 0, r: 0, b: 0 } })).data; cache.set(key, data) }
    return data
  }
  const textRun = (r: Run, extra: { bold?: boolean; size?: number } = {}) => new TextRun({
    text: r.t, bold: r.b || extra.bold, italics: r.i, underline: r.u ? {} : undefined, strike: r.s, superScript: r.sup, subScript: r.sub,
    color: hexColor(r.color), font, size: extra.size ?? size,
    shading: r.bg && hexColor(r.bg) ? { type: ShadingType.CLEAR, fill: hexColor(r.bg), color: 'auto' } : undefined,
  })

  const heading = (text: string) => new Paragraph({
    heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, pageBreakBefore: true, children: [new TextRun({ text, bold: true, font, size: Math.round(size * 1.15), color: '000000' })],
    spacing: { line: Math.round(240 * format.line), after: Math.round(format.after * 20) },
  })
  const center = (text: string, bold = false, bigger = 1) => new Paragraph({
    alignment: AlignmentType.CENTER, spacing: { line: Math.round(240 * format.line), after: 0 },
    children: [new TextRun({ text, bold, font, size: Math.round(size * bigger) })],
  })

  if (options.cover?.length) {
    children.push(new Paragraph({ spacing: { before: 3200 }, children: [] }), center(options.title, true, 1.33), ...options.cover.map(l => center(l)))
  }
  if (options.toc) {
    children.push(new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: 'Table of contents', bold: true, font, size: Math.round(size * 1.15) })] }),
      new TableOfContents('Table of contents', { hyperlink: true, headingStyleRange: '1-1' }))
  }

  for (const part of parts) {
    children.push(heading(part.name))
    const blocks = parseBlocks(part.doc.html)
    const pageOfBlock = part.doc.images.some(i => i.layer !== 'inline') ? measurePages(part.doc.html, format) : []
    const floating = part.doc.images.filter(i => i.layer !== 'inline')
    const firstOnPage = new Map<number, number>()
    pageOfBlock.forEach((pg, idx) => { if (!firstOnPage.has(pg)) firstOnPage.set(pg, idx) })
    const anchored = new Map<number, PaperImage[]>()
    for (const image of floating) {
      let idx = firstOnPage.get(image.page)
      if (idx === undefined) idx = Math.max(0, blocks.length - 1)
      anchored.set(idx, [...(anchored.get(idx) ?? []), image])
    }
    const counters = new Map<number, number>()
    let pendingBreak = false
    for (let bi = 0; bi < blocks.length; bi++) {
      const block = blocks[bi]
      if (block.tag === 'pb') { pendingBreak = true; continue }
      const kids: ParagraphChild[] = []
      for (const run of block.runs) {
        if (run.img) {
          const image = part.doc.images.find(i => i.id === run.img && i.layer === 'inline')
          if (image) kids.push(mk(await bytes(image), image.w, image.h))
          continue
        }
        const parts2 = run.t.split('\n')
        parts2.forEach((t, i) => kids.push(new TextRun({ ...({} as object), text: t, break: i > 0 ? 1 : undefined, bold: run.b || /^h[1-3]$/.test(block.tag), italics: run.i || block.tag === 'h3', underline: run.u ? {} : undefined, strike: run.s, superScript: run.sup, subScript: run.sub, color: hexColor(run.color), font, size: block.tag === 'h1' ? Math.round(size * 1.33) : block.tag === 'h2' ? Math.round(size * 1.17) : size, shading: run.bg && hexColor(run.bg) ? { type: ShadingType.CLEAR, fill: hexColor(run.bg), color: 'auto' } : undefined })))
      }
      for (const image of anchored.get(bi) ?? []) {
        kids.push(mk(await bytes(image), image.w, image.h, { x: image.x, y: image.y, behind: image.layer === 'behind' }))
      }
      const align = block.align === 'center' ? AlignmentType.CENTER : block.align === 'right' ? AlignmentType.RIGHT : block.align === 'justify' ? AlignmentType.JUSTIFIED : block.tag === 'h1' ? AlignmentType.CENTER : AlignmentType.LEFT
      let numbering: { reference: string; level: number; instance?: number } | undefined
      if (block.tag === 'li') {
        if (block.ordered) {
          if (!orderedRefs.includes(block.list ?? 0)) orderedRefs.push(block.list ?? 0)
          const key = listCounter + (block.list ?? 0)
          numbering = { reference: 'ol', level: 0, instance: key }
          counters.set(block.list ?? 0, (counters.get(block.list ?? 0) ?? 0) + 1)
        } else numbering = { reference: 'ul', level: 0 }
      }
      children.push(new Paragraph({
        children: kids, alignment: align, pageBreakBefore: pendingBreak,
        heading: block.tag === 'h1' ? HeadingLevel.HEADING_2 : block.tag === 'h2' ? HeadingLevel.HEADING_3 : block.tag === 'h3' ? HeadingLevel.HEADING_4 : undefined,
        spacing: { line: Math.round(240 * format.line), after: Math.round(format.after * 20) },
        indent: block.hang ? { left: twip(block.left) + 720, hanging: 720 } : { left: twip(block.left), firstLine: block.tag === 'p' && format.indent ? 720 : undefined },
        numbering,
      }))
      pendingBreak = false
    }
    for (const line of part.extra ?? []) children.push(new Paragraph({ children: [new TextRun({ text: line, font, size })], spacing: { line: Math.round(240 * format.line), after: Math.round(format.after * 20) } }))
    listCounter += 1000
  }

  if (options.references?.length) {
    children.push(heading('References'))
    for (const text of options.references) children.push(new Paragraph({
      children: [new TextRun({ text, font, size })], indent: { left: 720, hanging: 720 }, spacing: { line: Math.round(240 * format.line), after: Math.round(format.after * 20) },
    }))
  }

  const mg = sides(format)
  const tw = (px: number) => Math.round(px / 96 * 1440)
  const cw = twip(landscape ? h : w) - tw(mg.l) - tw(mg.r)
  const pageRun = (kind: 'page' | 'pages') => new TextRun({ children: [kind === 'page' ? PageNumber.CURRENT : PageNumber.TOTAL_PAGES], font, size })
  const textRuns = (text: string): TextRun[] => text.split(/(\{pages?\})/i).filter(Boolean).map(part => /^\{page\}$/i.test(part) ? pageRun('page') : /^\{pages\}$/i.test(part) ? pageRun('pages') : new TextRun({ text: part, font, size }))
  const tab = () => new TextRun({ children: ['\t'], font, size })
  const aligns = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT }
  const numberRun = () => pageRun('page')
  /** One header or footer: the text, the page number, or both on the same line (or stacked when they would overlap). */
  const band = (where: 'header' | 'footer'): Paragraph[] => {
    const item = format[where]
    const hasNumber = where === 'header' ? format.numbers === 'top-right' : format.numbers === 'bottom-center'
    if (!item && !hasNumber) return []
    if (!item) return [new Paragraph({ alignment: where === 'header' ? AlignmentType.RIGHT : AlignmentType.CENTER, children: [numberRun()] })]
    if (!hasNumber) return [new Paragraph({ alignment: aligns[item.align], children: textRuns(item.text) })]
    if (hfCollides(format, where)) {
      const text = new Paragraph({ alignment: aligns[item.align], children: textRuns(item.text) })
      const num = new Paragraph({ alignment: aligns[item.align], children: [numberRun()] })
      return where === 'header' ? [num, text] : [text, num]
    }
    if (where === 'header') {
      return [item.align === 'left'
        ? new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: cw }], children: [...textRuns(item.text), tab(), numberRun()] })
        : new Paragraph({ tabStops: [{ type: TabStopType.CENTER, position: Math.round(cw / 2) }, { type: TabStopType.RIGHT, position: cw }], children: [tab(), ...textRuns(item.text), tab(), numberRun()] })]
    }
    return [item.align === 'left'
      ? new Paragraph({ tabStops: [{ type: TabStopType.CENTER, position: Math.round(cw / 2) }], children: [...textRuns(item.text), tab(), numberRun()] })
      : new Paragraph({ tabStops: [{ type: TabStopType.CENTER, position: Math.round(cw / 2) }, { type: TabStopType.RIGHT, position: cw }], children: [tab(), numberRun(), tab(), ...textRuns(item.text)] })]
  }
  const headingStyle = (id: string, scale: number, italics = false) => ({ id, name: id, basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font, size: Math.round(size * scale), bold: true, italics, color: '000000' }, paragraph: { spacing: { before: 0 } } })
  const doc = new Document({
    title: options.title,
    creator: 'Partpile',
    features: { updateFields: Boolean(options.toc) },
    styles: {
      default: { document: { run: { font, size } } },
      paragraphStyles: [headingStyle('Heading1', 1.15), headingStyle('Heading2', 1.33), headingStyle('Heading3', 1.17), headingStyle('Heading4', 1, true)],
    },
    numbering: {
      config: [
        { reference: 'ul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
        { reference: 'ol', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
      ],
    },
    sections: [{
      properties: {
        page: {
          size: { width: twip(landscape ? h : w), height: twip(landscape ? w : h), orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
          pageNumbers: options.cover?.length ? { start: 0 } : undefined,
          margin: { top: tw(mg.t), right: tw(mg.r), bottom: tw(mg.b), left: tw(mg.l), header: format.header?.dist != null ? tw(format.header.dist * 96) : Math.round(tw(mg.t) / 2), footer: format.footer?.dist != null ? tw(format.footer.dist * 96) : Math.round(tw(mg.b) / 2) },
        },
        titlePage: Boolean(options.cover?.length),
      },
      headers: { default: new Header({ children: band('header') }), ...(options.cover?.length && { first: new Header({ children: [] }) }) },
      footers: { default: new Footer({ children: band('footer') }), ...(options.cover?.length && { first: new Footer({ children: [] }) }) },
      children,
    }],
  })
  void textRun
  void GAP
  return Packer.toBlob(doc)
}

export async function buildFile(kind: ExportKind, parts: ExportPart[], options: ExportOptions) {
  if (kind === 'pdf') return buildPdf(parts, options)
  if (kind === 'docx') return buildDocx(parts, options)
  return buildText(parts, options)
}
export const kindExt: Record<ExportKind, string> = { pdf: 'pdf', docx: 'docx', txt: 'txt' }
