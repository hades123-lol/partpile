export type Found = { title: string; creators: string; year: string; publisher: string; link: string }

type Person = { family?: string; given?: string; name?: string }
type Work = {
  title?: string[]; author?: Person[]; editor?: Person[]; publisher?: string; 'container-title'?: string[]
  volume?: string; issue?: string; page?: string; URL?: string
  issued?: { 'date-parts'?: (number | null)[][] }; 'published-print'?: { 'date-parts'?: (number | null)[][] }; 'published-online'?: { 'date-parts'?: (number | null)[][] }
}

/** Pulls a DOI out of "10.1234/abc", "doi:10.1234/abc" or a doi.org link. */
export function findDoi(input: string): string {
  const match = input.trim().match(/10\.\d{4,9}\/[^\s"<>]+/i)
  return match ? match[0].replace(/[.,;)]+$/, '') : ''
}

const initials = (given = '') => given.split(/[\s-]+/).filter(Boolean).map(part => part[0].toUpperCase() + '.').join(' ')
function apaName(person: Person) {
  if (person.family) return person.given ? person.family + ', ' + initials(person.given) : person.family
  return person.name ?? ''
}
export function apaCreators(people: Person[]) {
  const names = people.map(apaName).filter(Boolean)
  if (names.length <= 1) return names[0] ?? ''
  if (names.length > 20) return names.slice(0, 19).join(', ') + ', … ' + names.at(-1)
  return names.slice(0, -1).join(', ') + ', & ' + names.at(-1)
}

/** Looks the paper up on Crossref (free, no sign-up) and returns the fields the source form needs. */
export async function lookupDoi(input: string): Promise<Found> {
  const doi = findDoi(input)
  if (!doi) throw new Error('Paste a DOI like 10.1234/abcd or a doi.org link.')
  let response: Response
  try { response = await fetch('https://api.crossref.org/works/' + encodeURIComponent(doi)) } catch { throw new Error('Couldn’t reach the lookup service. Check your internet and try again.') }
  if (response.status === 404) throw new Error('No paper was found for that DOI. Check it for typos, or type the details yourself.')
  if (!response.ok) throw new Error('The lookup service is busy. Try again in a moment.')
  const work = ((await response.json()) as { message: Work }).message
  const when = work.issued ?? work['published-print'] ?? work['published-online']
  const year = String(when?.['date-parts']?.[0]?.[0] ?? '')
  const journal = work['container-title']?.[0]
  const where = journal
    ? [journal, work.volume ? work.volume + (work.issue ? '(' + work.issue + ')' : '') : '', work.page ?? ''].filter(Boolean).join(', ')
    : work.publisher ?? ''
  return {
    title: (work.title?.[0] ?? '').replace(/<[^>]+>/g, '').trim(),
    creators: apaCreators(work.author?.length ? work.author : work.editor ?? []),
    year: /^\d{4}$/.test(year) ? year : '',
    publisher: where.slice(0, 160),
    link: 'https://doi.org/' + doi,
  }
}
