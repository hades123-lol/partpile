import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode, type RefObject } from 'react'
import type { PaperFormat } from '../data'
import { layoutPages } from './layout'
import { GAP, LINE_FACTOR, fillTokens, fontStack, hfCollides, pageSize, pageTop, sanitizeHtml, sides, totalHeight, type PaperImage } from './model'
import './paper.css'

export type Zoom = 'phone' | 'fit' | '100'

/** Width of the box the paper sits in. */
export function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setWidth(el.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/** The format used on screen: in phone view the paper becomes one long, screen-wide page with comfortable margins. */
export function viewFormat(format: PaperFormat, zoom: Zoom, available: number): PaperFormat {
  if (zoom !== 'phone' || available < 200) return format
  return { ...format, view: Math.floor(available), margin: 0.17, sides: undefined, header: undefined, footer: undefined, numbers: 'none', line: Math.min(format.line, 1.5), after: Math.min(format.after, 6) }
}

export function useFitScale(ref: RefObject<HTMLElement | null>, width: number, zoom: Zoom) {
  const [scale, setScale] = useState(0.45)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const available = el.clientWidth
      if (available > 0) setScale(zoom === '100' || zoom === 'phone' ? 1 : Math.min(1.4, Math.max(0.2, available / width)))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, width, zoom])
  return scale
}

export function rootStyle(format: PaperFormat): CSSProperties {
  const m = sides(format)
  const { w } = pageSize(format)
  return {
    width: w, padding: `${m.t}px ${m.r}px ${m.b}px ${m.l}px`,
    fontFamily: fontStack[format.font], fontSize: format.size + 'pt', lineHeight: format.line * LINE_FACTOR,
    ['--ml' as string]: m.l + 'px', ['--mr' as string]: m.r + 'px',
    ['--after' as string]: format.after * (96 / 72) + 'px',
    ['--indent' as string]: format.indent ? '48px' : '0px',
  }
}

export function imageBox(image: PaperImage, format: PaperFormat): CSSProperties {
  return {
    position: 'absolute', left: image.x, top: pageTop(format, image.page) + image.y,
    width: image.w, height: image.h, opacity: image.opacity,
  }
}

type FrameProps = {
  format: PaperFormat; pages: number; scale: number; images: PaperImage[]
  rootRef: RefObject<HTMLDivElement | null>; editable: boolean
  selectedId?: string | null
  onPickImage?: (id: string) => void
  onImageDown?: (event: RPointerEvent<HTMLElement>, image: PaperImage) => void
  rootProps?: Record<string, unknown>
  overlay?: ReactNode
  spell?: boolean
}

/** The stack of white sheets, picture layers and the text itself. */
export function PaperFrame(p: FrameProps) {
  const { format, pages, scale } = p
  const phone = !!format.view
  const [rootH, setRootH] = useState(400)
  useEffect(() => {
    const root = p.rootRef.current
    if (!phone || !root) return
    const update = () => setRootH(root.offsetHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(root)
    return () => observer.disconnect()
  }, [phone, p.rootRef])
  const { w, h: pageH } = pageSize(format)
  const h = phone ? Math.max(rootH, p.editable ? 320 : 120) : pageH
  const m = sides(format)
  const total = phone ? h : totalHeight(format, pages)
  const numberStyle = (): CSSProperties => format.numbers === 'bottom-center'
    ? { bottom: (format.footer?.dist != null ? format.footer.dist * 96 : m.b / 2 - 8), left: 0, right: 0, textAlign: 'center' }
    : { top: (format.header?.dist != null ? format.header.dist * 96 : m.t / 2 - 8), right: m.r }
  const layer = (name: 'behind' | 'front') => (
    <div className={'paper-layer ' + name} style={{ width: w, height: total }}>
      {p.images.filter(image => image.layer === name).map(image => (
        <div key={image.id} className={'paper-img' + (p.selectedId === image.id ? ' on' : '')} data-id={image.id}
          style={{ ...imageBox(image, format), backgroundImage: `url(${image.src})`, backgroundSize: '100% 100%' }}
          onPointerDown={event => p.onImageDown?.(event, image)}
          onClick={() => p.onPickImage?.(image.id)} role="img" aria-label={image.name} />
      ))}
    </div>
  )
  return (
    <div className="paper-holder" style={{ width: w * scale, height: total * scale }}>
      <div className="paper-wrap" style={{ width: w, height: total, transform: `scale(${scale})` }}>
        {Array.from({ length: phone ? 1 : pages }, (_, i) => (
          <div className="paper-sheet" key={i} style={{ top: i * (h + GAP), width: w, height: h }}>
            {(['header', 'footer'] as const).map(where => {
              const item = format[where]
              if (!item) return null
              const lift = hfCollides(format, where) ? format.size * 1.333 * 1.6 : 0
              const edge = item.dist != null ? item.dist * 96 : (where === 'header' ? m.t : m.b) / 2 - 8
              const place: CSSProperties = where === 'header' ? { top: edge + lift } : { bottom: edge + lift }
              const across: CSSProperties = item.align === 'left' ? { left: m.l, textAlign: 'left' } : item.align === 'right' ? { right: m.r, textAlign: 'right' } : { left: m.l, right: m.r, textAlign: 'center' }
              return <span key={where} className="paper-num paper-hf" style={{ ...place, ...across, fontFamily: fontStack[format.font], fontSize: format.size + 'pt' }}>{fillTokens(item.text, i + 1, pages)}</span>
            })}
            {format.numbers !== 'none' && <span className="paper-num" style={{ ...numberStyle(), fontFamily: fontStack[format.font], fontSize: format.size + 'pt' }}>{i + 1}</span>}
          </div>
        ))}
        {!phone && layer('behind')}
        <div ref={p.rootRef} className={'paper-root' + (phone ? ' phone' : '')} style={{ ...rootStyle(format), minHeight: phone ? (p.editable ? '55vh' : 120) : total }}
          contentEditable={p.editable} suppressContentEditableWarning spellCheck={p.spell ?? false}
          role={p.editable ? 'textbox' : 'document'} aria-multiline="true" aria-label="Paper"
          data-gramm="false" {...p.rootProps} />
        {!phone && layer('front')}
        {p.overlay}
      </div>
    </div>
  )
}

/** Puts picture sources on inline pictures and runs the page layout. */
export function syncInline(root: HTMLElement, images: PaperImage[]) {
  root.querySelectorAll<HTMLImageElement>('img[data-img]').forEach(img => {
    const image = images.find(item => item.id === img.getAttribute('data-img'))
    if (!image) { img.remove(); return }
    if (img.getAttribute('src') !== image.src) img.setAttribute('src', image.src)
    img.alt = image.name
    img.draggable = false
    img.style.width = image.w + 'px'
    img.style.height = image.h + 'px'
    img.style.opacity = String(image.opacity)
  })
}

/** Read-only paper used for drafts, revisions and what reviewers see. */
/** Paragraph groups in the same order as plainText(): continuation fragments belong to the paragraph before them. */
function paragraphs(root: HTMLElement) {
  const out: HTMLElement[][] = []
  root.querySelectorAll<HTMLElement>('p,h1,h2,h3,li').forEach(el => {
    if (el.hasAttribute('data-cont')) { out.at(-1)?.push(el); return }
    if ((el.textContent ?? '').trim()) out.push([el])
  })
  return out
}

export function PaperView({ html, images, format, zoom: startZoom = 'phone', toggle = true, onPages, onPick, picked }: {
  toggle?: boolean
  html: string; images: PaperImage[]; format: PaperFormat; zoom?: Zoom; onPages?: (pages: number) => void
  onPick?: (index: number) => void; picked?: number
}) {
  const pickedRef = useRef(picked)
  pickedRef.current = picked
  const box = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState(1)
  const [zoom, setZoom] = useState<Zoom>(startZoom)
  const avail = useWidth(box)
  const shown = useMemo(() => viewFormat(format, zoom, avail), [format, zoom, avail])
  const { w } = pageSize(shown)
  const scale = useFitScale(box, w, zoom)
  const run = useCallback(() => {
    const root = rootRef.current
    if (!root) return
    root.innerHTML = sanitizeHtml(html)
    syncInline(root, images)
    const count = layoutPages(root, shown)
    setPages(count)
    onPages?.(count)
    if (pickedRef.current !== undefined) paragraphs(root)[pickedRef.current]?.forEach(el => el.setAttribute('data-picked', '1'))
  }, [html, images, shown, onPages])
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    root.querySelectorAll('[data-picked]').forEach(el => el.removeAttribute('data-picked'))
    if (picked !== undefined) paragraphs(root)[picked]?.forEach(el => el.setAttribute('data-picked', '1'))
  }, [picked, html])
  useLayoutEffect(() => { run() }, [run])
  useEffect(() => {
    const pending = document.fonts?.ready
    if (pending) void pending.then(run)
    const root = rootRef.current
    if (!root) return
    const imgs = Array.from(root.querySelectorAll('img'))
    imgs.forEach(img => img.addEventListener('load', run, { once: true }))
  }, [run])
  useLayoutEffect(() => {
    const root = rootRef.current
    if (root) setPages(layoutPages(root, shown))
  }, [scale, shown])
  return <div className="paper-view" ref={box} onClick={onPick ? event => {
    const root = rootRef.current
    const hit = (event.target as HTMLElement).closest<HTMLElement>('p,h1,h2,h3,li')
    if (!root || !hit || !root.contains(hit)) return
    const index = paragraphs(root).findIndex(group => group.includes(hit))
    if (index >= 0) onPick(index)
  } : undefined}>
    {toggle && startZoom === 'phone' && <button type="button" className="view-toggle" onClick={event => { event.stopPropagation(); setZoom(z => z === 'phone' ? 'fit' : 'phone') }}>{zoom === 'phone' ? 'Page view' : 'Phone view'}</button>}
    <PaperFrame format={shown} pages={pages} scale={scale} images={images} rootRef={rootRef} editable={false} />
  </div>
}
