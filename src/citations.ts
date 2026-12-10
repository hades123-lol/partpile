import type { Source } from './data'

function sentence(value: string) {
  return /[.!?]$/.test(value) ? value : value + '.'
}

export function reference(source: Source) {
  if (source.citation) return source.citation
  const { creators, year, publisher } = source.apa ?? { creators: '', year: '', publisher: '' }
  const date = '(' + (year || 'n.d.') + ').'
  return [
    creators ? sentence(creators) : sentence(source.title),
    date, creators && sentence(source.title), publisher && sentence(publisher), source.link,
  ].filter(Boolean).join(' ')
}

export function citationGaps(source: Source) {
  if (source.citation) return []
  return [!source.apa?.creators && 'author', !source.apa?.year && 'year', !source.link && 'URL'].filter(Boolean)
}

export function referenceList(sources: Source[]) {
  return sources.map(reference).sort((a, b) => a.localeCompare(b))
}

/** Short in-text citation like (Santos, 2023) or (Reyes & Cruz, 2022). */
export function inText(source: Source) {
  const year = source.apa?.year || 'n.d.'
  const names = (source.apa?.creators ?? '').split(/\s*(?:&|;|\band\b)\s*/i).map(entry => entry.split(',')[0].trim()).filter(Boolean)
  const who = names.length === 0 ? '“' + source.title.split(/\s+/).slice(0, 4).join(' ') + (source.title.split(/\s+/).length > 4 ? '…' : '') + '”'
    : names.length === 1 ? names[0] : names.length === 2 ? names[0] + ' & ' + names[1] : names[0] + ' et al.'
  return '(' + who + ', ' + year + ')'
}
