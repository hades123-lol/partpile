import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import type { Status } from './data'

export function errorMessage(error: unknown) {
  const code = typeof error === 'object' && error && 'code' in error ? error.code : ''
  switch (code) {
    case 'permission-denied': return 'You don’t have permission to make this change.'
    case 'unavailable':
    case 'auth/network-request-failed': return 'Could not connect. Check your internet connection and try again.'
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request': return 'Google sign-in was canceled. You can try again.'
    case 'auth/popup-blocked': return 'Allow pop-ups for Partpile, then try again.'
    case 'auth/operation-not-supported-in-this-environment': return 'Open Partpile in your browser to sign in with Google.'
    case 'auth/unauthorized-domain':
    case 'auth/auth-domain-config-required': return 'Google sign-in isn’t set up for this Partpile address yet.'
    case 'auth/operation-not-allowed': return 'Google sign-in still needs to be enabled for Partpile.'
    case 'auth/account-exists-with-different-credential': return 'This email was registered with another sign-in method. Try another Google account.'
    case 'auth/too-many-requests': return 'Too many attempts. Give it a few minutes and try again.'
    default: return code ? 'Something went wrong. Please try again.' :
      error instanceof Error ? error.message : 'Something went wrong. Please try again.'
  }
}

export function Logo() {
  return <img className="logo" src="/partpile-logo.png" width="138" height="48" alt="Partpile" />
}

export function StatusBadge({ status }: { status: Status }) {
  return <span className="status" data-status={status}>{status}</span>
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return <dialog className={wide ? 'wide-modal' : undefined} aria-label={title} ref={ref} onCancel={event => { event.preventDefault(); onClose() }}>
    <header className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={20} /></button></header>
    {children}
  </dialog>
}

export function ActionForm({ label, run, children, danger = false }: {
  label: string; run: (values: FormData) => Promise<void>; children?: ReactNode; danger?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const values = new FormData(event.currentTarget)
    setBusy(true)
    setMessage('')
    try { await run(values) }
    catch (error) { setMessage(errorMessage(error)) }
    finally { setBusy(false) }
  }
  return <form className="action-form" onSubmit={submit} aria-busy={busy}>
    <fieldset disabled={busy}>{children}
      {message && <p role="alert" className="error">{message}</p>}
      <button className={'button ' + (danger ? 'danger' : 'primary')} type="submit">{busy && <LoaderCircle className="spin" size={17} aria-hidden="true" />}{label}</button>
    </fieldset>
  </form>
}

export function value(data: FormData, key: string) {
  return String(data.get(key) ?? '').trim()
}

export function required(data: FormData, key: string, label: string) {
  const result = value(data, key)
  if (!result) throw new Error('Enter ' + label + '.')
  return result
}

export function inviteCode(input: string) {
  try { return new URL(input).searchParams.get('join') ?? '' }
  catch { return input }
}

export function safeDraftLink(link: string) {
  try {
    const url = new URL(link)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''
  } catch { return '' }
}
