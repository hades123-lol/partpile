import { lazy, Suspense, useEffect, useState } from 'react'
import { Sheet, errorMessage } from '../ui'
import { saveDownload } from '../kit'

const PdfViewer = lazy(() => import('../PdfViewer'))

export const isPdf = (name: string, type: string) => type === 'application/pdf' || /\.pdf$/i.test(name)
export const isImage = (type: string, name: string) => /^image\/(png|jpe?g|webp|gif)$/.test(type) || /\.(png|jpe?g|webp|gif)$/i.test(name)

/** Opens a file from Firestore: PDFs and pictures in a sheet, anything else as a download. */
export function FileViewer({ name, type, load, onClose }: { name: string; type: string; load: () => Promise<Uint8Array>; onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const pdf = isPdf(name, type)
  const picture = isImage(type, name)
  useEffect(() => {
    if (pdf) return
    let alive = true
    let made = ''
    void load().then(bytes => {
      if (!alive) return
      const blob = new Blob([bytes as BlobPart], { type: type || 'application/octet-stream' })
      if (!picture) { saveDownload(blob, name); onClose(); return }
      made = URL.createObjectURL(blob)
      setUrl(made)
    }).catch(e => { if (alive) setError(errorMessage(e)) })
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <Sheet title={name} tall onClose={onClose}>
    {error && <p className="error" role="alert">{error}</p>}
    {pdf ? <Suspense fallback={<p className="empty-note">Opening PDF…</p>}><PdfViewer name={name} load={load} /></Suspense> :
      url ? <img className="file-img" src={url} alt={name} /> : !error && <p className="empty-note" role="status">Opening file…</p>}
  </Sheet>
}

export async function downloadFile(name: string, type: string, load: () => Promise<Uint8Array>) {
  saveDownload(new Blob([(await load()) as BlobPart], { type: type || 'application/octet-stream' }), name)
}
