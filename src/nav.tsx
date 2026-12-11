import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export type PartTab = 'Write' | 'Checklist' | 'Revisions'
export type Route =
  | { n: 'project'; id: string }
  | { n: 'part'; id: string; part: string; tab?: PartTab }
  | { n: 'write'; id: string; part: string }
  | { n: 'submit'; id: string; part: string }
  | { n: 'comments'; id: string; part: string; rev?: string; paragraph?: number }
  | { n: 'compare'; id: string; part: string; rev: string }
  | { n: 'partform'; id: string; part?: string }
  | { n: 'create' }
  | { n: 'join'; code?: string }
  | { n: 'invite'; id: string }
  | { n: 'members'; id: string }
  | { n: 'search'; id: string }
  | { n: 'download'; id: string; part?: string }
  | { n: 'chat'; id: string }
  | { n: 'defense'; id: string }
  | { n: 'defenseform'; id: string }
  | { n: 'deadlines'; id: string }
  | { n: 'reorder'; id: string }
  | { n: 'sourceform'; id: string; source?: string }
  | { n: 'meetingform'; id: string }
  | { n: 'meeting'; id: string; entry: string }
  | { n: 'notifications' }
  | { n: 'appearance' }
  | { n: 'backup' }
  | { n: 'trash' }
  | { n: 'help'; kind: 'guide' | 'privacy' }

export type Tab = 'today' | 'projects' | 'work' | 'settings'
type Nav = {
  stack: Route[]; tab: Tab; setTab: (tab: Tab) => void
  push: (route: Route) => void; pop: () => void; replace: (route: Route) => void; home: () => void
}
/** Set by the app shell so the page that is closing can slide away instead of vanishing. */
export const leaving: { hook: (() => void) | null } = { hook: null }
const Ctx = createContext<Nav>(null as unknown as Nav)
export const useNav = () => useContext(Ctx)

export function NavProvider({ children, initial }: { children: ReactNode; initial?: Route }) {
  const [stack, setStackState] = useState<Route[]>(initial ? [initial] : [])
  const ref = useRef<Route[]>(stack)
  const [tab, setTabState] = useState<Tab>('today')
  const setStack = useCallback((next: Route[]) => { ref.current = next; setStackState(next) }, [])
  useEffect(() => {
    history.replaceState({ d: 0 }, '')
    if (initial) history.pushState({ d: 1 }, '')
    const onPop = (event: PopStateEvent) => {
      const depth = typeof event.state?.d === 'number' ? event.state.d : 0
      if (ref.current.length > depth) { leaving.hook?.(); setStack(ref.current.slice(0, depth)) }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const push = useCallback((route: Route) => {
    history.pushState({ d: ref.current.length + 1 }, '')
    setStack([...ref.current, route])
  }, [setStack])
  const pop = useCallback(() => {
    if (ref.current.length) history.back()
  }, [])
  const replace = useCallback((route: Route) => setStack([...ref.current.slice(0, -1), route]), [setStack])
  const home = useCallback(() => {
    if (ref.current.length) history.go(-ref.current.length)
  }, [])
  const setTab = useCallback((next: Tab) => {
    setTabState(next)
    home()
  }, [home])
  const value = useMemo(() => ({ stack, tab, setTab, push, pop, replace, home }), [stack, tab, setTab, push, pop, replace, home])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
