import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User } from 'firebase/auth'
import { isAssigned, watchMembers, watchMembership, watchParts, watchProject, watchProjects, type Member, type Part, type Project } from './data'
import { errorMessage } from './ui'
import { readLocal, writeLocal } from './Settings'

type Data = {
  user: User; ids?: string[]; error: string
  visible: Project[]; archived: Project[]; trash: Project[]
  projects: Record<string, Project | null>
  parts: Record<string, Part[]>; members: Record<string, Member[]>
  project: (id: string) => Project | undefined
  name: (project: string, uid: string) => string
}
const Ctx = createContext<Data>(null as unknown as Data)
export const useData = () => useContext(Ctx)

export function DataProvider({ user, children }: { user: User; children: ReactNode }) {
  const [ids, setIds] = useState<string[]>()
  const [projects, setProjects] = useState<Record<string, Project | null>>({})
  const [parts, setParts] = useState<Record<string, Part[]>>({})
  const [members, setMembers] = useState<Record<string, Member[]>>({})
  const [revoked, setRevoked] = useState<string[]>([])
  const [error, setError] = useState('')
  const fail = useCallback((e: Error) => setError(errorMessage(e)), [])

  useEffect(() => watchProjects(user.uid, setIds, fail), [user.uid, fail])
  const key = (ids ?? []).join(',')
  useEffect(() => {
    const stops = (ids ?? []).flatMap(id => [
      watchProject(id, item => setProjects(current => ({ ...current, [id]: item })), e => {
        if ('code' in e && e.code === 'permission-denied') setProjects(current => ({ ...current, [id]: null }))
        else fail(e)
      }),
      watchMembership(id, user.uid, () => setRevoked(current => current.includes(id) ? current : [...current, id]), fail),
      watchParts(id, items => setParts(current => ({ ...current, [id]: items })), () => { /* project may be gone */ }),
      watchMembers(id, items => setMembers(current => ({ ...current, [id]: items })), () => { /* ignore */ }),
    ])
    return () => stops.forEach(stop => stop())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, user.uid])

  const value = useMemo<Data>(() => {
    const available = (ids ?? []).filter(id => !revoked.includes(id) && projects[id] && !projects[id]?.deletedAt).map(id => projects[id]!)
    const due = (project: Project) => project.due || '9999'
    const visible = available.filter(project => !project.archivedAt).sort((a, b) => due(a).localeCompare(due(b)))
    return {
      user, ids, error, projects, parts, members, visible,
      archived: available.filter(project => project.archivedAt),
      trash: (ids ?? []).flatMap(id => { const item = projects[id]; return item?.deletedAt && item.ownerId === user.uid ? [item] : [] }),
      project: id => available.find(project => project.id === id),
      name: (project, uid) => members[project]?.find(member => member.id === uid)?.name ?? 'Former member',
    }
  }, [user, ids, error, projects, parts, members, revoked])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export type Note = { id: string; project: Project; part: Part; label: string }
export function useNotifications() {
  const { user, visible, parts } = useData()
  const key = 'partpile-notifications:' + user.uid
  const [seen, setSeen] = useState(() => readLocal<string[]>(key, []))
  const items = useMemo(() => visible.flatMap(project => (parts[project.id] ?? []).flatMap(part => {
    const list: Note[] = []
    const leader = project.ownerId === user.uid || project.coLeader === user.uid
    if (isAssigned(part, user.uid)) {
      list.push({ id: project.id + ':' + part.id + ':assignment', project, part, label: 'Assigned to you' })
      if (part.status === 'Needs revision' || part.status === 'Approved') {
        list.push({ id: [project.id, part.id, part.version, part.status].join(':'), project, part, label: part.status === 'Approved' ? 'Draft approved' : 'Revision requested' })
      }
    }
    if (leader && part.status === 'Submitted') list.push({ id: [project.id, part.id, 'review', part.version].join(':'), project, part, label: 'Draft waiting for review' })
    return list
  })), [visible, parts, user.uid])
  const unread = items.filter(item => !seen.includes(item.id))
  const mark = useCallback((ids: string[]) => {
    setSeen(current => {
      const next = [...new Set([...current, ...ids])]
      writeLocal(key, next)
      return next
    })
  }, [key])
  return { items, unread, seen, mark }
}

export const displayName = (user: User) => user.displayName?.trim() || user.email?.split('@')[0] || 'Member'
export const isLeader = (project: Project, uid: string) => project.ownerId === uid || project.coLeader === uid
export function progress(parts: Part[] | undefined) {
  const total = parts?.length ?? 0
  const done = parts?.filter(part => part.status === 'Approved').length ?? 0
  return { total, done, pct: total ? done / total * 100 : 0 }
}
