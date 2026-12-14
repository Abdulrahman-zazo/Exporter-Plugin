// Canvas and blob helpers for the UI iframe.

export function bytesToBlob(bytes: Uint8Array, type: string): Blob {
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type })
}

export async function blobToBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer())
}

export function decodeImage(bytes: Uint8Array, type = 'image/png'): Promise<ImageBitmap> {
  return createImageBitmap(bytesToBlob(bytes, type))
}

export interface Surface {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
}

export function createSurface(width: number, height: number): Surface {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is not available.')
  return { canvas, ctx }
}

/**
 * Draw `image` into the surface, scaled to fit (never up-scaled past the canvas)
 * and centred, over an optional background colour.
 */
export function drawContained(s: Surface, image: CanvasImageSource & { width: number; height: number }, background: string | null) {
  const { canvas, ctx } = s
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (background) {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  const k = Math.min(canvas.width / image.width, canvas.height / image.height)
  const w = Math.round(image.width * k)
  const h = Math.round(image.height * k)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, Math.round((canvas.width - w) / 2), Math.round((canvas.height - h) / 2), w, h)
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`Could not encode ${type}.`))), type, quality)
  })
}

let webpSupport: boolean | null = null
export function supportsWebpEncoding(): boolean {
  if (webpSupport === null) {
    const c = document.createElement('canvas')
    c.width = c.height = 1
    webpSupport = c.toDataURL('image/webp').startsWith('data:image/webp')
  }
  return webpSupport
}

/** Encode the canvas as WebP. Chromium encodes losslessly at quality 1. */
export async function canvasToWebp(canvas: HTMLCanvasElement, quality: number, lossless: boolean): Promise<Uint8Array> {
  const blob = await canvasToBlob(canvas, 'image/webp', lossless ? 1 : Math.max(0.01, Math.min(0.99, quality / 100)))
  if (blob.type !== 'image/webp') throw new Error('This browser cannot create WebP files.')
  return blobToBytes(blob)
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 2 : 1)} MB`
}
