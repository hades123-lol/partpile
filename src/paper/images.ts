import { newId, type PaperImage } from './model'

const maxSide = 900

function load(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('That picture could not be opened. Try a PNG or JPG.'))
    img.src = src
  })
}

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('That picture could not be read.'))
    reader.readAsDataURL(file)
  })
}

/** Shrinks a picked picture so it fits inside the saved document. */
export async function pictureFromFile(file: File): Promise<PaperImage> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a picture file (PNG, JPG or WebP).')
  if (file.size > 12 * 1024 * 1024) throw new Error('That picture is too large. Choose one under 12 MB.')
  const img = await load(await readFile(file))
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot process pictures.')
  const keepAlpha = file.type === 'image/png' || file.type === 'image/webp'
  if (!keepAlpha) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h) }
  ctx.drawImage(img, 0, 0, w, h)
  let src = keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.8)
  if (keepAlpha && src.length > 420_000) src = canvas.toDataURL('image/webp', 0.8)
  if (!/^data:image\/(png|jpeg|webp);base64,/.test(src)) src = canvas.toDataURL('image/jpeg', 0.8)
  if (src.length > 520_000) {
    const small = document.createElement('canvas')
    small.width = Math.round(w * 0.6)
    small.height = Math.round(h * 0.6)
    const c2 = small.getContext('2d')!
    c2.fillStyle = '#fff'
    c2.fillRect(0, 0, small.width, small.height)
    c2.drawImage(img, 0, 0, small.width, small.height)
    src = small.toDataURL('image/jpeg', 0.7)
  }
  const shown = Math.min(240, w)
  return {
    id: newId(), name: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Picture', src,
    w: shown, h: Math.round(shown * (h / w)), layer: 'front', page: 0, x: 0, y: 0, opacity: 1,
    crop: { l: 0, t: 0, r: 0, b: 0 },
  }
}

/** Renders the picture with crop and opacity applied (used by Word export). */
export async function bakeImage(image: PaperImage): Promise<{ data: Uint8Array; w: number; h: number }> {
  const img = await load(image.src)
  const sx = img.naturalWidth * image.crop.l
  const sy = img.naturalHeight * image.crop.t
  const sw = Math.max(1, img.naturalWidth * (1 - image.crop.l - image.crop.r))
  const sh = Math.max(1, img.naturalHeight * (1 - image.crop.t - image.crop.b))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(sw)
  canvas.height = Math.round(sh)
  const ctx = canvas.getContext('2d')!
  ctx.globalAlpha = image.opacity
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('A picture could not be prepared for Word.')
  return { data: new Uint8Array(await blob.arrayBuffer()), w: Math.max(8, Math.round(image.w)), h: Math.max(8, Math.round(image.h)) }
}

function encode(canvas: HTMLCanvasElement, opaque: boolean) {
  const out = opaque ? canvas.toDataURL('image/jpeg', 0.82) : canvas.toDataURL('image/png')
  return /^data:image\/(png|jpeg);base64,/.test(out) ? out : canvas.toDataURL('image/jpeg', 0.82)
}
const isPng = (src: string) => src.startsWith('data:image/png') || src.startsWith('data:image/webp')

export async function rotateSource(src: string) {
  const img = await load(src)
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalHeight
  canvas.height = img.naturalWidth
  const ctx = canvas.getContext('2d')!
  ctx.translate(canvas.width, 0)
  ctx.rotate(Math.PI / 2)
  ctx.drawImage(img, 0, 0)
  return encode(canvas, !isPng(src))
}

export async function cropSource(src: string, crop: { l: number; t: number; r: number; b: number }) {
  const img = await load(src)
  const sx = Math.round(img.naturalWidth * crop.l)
  const sy = Math.round(img.naturalHeight * crop.t)
  const sw = Math.max(1, Math.round(img.naturalWidth * (1 - crop.l - crop.r)))
  const sh = Math.max(1, Math.round(img.naturalHeight * (1 - crop.t - crop.b)))
  const canvas = document.createElement('canvas')
  canvas.width = sw
  canvas.height = sh
  canvas.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
  return encode(canvas, !isPng(src))
}
