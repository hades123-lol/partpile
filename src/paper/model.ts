import { defaultPaper, type HeaderFooter, type PaperFormat } from '../data'

export const fonts = ['Times New Roman', 'Arial', 'Georgia', 'Calibri', 'Cambria'] as const
export const fontStack: Record<string, string> = {
  'Times New Roman': "'Times New Roman', Tinos, 'Liberation Serif', Times, serif",
  Arial: "Arial, Arimo, 'Liberation Sans', Helvetica, sans-serif",
  Georgia: "Georgia, Gelasio, 'DejaVu Serif', serif",
  Calibri: "Calibri, Carlito, 'Liberation Sans', sans-serif",
  Cambria: "Cambria, Caladea, 'Liberation Serif', serif",
}
export const pageNames: Record<PaperFormat['page'], string> = { Short: 'Short bond', A4: 'A4', Legal: 'Long bond' }
export const lineNames = [[1, 'Single'], [1.15, '1.15'], [1.5, '1.5'], [2, 'Double']] as const
export const GAP = 24
/** Word's single line is about 1.15 times the font size; the screen uses the same. */
export const LINE_FACTOR = 1.15
export const IMAGE_BUDGET = 560_000
const dims = { Short: [816, 1056], A4: [794, 1123], Legal: [816, 1344] } as const

export type PaperImage = {
  id: string; name: string; src: string; w: number; h: number
  layer: 'inline' | 'behind' | 'front'; page: number; x: number; y: number
  opacity: number; crop: { l: number; t: number; r: number; b: number }
}
export type PaperDoc = { v: 1; html: string; images: PaperImage[]; format: PaperFormat }

export function normalizeFormat(input: Partial<PaperFormat> | undefined): PaperFormat {
  const f = { ...defaultPaper, ...input }
  return {
    font: (fonts as readonly string[]).includes(f.font) ? f.font : defaultPaper.font,
    size: clamp(Number(f.size) || 12, 8, 16),
    line: clamp(Number(f.line) || 2, 1, 3),
    after: clamp(Number(f.after) || 0, 0, 24),
    indent: Boolean(f.indent),
    margin: clamp(Number(f.margin) || 1, 0.5, 2),
    ...(f.sides && { sides: { t: side(f.sides.t), b: side(f.sides.b), l: side(f.sides.l), r: side(f.sides.r) } }),
    ...(hf(f.header) && { header: hf(f.header) }), ...(hf(f.footer) && { footer: hf(f.footer) }),
    page: f.page in dims ? f.page : 'Short',
    orientation: f.orientation === 'landscape' ? 'landscape' : 'portrait',
    numbers: f.numbers === 'none' || f.numbers === 'bottom-center' ? f.numbers : 'top-right',
  }
}

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const hf = (value: unknown): HeaderFooter | undefined => {
  const v = value as Partial<HeaderFooter> | undefined
  const text = String(v?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!v || !text) return undefined
  const dist = Number(v.dist)
  return { text, align: v.align === 'left' || v.align === 'right' ? v.align : 'center', ...(dist > 0 && { dist: Math.round(clamp(dist, 0.2, 1.5) * 100) / 100 }) }
}
/** Fills in `{page}` and `{pages}`. */
export const fillTokens = (text: string, page: number, pages: number) => text.replace(/\{page\}/gi, String(page)).replace(/\{pages\}/gi, String(pages))
/** True when the text would sit on top of the page number. */
export const hfCollides = (f: PaperFormat, where: 'header' | 'footer') => Boolean(f[where]) && (where === 'header' ? f.numbers === 'top-right' && f.header?.align === 'right' : f.numbers === 'bottom-center' && f.footer?.align === 'center')
const side = (value: unknown) => Math.round(clamp(Number(value) || 0, 0.25, 3) * 100) / 100
/** The four margins in pixels (96 per inch). */
export function sides(f: PaperFormat) {
  const s = f.sides
  return { t: (s?.t ?? f.margin) * 96, b: (s?.b ?? f.margin) * 96, l: (s?.l ?? f.margin) * 96, r: (s?.r ?? f.margin) * 96 }
}

export function pageSize(f: PaperFormat) {
  if (f.view) return { w: f.view, h: 100000 }
  const [w, h] = dims[f.page]
  return f.orientation === 'landscape' ? { w: h, h: w } : { w, h }
}
/** Height over width of the real paper, so phone view can show a break as a whole sheet. */
export function paperRatio(f: PaperFormat) {
  const [w, h] = dims[f.page]
  return f.orientation === 'landscape' ? w / h : h / w
}
export const pageTop = (f: PaperFormat, page: number) => page * (pageSize(f).h + GAP)
export const totalHeight = (f: PaperFormat, pages: number) => pages * pageSize(f).h + (pages - 1) * GAP

let counter = 0
export const newId = () => 'i' + Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 5)

/* ---------- sanitizing ---------- */
const blockTags = new Set(['P', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI'])
const inlineTags = new Set(['SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP', 'A', 'BR'])
const colorPattern = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[0-9.]+\s*)?\))$/i

function copyStyle(from: HTMLElement, to: HTMLElement, block: boolean) {
  const s = from.style
  const fam = s.fontFamily.replace(/["']/g, '').split(',')[0]?.trim()
  const known = fonts.find(font => font.toLowerCase() === fam?.toLowerCase())
  if (known) to.style.fontFamily = fontStack[known]
  const size = /^([0-9.]+)(pt|px)$/.exec(s.fontSize)
  if (size) {
    const pt = size[2] === 'pt' ? Number(size[1]) : Number(size[1]) * 0.75
    if (pt >= 6 && pt <= 72) to.style.fontSize = Math.round(pt * 10) / 10 + 'pt'
  }
  if (colorPattern.test(s.color)) to.style.color = s.color
  if (colorPattern.test(s.backgroundColor) && !/rgba\([^)]*,\s*0\s*\)/.test(s.backgroundColor)) to.style.backgroundColor = s.backgroundColor
  if (s.fontWeight === 'bold' || Number(s.fontWeight) >= 600) to.style.fontWeight = '700'
  if (s.fontStyle === 'italic') to.style.fontStyle = 'italic'
  const deco = s.textDecorationLine || s.textDecoration
  const lines = [/underline/.test(deco) && 'underline', /line-through/.test(deco) && 'line-through'].filter(Boolean)
  if (lines.length) to.style.textDecoration = lines.join(' ')
  if (s.verticalAlign === 'sub' || s.verticalAlign === 'super') to.style.verticalAlign = s.verticalAlign
  if (block) {
    if (['left', 'center', 'right', 'justify'].includes(s.textAlign)) to.style.textAlign = s.textAlign
    const margin = /^([0-9.]+)px$/.exec(s.marginLeft)
    if (to.tagName === 'P' && s.textIndent === '-48px') to.style.textIndent = '-48px'
    if (margin && Number(margin[1]) > 0) to.style.marginLeft = clamp(Math.round(Number(margin[1]) / 48) * 48, 0, 240) + 'px'
  }
}

function cleanNode(source: Node, target: HTMLElement, depth: number) {
  if (depth > 12) return
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      target.append(document.createTextNode(child.textContent ?? ''))
      continue
    }
    if (!(child instanceof HTMLElement)) continue
    const tag = child.tagName
    if (tag === 'IMG') {
      const id = child.getAttribute('data-img') ?? ''
      if (/^[a-z0-9]{4,24}$/.test(id)) {
        const img = document.createElement('img')
        img.setAttribute('data-img', id)
        target.append(img)
      }
      continue
    }
    if (tag === 'BR') { target.append(document.createElement('br')); continue }
    if (tag === 'FONT') {
      const span = document.createElement('span')
      const face = child.getAttribute('face')?.split(',')[0]?.trim()
      const known = fonts.find(font => font.toLowerCase() === face?.toLowerCase())
      if (known) span.style.fontFamily = fontStack[known]
      const color = child.getAttribute('color')
      if (color && colorPattern.test(color)) span.style.color = color
      copyStyle(child, span, false)
      cleanNode(child, span, depth + 1)
      target.append(span)
      continue
    }
    if (inlineTags.has(tag)) {
      const out = document.createElement(tag === 'STRIKE' ? 's' : tag.toLowerCase())
      if (tag === 'A') {
        const href = child.getAttribute('href') ?? ''
        try {
          const url = new URL(href)
          if (url.protocol === 'https:' && !url.username && !url.password) out.setAttribute('href', url.href)
        } catch { /* not a safe link */ }
      }
      copyStyle(child, out, false)
      cleanNode(child, out, depth + 1)
      target.append(out)
      continue
    }
    if (blockTags.has(tag)) {
      const out = document.createElement(tag.toLowerCase())
      copyStyle(child, out, true)
      cleanNode(child, out, depth + 1)
      target.append(out)
      continue
    }
    if (tag === 'DIV' && child.classList.contains('pb')) {
      const out = document.createElement('div')
      out.className = 'pb'
      out.contentEditable = 'false'
      target.append(out)
      continue
    }
    if (tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE' || tag === 'BLOCKQUOTE') {
      if (child.classList.contains('pgap')) continue
      const out = document.createElement('p')
      copyStyle(child, out, true)
      cleanNode(child, out, depth + 1)
      target.append(out)
      continue
    }
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED') continue
    cleanNode(child, target, depth + 1)
  }
}

/** Rebuilds untrusted HTML from a whitelist so stored papers can never run script. */
export function sanitizeHtml(html: string) {
  const parsed = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html')
  const out = document.createElement('div')
  cleanNode(parsed.body, out, 0)
  return normalizeBlocks(out).innerHTML
}

/** Makes sure the root only contains blocks (wraps stray inline content in paragraphs). */
export function normalizeBlocks(root: HTMLElement) {
  const okTop = (el: Element) => /^(P|H1|H2|H3|UL|OL)$/.test(el.tagName) || el.classList.contains('pb') || el.classList.contains('pgap')
  let run: HTMLElement | null = null
  for (const child of Array.from(root.childNodes)) {
    if (child instanceof HTMLElement && okTop(child)) { run = null; continue }
    if (child.nodeType === Node.TEXT_NODE && !(child.textContent ?? '').trim() && !run) { child.remove(); continue }
    if (!run) { run = document.createElement('p'); root.insertBefore(run, child) }
    run.append(child)
  }
  root.querySelectorAll('ul,ol').forEach(list => {
    for (const child of Array.from(list.childNodes)) {
      if (!(child instanceof HTMLElement) || (child.tagName !== 'LI' && !child.classList.contains('pgap'))) {
        const li = document.createElement('li')
        list.insertBefore(li, child)
        li.append(child)
      }
    }
  })
  root.querySelectorAll('li').forEach(li => {
    for (const nested of Array.from(li.querySelectorAll('p,h1,h2,h3'))) {
      while (nested.firstChild) nested.parentNode!.insertBefore(nested.firstChild, nested)
      nested.remove()
    }
  })
  root.querySelectorAll('p,h1,h2,h3,li').forEach(block => {
    if (!block.firstChild) block.append(document.createElement('br'))
  })
  if (!root.firstElementChild) root.innerHTML = '<p><br></p>'
  return root
}

/* ---------- text ---------- */
export function plainText(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  const lines: string[] = []
  root.querySelectorAll('p,h1,h2,h3,li').forEach(block => {
    const text = (block.textContent ?? '').replace(/ /g, ' ').trim()
    if (text) lines.push(text)
  })
  return lines.join('\n')
}
export const countWords = (text: string) => (text.match(/\S+/g) ?? []).length

export function textToHtml(text: string) {
  const root = document.createElement('div')
  const lines = text.split(/\r?\n/)
  for (const line of lines) {
    const p = document.createElement('p')
    if (line) p.textContent = line
    else p.append(document.createElement('br'))
    root.append(p)
  }
  return root.innerHTML || '<p><br></p>'
}

/* ---------- document (de)serialization ---------- */
const srcPattern = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
function num(value: unknown, fallback: number, min = -1e6, max = 1e6) {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback
}

export function parseDoc(source: string | undefined, fallbackText: string, fallbackFormat: PaperFormat): PaperDoc {
  if (source) {
    try {
      const raw = JSON.parse(source) as Record<string, unknown>
      if (raw && raw.v === 1 && typeof raw.html === 'string') {
        const images = (Array.isArray(raw.images) ? raw.images : []).slice(0, 12).flatMap((item: unknown): PaperImage[] => {
          const i = item as Record<string, unknown>
          if (!i || typeof i.src !== 'string' || !srcPattern.test(i.src) || typeof i.id !== 'string' || !/^[a-z0-9]{4,24}$/.test(i.id)) return []
          const crop = (i.crop ?? {}) as Record<string, unknown>
          return [{
            id: i.id, name: typeof i.name === 'string' ? i.name.slice(0, 80) : 'Picture', src: i.src,
            w: num(i.w, 150, 8, 4000), h: num(i.h, 150, 8, 4000),
            layer: i.layer === 'inline' || i.layer === 'behind' ? i.layer : 'front',
            page: Math.round(num(i.page, 0, 0, 200)), x: num(i.x, 0), y: num(i.y, 0), opacity: num(i.opacity, 1, 0.05, 1),
            crop: { l: num(crop.l, 0, 0, 0.9), t: num(crop.t, 0, 0, 0.9), r: num(crop.r, 0, 0, 0.9), b: num(crop.b, 0, 0, 0.9) },
          }]
        })
        return { v: 1, html: sanitizeHtml(raw.html), images, format: normalizeFormat(raw.format as Partial<PaperFormat>) }
      }
    } catch { /* fall back to plain text */ }
  }
  return { v: 1, html: textToHtml(fallbackText), images: [], format: fallbackFormat }
}

export const imagesSize = (images: PaperImage[]) => images.reduce((sum, image) => sum + image.src.length, 0)

/** Drops page breaks, gaps and layout markers so only the author's content is stored. */
export function cleanHtml(root: HTMLElement) {
  const copy = root.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.pgap').forEach(gap => gap.remove())
  mergeContinuations(copy)
  copy.querySelectorAll('[data-page]').forEach(el => el.removeAttribute('data-page'))
  copy.querySelectorAll('img[data-img]').forEach(img => { img.removeAttribute('src'); img.removeAttribute('style'); img.removeAttribute('class') })
  copy.querySelectorAll('.pb').forEach(pb => { pb.removeAttribute('style'); pb.removeAttribute('data-page') })
  return sanitizeHtml(copy.innerHTML)
}

export function mergeContinuations(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('[data-cont]').forEach(el => {
    const prev = el.previousElementSibling
    if (prev && prev.tagName === el.tagName && !prev.classList.contains('pgap')) {
      while (el.firstChild) prev.append(el.firstChild)
      el.remove()
    } else el.removeAttribute('data-cont')
  })
  root.normalize()
}

export function serializeDoc(root: HTMLElement, images: PaperImage[], format: PaperFormat) {
  const used = new Set(Array.from(root.querySelectorAll('img[data-img]')).map(img => img.getAttribute('data-img')))
  const kept = images.filter(image => image.layer !== 'inline' || used.has(image.id))
  const doc: PaperDoc = { v: 1, html: cleanHtml(root), images: kept, format }
  return JSON.stringify(doc)
}
