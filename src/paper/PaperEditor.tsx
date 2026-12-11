import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, BookOpen, Bold, CaseSensitive, ChevronDown, ChevronRight, Check, Crop, Droplets, Highlighter, ImagePlus,
  IndentDecrease, IndentIncrease, Italic, Layers, Link as LinkIcon, List, ListOrdered, Minus, Omega, Plus, Redo2, RemoveFormatting, Replace, RotateCw,
  LayoutGrid, Search, SeparatorHorizontal, Strikethrough, Subscript, Superscript, Trash2, Type, Underline, Undo2, X, FilePlus2, Hash, ZoomIn, SpellCheck, Image as ImageIcon, FileText, Copy, Scissors, ClipboardPaste, TextSelect, Calendar, Volume2, Paintbrush, Hash as HashIcon, IndentIncrease as Hang,
} from 'lucide-react'
import { diffChars } from 'diff'
import { PREF, readLocal } from '../Settings'
import { defaultPaper, type HeaderFooter, type PaperFormat } from '../data'
import { Sheet } from '../ui'
import { PaperFrame, syncInline, useFitScale, useWidth, viewFormat, type Zoom } from './Frame'
import { clearLayout, layoutPages, restoreSelection, saveSelection } from './layout'
import { cropSource, pictureFromFile, rotateSource } from './images'
import {
  GAP, IMAGE_BUDGET, clamp, cleanHtml, countWords, fonts, imagesSize, lineNames, newId, normalizeBlocks, normalizeFormat, pageNames, pageSize, pageTop, plainText,
  fontStack, sanitizeHtml, serializeDoc, sides, totalHeight, type PaperDoc, type PaperImage,
} from './model'

export type CiteSource = { id: string; title: string; citation: string }
type Snap = { html: string; images: PaperImage[]; sel: ReturnType<typeof saveSelection> }
type SheetName = null | 'format' | 'line' | 'font' | 'after' | 'margins' | 'size' | 'text' | 'insert' | 'cite' | 'tools' | 'link' | 'symbols' | 'find' | 'numbers' | 'orient' | 'paper'
  | 'case' | 'pictures' | 'pages' | 'layer' | 'opacity' | 'crop' | 'delete-page' | 'selfont' | 'count' | 'sides' | 'hf'

const symbols = ['©', '®', '™', '°', '±', '×', '÷', '≤', '≥', '≠', '≈', '√', '∑', 'π', 'α', 'β', 'γ', 'μ', 'σ', 'Ω', '§', '¶', '•', '–', '—', '“', '”', '‘', '’', '€', '₱', '½', '¼', '¾', '²', '³', '→', '←', '✓']
const textColors = ['#111111', '#c4281f', '#1b5fbf', '#1d7a4a']
const highlights = ['', '#ffe14d', '#b7f0c8', '#bfe0ff']
const styleNames: Record<string, string> = { P: 'Normal', H1: 'Title', H2: 'Heading 1', H3: 'Heading 2' }

const blockSel = 'p,h1,h2,h3,li'

function selectedBlocks(root: HTMLElement) {
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount) return []
  const range = sel.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return []
  return Array.from(root.querySelectorAll<HTMLElement>(blockSel)).filter(block => range.intersectsNode(block) && !(range.collapsed === false && range.endOffset === 0 && range.endContainer === block && block !== range.startContainer && !block.contains(range.startContainer)))
}

function fixStructure(root: HTMLElement) {
  const sel = window.getSelection()
  const keep = sel && sel.anchorNode && sel.focusNode && root.contains(sel.anchorNode) && root.contains(sel.focusNode)
    ? { an: sel.anchorNode, ao: sel.anchorOffset, fn: sel.focusNode, fo: sel.focusOffset } : null
  const map = new Map<Node, Node>()
  for (const child of Array.from(root.children) as HTMLElement[]) {
    if (child.tagName === 'DIV' && !child.classList.contains('pb') && !child.classList.contains('pgap')) {
      const p = document.createElement('p')
      if (child.style.textAlign) p.style.textAlign = child.style.textAlign
      while (child.firstChild) p.append(child.firstChild)
      root.replaceChild(p, child)
      map.set(child, p)
    }
  }
  root.querySelectorAll('h1 ul, h1 ol, h2 ul, h2 ol, h3 ul, h3 ol, p ul, p ol').forEach(list => {
    const parent = list.parentElement as HTMLElement
    const onlyList = Array.from(parent.childNodes).every(n => n === list || (n.nodeType === Node.TEXT_NODE && !(n.textContent ?? '').trim()) || (n instanceof HTMLElement && n.tagName === 'BR'))
    if (onlyList) parent.replaceWith(list)
    else parent.after(list)
  })
  root.querySelectorAll('[id],[class]:not(.pb):not(.pgap),[data-gramm]').forEach(el => { el.removeAttribute('id'); if (!el.classList.contains('pb') && !el.classList.contains('pgap')) el.removeAttribute('class') })
  normalizeBlocks(root)
  if (keep && map.size) {
    try { sel!.setBaseAndExtent(map.get(keep.an) ?? keep.an, keep.ao, map.get(keep.fn) ?? keep.fn, keep.fo) } catch { /* ignore */ }
  }
}

type Props = {
  title: string; sub: string; initial: PaperDoc; format: PaperFormat; sources: CiteSource[]
  onClose: () => void
  onDraft: (doc: string, text: string) => void
  onFormat: (format: PaperFormat) => void
  onAddSource?: () => void
  /** Gives the co-writing sync a way to read and update the paper while someone is typing. */
  bind?: (api: EditorApi | null) => void
}

export type EditorApi = {
  /** The paper as the author wrote it, plus the top-level block the caret is in (-1 when it isn't in the paper). */
  read: () => { html: string; images: PaperImage[]; caret: number }
  /**
   * Replaces the content with merged text. Does nothing and returns false if the paper changed since `expect`
   * was read, or while an IME is composing. `move` maps an old block index to the merged one.
   */
  write: (next: { html: string; images: PaperImage[] }, expect: string, move: (old: number) => number) => boolean
}

const topBlocks = (root: HTMLElement) => Array.from(root.children).filter(el => !el.classList.contains('pgap') && !el.hasAttribute('data-cont')) as HTMLElement[]
/** Where a caret at `offset` of the old text ends up once the text has changed around it. */
function carry(before: string, after: string, offset: number) {
  if (before === after) return offset
  let o = 0
  let n = 0
  for (const part of diffChars(before, after)) {
    const length = part.value.length
    if (part.added) { n += length; continue }
    if (part.removed) { if (o + length > offset) return n; o += length; continue }
    if (o + length >= offset) return n + (offset - o)
    o += length; n += length
  }
  return n
}
const blockCount = (els: HTMLElement[], upTo: number) => els.slice(0, upTo).reduce((n, el) => n + el.querySelectorAll(blockSel).length + (el.matches(blockSel) ? 1 : 0), 0)

export function PaperEditor(props: Props) {
  const { title, sub, initial, sources } = props
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const fitRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const replaceRef = useRef<HTMLInputElement>(null)
  const [format, setFormatState] = useState<PaperFormat>(() => normalizeFormat(props.format))
  const formatRef = useRef(format)
  const [images, setImagesState] = useState<PaperImage[]>(initial.images)
  const imagesRef = useRef(images)
  const [pages, setPages] = useState(1)
  const pagesRef = useRef(1)
  const [sheet, setSheet] = useState<SheetName>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [zoom, setZoom] = useState<Zoom>(() => readLocal<string>(PREF.view, 'phone') === 'page' ? 'fit' : 'phone')
  const [saved, setSaved] = useState<'saved' | 'saving' | 'error'>('saved')
  const [words, setWords] = useState(0)
  const [page, setPage] = useState(1)
  const [message, setMessage] = useState('')
  const [tick, setTick] = useState(0)
  const [spell, setSpell] = useState(() => readLocal<boolean>(PREF.spell, false))
  const [fmt, setFmt] = useState<Record<string, boolean | string>>({})
  const [viewport, setViewport] = useState<{ h: number; top: number } | null>(null)
  const [findText, setFindText] = useState('')
  const [replaceText, setReplaceText] = useState('')
  const [linkUrl, setLinkUrl] = useState('https://')
  const [crop, setCrop] = useState({ l: 0, t: 0, r: 0, b: 0 })
  const [pageThumbs, setPageThumbs] = useState<string>('')
  const lastSel = useRef<ReturnType<typeof saveSelection>>(null)
  const composing = useRef(false)
  const hist = useRef<{ list: Snap[]; at: number }>({ list: [], at: -1 })
  const saveTimer = useRef<number | undefined>(undefined)
  const snapTimer = useRef<number | undefined>(undefined)
  const dirty = useRef(false)
  const pendingFile = useRef<'insert' | 'replace' | 'watermark'>('insert')
  const avail = useWidth(fitRef)
  const view = useMemo(() => viewFormat(format, zoom, avail), [format, zoom, avail])
  const viewRef = useRef(view)
  viewRef.current = view
  const { w: pw } = pageSize(view)
  const scale = useFitScale(fitRef, pw, zoom)
  const scaleRef = useRef(scale)
  scaleRef.current = scale

  const setImages = useCallback((next: PaperImage[]) => { imagesRef.current = next; setImagesState(next) }, [])

  /* ---------- layout, words, saving ---------- */
  const relayout = useCallback(() => {
    const root = rootRef.current
    if (!root || composing.current) return
    const sel = saveSelection(root)
    const count = layoutPages(root, viewRef.current)
    if (sel) restoreSelection(root, sel)
    pagesRef.current = count
    setPages(count)
    setTick(t => t + 1)
  }, [])
  // Switching between phone and page view, or turning the phone, lays the text out again.
  useEffect(() => { if (avail > 0) relayout() }, [view, avail, relayout])

  const updateWords = useCallback(() => {
    const root = rootRef.current
    if (root) setWords(countWords(plainText(root.innerHTML)))
  }, [])

  /* ---------- co-writing hook ---------- */
  useEffect(() => {
    if (!props.bind) return
    const api: EditorApi = {
      read: () => {
        const root = rootRef.current
        const html = root ? cleanHtml(root) : ''
        let caret = -1
        const sel = window.getSelection()
        if (root && sel && sel.anchorNode && root.contains(sel.anchorNode)) {
          const tops = topBlocks(root)
          const at = tops.findIndex(el => el.contains(sel.anchorNode))
          if (at >= 0) {
            // A paragraph split over two pages is one block in the saved text.
            caret = at - tops.slice(0, at).filter(el => el.hasAttribute('data-cont')).length
          }
        }
        return { html, images: imagesRef.current, caret }
      },
      write: (next, expect, move) => {
        const root = rootRef.current
        if (!root || composing.current) return false
        if (cleanHtml(root) !== expect) return false
        takeSnap()
        const sel = window.getSelection()
        const inside = !!sel && !!sel.anchorNode && !!sel.focusNode && root.contains(sel.anchorNode) && root.contains(sel.focusNode)
        const saved = inside ? saveSelection(root) : null
        clearLayout(root)
        const oldTops = topBlocks(root)
        const topOf = (block: number) => oldTops.findIndex((_, k) => blockCount(oldTops, k) <= block && block < blockCount(oldTops, k + 1))
        const ends = saved ? [topOf(saved.a.block), topOf(saved.f.block)] : []
        const oldText = ends.map(at => at >= 0 ? oldTops[at].textContent ?? '' : '')
        root.innerHTML = sanitizeHtml(next.html)
        setImages(next.images)
        syncInline(root, next.images)
        fixStructure(root)
        const newTops = topBlocks(root)
        if (saved && ends.length === 2 && ends[0] >= 0 && ends[1] >= 0) {
          const a = move(ends[0])
          const f = move(ends[1])
          if (a >= 0 && f >= 0 && a < newTops.length && f < newTops.length) {
            restoreSelection(root, {
              a: { block: saved.a.block - blockCount(oldTops, ends[0]) + blockCount(newTops, a), offset: oldTops[ends[0]].matches(blockSel) ? carry(oldText[0], newTops[a].textContent ?? '', saved.a.offset) : saved.a.offset },
              f: { block: saved.f.block - blockCount(oldTops, ends[1]) + blockCount(newTops, f), offset: oldTops[ends[1]].matches(blockSel) ? carry(oldText[1], newTops[f].textContent ?? '', saved.f.offset) : saved.f.offset },
            })
          }
        }
        relayout()
        hist.current = { list: [], at: -1 }
        takeSnap()
        markDirty()
        window.setTimeout(updateWords, 0)
        setSelected(null)
        return true
      },
    }
    props.bind(api)
    return () => props.bind?.(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const flushSave = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    const root = rootRef.current
    if (!root) return
    const doc = serializeDoc(root, imagesRef.current, formatRef.current)
    const text = plainText(cleanHtml(root))
    props.onDraft(doc, text)
    setSaved('saved')
  }, [props])
  const flushRef = useRef(flushSave)
  flushRef.current = flushSave

  const markDirty = useCallback(() => {
    dirty.current = true
    setSaved('saving')
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => { try { flushRef.current() } catch { setSaved('error') } }, 700)
  }, [])

  const takeSnap = useCallback(() => {
    window.clearTimeout(snapTimer.current)
    const root = rootRef.current
    if (!root) return
    const html = cleanHtml(root)
    const h = hist.current
    const last = h.list[h.at]
    if (last && last.html === html && last.images === imagesRef.current) return
    h.list.splice(h.at + 1)
    h.list.push({ html, images: imagesRef.current, sel: lastSel.current })
    if (h.list.length > 120) h.list.shift()
    h.at = h.list.length - 1
  }, [])

  const keepCaretVisible = useCallback(() => {
    const scroll = scrollRef.current
    const sel = window.getSelection()
    if (!scroll || !sel || !sel.rangeCount) return
    const range = sel.getRangeAt(0)
    let rect: DOMRect | undefined = range.getClientRects()[0]
    if (!rect || (rect.height === 0 && rect.top === 0)) {
      const node = range.startContainer
      const el = node instanceof HTMLElement ? node : node.parentElement
      rect = el?.getBoundingClientRect()
    }
    if (!rect) return
    const box = scroll.getBoundingClientRect()
    const bottom = box.bottom - 150
    if (rect.bottom > bottom) scroll.scrollBy({ top: rect.bottom - bottom + 24 })
    else if (rect.top < box.top + 8) scroll.scrollBy({ top: rect.top - box.top - 40 })
  }, [])

  const afterEdit = useCallback((immediate = false, caret = true) => {
    const root = rootRef.current
    if (!root) return
    fixStructure(root)
    syncInline(root, imagesRef.current)
    relayout()
    markDirty()
    window.setTimeout(updateWords, 0)
    window.clearTimeout(snapTimer.current)
    if (immediate) takeSnap()
    else snapTimer.current = window.setTimeout(takeSnap, 600)
    if (caret) keepCaretVisible()
  }, [keepCaretVisible, markDirty, relayout, takeSnap, updateWords])

  /** Runs an edit on the un-paginated text, then lays the pages out again. */
  const edit = useCallback((fn: (root: HTMLElement) => void, immediate = true) => {
    const root = rootRef.current
    if (!root) return
    takeSnap()
    const sel = lastSel.current
    clearLayout(root)
    if (sel) restoreSelection(root, sel)
    fn(root)
    afterEdit(immediate)
  }, [afterEdit, takeSnap])

  const exec = useCallback((command: string, value?: string) => {
    edit(() => {
      document.execCommand('styleWithCSS', false, 'true')
      document.execCommand(command, false, value)
    })
  }, [edit])

  /* ---------- mount ---------- */
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    try { document.execCommand('defaultParagraphSeparator', false, 'p') } catch { /* ignore */ }
    root.innerHTML = sanitizeHtml(initial.html)
    fixStructure(root)
    syncInline(root, initial.images)
    relayout()
    updateWords()
    takeSnap()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    void document.fonts?.ready.then(() => { relayout() })
  }, [relayout])

  useEffect(() => {
    const onSel = () => {
      const root = rootRef.current
      const sel = window.getSelection()
      if (!root || !sel || !sel.anchorNode || !root.contains(sel.anchorNode)) return
      lastSel.current = saveSelection(root)
      try {
        const anchor = sel.anchorNode
        const el = anchor instanceof HTMLElement ? anchor : anchor.parentElement
        const block = el?.closest(blockSel) as HTMLElement | null
        const list = el?.closest('ul,ol')?.tagName
        setFmt({
          bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline'),
          strike: document.queryCommandState('strikeThrough'), sub: document.queryCommandState('subscript'), sup: document.queryCommandState('superscript'),
          ul: list === 'UL', ol: list === 'OL', style: styleNames[block?.tagName === 'LI' ? 'P' : block?.tagName ?? 'P'] ?? 'Normal',
          align: block ? (block.style.textAlign || (block.tagName === 'H1' ? 'center' : 'left')) : 'left',
          size: el ? String(Math.round(parseFloat(getComputedStyle(el).fontSize) * 0.75 * 10) / 10) : '',
        })
      } catch { /* ignore */ }
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [])

  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => setViewport({ h: vv.height, top: vv.offsetTop })
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update) }
  }, [])

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden' && dirty.current) flushRef.current() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
      window.clearTimeout(saveTimer.current)
      window.clearTimeout(snapTimer.current)
      if (dirty.current) { try { flushRef.current() } catch { /* ignore */ } }
    }
  }, [])

  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    const onScroll = () => {
      const stride = (pageSize(viewRef.current).h + GAP) * scaleRef.current
      const where = scroll.scrollTop + scroll.clientHeight * 0.35
      setPage(clamp(Math.floor(where / stride) + 1, 1, pagesRef.current))
    }
    onScroll()
    scroll.addEventListener('scroll', onScroll, { passive: true })
    return () => scroll.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => { if (message) { const t = window.setTimeout(() => setMessage(''), 4000); return () => window.clearTimeout(t) } }, [message])

  /* ---------- undo / redo ---------- */
  const apply = useCallback((snap: Snap) => {
    const root = rootRef.current
    if (!root) return
    root.innerHTML = snap.html
    setImages(snap.images)
    syncInline(root, snap.images)
    fixStructure(root)
    relayout()
    if (snap.sel) restoreSelection(root, snap.sel)
    markDirty()
    window.setTimeout(updateWords, 0)
    setSelected(null)
  }, [markDirty, relayout, setImages, updateWords])

  const undo = useCallback(() => {
    takeSnap()
    const h = hist.current
    if (h.at > 0) { h.at -= 1; apply(h.list[h.at]) }
  }, [apply, takeSnap])
  const redo = useCallback(() => {
    takeSnap()
    const h = hist.current
    if (h.at < h.list.length - 1) { h.at += 1; apply(h.list[h.at]) }
  }, [apply, takeSnap])

  /* ---------- formatting commands ---------- */
  const setAlign = (align: 'left' | 'center' | 'right' | 'justify') => edit(root => {
    for (const block of selectedBlocks(root)) {
      if (align === 'left' && block.tagName !== 'H1') block.style.removeProperty('text-align')
      else block.style.textAlign = align
      if (!block.getAttribute('style')) block.removeAttribute('style')
    }
  })
  const setStyle = (tag: 'p' | 'h1' | 'h2' | 'h3') => edit(root => {
    const sel = window.getSelection()
    const keep = sel && sel.anchorNode && sel.focusNode ? { an: sel.anchorNode, ao: sel.anchorOffset, fn: sel.focusNode, fo: sel.focusOffset } : null
    const map = new Map<Node, Node>()
    for (const block of selectedBlocks(root)) {
      if (block.tagName === 'LI' || block.tagName.toLowerCase() === tag) continue
      const next = document.createElement(tag)
      const align = block.style.textAlign
      const margin = block.style.marginLeft
      if (align && !(tag === 'h1' && align === 'center')) next.style.textAlign = align
      if (margin) next.style.marginLeft = margin
      while (block.firstChild) next.append(block.firstChild)
      block.replaceWith(next)
      map.set(block, next)
    }
    if (keep && map.size) {
      try { sel!.setBaseAndExtent(map.get(keep.an) ?? keep.an, keep.ao, map.get(keep.fn) ?? keep.fn, keep.fo) } catch { /* ignore */ }
    }
  })
  const indent = (dir: 1 | -1) => edit(root => {
    for (const block of selectedBlocks(root)) {
      const now = parseInt(block.style.marginLeft || '0', 10) || 0
      const next = clamp(now + dir * 48, 0, 240)
      if (next) block.style.marginLeft = next + 'px'
      else block.style.removeProperty('margin-left')
      if (!block.getAttribute('style')) block.removeAttribute('style')
    }
  })
  const changeCase = (mode: 'upper' | 'lower' | 'title' | 'sentence') => edit(root => {
    const sel = window.getSelection()
    if (!sel || !sel.rangeCount) return
    const range = sel.getRangeAt(0)
    if (range.collapsed) return
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const todo: Text[] = []
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (range.intersectsNode(n)) todo.push(n as Text)
    for (const node of todo) {
      const start = node === range.startContainer ? range.startOffset : 0
      const end = node === range.endContainer ? range.endOffset : node.length
      const part = node.data.slice(start, end)
      let out = part
      if (mode === 'upper') out = part.toUpperCase()
      else if (mode === 'lower') out = part.toLowerCase()
      else if (mode === 'title') out = part.toLowerCase().replace(/(^|\s|[-(“"'])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
      else out = part.toLowerCase().replace(/(^|[.!?]\s+)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
      if (out !== part) node.replaceData(start, end - start, out)
    }
  })
  const insertText = (text: string) => exec('insertText', text)
  /* Word-like extras */
  const hasSel = () => { const sel = window.getSelection(); return Boolean(sel && sel.rangeCount && !sel.isCollapsed) }
  const sizeSelection = (pt: number) => edit(root => {
    if (!hasSel()) { setMessage('Select some text first.'); return }
    document.execCommand('styleWithCSS', false, 'false')
    document.execCommand('fontSize', false, '7')
    document.execCommand('styleWithCSS', false, 'true')
    root.querySelectorAll('font[size="7"]').forEach(old => {
      const span = document.createElement('span')
      span.style.fontSize = clamp(pt, 6, 72) + 'pt'
      while (old.firstChild) span.append(old.firstChild)
      span.querySelectorAll<HTMLElement>('[style*="font-size"]').forEach(inner => { inner.style.removeProperty('font-size'); if (!inner.getAttribute('style')) inner.removeAttribute('style') })
      old.replaceWith(span)
    })
  })
  const stepSize = (dir: 1 | -1) => sizeSelection(Math.max(6, Math.min(72, Math.round((Number(fmt.size) || format.size) + dir))))
  const hanging = () => edit(root => {
    for (const block of selectedBlocks(root)) {
      if (block.tagName !== 'P') continue
      if (block.style.textIndent === '-48px') {
        block.style.removeProperty('text-indent')
        if (parseInt(block.style.marginLeft || '0', 10) === 48) block.style.removeProperty('margin-left')
      } else {
        block.style.textIndent = '-48px'
        if ((parseInt(block.style.marginLeft || '0', 10) || 0) < 48) block.style.marginLeft = '48px'
      }
      if (!block.getAttribute('style')) block.removeAttribute('style')
    }
  })
  const selectAll = () => { rootRef.current?.focus(); document.execCommand('selectAll') }
  const clip = (kind: 'copy' | 'cut') => { if (!hasSel()) { setMessage('Select some text first.'); return }; if (kind === 'cut') exec('cut'); else document.execCommand('copy') }
  const pastePlain = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text) { setMessage('Nothing to paste.'); return }
      exec('insertText', text.replace(/\r\n?/g, '\n'))
    } catch { setMessage('Your phone didn’t allow pasting here. Press and hold in the paper, then tap Paste.') }
  }
  const insertDate = () => exec('insertText', new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }))
  const painter = useRef<{ bold: boolean; italic: boolean; underline: boolean; strike: boolean; color: string; bg: string; size: number; family: string } | null>(null)
  const [painting, setPainting] = useState(false)
  const [hfText, setHfText] = useState<{ header?: string; footer?: string }>({})
  const copyFormat = () => {
    const sel = window.getSelection()
    const node = sel?.anchorNode
    const el = node instanceof HTMLElement ? node : node?.parentElement
    if (!el || !rootRef.current?.contains(el)) { setMessage('Tap inside the text you want to copy from.'); return }
    const cs = getComputedStyle(el)
    painter.current = {
      bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline'), strike: document.queryCommandState('strikeThrough'),
      color: cs.color, bg: cs.backgroundColor, size: Math.round(parseFloat(cs.fontSize) * 0.75 * 10) / 10, family: cs.fontFamily,
    }
    setPainting(true)
    setMessage('Format copied. Select text, then tap Paste format.')
  }
  const pasteFormat = () => {
    const saved = painter.current
    if (!saved) { setMessage('Copy a format first.'); return }
    if (!hasSel()) { setMessage('Select the text to change.'); return }
    edit(() => {
      document.execCommand('styleWithCSS', false, 'true')
      const want: [boolean, string, string][] = [[saved.bold, 'bold', 'bold'], [saved.italic, 'italic', 'italic'], [saved.underline, 'underline', 'underline'], [saved.strike, 'strikeThrough', 'strikeThrough']]
      for (const [on, name] of want.map(item => [item[0], item[1]] as const)) if (document.queryCommandState(name) !== on) document.execCommand(name)
      document.execCommand('foreColor', false, saved.color)
      if (!/rgba\([^)]*,\s*0\)|transparent/.test(saved.bg)) document.execCommand('hiliteColor', false, saved.bg)
      document.execCommand('fontName', false, saved.family)
    })
    sizeSelection(saved.size)
    setPainting(false)
  }
  const readAloud = () => {
    const synth = window.speechSynthesis
    if (!synth) { setMessage('Your browser can’t read aloud.'); return }
    if (synth.speaking) { synth.cancel(); return }
    const sel = window.getSelection()?.toString().trim()
    const text = sel || (rootRef.current?.innerText ?? '').replace(/\s+/g, ' ').trim()
    if (!text) { setMessage('There is nothing to read yet.'); return }
    synth.speak(new SpeechSynthesisUtterance(text.slice(0, 20000)))
    setMessage('Reading aloud. Tap Read aloud again to stop.')
  }
  const stats = () => {
    const text = (rootRef.current?.innerText ?? '').replace(/ /g, ' ')
    const words = countWords(text)
    return {
      words, chars: text.replace(/\n/g, '').length, noSpaces: text.replace(/\s/g, '').length,
      paragraphs: Array.from(rootRef.current?.querySelectorAll('p,h1,h2,h3,li') ?? []).filter(el => (el.textContent ?? '').trim()).length,
      sentences: (text.match(/[^.!?]+[.!?]+/g) ?? []).length || (words ? 1 : 0), minutes: Math.max(words ? 1 : 0, Math.round(words / 200)),
    }
  }
  const insertLink = () => {
    let url = linkUrl.trim()
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:') throw new Error('x')
      setSheet(null)
      const sel = window.getSelection()
      const collapsed = !lastSel.current || (lastSel.current.a.block === lastSel.current.f.block && lastSel.current.a.offset === lastSel.current.f.offset) || !sel
      if (collapsed) exec('insertHTML', `<a href="${parsed.href.replace(/"/g, '%22')}">${parsed.href.replace(/[<>&]/g, '')}</a>`)
      else exec('createLink', parsed.href)
    } catch {
      setMessage('Enter a link that starts with https://')
    }
  }
  const pageBreakAt = () => edit(root => {
    const sel = window.getSelection()
    let block: HTMLElement | null = null
    if (sel && sel.anchorNode && root.contains(sel.anchorNode)) {
      const el = sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode.parentElement
      block = el?.closest(blockSel) as HTMLElement | null
    }
    const pb = document.createElement('div')
    pb.className = 'pb'
    pb.contentEditable = 'false'
    let next: HTMLElement
    if (!block) {
      root.append(pb)
      next = document.createElement('p')
      next.append(document.createElement('br'))
      root.append(next)
    } else if (block.tagName === 'LI') {
      const list = block.closest('ul,ol')!
      list.after(pb)
      next = document.createElement('p')
      next.append(document.createElement('br'))
      pb.after(next)
    } else {
      const range = sel!.getRangeAt(0)
      next = document.createElement(block.tagName.toLowerCase())
      const tail = document.createRange()
      tail.setStart(range.startContainer, range.startOffset)
      tail.setEnd(block, block.childNodes.length)
      next.append(tail.extractContents())
      if (!next.firstChild || !(next.textContent ?? '').length && !next.querySelector('img')) { next.innerHTML = ''; next.append(document.createElement('br')) }
      if (!block.firstChild) block.append(document.createElement('br'))
      block.after(pb)
      pb.after(next)
    }
    const r = document.createRange()
    r.setStart(next, 0)
    r.collapse(true)
    sel?.removeAllRanges()
    sel?.addRange(r)
  })
  const addPage = () => {
    edit(root => {
      const pb = document.createElement('div')
      pb.className = 'pb'
      pb.contentEditable = 'false'
      const p = document.createElement('p')
      p.append(document.createElement('br'))
      root.append(pb, p)
      const r = document.createRange()
      r.setStart(p, 0)
      r.collapse(true)
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(r)
    })
    window.setTimeout(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }), 60)
  }
  const clearFormat = () => edit(root => {
    document.execCommand('removeFormat')
    for (const block of selectedBlocks(root)) block.removeAttribute('style')
  })

  /* ---------- find and replace ---------- */
  const findNext = (fromSelectionEnd = true) => {
    const root = rootRef.current
    const q = findText.toLowerCase()
    if (!root || !q) return false
    const sel = window.getSelection()
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const nodes: Text[] = []
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text)
    let startNode = 0
    let startOffset = 0
    if (fromSelectionEnd && sel && sel.rangeCount && root.contains(sel.focusNode)) {
      const at = nodes.indexOf(sel.focusNode as Text)
      if (at >= 0) { startNode = at; startOffset = sel.focusOffset }
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = pass === 0 ? startNode : 0; i < nodes.length; i++) {
        const from = pass === 0 && i === startNode ? startOffset : 0
        const at = nodes[i].data.toLowerCase().indexOf(q, from)
        if (at >= 0) {
          sel?.setBaseAndExtent(nodes[i], at, nodes[i], at + q.length)
          lastSel.current = saveSelection(root)
          keepCaretVisible()
          return true
        }
      }
    }
    setMessage('No matches for “' + findText + '”.')
    return false
  }
  const replaceOne = () => {
    const sel = window.getSelection()
    if (sel && sel.toString().toLowerCase() === findText.toLowerCase() && findText) { exec('insertText', replaceText); findNext() }
    else findNext(false)
  }
  const replaceAll = () => {
    if (!findText) return
    let count = 0
    const pattern = new RegExp(findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    edit(root => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        const next = n.data.replace(pattern, () => { count++; return replaceText })
        if (next !== n.data) n.data = next
      }
    })
    setMessage(count ? `Replaced ${count}.` : 'No matches.')
  }

  /* ---------- pictures ---------- */
  const patchImage = useCallback((id: string, patch: Partial<PaperImage>) => {
    const next = imagesRef.current.map(i => i.id === id ? { ...i, ...patch } : i)
    setImages(next)
    const root = rootRef.current
    if (root) syncInline(root, next)
  }, [setImages])

  const place = useCallback((abs: number, h: number) => {
    const f = formatRef.current
    const { h: ph } = pageSize(f)
    const stride = ph + GAP
    const max = Math.max(0, totalHeight(f, pagesRef.current) - h)
    const top = clamp(abs, 0, max)
    const pg = clamp(Math.floor(top / stride), 0, pagesRef.current - 1)
    return { page: pg, y: top - pg * stride }
  }, [])

  const addPicture = async (file: File, mode: 'insert' | 'watermark') => {
    try {
      takeSnap()
      if (imagesRef.current.length >= 12) throw new Error('A paper can hold up to 12 pictures.')
      const image = await pictureFromFile(file)
      if (imagesSize(imagesRef.current) + image.src.length > IMAGE_BUDGET) throw new Error('This paper already has a lot of pictures. Remove one or use a smaller picture.')
      const f = formatRef.current
      const size = pageSize(f)
      const m = sides(f).l
      if (mode === 'watermark') {
        image.w = Math.min(size.w - m - sides(f).r, 380)
        image.h = Math.round(image.w * (image.h / Math.max(1, image.w === 0 ? 1 : (image.w))))
      }
      const ratio = image.h / Math.max(1, image.w)
      if (mode === 'watermark') {
        const w = Math.min(size.w - 2 * m, 380)
        image.w = w
        image.h = Math.round(w * ratio)
        image.layer = 'behind'
        image.opacity = 0.25
      } else {
        const w = Math.min(image.w, size.w - 2 * m)
        image.w = w
        image.h = Math.round(w * ratio)
        image.layer = 'front'
      }
      const pg = clamp(page - 1, 0, pagesRef.current - 1)
      image.page = pg
      image.x = Math.round((size.w - image.w) / 2)
      image.y = mode === 'watermark' ? Math.max(0, Math.round((size.h - image.h) / 2)) : m
      setImages([...imagesRef.current, image])
      setSheet(null)
      setSelected(image.id)
      markDirty()
      takeSnap()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'That picture could not be added.')
    }
  }
  const replacePicture = async (file: File) => {
    const current = imagesRef.current.find(i => i.id === selected)
    if (!current) return
    try {
      takeSnap()
      const image = await pictureFromFile(file)
      const others = imagesSize(imagesRef.current) - current.src.length
      if (others + image.src.length > IMAGE_BUDGET) throw new Error('That picture is too large for this paper. Choose a smaller one.')
      const ratio = image.h / Math.max(1, image.w)
      patchImage(current.id, { src: image.src, name: image.name, h: Math.round(current.w * ratio) })
      markDirty()
      relayout()
      takeSnap()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'That picture could not be added.')
    }
  }
  const removePicture = (id: string) => {
    takeSnap()
    const root = rootRef.current
    root?.querySelectorAll(`img[data-img="${id}"]`).forEach(el => el.remove())
    setImages(imagesRef.current.filter(i => i.id !== id))
    setSelected(null)
    setSheet(null)
    if (root) afterEdit(true, false)
  }
  const rotatePicture = async () => {
    const current = imagesRef.current.find(i => i.id === selected)
    if (!current) return
    try {
      takeSnap()
      const src = await rotateSource(current.src)
      patchImage(current.id, { src, w: current.h, h: current.w })
      markDirty(); relayout(); takeSnap()
    } catch { setMessage('That picture could not be rotated.') }
  }
  const applyCrop = async () => {
    const current = imagesRef.current.find(i => i.id === selected)
    if (!current) return
    try {
      takeSnap()
      const src = await cropSource(current.src, crop)
      patchImage(current.id, { src, w: Math.max(24, Math.round(current.w * (1 - crop.l - crop.r))), h: Math.max(24, Math.round(current.h * (1 - crop.t - crop.b))) })
      setSheet(null)
      markDirty(); relayout(); takeSnap()
    } catch { setMessage('That picture could not be cropped.') }
  }
  const moveLayer = (id: string, dir: 1 | -1) => {
    const list = [...imagesRef.current]
    const at = list.findIndex(i => i.id === id)
    const to = at + dir
    if (at < 0 || to < 0 || to >= list.length) return
    ;[list[at], list[to]] = [list[to], list[at]]
    setImages(list)
    markDirty(); takeSnap()
  }
  const changeLayer = (id: string, layer: PaperImage['layer']) => {
    const root = rootRef.current
    const current = imagesRef.current.find(i => i.id === id)
    if (!root || !current || current.layer === layer) return
    takeSnap()
    const f = formatRef.current
    const content = pageSize(f).w - sides(f).l - sides(f).r
    clearLayout(root)
    if (layer === 'inline') {
      const el = document.createElement('img')
      el.setAttribute('data-img', id)
      const sel = lastSel.current
      if (sel) restoreSelection(root, sel)
      const s = window.getSelection()
      let range: Range
      if (s && s.rangeCount && root.contains(s.anchorNode)) { range = s.getRangeAt(0); range.collapse(false) }
      else {
        const last = (Array.from(root.querySelectorAll(blockSel)).pop() ?? root) as HTMLElement
        range = document.createRange()
        range.selectNodeContents(last)
        range.collapse(false)
      }
      range.insertNode(el)
      const w = Math.min(current.w, content)
      patchImage(id, { layer, w, h: Math.round(w * (current.h / current.w)) })
    } else {
      if (current.layer === 'inline') {
        syncInline(root, imagesRef.current)
        const el = root.querySelector<HTMLElement>(`img[data-img="${id}"]`)
        const abs = el ? el.offsetTop : pageTop(f, 0) + sides(f).t
        const spot = place(abs, current.h)
        patchImage(id, { layer, x: clamp(el ? el.offsetLeft : sides(f).l, 0, pageSize(f).w - current.w), ...spot })
        el?.remove()
      } else patchImage(id, { layer })
    }
    afterEdit(true, false)
    setSelected(id)
  }

  const gesture = (event: RPointerEvent, kind: 'move' | 'tl' | 'tr' | 'bl' | 'br') => {
    const id = selected
    const start = imagesRef.current.find(i => i.id === id)
    if (!id || !start) return
    event.preventDefault()
    event.stopPropagation()
    const f = formatRef.current
    const sx = event.clientX
    const sy = event.clientY
    const abs0 = pageTop(f, start.page) + start.y
    const inline = start.layer === 'inline'
    const ratio = start.h / start.w
    const content = pageSize(f).w
    const move = (e: PointerEvent) => {
      const dx = (e.clientX - sx) / scaleRef.current
      const dy = (e.clientY - sy) / scaleRef.current
      if (kind === 'move') {
        if (inline) return
        const x = clamp(start.x + dx, 0, content - start.w)
        patchImage(start.id, { x: Math.round(x), ...place(abs0 + dy, start.h) })
        return
      }
      const grow = kind === 'br' || kind === 'tr' ? dx : -dx
      const w = clamp(start.w + grow, 24, content)
      const h = Math.round(w * ratio)
      const patch: Partial<PaperImage> = { w: Math.round(w), h }
      if (!inline) {
        if (kind === 'tl' || kind === 'bl') patch.x = Math.round(start.x - (w - start.w))
        const top = kind === 'tl' || kind === 'tr' ? abs0 - (h - start.h) : abs0
        Object.assign(patch, place(top, h))
      }
      patchImage(start.id, patch)
      if (inline) relayout()
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (kind !== 'move' || !inline) { relayout(); markDirty(); takeSnap() }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  /* ---------- picture box geometry ---------- */
  const box = useMemo(() => {
    void tick
    const image = images.find(i => i.id === selected)
    const root = rootRef.current
    if (!image) return null
    if (image.layer !== 'inline') return { x: image.x, y: pageTop(format, image.page) + image.y, w: image.w, h: image.h, inline: false }
    const el = root?.querySelector<HTMLElement>(`img[data-img="${image.id}"]`)
    return el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, inline: true } : null
  }, [images, selected, format, tick])

  /* ---------- root events ---------- */
  const rootProps = {
    onBeforeInput: (event: InputEvent & { nativeEvent?: InputEvent }) => {
      const e = (event as unknown as { nativeEvent: InputEvent }).nativeEvent ?? event
      if (e.inputType === 'historyUndo') { e.preventDefault(); undo(); return }
      if (e.inputType === 'historyRedo') { e.preventDefault(); redo(); return }
      if (composing.current || e.isComposing) return
      const root = rootRef.current
      if (!root) return
      const sel = saveSelection(root)
      clearLayout(root)
      if (sel) restoreSelection(root, sel)
    },
    onInput: () => { if (!composing.current) afterEdit(false) },
    onCompositionStart: () => {
      const root = rootRef.current
      if (!root) return
      const sel = saveSelection(root)
      clearLayout(root)
      if (sel) restoreSelection(root, sel)
      composing.current = true
    },
    onCompositionEnd: () => { composing.current = false; afterEdit(false) },
    onPaste: (event: ClipboardEvent) => {
      event.preventDefault()
      const text = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
      if (!text) return
      edit(() => {
        const lines = text.split('\n')
        lines.forEach((line, i) => {
          if (i > 0) document.execCommand('insertParagraph')
          if (line) document.execCommand('insertText', false, line)
        })
      }, false)
    },
    onDrop: (event: { preventDefault: () => void }) => event.preventDefault(),
    onDragOver: (event: { preventDefault: () => void }) => event.preventDefault(),
    onKeyDown: (event: React.KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo() }
      else if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); redo() }
      else if (event.key === 'Tab') { event.preventDefault(); indent(event.shiftKey ? -1 : 1) }
    },
    onPointerDown: (event: RPointerEvent) => {
      const target = event.target as HTMLElement
      if (target instanceof HTMLImageElement && target.hasAttribute('data-img')) setSelected(target.getAttribute('data-img'))
      else setSelected(null)
    },
    onFocus: () => setSelected(s => s),
  }

  /* ---------- format paper ---------- */
  const setFormat = (patch: Partial<PaperFormat>) => {
    takeSnap()
    const next = normalizeFormat({ ...formatRef.current, ...patch })
    formatRef.current = next
    setFormatState(next)
    props.onFormat(next)
    window.setTimeout(() => { relayout(); markDirty() }, 0)
  }

  /* ---------- sheets ---------- */
  const close = () => setSheet(null)
  const lineLabel = lineNames.find(([v]) => v === format.line)?.[1] ?? String(format.line)
  const activeImage = images.find(i => i.id === selected)

  function openFile(kind: 'insert' | 'replace' | 'watermark') {
    pendingFile.current = kind
    setSheet(null)
    fileRef.current?.click()
  }
  const onFile = async (files: FileList | null) => {
    const file = files?.[0]
    if (fileRef.current) fileRef.current.value = ''
    if (!file) return
    if (pendingFile.current === 'replace') await replacePicture(file)
    else await addPicture(file, pendingFile.current)
  }

  function openPages() {
    const wrap = scrollRef.current?.querySelector('.paper-wrap') as HTMLElement | null
    if (wrap) {
      const clone = wrap.cloneNode(true) as HTMLElement
      clone.style.transform = 'none'
      clone.style.position = 'absolute'
      clone.removeAttribute('contenteditable')
      clone.querySelectorAll('[contenteditable]').forEach(el => el.removeAttribute('contenteditable'))
      setPageThumbs(clone.outerHTML)
    }
    setSheet('pages')
  }
  function deletePage(index: number) {
    const root = rootRef.current
    if (!root) return
    takeSnap()
    clearLayout(root)
    const blocks = Array.from(root.children) as HTMLElement[]
    // pages are measured on the laid-out text; re-run layout to read them
    relayout()
    const laid = Array.from(root.querySelectorAll<HTMLElement>('[data-page]'))
    const doomed = laid.filter(el => Number(el.getAttribute('data-page')) === index)
    void blocks
    for (const el of doomed) {
      const owner = el.parentElement && el.parentElement !== root ? el.parentElement : null
      el.remove()
      if (owner && !owner.children.length) owner.remove()
    }
    root.querySelectorAll('.pgap').forEach(g => g.remove())
    while (root.lastElementChild?.classList.contains('pb')) root.lastElementChild.remove()
    if (!root.querySelector(blockSel)) root.innerHTML = '<p><br></p>'
    setImages(imagesRef.current.filter(i => i.page !== index).map(i => i.page > index ? { ...i, page: i.page - 1 } : i))
    afterEdit(true, false)
    setSheet(null)
  }

  const nodes: ReactNode[] = []
  void nodes

  const stack = viewport ? { height: viewport.h, top: viewport.top } : { height: '100%', top: 0 }
  const statusText = saved === 'saving' ? 'Saving…' : saved === 'error' ? 'Not saved' : 'Saved'

  return <div className="paper-page" style={{ height: stack.height, top: stack.top }}>
    <header className="paper-head">
      <button className="circ" aria-label="Back" onClick={() => { if (dirty.current) flushSave(); props.onClose() }}><ChevronRight size={20} style={{ transform: 'rotate(180deg)' }} /></button>
      <h1>{title}</h1>
      <button className="pill dark" onClick={() => { if (dirty.current) flushSave(); props.onClose() }}>Done</button>
    </header>
    <div className="paper-sub">
      <span>{sub ? sub + ' · ' : ''}{zoom === 'phone' ? '' : `Page ${page} of ${pages} · `}{words} {words === 1 ? 'word' : 'words'}</span>
      <span className={'paper-saved ' + saved}>{saved === 'saved' && <Check size={14} />}{statusText}</span>
    </div>
    <div ref={scrollRef} className={'paper-scroll' + (zoom === '100' ? ' wide' : zoom === 'phone' ? ' phone' : '')} onPointerDown={event => { if (event.target === event.currentTarget || (event.target as HTMLElement).classList.contains('paper-fit')) setSelected(null) }}>
      <div className="paper-fit" ref={fitRef}>
        <PaperFrame format={view} pages={pages} scale={scale} images={images} rootRef={rootRef} editable spell={spell}
          selectedId={selected} onPickImage={id => setSelected(id)} rootProps={rootProps}
          overlay={box && <div className="paper-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h, pointerEvents: box.inline ? 'none' : 'auto', touchAction: 'none', cursor: box.inline ? 'default' : 'move' }}
            onPointerDown={event => { if (!box.inline) gesture(event, 'move') }}>
            {(['tl', 'tr', 'bl', 'br'] as const).map(c => <span key={c} className="paper-handle" data-c={c} onPointerDown={event => gesture(event, c)} />)}
          </div>} />
      </div>
    </div>
    {message && <div className="paper-toast" role="status">{message}</div>}

    {!activeImage && <div className="dock" onPointerDown={event => event.preventDefault()}>
      <div className="dock-tools">
        <Btn label="Undo" on={undo}><Undo2 size={20} /></Btn>
        <Btn label="Redo" on={redo}><Redo2 size={20} /></Btn>
        <i />
        <Btn label="Bold" active={!!fmt.bold} on={() => exec('bold')}><Bold size={20} strokeWidth={2.6} /></Btn>
        <Btn label="Italic" active={!!fmt.italic} on={() => exec('italic')}><Italic size={20} /></Btn>
        <Btn label="Underline" active={!!fmt.underline} on={() => exec('underline')}><Underline size={20} /></Btn>
        <Btn label="Strikethrough" active={!!fmt.strike} on={() => exec('strikeThrough')}><Strikethrough size={20} /></Btn>
        <Btn label="Smaller text" on={() => stepSize(-1)}><span className="dock-a">A<small>−</small></span></Btn>
        <Btn label="Bigger text" on={() => stepSize(1)}><span className="dock-a">A<small>+</small></span></Btn>
        <Btn label="Text color and highlight" on={() => setSheet('text')}><Highlighter size={20} /></Btn>
        <i />
        <Btn label="Align left" active={fmt.align === 'left'} on={() => setAlign('left')}><AlignLeft size={20} /></Btn>
        <Btn label="Center" active={fmt.align === 'center'} on={() => setAlign('center')}><AlignCenter size={20} /></Btn>
        <Btn label="Align right" active={fmt.align === 'right'} on={() => setAlign('right')}><AlignRight size={20} /></Btn>
        <Btn label="Justify" active={fmt.align === 'justify'} on={() => setAlign('justify')}><AlignJustify size={20} /></Btn>
        <i />
        <Btn label="Bulleted list" active={!!fmt.ul} on={() => exec('insertUnorderedList')}><List size={20} /></Btn>
        <Btn label="Numbered list" active={!!fmt.ol} on={() => exec('insertOrderedList')}><ListOrdered size={20} /></Btn>
        <Btn label="Decrease indent" on={() => indent(-1)}><IndentDecrease size={20} /></Btn>
        <Btn label="Increase indent" on={() => indent(1)}><IndentIncrease size={20} /></Btn>
        <i />
        <Btn label="All tools" on={() => setSheet('tools')}><LayoutGrid size={20} /></Btn>
      </div>
      <div className="dock-row">
        <button className="pill soft" onClick={() => setSheet('text')}>{String(fmt.style || 'Normal')}<ChevronDown size={16} /></button>
        <button className="pill soft" onClick={() => setSheet('insert')}><Plus size={17} />Insert</button>
        <span className="sp" />
        <button className="pill dark" onClick={() => setSheet('format')}>Format</button>
      </div>
    </div>}

    {activeImage && <div className="dock pic" onPointerDown={event => event.preventDefault()}>
      <div className="dock-pic">
        <button onClick={() => { setCrop({ l: 0, t: 0, r: 0, b: 0 }); setSheet('crop') }}><Crop size={20} />Crop</button>
        <button onClick={() => void rotatePicture()}><RotateCw size={20} />Rotate</button>
        <button onClick={() => setSheet('layer')}><Layers size={20} />Layer</button>
        <button onClick={() => setSheet('opacity')}><Droplets size={20} />Opacity</button>
        <button onClick={() => openFile('replace')}><Replace size={20} />Replace</button>
        <button className="danger" onClick={() => removePicture(activeImage.id)}><Trash2 size={20} />Delete</button>
      </div>
    </div>}
    <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={event => void onFile(event.target.files)} />

    {sheet === 'format' && <Sheet title="Format paper" onClose={close} action={<span className="mid">Whole paper</span>}>
      <div className="sheet-card">
        <Row label="Font" value={format.font} on={() => setSheet('font')} />
        <div className="sheet-row"><b>Size</b><span className="sp" />
          <button className="circ sm" aria-label="Smaller" onClick={() => setFormat({ size: format.size - 1 })}><Minus size={18} /></button>
          <span className="stepval">{format.size} pt</span>
          <button className="circ sm" aria-label="Larger" onClick={() => setFormat({ size: format.size + 1 })}><Plus size={18} /></button></div>
        <Row label="Line spacing" value={lineLabel} on={() => setSheet('line')} />
        <Row label="Space after paragraph" value={format.after + ' pt'} on={() => setSheet('after')} />
        <div className="sheet-row"><b>First line indent</b><span className="sp" />
          <button className={'switch' + (format.indent ? ' on' : '')} role="switch" aria-checked={format.indent} aria-label="First line indent" onClick={() => setFormat({ indent: !format.indent })}><i /></button></div>
        <Row label="Margins" value={format.sides ? 'Custom' : format.margin + ' in'} on={() => setSheet('margins')} />
        <Row label="Paper size" value={pageNames[format.page]} on={() => setSheet('paper')} />
        <Row label="Header and footer" value={format.header || format.footer ? 'On' : 'Off'} on={() => setSheet('hf')} />
      </div>
      <button className="btn d wide" onClick={close}>Done</button>
    </Sheet>}

    {sheet === 'font' && <Choice title="Font" back={() => setSheet('format')} options={fonts.map(f => [f, f] as [string, string])} value={format.font} pick={v => { setFormat({ font: v }); setSheet('format') }} />}
    {sheet === 'line' && <Choice title="Line spacing" back={() => setSheet('format')} options={lineNames.map(([v, n]) => [String(v), n] as [string, string])} value={String(format.line)} pick={v => { setFormat({ line: Number(v) }); setSheet('format') }} />}
    {sheet === 'after' && <Choice title="Space after paragraph" back={() => setSheet('format')} options={[0, 6, 8, 10, 12].map(n => [String(n), n + ' pt'] as [string, string])} value={String(format.after)} pick={v => { setFormat({ after: Number(v) }); setSheet('format') }} />}
    {sheet === 'margins' && <Sheet title="Margins" onClose={() => setSheet('format')} action={<span className="mid">Whole paper</span>}>
      <div className="sheet-card pad">
        <div className="sheet-label">Presets</div>
        <div className="chips" style={{ marginTop: 0 }}>{([['Normal', 1], ['Narrow', 0.5], ['Moderate', 0.75], ['Wide', 1.5]] as const).map(([name, n]) =>
          <button key={name} className={'chip' + (!format.sides && format.margin === n ? ' on' : '')} onClick={() => setFormat({ margin: n, sides: undefined })}>{name} · {n}"</button>)}</div>
      </div>
      <div className="sheet-card">
        {([['t', 'Top'], ['b', 'Bottom'], ['l', 'Left'], ['r', 'Right']] as const).map(([k, label]) => {
          const now = format.sides?.[k] ?? format.margin
          const set = (n: number) => setFormat({ sides: { ...{ t: format.margin, b: format.margin, l: format.margin, r: format.margin }, ...format.sides, [k]: Math.round(Math.min(3, Math.max(0.25, n)) * 100) / 100 } })
          return <div className="sheet-row" key={k}><b>{label}</b><span className="sp" />
            <button className="circ sm" aria-label={label + ' margin smaller'} disabled={now <= 0.25} onClick={() => set(now - 0.25)}><Minus size={18} /></button>
            <span className="stepval">{now} in</span>
            <button className="circ sm" aria-label={label + ' margin larger'} disabled={now >= 3} onClick={() => set(now + 0.25)}><Plus size={18} /></button></div>
        })}
      </div>
      {zoom === 'phone' && <p className="sheet-note">Margins show in Page view and in the file you download. Phone view keeps text wide so it’s easy to read.</p>}
      <div className="row" style={{ gap: 8 }}>
        {zoom === 'phone' && <button className="btn sp" onClick={() => { setZoom('fit'); setSheet(null) }}>See page view</button>}
        <button className="btn d sp" onClick={() => setSheet('format')}>Done</button></div>
    </Sheet>}
    {sheet === 'paper' && <Choice title="Paper size" back={() => setSheet('format')} options={(['Short', 'A4', 'Legal'] as const).map(k => [k, pageNames[k]] as [string, string])} value={format.page} pick={v => { setFormat({ page: v as PaperFormat['page'] }); setSheet('format') }} />}
    {sheet === 'orient' && <Choice title="Orientation" back={() => setSheet('tools')} options={[['portrait', 'Portrait'], ['landscape', 'Landscape']]} value={format.orientation} pick={v => { setFormat({ orientation: v as PaperFormat['orientation'] }); setSheet(null) }} />}
    {sheet === 'numbers' && <Choice title="Page numbers" back={() => setSheet('tools')} options={[['none', 'None'], ['top-right', 'Top right'], ['bottom-center', 'Bottom center']]} value={format.numbers} pick={v => { setFormat({ numbers: v as PaperFormat['numbers'] }); setSheet(null) }} />}
    {sheet === 'case' && <Choice title="Change case" back={() => setSheet('tools')} options={[['upper', 'UPPERCASE'], ['lower', 'lowercase'], ['title', 'Capitalize Each Word'], ['sentence', 'Sentence case']]} value="" pick={v => { setSheet(null); changeCase(v as 'upper' | 'lower' | 'title' | 'sentence') }} />}

    {sheet === 'text' && <Sheet title="Text" onClose={close}>
      <div className="sheet-card pad">
        <div className="sheet-label">Style</div>
        {([['p', 'Normal text', 16, '400', 'Normal'], ['h1', 'Title', 22, '700', 'Title'], ['h2', 'Heading 1', 19, '700', 'Heading 1'], ['h3', 'Heading 2', 17, '700 italic', 'Heading 2']] as const).map(([tag, label, size, weight, name]) =>
          <button key={tag} className="style-row" onClick={() => setStyle(tag)}><span style={{ font: `${weight} ${size}px 'Times New Roman', 'Liberation Serif', serif` }}>{label}</span>{fmt.style === name && <Check size={18} />}</button>)}
      </div>
      <div className="sheet-card pad">
        <div className="sheet-label">Size of selected text</div>
        <div className="sheet-row" style={{ padding: 0 }}><span className="sp" />
          <button className="circ sm" aria-label="Smaller text" onClick={() => stepSize(-1)}><Minus size={18} /></button>
          <span className="stepval">{fmt.size || format.size} pt</span>
          <button className="circ sm" aria-label="Bigger text" onClick={() => stepSize(1)}><Plus size={18} /></button></div>
        <div className="sheet-label">Align</div>
        <div className="seg4">{([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight], ['justify', AlignJustify]] as const).map(([a, Icon]) =>
          <button key={a} className={fmt.align === a ? 'on' : ''} aria-label={'Align ' + a} onClick={() => setAlign(a)}><Icon size={20} /></button>)}</div>
        <div className="sheet-label">Text color</div>
        <div className="swatches">{textColors.map(c => <button key={c} aria-label={'Text color ' + c} className="swatch" style={{ background: c }} onClick={() => exec('foreColor', c)} />)}</div>
        <div className="sheet-label">Highlight</div>
        <div className="swatches">{highlights.map(c => <button key={c || 'none'} aria-label={c ? 'Highlight ' + c : 'No highlight'} className={'swatch' + (c ? '' : ' none')} style={{ background: c || '#fff' }} onClick={() => exec('hiliteColor', c || 'transparent')}>{!c && <X size={14} />}</button>)}</div>
      </div>
      <button className="btn d wide" onClick={close}>Done</button>
    </Sheet>}

    {sheet === 'insert' && <Sheet title="Insert" onClose={close}>
      <div className="sheet-card">
        <Item icon={<BookOpen size={20} />} title="Cite a source" sub="From this project’s Sources" on={() => setSheet('cite')} />
        <Item icon={<ImageIcon size={20} />} title="Picture or logo" sub="From your photos or files" on={() => openFile('insert')} />
        <Item icon={<SeparatorHorizontal size={20} />} title="Page break" sub="Start a new page" on={() => { setSheet(null); pageBreakAt() }} />
        <Item icon={<LinkIcon size={20} />} title="Link" on={() => { setLinkUrl('https://'); setSheet('link') }} />
        <Item icon={<Search size={20} />} title="Find and replace" on={() => setSheet('find')} />
      </div>
      <button className="btn wide" onClick={close}>Cancel</button>
    </Sheet>}

    {sheet === 'cite' && <Sheet title="Cite a source" onClose={close} hint="Tap a source to insert it in the text." action={<button className="circ sm" aria-label="Close" onClick={close}><X size={18} /></button>}>
      <div className="sheet-card">
        {sources.length === 0 && <p className="sheet-empty">No sources yet. Add one in this project’s Sources tab, then come back.</p>}
        {sources.map(s => <button key={s.id} className="cite-row" onClick={() => { setSheet(null); insertText(s.citation) }}>
          <span className="sp"><b>{s.title}</b><em>{s.citation}</em></span><Plus size={20} /></button>)}
      </div>
      {props.onAddSource && <button className="btn wide" onClick={() => { flushSave(); props.onAddSource?.() }}>Add a new source</button>}
    </Sheet>}

    {sheet === 'link' && <Sheet title="Link" onClose={close}>
      <div className="sheet-card pad">
        <label className="sheet-label" htmlFor="link-url">Web address</label>
        <input id="link-url" className="sheet-input" inputMode="url" autoCapitalize="none" autoCorrect="off" value={linkUrl} onChange={e => setLinkUrl(e.target.value)} />
        <p className="sheet-note">Select text first to turn it into a link. Only https:// links are kept.</p>
      </div>
      <button className="btn d wide" onClick={insertLink}>Add link</button>
    </Sheet>}

    {sheet === 'symbols' && <Sheet title="Symbol" onClose={close}>
      <div className="sheet-card pad"><div className="symbol-grid">{symbols.map(s => <button key={s} onClick={() => { setSheet(null); insertText(s) }}>{s}</button>)}</div></div>
    </Sheet>}

    {sheet === 'find' && <Sheet title="Find and replace" onClose={close}>
      <div className="sheet-card pad">
        <label className="sheet-label" htmlFor="find-t">Find</label>
        <input id="find-t" className="sheet-input" value={findText} onChange={e => setFindText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); findNext() } }} />
        <label className="sheet-label" htmlFor="rep-t">Replace with</label>
        <input id="rep-t" ref={replaceRef} className="sheet-input" value={replaceText} onChange={e => setReplaceText(e.target.value)} />
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn sp" onClick={() => { findNext() }}>Find next</button>
        <button className="btn sp" onClick={replaceOne}>Replace</button>
        <button className="btn d sp" onClick={replaceAll}>Replace all</button>
      </div>
    </Sheet>}

    {sheet === 'tools' && <Sheet title="All tools" tall onClose={close} action={<button className="circ sm" aria-label="Close" onClick={close}><X size={18} /></button>}>
      <div className="tools-scroll">
        <div className="sheet-label g">Text</div>
        <div className="tile-grid">
          <Tile label="Text font" glyph="Aa" on={() => setSheet('selfont')} />
          <Tile label="Bigger text" glyph="A+" on={() => stepSize(1)} />
          <Tile label="Smaller text" glyph="A-" on={() => stepSize(-1)} />
          <Tile label="Paper font" glyph="Aa" on={() => setSheet('font')} />
          <Tile label="Paper text size" glyph={String(format.size)} on={() => setSheet('size')} />
          <Tile label={painting ? 'Paste format' : 'Copy format'} icon={<Paintbrush size={22} />} on={() => { setSheet(null); if (painting) pasteFormat(); else copyFormat() }} />
          <Tile label="Superscript" icon={<Superscript size={22} />} on={() => { setSheet(null); exec('superscript') }} />
          <Tile label="Subscript" icon={<Subscript size={22} />} on={() => { setSheet(null); exec('subscript') }} />
          <Tile label="Change case" icon={<CaseSensitive size={22} />} on={() => setSheet('case')} />
          <Tile label="Highlight" icon={<Highlighter size={22} />} on={() => setSheet('text')} />
          <Tile label="Text color" icon={<Type size={22} />} on={() => setSheet('text')} />
          <Tile label="Clear format" icon={<RemoveFormatting size={22} />} on={() => { setSheet(null); clearFormat() }} />
        </div>
        <div className="sheet-label g">Paragraph</div>
        <div className="tile-grid">
          <Tile label="Align" icon={<AlignLeft size={22} />} on={() => setSheet('text')} />
          <Tile label="Line spacing" icon={<AlignJustify size={22} />} on={() => setSheet('line')} />
          <Tile label="Numbered list" icon={<ListOrdered size={22} />} on={() => { setSheet(null); exec('insertOrderedList') }} />
          <Tile label="Indent" icon={<IndentIncrease size={22} />} on={() => { setSheet(null); indent(1) }} />
          <Tile label="Outdent" icon={<IndentDecrease size={22} />} on={() => { setSheet(null); indent(-1) }} />
          <Tile label="Hanging indent" icon={<Hang size={22} />} on={() => { setSheet(null); hanging() }} />
          <Tile label="Bulleted list" icon={<List size={22} />} on={() => { setSheet(null); exec('insertUnorderedList') }} />
        </div>
        <div className="sheet-label g">Edit</div>
        <div className="tile-grid">
          <Tile label="Select all" icon={<TextSelect size={22} />} on={() => { setSheet(null); selectAll() }} />
          <Tile label="Copy" icon={<Copy size={22} />} on={() => { setSheet(null); clip('copy') }} />
          <Tile label="Cut" icon={<Scissors size={22} />} on={() => { setSheet(null); clip('cut') }} />
          <Tile label="Paste" icon={<ClipboardPaste size={22} />} on={() => { setSheet(null); void pastePlain() }} />
        </div>
        <div className="sheet-label g">Insert</div>
        <div className="tile-grid">
          <Tile label="Picture or logo" icon={<ImageIcon size={22} />} on={() => openFile('insert')} />
          <Tile label="Link" icon={<LinkIcon size={22} />} on={() => { setLinkUrl('https://'); setSheet('link') }} />
          <Tile label="Cite source" icon={<BookOpen size={22} />} on={() => setSheet('cite')} />
          <Tile label="Symbol" icon={<Omega size={22} />} on={() => setSheet('symbols')} />
          <Tile label="Today’s date" icon={<Calendar size={22} />} on={() => { setSheet(null); insertDate() }} />
        </div>
        <div className="sheet-label g">Page</div>
        <div className="tile-grid">
          <Tile label="Add page" icon={<FilePlus2 size={22} />} on={() => { setSheet(null); addPage() }} />
          <Tile label="Page break" icon={<SeparatorHorizontal size={22} />} on={() => { setSheet(null); pageBreakAt() }} />
          <Tile label="Page numbers" icon={<Hash size={22} />} on={() => setSheet('numbers')} />
          <Tile label="Pages" icon={<Copy size={22} />} on={openPages} />
          <Tile label="Margins" icon={<FileText size={22} />} on={() => setSheet('margins')} />
          <Tile label="Orientation" icon={<FileText size={22} style={{ transform: 'rotate(90deg)' }} />} on={() => setSheet('orient')} />
          <Tile label="Watermark" icon={<ImagePlus size={22} />} on={() => openFile('watermark')} />
          <Tile label="Paper size" icon={<FileText size={22} />} on={() => setSheet('paper')} />
        </div>
        <div className="sheet-label g">Review</div>
        <div className="tile-grid">
          <Tile label="Find and replace" icon={<Search size={22} />} on={() => setSheet('find')} />
          <Tile label={spell ? 'Spell check on' : 'Spell check'} icon={<SpellCheck size={22} />} on={() => { setSpell(s => !s); setSheet(null) }} />
          <Tile label="Word count" icon={<HashIcon size={22} />} on={() => setSheet('count')} />
          <Tile label="Read aloud" icon={<Volume2 size={22} />} on={() => { setSheet(null); readAloud() }} />
          <Tile label="Pictures" icon={<ImageIcon size={22} />} on={() => setSheet('pictures')} />
          <Tile label={zoom === 'phone' ? 'Page view' : 'Phone view'} icon={<ZoomIn size={22} />} on={() => { setZoom(z => z === 'phone' ? 'fit' : 'phone'); setSheet(null) }} />
        </div>
      </div>
    </Sheet>}

    {sheet === 'hf' && <Sheet title="Header and footer" onClose={() => setSheet('format')} action={<span className="mid">Every page</span>}>
      {(['header', 'footer'] as const).map(where => {
        const item = format[where]
        const patch = (next: Partial<HeaderFooter>) => {
          const merged = { text: item?.text ?? '', align: item?.align ?? (where === 'header' ? 'left' : 'center'), ...(item?.dist != null && { dist: item.dist }), ...next } as HeaderFooter
          setFormat({ [where]: merged.text.trim() ? merged : undefined })
        }
        const edge = item?.dist ?? Math.round((where === 'header' ? sides(format).t : sides(format).b) / 2 / 96 * 100) / 100
        return <div className="sheet-card pad" key={where}>
          <div className="sheet-label">{where === 'header' ? 'Header' : 'Footer'}</div>
          <input className="inp" maxLength={120} value={hfText[where] ?? item?.text ?? ''} placeholder={where === 'header' ? 'Example: Social Media and Study Habits' : 'Example: Page {page} of {pages}'}
            aria-label={where === 'header' ? 'Header text' : 'Footer text'} onChange={event => { setHfText(prev => ({ ...prev, [where]: event.target.value })); patch({ text: event.target.value }) }} />
          {item && <>
            <div className="seg" role="group" aria-label={where + ' alignment'} style={{ marginTop: 10 }}>{(['left', 'center', 'right'] as const).map(a =>
              <button key={a} className={item.align === a ? 'on' : ''} aria-pressed={item.align === a} onClick={() => patch({ align: a })}>{a[0].toUpperCase() + a.slice(1)}</button>)}</div>
            <div className="sheet-row" style={{ padding: '10px 0 0' }}><b>Distance from edge</b><span className="sp" />
              <button className="circ sm" aria-label={where + ' closer to edge'} disabled={edge <= 0.2} onClick={() => patch({ dist: Math.max(0.2, Math.round((edge - 0.1) * 100) / 100) })}><Minus size={18} /></button>
              <span className="stepval">{edge} in</span>
              <button className="circ sm" aria-label={where + ' farther from edge'} disabled={edge >= 1.5} onClick={() => patch({ dist: Math.min(1.5, Math.round((edge + 0.1) * 100) / 100) })}><Plus size={18} /></button></div></>}
        </div>
      })}
      <p className="sheet-note">Type {'{page}'} to show the page number and {'{pages}'} for the total. They show in Page view and in downloads. Page numbers are in Tools.</p>
      <button className="btn d wide" onClick={() => setSheet('format')}>Done</button>
    </Sheet>}
    {sheet === 'selfont' && <Choice title="Font for selected text" back={() => setSheet('tools')} options={fonts.map(f => [f, f] as [string, string])} value="" pick={v => { setSheet(null); exec('fontName', fontStack[v as keyof typeof fontStack]) }} />}
    {sheet === 'count' && (() => { const st = stats(); return <Sheet title="Word count" onClose={close}>
      <div className="sheet-card">{([['Words', st.words], ['Characters', st.chars], ['Characters without spaces', st.noSpaces], ['Paragraphs', st.paragraphs], ['Sentences', st.sentences], ['Reading time', st.minutes + ' min']] as const).map(([label, value]) =>
        <div className="sheet-row" key={label}><b>{label}</b><span className="sp" /><span className="mid">{typeof value === 'number' ? value.toLocaleString('en-US') : value}</span></div>)}</div>
      <button className="btn d wide" onClick={close}>Done</button></Sheet> })()}
    {sheet === 'size' && <Choice title="Size" back={() => setSheet('tools')} options={[8, 9, 10, 11, 12, 13, 14, 16].map(n => [String(n), n + ' pt'] as [string, string])} value={String(format.size)} pick={v => { setFormat({ size: Number(v) }); setSheet(null) }} />}

    {sheet === 'pictures' && <Sheet title="Pictures" onClose={close} hint="Tap a picture to move, resize or change its layer.">
      <div className="sheet-card">
        {images.length === 0 && <p className="sheet-empty">No pictures yet. Use Insert → Picture or logo.</p>}
        {images.map(i => <button key={i.id} className="pic-row" onClick={() => { setSheet(null); setSelected(i.id); const sc = scrollRef.current; if (sc && i.layer !== 'inline') sc.scrollTo({ top: pageTop(format, i.page) * scaleRef.current, behavior: 'smooth' }) }}>
          <img src={i.src} alt="" /><span className="sp"><b>{i.name}</b><em>{i.layer === 'behind' ? 'Behind text' : i.layer === 'front' ? 'In front of text' : 'In line with text'}</em></span><ChevronRight size={18} /></button>)}
      </div>
    </Sheet>}

    {sheet === 'layer' && activeImage && <Sheet title="Layer" onClose={close}>
      <div className="sheet-card">
        {([['inline', 'In line with text', 'Moves with the words'], ['behind', 'Behind text', 'Good for logos and watermarks'], ['front', 'In front of text', 'Covers the words below it']] as const).map(([k, t, s]) =>
          <button key={k} className="choice-row" onClick={() => changeLayer(activeImage.id, k)}><span className="sp"><b>{t}</b><em>{s}</em></span>{activeImage.layer === k && <Check size={20} />}</button>)}
      </div>
      <div className="sheet-card pad">
        <div className="sheet-label">Opacity <span className="mid">{Math.round(activeImage.opacity * 100)}%</span></div>
        <input type="range" min="10" max="100" value={Math.round(activeImage.opacity * 100)} aria-label="Opacity" onChange={e => { patchImage(activeImage.id, { opacity: Number(e.target.value) / 100 }) }} onPointerUp={() => { markDirty(); takeSnap() }} onKeyUp={() => { markDirty(); takeSnap() }} />
      </div>
      {activeImage.layer !== 'inline' && <div className="row" style={{ gap: 8 }}>
        <button className="btn sp" onClick={() => moveLayer(activeImage.id, 1)}>Bring forward</button>
        <button className="btn sp" onClick={() => moveLayer(activeImage.id, -1)}>Send backward</button>
      </div>}
      <button className="btn d wide" onClick={close}>Done</button>
    </Sheet>}

    {sheet === 'opacity' && activeImage && <Sheet title="Opacity" onClose={close}>
      <div className="sheet-card pad">
        <div className="sheet-label">Opacity <span className="mid">{Math.round(activeImage.opacity * 100)}%</span></div>
        <input type="range" min="10" max="100" value={Math.round(activeImage.opacity * 100)} aria-label="Opacity" onChange={e => patchImage(activeImage.id, { opacity: Number(e.target.value) / 100 })} onPointerUp={() => { markDirty(); takeSnap() }} onKeyUp={() => { markDirty(); takeSnap() }} />
      </div>
      <button className="btn d wide" onClick={close}>Done</button>
    </Sheet>}

    {sheet === 'crop' && activeImage && <Sheet title="Crop" onClose={close} hint="Drag the sliders to trim each edge.">
      <div className="sheet-card pad crop">
        <div className="crop-preview"><img src={activeImage.src} alt="" style={{ clipPath: `inset(${crop.t * 100}% ${crop.r * 100}% ${crop.b * 100}% ${crop.l * 100}%)` }} /></div>
        {([['l', 'Left'], ['t', 'Top'], ['r', 'Right'], ['b', 'Bottom']] as const).map(([k, label]) =>
          <label key={k} className="crop-row"><span>{label}</span><input type="range" min="0" max="45" value={Math.round(crop[k] * 100)} onChange={e => setCrop({ ...crop, [k]: Number(e.target.value) / 100 })} /></label>)}
      </div>
      <button className="btn d wide" onClick={() => void applyCrop()}>Apply crop</button>
    </Sheet>}

    {sheet === 'pages' && <Sheet title="Pages" tall onClose={close} action={<button className="circ sm" aria-label="Close" onClick={close}><X size={18} /></button>}>
      <div className="pages-grid">
        {Array.from({ length: pages }, (_, i) => {
          const { w, h } = pageSize(format)
          const k = 150 / w
          return <div key={i} className="page-card">
            <button className="thumb" style={{ width: 150, height: h * k }} aria-label={'Go to page ' + (i + 1)} onClick={() => { setSheet(null); scrollRef.current?.scrollTo({ top: i * (h + GAP) * scaleRef.current, behavior: 'smooth' }) }}>
              <div style={{ width: w, height: h, transform: `scale(${k})`, transformOrigin: '0 0', position: 'relative', overflow: 'hidden' }}>
                <div style={{ position: 'absolute', left: 0, top: -i * (h + GAP) }} dangerouslySetInnerHTML={{ __html: pageThumbs }} />
              </div>
            </button>
            <div className="row" style={{ gap: 6 }}><span className="sp">Page {i + 1}</span>
              <button className="circ sm" aria-label={'Delete page ' + (i + 1)} disabled={pages < 2} onClick={() => deletePage(i)}><Trash2 size={16} /></button></div>
          </div>
        })}
        <button className="page-card add" onClick={() => { setSheet(null); addPage() }}><span className="thumb add"><Plus size={26} /></span>Add page</button>
      </div>
    </Sheet>}
    <span hidden>{defaultPaper.font}</span>
  </div>
}

function Btn({ label, on, children, active }: { label: string; on: () => void; children: ReactNode; active?: boolean }) {
  return <button className={'dock-btn' + (active ? ' on' : '')} aria-label={label} aria-pressed={active} onClick={on}>{children}</button>
}
function Row({ label, value, on }: { label: string; value: string; on: () => void }) {
  return <button className="sheet-row" onClick={on}><b>{label}</b><span className="sp" /><span className="mid">{value}</span><ChevronRight size={20} className="mid" /></button>
}
function Item({ icon, title, sub, on }: { icon: ReactNode; title: string; sub?: string; on: () => void }) {
  return <button className="item-row" onClick={on}><span className="ico">{icon}</span><span className="sp"><b>{title}</b>{sub && <em>{sub}</em>}</span></button>
}
function Tile({ label, icon, glyph, on }: { label: string; icon?: ReactNode; glyph?: string; on: () => void }) {
  return <button className="tile" onClick={on}>{glyph ? <span className="glyph">{glyph}</span> : icon}<span>{label}</span></button>
}
function Choice({ title, options, value, pick, back }: { title: string; options: [string, string][]; value: string; pick: (v: string) => void; back: () => void }) {
  return <Sheet title={title} onClose={back}>
    <div className="sheet-card">
      {options.map(([v, label]) => <button key={v} className="choice-row" onClick={() => pick(v)}><b>{label}</b><span className="sp" />{value === v && <Check size={20} />}</button>)}
    </div>
  </Sheet>
}
