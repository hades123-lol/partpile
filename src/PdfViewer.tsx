import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Download } from 'lucide-react'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { loadPdf, type PdfAttachment } from './data'
import { errorMessage } from './ui'

GlobalWorkerOptions.workerSrc = workerUrl

export default function PdfViewer({ project, attachment }: { project: string; attachment: PdfAttachment }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [download, setDownload] = useState('')
  const [page, setPage] = useState(1)
  const [message, setMessage] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let active = true
    let task: ReturnType<typeof getDocument> | undefined
    let url = ''
    void loadPdf(project, attachment).then(bytes => {
      if (!active) return
      url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
      setDownload(url)
      task = getDocument({ data: bytes, enableXfa: false })
      return task.promise.then(document => { if (active) setPdf(document) })
    }).catch(error => { if (active) setMessage(errorMessage(error)) })
    return () => {
      active = false
      if (task) void task.destroy().catch(() => {})
      if (url) URL.revokeObjectURL(url)
    }
  }, [project, attachment])

  useEffect(() => {
    if (!pdf) return
    let active = true
    let render: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined
    void pdf.getPage(page).then(image => {
      const target = canvas.current
      if (!active || !target) return
      const width = image.getViewport({ scale: 1 }).width
      const viewport = image.getViewport({ scale: Math.min(2, 1350 / width) })
      target.width = Math.ceil(viewport.width)
      target.height = Math.ceil(viewport.height)
      render = image.render({ canvas: target, viewport })
      return render.promise
    }).catch(() => { if (active) setMessage('This page could not be displayed. You can download the PDF.') })
    return () => { active = false; render?.cancel() }
  }, [pdf, page])

  return <div className="pdf-viewer modal-content">
    {message && <p className="error" role="alert">{message}</p>}
    {!pdf && !message && <p role="status">Loading PDF…</p>}
    <div className="pdf-toolbar">
      {pdf && <>
        <button className="icon-button" aria-label="Previous PDF page" disabled={page === 1} onClick={() => { setMessage(''); setPage(page - 1) }}><ArrowLeft size={17} /></button>
        <span aria-live="polite">Page {page} of {pdf.numPages}</span>
        <button className="icon-button" aria-label="Next PDF page" disabled={page === pdf.numPages} onClick={() => { setMessage(''); setPage(page + 1) }}><ArrowRight size={17} /></button>
      </>}
      {download && <a className="button secondary" href={download} download={attachment.name}><Download size={16} /> Download</a>}
    </div>
    {pdf && <canvas ref={canvas} role="img" aria-label={'PDF page ' + page} />}
  </div>
}
