import { useCallback, useEffect, useRef, useState } from 'react'
import { defaultPaper, setWriting, stopWriting, syncLive, watchLive, type LiveWriter } from '../data'
import type { EditorApi } from './PaperEditor'
import { mergeBlocks } from './merge'
import { IMAGE_BUDGET, imagesSize, normalizeFormat, parseDoc, type PaperImage } from './model'

/** Splits saved paper HTML into its top-level blocks. */
export function splitBlocks(html: string): string[] {
  const root = document.createElement('div')
  root.innerHTML = html
  return Array.from(root.children).map(el => el.outerHTML)
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((item, k) => item === b[k])
const sameImages = (a: PaperImage[], b: PaperImage[]) => JSON.stringify(a) === JSON.stringify(b)

/** Pictures are merged by id: a picture someone removed stays removed, new pictures from both people are kept. */
export function mergeImages(base: PaperImage[], mine: PaperImage[], theirs: PaperImage[]): PaperImage[] {
  const had = new Map(base.map(image => [image.id, JSON.stringify(image)]))
  const mineMap = new Map(mine.map(image => [image.id, image]))
  const theirMap = new Map(theirs.map(image => [image.id, image]))
  const out: PaperImage[] = []
  const seen = new Set<string>()
  const add = (image: PaperImage) => { if (!seen.has(image.id)) { seen.add(image.id); out.push(image) } }
  for (const image of mine) {
    const other = theirMap.get(image.id)
    if (had.has(image.id) && !other) continue // they removed it
    if (other && had.get(image.id) === JSON.stringify(image)) add(other) // I didn't touch it: take their version
    else add(image)
  }
  for (const image of theirs) {
    if (mineMap.has(image.id)) continue
    if (had.has(image.id)) continue // I removed it
    add(image)
  }
  return imagesSize(out) > IMAGE_BUDGET + 200_000 ? mine : out
}

export type LiveStatus = 'idle' | 'syncing' | 'offline'

type Options = {
  project: string; part: string; uid: string; name: string; enabled: boolean
  /** The shared draft the editor was opened with, if there was one. */
  seed: { rev: number; html: string; images: PaperImage[] } | null
}

/** Keeps the editor and the shared draft of a part in step so two or three people can write at the same time. */
export function useLive(o: Options) {
  const apiRef = useRef<EditorApi | null>(null)
  const st = useRef({
    base: o.seed ? splitBlocks(o.seed.html) : (null as string[] | null),
    images: o.seed?.images ?? ([] as PaperImage[]),
    rev: o.seed?.rev ?? 0, remoteRev: o.seed?.rev ?? 0,
    busy: false, again: false, timer: 0, retry: 0,
    pending: null as { html: string; images: PaperImage[] } | null,
    caret: -2, beat: 0, alive: true,
  })
  const [writers, setWriters] = useState<LiveWriter[]>([])
  const [status, setStatus] = useState<LiveStatus>('idle')
  const [notice, setNotice] = useState('')
  const optionsRef = useRef(o)
  optionsRef.current = o

  const reconcile = useCallback(async () => {
    const s = st.current
    const opt = optionsRef.current
    if (!opt.enabled) return
    if (s.busy) { s.again = true; return }
    s.busy = true
    try {
      do {
        s.again = false
        const api = apiRef.current
        const read = api ? api.read() : s.pending ? { html: s.pending.html, images: s.pending.images, caret: -1 } : null
        if (!read) break
        const mine = splitBlocks(read.html)
        if (s.base && sameList(mine, s.base) && sameImages(read.images, s.images) && s.remoteRev === s.rev) break
        const out: { blocks?: string[]; origin?: number[]; conflicts?: number; images?: PaperImage[] } = {}
        setStatus('syncing')
        const saved = await syncLive(opt.project, opt.part, opt.uid, remote => {
          if (!remote) {
            out.blocks = mine; out.origin = mine.map((_, k) => k); out.conflicts = 0; out.images = read.images
            return JSON.stringify({ v: 1, html: mine.join(''), images: read.images, format: defaultPaper })
          }
          const theirs = parseDoc(remote.doc, '', normalizeFormat(undefined))
          const theirBlocks = splitBlocks(theirs.html)
          const merged = mergeBlocks(s.base ?? [], mine, theirBlocks)
          const images = mergeImages(s.images, read.images, theirs.images)
          out.blocks = merged.blocks; out.origin = merged.origin; out.conflicts = merged.conflicts; out.images = images
          if (sameList(merged.blocks, theirBlocks) && sameImages(images, theirs.images)) return null
          return JSON.stringify({ v: 1, html: merged.blocks.join(''), images, format: theirs.format })
        })
        if (!saved || !out.blocks || !out.origin || !out.images) break
        s.rev = saved.rev
        s.remoteRev = Math.max(s.remoteRev, saved.rev)
        let applied = true
        if (!sameList(out.blocks, mine) || !sameImages(out.images, read.images)) {
          const origin = out.origin
          applied = api ? api.write({ html: out.blocks.join(''), images: out.images }, read.html, old => origin.indexOf(old)) : true
        }
        if (applied) {
          s.base = out.blocks; s.images = out.images
          if (out.conflicts) setNotice('You and a co-author changed the same paragraph. Both versions are kept, so delete the one you don’t need.')
        } else s.again = true
        setStatus('idle')
      } while (s.again && s.alive)
    } catch {
      setStatus('offline')
      window.clearTimeout(s.retry)
      s.retry = window.setTimeout(() => { void reconcile() }, 6000)
    } finally { s.busy = false }
  }, [])

  const soon = useCallback((ms: number) => {
    window.clearTimeout(st.current.timer)
    st.current.timer = window.setTimeout(() => { void reconcile() }, ms)
  }, [])

  // Remote changes and who else is writing.
  useEffect(() => {
    if (!o.enabled) return
    return watchLive(o.project, o.part, (state, list) => {
      const fresh = Date.now() - 30_000
      setWriters(list.filter(item => item.id !== o.uid && item.at > fresh))
      if (state && state.rev > st.current.remoteRev) { st.current.remoteRev = state.rev; soon(250) }
    }, () => setStatus('offline'))
  }, [o.enabled, o.project, o.part, o.uid, soon])

  // Let the others see that I'm here and which paragraph I'm in.
  useEffect(() => {
    if (!o.enabled) return
    const s = st.current
    const beat = (force: boolean) => {
      const caret = apiRef.current?.read().caret ?? -1
      if (!force && caret === s.caret && Date.now() - s.beat < 10_000) return
      s.caret = caret; s.beat = Date.now()
      void setWriting(o.project, o.part, o.uid, o.name, Math.max(0, caret)).catch(() => undefined)
    }
    beat(true)
    const timer = window.setInterval(() => beat(false), 3000)
    const online = () => { void reconcile() }
    window.addEventListener('online', online)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', online)
      void stopWriting(o.project, o.part, o.uid).catch(() => undefined)
    }
  }, [o.enabled, o.project, o.part, o.uid, o.name, reconcile])

  useEffect(() => {
    const s = st.current
    s.alive = true
    return () => { s.alive = false; window.clearTimeout(s.timer); window.clearTimeout(s.retry); apiRef.current = null; void reconcile() }
  }, [reconcile])

  return {
    writers, status, notice, clearNotice: () => setNotice(''),
    bind: useCallback((api: EditorApi | null) => { apiRef.current = api; if (api) soon(500) }, [soon]),
    /** Call with each saved draft so the last text still reaches the group after the editor closes. */
    changed: useCallback((doc: string) => {
      const parsed = parseDoc(doc, '', normalizeFormat(undefined))
      st.current.pending = { html: parsed.html, images: parsed.images }
      if (st.current.alive) soon(2000)
      else void reconcile()
    }, [soon, reconcile]),
  }
}
