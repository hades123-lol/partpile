import { diffArrays } from 'diff'

/** Block-level three-way merge used for co-writing. Blocks are the top-level paragraphs, headings and lists. */
export type Merged = { blocks: string[]; origin: number[]; conflicts: number }

type Hunk = { start: number; end: number; items: string[]; first: number }

/** The changes that turn `base` into `next`, as replaced ranges of `base`. */
function hunks(base: string[], next: string[]): { list: Hunk[]; kept: number[] } {
  const list: Hunk[] = []
  const kept: number[] = new Array(base.length).fill(-1)
  let b = 0
  let n = 0
  let open: Hunk | null = null
  for (const part of diffArrays(base, next)) {
    const count = part.count ?? part.value.length
    if (part.added) {
      open ??= { start: b, end: b, items: [], first: n }
      open.items.push(...part.value)
      n += count
    } else if (part.removed) {
      open ??= { start: b, end: b, items: [], first: n }
      open.end = b + count
      b += count
    } else {
      if (open) { list.push(open); open = null }
      for (let k = 0; k < count; k++) kept[b + k] = n + k
      b += count
      n += count
    }
  }
  if (open) list.push(open)
  return { list, kept }
}

const tokens = (html: string) => html.split(/(<[^>]+>|\s+)/).filter(Boolean)

/** Word-level merge of one paragraph; null when both people changed the same words. */
function mergeWords(base: string, mine: string, theirs: string): string | null {
  const merged = mergeBlocks(tokens(base), tokens(mine), tokens(theirs), false)
  return merged.conflicts === 0 ? merged.blocks.join('') : null
}

/**
 * Keeps both people's changes. When both changed the same blocks differently, both versions stay
 * (yours first) so nothing anyone wrote is lost; `conflicts` counts those places.
 * `origin[i]` is the index in `mine` of the block that merged block i descends from (so a caret can follow it), or -1 when it is new.
 */
export function mergeBlocks(base: string[], mine: string[], theirs: string[], byWord = true): Merged {
  const a = hunks(base, mine)
  const b = hunks(base, theirs)
  const blocks: string[] = []
  const origin: number[] = []
  let conflicts = 0
  let pos = 0
  let i = 0
  let j = 0
  const copyBase = (to: number) => {
    for (; pos < to; pos++) { blocks.push(base[pos]); origin.push(a.kept[pos]) }
  }
  const push = (items: string[], first: number) => items.forEach((item, k) => { blocks.push(item); origin.push(first < 0 ? -1 : first + k) })
  while (i < a.list.length || j < b.list.length) {
    const ha = a.list[i]
    const hb = b.list[j]
    const touches = ha && hb && (ha.start < hb.end && hb.start < ha.end || ha.start === hb.start)
    if (ha && (!hb || (!touches && ha.start <= hb.start))) { copyBase(ha.start); push(ha.items, ha.first); pos = ha.end; i++; continue }
    if (hb && (!ha || (!touches && hb.start < ha.start))) { copyBase(hb.start); hb.items.forEach((item, k) => { blocks.push(item); origin.push(k < hb.end - hb.start ? a.kept[hb.start + k] : -1) }); pos = hb.end; j++; continue }
    // Both sides changed overlapping blocks: grow the region until no other change touches it.
    let start = Math.min(ha.start, hb.start)
    let end = Math.max(ha.end, hb.end)
    const usedA: Hunk[] = [ha]
    const usedB: Hunk[] = [hb]
    i++; j++
    for (let grew = true; grew;) {
      grew = false
      while (i < a.list.length && (a.list[i].start < end || a.list[i].start === start)) { usedA.push(a.list[i]); end = Math.max(end, a.list[i].end); i++; grew = true }
      while (j < b.list.length && (b.list[j].start < end || b.list[j].start === start)) { usedB.push(b.list[j]); end = Math.max(end, b.list[j].end); j++; grew = true }
    }
    const build = (used: Hunk[]) => {
      const out: { text: string; at: number }[] = []
      let p = start
      for (const h of used) {
        for (; p < h.start; p++) out.push({ text: base[p], at: -2 })
        h.items.forEach((item, k) => out.push({ text: item, at: k }))
        p = Math.max(p, h.end)
      }
      for (; p < end; p++) out.push({ text: base[p], at: -2 })
      return out
    }
    copyBase(start)
    const mineSeg = build(usedA)
    const theirSeg = build(usedB)
    const same = mineSeg.length === theirSeg.length && mineSeg.every((item, k) => item.text === theirSeg[k].text)
    // Origin for blocks of `mine`: hunks carry the index of their first item in `mine`.
    const mineIndex = (seg: { text: string; at: number }[]) => {
      let h = 0
      let k = 0
      return seg.map(item => {
        if (item.at === -2) return -2
        while (h < usedA.length && k >= usedA[h].items.length) { h++; k = 0 }
        const index = usedA[h].first + k
        k++
        return index
      })
    }
    const mineOrigin = mineIndex(mineSeg)
    // Blocks that stayed as in base keep their place in `mine` through the kept map.
    let p = start
    const keptOrigin = mineSeg.map((item, k) => {
      if (mineOrigin[k] !== -2) return mineOrigin[k]
      while (p < end && base[p] !== item.text) p++
      const found = p < end ? a.kept[p] : -1
      p++
      return found
    })
    // Two people typing in the same paragraph: merge it word by word before giving up and keeping both.
    const wordMerge = byWord && !same && end - start === 1 && mineSeg.length === 1 && theirSeg.length === 1 ? mergeWords(base[start], mineSeg[0].text, theirSeg[0].text) : null
    if (wordMerge) {
      blocks.push(wordMerge); origin.push(keptOrigin[0])
    } else if (same) {
      mineSeg.forEach((item, k) => { blocks.push(item.text); origin.push(keptOrigin[k]) })
    } else if (start === end) {
      // Both people added something at the very same place: keep both, in an order every device agrees on.
      const ours = mineSeg.map((item, k) => ({ text: item.text, origin: keptOrigin[k] }))
      const theirsList = theirSeg.map(item => ({ text: item.text, origin: -1 }))
      const first = ours.map(item => item.text).join('') <= theirsList.map(item => item.text).join('') ? [ours, theirsList] : [theirsList, ours]
      for (const group of first) for (const item of group) { blocks.push(item.text); origin.push(item.origin) }
    } else {
      conflicts++
      mineSeg.forEach((item, k) => { blocks.push(item.text); origin.push(keptOrigin[k]) })
      for (const item of theirSeg) {
        if (mineSeg.some(m => m.text === item.text)) continue
        blocks.push(item.text); origin.push(-1)
      }
    }
    pos = end
  }
  copyBase(base.length)
  return { blocks, origin, conflicts }
}
