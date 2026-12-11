import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { ArrowLeft, Check, LoaderCircle, Undo2 } from 'lucide-react'
import { useNav } from './nav'
import { Sheet, errorMessage } from './ui'

/* ---------- dates ---------- */
export function parseDay(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return match ? new Date(+match[1], +match[2] - 1, +match[3]) : undefined
}
export const isoToday = () => {
  const now = new Date()
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}
export const isoPlus = (days: number) => {
  const now = new Date()
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  return [next.getFullYear(), String(next.getMonth() + 1).padStart(2, '0'), String(next.getDate()).padStart(2, '0')].join('-')
}
export function dayDiff(value: string) {
  const day = parseDay(value)
  if (!day) return undefined
  const now = new Date()
  return Math.round((day.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)
}
export function shortDate(value: string) {
  const day = parseDay(value)
  if (!day) return ''
  return day.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(day.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })
}
export function longDate(value: string) {
  const day = parseDay(value)
  return day ? day.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : ''
}
/** Short, human deadline text with a tone for colouring. */
export function dueText(value: string): { text: string; tone: '' | 'over' | 'soon' } {
  const diff = dayDiff(value)
  if (diff === undefined) return { text: '', tone: '' }
  if (diff < -1) return { text: -diff + ' days ago', tone: 'over' }
  if (diff === -1) return { text: 'Yesterday', tone: 'over' }
  if (diff === 0) return { text: 'Today', tone: 'soon' }
  if (diff === 1) return { text: 'Tomorrow', tone: 'soon' }
  return { text: shortDate(value), tone: '' }
}
export function ago(ms: number) {
  const diff = Math.max(0, Date.now() - ms)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return minutes + 'm'
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h'
  if (minutes < 2880) return 'Yesterday'
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
export function agoLong(ms: number) {
  const minutes = Math.floor(Math.max(0, Date.now() - ms) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return minutes + ' min ago'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' hr ago'
  const days = Math.floor(minutes / 1440)
  return days === 1 ? 'yesterday' : days + ' days ago'
}
export const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export function dayLabel(ms: number) {
  const day = new Date(ms)
  const now = new Date()
  const diff = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()) / 86_400_000)
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : day.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
}
export function fileSize(bytes: number) {
  return bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB'
}
export function extOf(name: string, type = '') {
  const end = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]
  if (end) return end.toUpperCase().replace('JPEG', 'JPG')
  return type.split('/')[1]?.slice(0, 4).toUpperCase() || 'FILE'
}
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase() ?? '').join('') || '?'

/* ---------- small pieces ---------- */
export function Avatar({ name, size = 28, me }: { name: string; size?: number; me?: boolean }) {
  return <span className={'av' + (me ? ' me' : '')} style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden="true">{initials(name)}</span>
}
export function Avatars({ names, max = 3 }: { names: string[]; max?: number }) {
  return <div className="row" style={{ gap: 0 }}>
    <div className="avs">{names.slice(0, max).map((name, index) => <Avatar key={index} name={name} />)}</div>
    {names.length > max && <span className="avs-more">+{names.length - max}</span>}
  </div>
}
export const Bar = ({ pct, over }: { pct: number; over?: boolean }) =>
  <div className={'bar' + (over ? ' over-bar' : '')} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: Math.min(100, Math.max(0, pct)) + '%' }} /></div>

export function Circle({ state }: { state: 'ok' | 'todo' | 'over' | 'soft' }) {
  return <span className={'chk ' + (state === 'todo' ? '' : state)}>{state === 'ok' && <Check />}</span>
}

export function Appbar({ title, right, onBack }: { title?: string; right?: ReactNode; onBack?: () => void }) {
  const { pop } = useNav()
  return <div className="appbar">
    <button className="circ" aria-label="Back" onClick={onBack ?? pop}><ArrowLeft size={20} /></button>
    <div className="t">{title}</div>
    {right ?? <span className="circ ghost" aria-hidden="true" />}
  </div>
}
export const Head = ({ title, right }: { title: string; right?: ReactNode }) => <div className="head"><h1>{title}</h1>{right}</div>
export const Sec = ({ title, n, more }: { title: string; n?: number | string; more?: ReactNode }) =>
  <div className="sec"><b>{title}</b>{n !== undefined && <span>{n}</span>}{more}</div>
export const Rows = ({ children, dim, style }: { children: ReactNode; dim?: boolean; style?: CSSProperties }) => <div className={'rows' + (dim ? ' dim' : '')} style={style}>{children}</div>

export function Tabs<T extends string>({ items, on, onChange, tight, counts }: { items: readonly T[]; on: T; onChange: (item: T) => void; tight?: boolean; counts?: Partial<Record<T, number>> }) {
  return <div className={'tabs' + (tight ? ' tight' : '')} role="tablist">
    {items.map(item => <button key={item} role="tab" aria-selected={item === on} className={item === on ? 'on' : ''} onClick={() => onChange(item)}>
      {item}{counts?.[item] ? ' ' + counts[item] : ''}</button>)}
  </div>
}

export function Page({ children, foot, bare, cta, fill }: { children: ReactNode; foot?: ReactNode; bare?: boolean; cta?: boolean; fill?: boolean }) {
  return <div className="page"><div className={'scroll' + (bare ? ' bare' : '') + (cta ? ' cta-pad' : '') + (fill ? ' fill' : '')}>{children}</div>{foot}</div>
}

export function Busy() { return <LoaderCircle className="spin" size={18} aria-hidden="true" /> }

/* ---------- sync indicator ---------- */
let pending = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(fn => fn())
export function trackSync<T>(promise: Promise<T>): Promise<T> {
  pending++
  emit()
  const done = () => { pending--; emit() }
  promise.then(done, done)
  return promise
}
export function useSyncing() {
  const count = useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => pending)
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!count) { setLate(false); return }
    const timer = window.setTimeout(() => setLate(true), 700)
    return () => window.clearTimeout(timer)
  }, [count])
  return count > 0 && late
}
export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  return online
}

/* ---------- toast ---------- */
type ToastItem = { id: number; text: string; undo?: () => void; bad?: boolean }
const ToastCtx = createContext<{ say: (text: string, undo?: () => void, bad?: boolean) => void }>({ say: () => {} })
export const useToast = () => useContext(ToastCtx).say
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const counter = useRef(0)
  const say = useCallback((text: string, undo?: () => void, bad?: boolean) => {
    const id = ++counter.current
    setItems(current => [...current.slice(-1), { id, text, undo, bad }])
    window.setTimeout(() => setItems(current => current.filter(item => item.id !== id)), undo ? 6000 : 3500)
  }, [])
  const value = useMemo(() => ({ say }), [say])
  return <ToastCtx.Provider value={value}>
    {children}
    <div className="toasts" role="status" aria-live="polite">
      {items.map(item => <div className={'toast' + (item.bad ? ' bad' : '')} key={item.id}>
        <span>{item.text}</span>
        {item.undo && <b role="button" tabIndex={0} onClick={() => { item.undo?.(); setItems(current => current.filter(x => x.id !== item.id)) }}><Undo2 size={16} />Undo</b>}
      </div>)}
    </div>
  </ToastCtx.Provider>
}

/** Runs an async action, shows errors as a toast and tracks sync state. Returns whether it succeeded. */
export function useRun() {
  const say = useToast()
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (action: () => Promise<unknown>, block = true) => {
    if (block) setBusy(true)
    try {
      await trackSync(action())
      return true
    } catch (error) {
      say(errorMessage(error), undefined, true)
      return false
    } finally {
      if (block) setBusy(false)
    }
  }, [say])
  return { run, busy }
}

/* ---------- sheets ---------- */
export type MenuItem = { label: string; sub?: string; icon?: ReactNode; danger?: boolean; onClick: () => void; hidden?: boolean }
export function MenuSheet({ title, items, onClose, top }: { title?: string; items: MenuItem[]; onClose: () => void; top?: ReactNode }) {
  return <Sheet title={title ?? ''} onClose={onClose}>
    {top}
    <div className="sheet-card">
      {items.filter(item => !item.hidden).map(item => <button key={item.label} className="dropdown-opt" style={item.danger ? { color: 'var(--danger)' } : undefined}
        onClick={() => { onClose(); item.onClick() }}>
        {item.icon && <span className="ico" style={{ display: 'flex' }}>{item.icon}</span>}
        <span className="sp"><span style={{ display: 'block' }}>{item.label}</span>{item.sub && <span className="mid" style={{ display: 'block', fontSize: 13, fontWeight: 400, marginTop: 1 }}>{item.sub}</span>}</span>
      </button>)}
    </div>
    <button className="btn wide" style={{ background: 'var(--surf)' }} onClick={onClose}>Cancel</button>
  </Sheet>
}

export function ConfirmSheet({ title, text, action, danger, onClose, onConfirm }: {
  title: string; text?: string; action: string; danger?: boolean; onClose: () => void; onConfirm: () => void | Promise<unknown>
}) {
  const [busy, setBusy] = useState(false)
  return <Sheet title={title} onClose={onClose}>
    {text && <p className="sheet-note" style={{ paddingTop: 0 }}>{text}</p>}
    <div className="sheet-card">
      <button className="dropdown-opt" disabled={busy} style={{ color: danger ? 'var(--danger)' : undefined, justifyContent: 'center' }} onClick={async () => {
        setBusy(true)
        try { await onConfirm() } finally { setBusy(false); onClose() }
      }}>{busy && <Busy />}{action}</button>
    </div>
    <button className="btn wide" style={{ background: 'var(--surf)' }} onClick={onClose}>Cancel</button>
  </Sheet>
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label style={{ display: 'block' }}><span className="lbl">{label}{hint && <> <small>{hint}</small></>}</span>{children}</label>
}

export function Skeleton({ cards = 3 }: { cards?: number }) {
  return <>{Array.from({ length: cards }, (_, index) => <div className="card" key={index} style={{ padding: 18, marginTop: 12 }} aria-hidden="true">
    <div className="sk" style={{ height: 18, width: '62%' }} />
    <div className="sk" style={{ height: 12, width: '38%', marginTop: 10 }} />
    <div className="sk" style={{ height: 5, borderRadius: 3, marginTop: 20 }} />
    <div className="row" style={{ marginTop: 14 }}><div className="sk" style={{ height: 12, width: '40%' }} /><div className="sp" /><div className="sk" style={{ height: 28, width: 70, borderRadius: 14 }} /></div>
  </div>)}</>
}

export function saveDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000)
}
export const safeName = (text: string) => text.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'partpile'
