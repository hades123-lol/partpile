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
