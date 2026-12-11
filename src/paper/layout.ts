import type { PaperFormat } from '../data'
import { GAP, LINE_FACTOR, pageSize, paperRatio, sides } from './model'

const BLOCKS = 'p,h1,h2,h3,li'

type Mark = { block: number; offset: number }
type Saved = { a: Mark; f: Mark } | null

const isBlock = (el: Element | null): el is HTMLElement => !!el && /^(P|H1|H2|H3|LI)$/.test(el.tagName)

function blockOf(node: Node | null, root: HTMLElement): HTMLElement | null {
  let n: Node | null = node
  while (n && n !== root) {
    if (n instanceof HTMLElement && isBlock(n)) return n
    n = n.parentNode
  }
  return null
}

const skipGaps = (el: Element | null, dir: 'previousElementSibling' | 'nextElementSibling') => {
  let n = el ? el[dir] : null
  while (n && n.classList.contains('pgap')) n = n[dir]
  return n
}

function textLength(el: Element) { return (el.textContent ?? '').length }

function mark(node: Node, offset: number, root: HTMLElement): Mark | null {
  const block = blockOf(node, root)
  if (!block) return null
  let before = 0
  let start: HTMLElement = block
  for (;;) {
    const prev = skipGaps(start, 'previousElementSibling')
    if (!start.hasAttribute('data-cont') || !isBlock(prev) || prev.tagName !== start.tagName) break
    start = prev as HTMLElement
    before += textLength(start)
  }
  const range = document.createRange()
  range.setStart(block, 0)
  try { range.setEnd(node, offset) } catch { return null }
  const within = range.toString().length
  const all = Array.from(root.querySelectorAll<HTMLElement>(BLOCKS)).filter(b => !b.hasAttribute('data-cont'))
  const index = all.indexOf(start)
  return index < 0 ? null : { block: index, offset: before + within }
}

export function saveSelection(root: HTMLElement): Saved {
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount || !sel.anchorNode || !sel.focusNode) return null
  if (!root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) return null
  const a = mark(sel.anchorNode, sel.anchorOffset, root)
  const f = mark(sel.focusNode, sel.focusOffset, root)
  return a && f ? { a, f } : null
}

function locate(root: HTMLElement, at: Mark): { node: Node; offset: number } | null {
  const all = Array.from(root.querySelectorAll<HTMLElement>(BLOCKS)).filter(b => !b.hasAttribute('data-cont'))
  let block: HTMLElement | undefined = all[Math.min(at.block, all.length - 1)]
  if (!block) return null
  let left = at.offset
  for (;;) {
    const next = skipGaps(block, 'nextElementSibling') as HTMLElement | null
    const length = textLength(block)
    if (left > length && next && next.hasAttribute('data-cont') && next.tagName === block.tagName) {
      left -= length
      block = next
      continue
    }
    break
  }
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  let last: Text | null = null
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    last = node
    if (left <= node.length) return { node, offset: left }
    left -= node.length
  }
  return last ? { node: last, offset: last.length } : { node: block, offset: 0 }
}

export function restoreSelection(root: HTMLElement, saved: Saved) {
  if (!saved) return
  const a = locate(root, saved.a)
  const f = locate(root, saved.f)
  if (!a || !f) return
  const sel = window.getSelection()
  if (!sel) return
  try {
    sel.setBaseAndExtent(a.node, a.offset, f.node, f.offset)
  } catch { /* selection no longer valid */ }
}

export function lineHeightPx(format: PaperFormat) { return format.size * (96 / 72) * format.line * LINE_FACTOR }

function textNodes(el: Element) {
  const out: Text[] = []
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text)
  return out
}

function splitAt(block: HTMLElement, nodes: Text[], k: number) {
  let left = k
  let target = nodes[nodes.length - 1]
  let offset = target.length
  for (const node of nodes) {
    if (left <= node.length) { target = node; offset = left; break }
    left -= node.length
  }
  const range = document.createRange()
  range.setStart(target, offset)
  range.setEndAfter(block.lastChild ?? target)
  const tail = range.extractContents()
  const next = block.cloneNode(false) as HTMLElement
  next.removeAttribute('data-more')
  next.setAttribute('data-cont', '1')
  next.append(tail)
  if (!next.firstChild) next.append(document.createElement('br'))
  block.setAttribute('data-more', '1')
  block.after(next)
  return next
}

/** Removes page gaps and re-joins paragraphs that were split across pages. */
export function clearLayout(root: HTMLElement) {
  root.querySelectorAll('.pgap').forEach(gap => gap.remove())
  root.querySelectorAll<HTMLElement>('[data-cont]').forEach(el => {
    const prev = el.previousElementSibling
    if (prev && prev.tagName === el.tagName) {
      while (el.firstChild) prev.append(el.firstChild)
      el.remove()
    } else el.removeAttribute('data-cont')
  })
  root.querySelectorAll('[data-more]').forEach(el => el.removeAttribute('data-more'))
  root.normalize()
}

/** Lays the document out on pages: returns number of pages. */
export function layoutPages(root: HTMLElement, format: PaperFormat): number {
  const { h: ph } = pageSize(format)
  const mg = sides(format)
  const m = mg.t
  const stride = ph + GAP
  const rootBox = root.getBoundingClientRect()
  const scale = root.offsetWidth ? rootBox.width / root.offsetWidth || 1 : 1
  const y = (value: number) => (value - root.getBoundingClientRect().top) / scale

  clearLayout(root)

  const gapEl = (height: number) => {
    const gap = document.createElement('div')
    gap.className = 'pgap'
    gap.contentEditable = 'false'
    gap.style.height = Math.max(0, height) + 'px'
    return gap
  }
  const pageOf = (top: number) => Math.max(0, Math.floor((top - m + 0.5) / stride))
  const lh = lineHeightPx(format)

  const queue: HTMLElement[] = []
  const gather = () => {
    queue.length = 0
    for (const child of Array.from(root.children) as HTMLElement[]) {
      if (child.classList.contains('pb')) queue.push(child)
      else if (child.tagName === 'UL' || child.tagName === 'OL') queue.push(...(Array.from(child.children) as HTMLElement[]).filter(isBlock))
      else if (isBlock(child)) queue.push(child)
    }
  }
  gather()
  // Phone view: text flows on one long sheet, but a page break ends a whole paper and starts another one.
  const sheetH = format.view ? format.view * paperRatio(format) : 0
  const band = 44
  let segStart = 0
  let breaks = 0

  let guard = 0
  let i = 0
  while (i < queue.length && guard++ < 4000) {
    const b = queue[i]
    const box = b.getBoundingClientRect()
    const top = y(box.top)
    const bottom = y(box.bottom)
    const p = pageOf(top)
    const limit = p * stride + ph - mg.b
    const nextTop = (p + 1) * stride + m

    if (b.classList.contains('pb')) {
      if (format.view) {
        const filler = Math.max(mg.b, sheetH - (top - segStart))
        b.style.height = Math.round(filler + band) + 'px'
        segStart = y(b.getBoundingClientRect().bottom)
        breaks++
        i++
        continue
      }
      b.style.height = Math.max(1, nextTop - top) + 'px'
      i++
      continue
    }

    if (bottom <= limit + 0.5) {
      if (/^H[1-3]$/.test(b.tagName) && queue[i + 1] && !queue[i + 1].classList.contains('pb')) {
        const nb = queue[i + 1].getBoundingClientRect()
        const first = Math.min(y(nb.bottom), y(nb.top) + lh)
        if (first > limit + 0.5 && top > p * stride + m + 1) {
          b.before(gapEl(nextTop - top))
          continue
        }
      }
      i++
      continue
    }

    const atTop = top <= p * stride + m + 1
    if (b.tagName === 'P' && top + lh <= limit + 0.5 && textLength(b) > 1) {
      const nodes = textNodes(b)
      const total = nodes.reduce((sum, n) => sum + n.length, 0)
      const range = document.createRange()
      const fits = (k: number) => {
        let left = k
        let end: Text = nodes[0]
        let endOffset = 0
        for (const node of nodes) {
          end = node
          if (left <= node.length) { endOffset = left; break }
          left -= node.length
          endOffset = node.length
        }
        range.setStart(nodes[0], 0)
        range.setEnd(end, endOffset)
        const rects = range.getClientRects()
        let max = -Infinity
        for (const r of Array.from(rects)) max = Math.max(max, y(r.bottom))
        return max <= limit + 0.5
      }
      let lo = 0
      let hi = total - 1
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (fits(mid)) lo = mid
        else hi = mid - 1
      }
      if (lo >= 1) {
        const next = splitAt(b, nodes, lo)
        const frag = b.getBoundingClientRect()
        b.after(gapEl(nextTop - y(frag.bottom)))
        queue.splice(i + 1, 0, next)
        i++
        continue
      }
    }
    if (atTop) { i++; continue }
    b.before(gapEl(nextTop - top))
    // re-measure the same block on the next page
  }

  if (format.view) {
    const lastBox = queue.length ? queue[queue.length - 1].getBoundingClientRect() : null
    const used = lastBox ? y(lastBox.bottom) - segStart : 0
    if (breaks) root.style.setProperty('--tail', Math.max(0, Math.round(sheetH - used - mg.b)) + 'px')
    else root.style.removeProperty('--tail')
  }
  for (const block of queue) {
    block.setAttribute('data-page', String(pageOf(y(block.getBoundingClientRect().top))))
  }
  const last = root.lastElementChild
  const end = last ? y(last.getBoundingClientRect().bottom) : m
  return Math.max(1, Math.floor((end - m - 1) / stride) + 1)
}
