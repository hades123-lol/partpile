import { useEffect, type ReactNode } from 'react'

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

/** Bottom sheet used for pickers, menus and small confirmations. */
export function Sheet({ title, onClose, children, action, tall = false, hint }: {
  title: string; onClose: () => void; children: ReactNode; action?: ReactNode; tall?: boolean; hint?: string
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return <>
    <div className="sheet-dim" onPointerDown={event => event.preventDefault()} onClick={onClose} />
    <div className={'sheet' + (tall ? ' tall' : '')} role="dialog" aria-label={title} onPointerDown={event => { if (!(event.target as HTMLElement).closest('input,textarea,select')) event.preventDefault() }}>
      <div className="sheet-head"><h2>{title}</h2>{action}</div>
      {hint && <p className="sheet-hint">{hint}</p>}
      <div className="sheet-body">{children}</div>
    </div>
  </>
}
