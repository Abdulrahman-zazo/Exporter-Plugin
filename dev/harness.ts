// Dev harness: plays the Figma sandbox for release/ui.html using the same message contract.
import { unzipSync } from 'fflate'
import { GIFEncoder, quantize, applyPalette } from 'gifenc'
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import type { AnimInfo, NodeInfo, SandboxMessage, UiMessage } from '../src/shared/messages'

interface Layer {
  id: string
  name: string
  w: number
  h: number
  x: number
  y: number
  hue: number
  label: string
  transparent?: boolean
}

const LAYERS: Layer[] = [
  { id: '1:1', name: 'Frame 1', w: 400, h: 300, x: 0, y: 0, hue: 200, label: '1' },
  { id: '1:2', name: 'Frame 2', w: 400, h: 300, x: 450, y: 10, hue: 260, label: '2' },
  { id: '1:3', name: 'Frame 3 (transparent)', w: 400, h: 300, x: 900, y: 0, hue: 320, label: '3', transparent: true },
  { id: '1:4', name: 'Frame 4', w: 400, h: 300, x: 0, y: 400, hue: 20, label: '4' },
  { id: '1:5', name: 'Square frame', w: 300, h: 300, x: 450, y: 400, hue: 120, label: '5' },
]
const ANIM: AnimInfo = { frameId: '9:1', frameName: 'Hero animation', width: 320, height: 180, duration: 1.5 }
const ANIM_NODE: NodeInfo = { id: '9:1', name: 'Hero animation', type: 'FRAME', width: 320, height: 180, x: 0, y: 800, layerIndex: 9, anim: ANIM }

const iframe = document.getElementById('ui') as HTMLIFrameElement
const logEl = document.getElementById('log') as HTMLDivElement
const results = document.getElementById('results') as HTMLDivElement
const $ = (id: string) => document.getElementById(id) as HTMLInputElement

const harnessState = { results: [] as Record<string, unknown>[], log: [] as string[] }
;(window as unknown as { __harness: typeof harnessState }).__harness = harnessState

function log(text: string) {
  harnessState.log.push(text)
  logEl.textContent += text + '\n'
  logEl.scrollTop = logEl.scrollHeight
}

function toUi(msg: SandboxMessage) {
  iframe.contentWindow?.postMessage({ pluginMessage: msg }, '*')
}

let selection: NodeInfo[] = []
function nodeInfo(l: Layer, i: number): NodeInfo {
  return { id: l.id, name: l.name, type: 'FRAME', width: l.w, height: l.h, x: l.x, y: l.y, layerIndex: i, anim: null }
}
function sendSelection() {
  const motion = $('motion').checked
  toUi({
    type: 'selection',
    fileName: 'Harness file',
    motionSupported: motion,
    truncated: false,
    nodes: selection.map((n) => (motion ? n : { ...n, anim: null })),
  })
}
function select(kind: string) {
  if (kind === 'frames') selection = [...LAYERS.map(nodeInfo), ANIM_NODE]
  else if (kind === 'one') selection = [nodeInfo(LAYERS[0], 0)]
  else if (kind === 'anim') selection = [ANIM_NODE]
  else selection = []
  sendSelection()
}

// ---- fake rendering ----------------------------------------------------------

function drawLayer(ctx: CanvasRenderingContext2D, l: Layer, w: number, h: number) {
  ctx.clearRect(0, 0, w, h)
  if (l.transparent) {
    ctx.fillStyle = `hsl(${l.hue} 80% 55%)`
    ctx.beginPath()
    ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.4, 0, Math.PI * 2)
    ctx.fill()
  } else {
    const g = ctx.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, `hsl(${l.hue} 85% 60%)`)
    g.addColorStop(1, `hsl(${l.hue + 60} 75% 35%)`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  }
  ctx.fillStyle = '#fff'
  ctx.font = `bold ${Math.round(h * 0.45)}px system-ui`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(l.label, w / 2, h / 2)
}

function drawAnimFrame(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  ctx.fillStyle = '#101828'
  ctx.fillRect(0, 0, w, h)
  const x = (w * 0.15 + (w * 0.7 * t) / ANIM.duration) | 0
  ctx.fillStyle = '#3db2ff'
  ctx.beginPath()
  ctx.arc(x, h / 2, h * 0.25, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.font = `${Math.round(h * 0.12)}px system-ui`
  ctx.fillText(`t=${t.toFixed(2)}`, 8, h * 0.15)
}

function layerOf(id: string): Layer | null {
  if (id === ANIM.frameId) return { id, name: ANIM.frameName, w: ANIM.width, h: ANIM.height, x: 0, y: 0, hue: 210, label: '▶' }
  return LAYERS.find((l) => l.id === id) ?? null
}

async function canvasBytes(c: HTMLCanvasElement, type: string): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('toBlob failed'))), type))
  return new Uint8Array(await blob.arrayBuffer())
}

async function exportPng(id: string, constraint: { type: string; value: number }) {
  const l = layerOf(id)
  if (!l) throw Object.assign(new Error('Layer not found.'), { code: 'not-found' })
  const k = constraint.type === 'SCALE' ? constraint.value : constraint.type === 'WIDTH' ? constraint.value / l.w : constraint.value / l.h
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(l.w * k))
  c.height = Math.max(1, Math.round(l.h * k))
  drawLayer(c.getContext('2d') as CanvasRenderingContext2D, l, c.width, c.height)
  return canvasBytes(c, 'image/png')
}

async function exportPdf(id: string) {
  const l = layerOf(id)
  if (!l) throw Object.assign(new Error('Layer not found.'), { code: 'not-found' })
  const doc = await PDFDocument.create()
  const page = doc.addPage([l.w, l.h])
  page.drawRectangle({ x: 0, y: 0, width: l.w, height: l.h, color: rgb(0.2, 0.5, 0.9) })
  const font = await doc.embedFont(StandardFonts.HelveticaBold)
  page.drawText(l.name, { x: 20, y: l.h / 2, size: 28, font, color: rgb(1, 1, 1) })
  return doc.save()
}

async function exportWebm(fps: number, scale: number): Promise<Uint8Array> {
  const c = document.createElement('canvas')
  c.width = Math.round(ANIM.width * scale)
  c.height = Math.round(ANIM.height * scale)
  const ctx = c.getContext('2d') as CanvasRenderingContext2D
  drawAnimFrame(ctx, c.width, c.height, 0)
  const stream = c.captureStream(fps)
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 8_000_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => chunks.push(e.data)
  const done = new Promise<void>((r) => (rec.onstop = () => r()))
  rec.start()
  const t0 = performance.now()
  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      const t = (performance.now() - t0) / 1000
      drawAnimFrame(ctx, c.width, c.height, Math.min(t, ANIM.duration))
      if (t >= ANIM.duration) {
        clearInterval(timer)
        resolve()
      }
    }, 1000 / fps)
  })
  rec.stop()
  await done
  return new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())
}

function exportNativeGif(fps: number, scale: number): Uint8Array {
  const w = Math.round(ANIM.width * scale)
  const h = Math.round(ANIM.height * scale)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D
  const gif = GIFEncoder()
  const n = Math.round(ANIM.duration * fps)
  for (let i = 0; i < n; i++) {
    drawAnimFrame(ctx, w, h, i / fps)
    const px = ctx.getImageData(0, 0, w, h).data
    const palette = quantize(px, 256)
    gif.writeFrame(applyPalette(px, palette), w, h, { palette, delay: 1000 / fps })
  }
  gif.finish()
  return gif.bytes()
}

// ---- sandbox ------------------------------------------------------------------

let queue = Promise.resolve()

window.addEventListener('message', (event) => {
  if (event.source !== iframe.contentWindow) return
  const msg = event.data?.pluginMessage as UiMessage | undefined
  if (!msg) return
  if (msg.type === 'ui-ready') {
    log('ui-ready')
    sendSelection()
    return
  }
  if (msg.type === 'save-settings') {
    localStorage.setItem('harness-settings', JSON.stringify(msg.settings))
    return
  }
  if (msg.type === 'notify') {
    log(`notify: ${msg.message}`)
    return
  }
  queue = queue.then(async () => {
    const started = performance.now()
    try {
      let bytes: Uint8Array | undefined
      let settings: unknown
      if (msg.type === 'load-settings') {
        const raw = localStorage.getItem('harness-settings')
        settings = raw ? JSON.parse(raw) : undefined
      } else if (msg.type === 'export-image') {
        bytes = await exportPng(msg.nodeId, msg.constraint)
      } else if (msg.type === 'export-pdf') {
        bytes = await exportPdf(msg.nodeId)
      } else if (msg.type === 'export-animation') {
        if (msg.nodeId !== ANIM.frameId) throw Object.assign(new Error('Node has no animated content'), { code: 'no-animation' })
        if (msg.format === 'WEBM') {
          if ($('webm-fail').checked) throw new Error('Simulated WEBM failure')
          bytes = await exportWebm(msg.fps, msg.scale)
        } else if (msg.format === 'MP4') {
          throw new Error('MP4 is not available in the harness')
        } else {
          bytes = exportNativeGif(msg.fps, msg.scale)
        }
      }
      const extra = msg.type === 'export-animation' ? ` ${msg.format} ${msg.fps}fps ${msg.scale}x` : ''
      log(`${msg.type}${extra} → ${bytes ? bytes.length + ' B' : 'ok'} (${Math.round(performance.now() - started)} ms)`)
      toUi({ type: 'result', requestId: msg.requestId, bytes, settings })
    } catch (e) {
      const err = e as Error & { code?: 'not-found' | 'no-animation' | 'unsupported' | 'failed' }
      log(`${msg.type} ✗ ${err.message}`)
      toUi({ type: 'error', requestId: msg.requestId, code: err.code ?? 'failed', message: err.message })
    }
  })
})

// ---- results ------------------------------------------------------------------

async function inspect(name: string, blob: Blob): Promise<Record<string, unknown>> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const info: Record<string, unknown> = { name, size: bytes.length, type: blob.type }
  try {
    if (/\.(gif|webp)$/i.test(name) && 'ImageDecoder' in window) {
      const Decoder = (window as unknown as { ImageDecoder: new (o: object) => { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } }; decode(o: object): Promise<{ image: { displayWidth: number; displayHeight: number } }> } }).ImageDecoder
      const dec = new Decoder({ data: bytes, type: blob.type })
      await dec.tracks.ready
      const first = await dec.decode({ frameIndex: 0 })
      info.frames = dec.tracks.selectedTrack.frameCount
      info.width = first.image.displayWidth
      info.height = first.image.displayHeight
    } else if (/\.pdf$/i.test(name)) {
      const doc = await PDFDocument.load(bytes)
      info.pages = doc.getPageCount()
      info.pageSizes = doc.getPages().map((p) => `${Math.round(p.getWidth())}x${Math.round(p.getHeight())}`)
      info.title = doc.getTitle()
    } else if (/\.zip$/i.test(name)) {
      info.entries = Object.entries(unzipSync(bytes)).map(([n, b]) => `${n} (${b.length} B)`)
    }
    info.ok = true
  } catch (e) {
    info.ok = false
    info.error = String(e)
  }
  return info
}

let seen = 0
setInterval(async () => {
  const list = (iframe.contentWindow as (Window & { __trendExports?: { name: string; blob: Blob }[] }) | null)?.__trendExports ?? []
  while (seen < list.length) {
    const { name, blob } = list[seen++]
    const info = await inspect(name, blob)
    harnessState.results.push(info)
    const row = document.createElement('div')
    row.className = 'res'
    if (/\.(gif|webp|png)$/i.test(name)) {
      const img = document.createElement('img')
      img.src = URL.createObjectURL(blob)
      row.appendChild(img)
    }
    const text = document.createElement('pre')
    text.className = info.ok ? 'ok' : 'bad'
    text.textContent = JSON.stringify(info, null, 1)
    row.appendChild(text)
    results.prepend(row)
  }
}, 400)

// ---- controls -----------------------------------------------------------------

document.querySelectorAll<HTMLButtonElement>('button[data-sel]').forEach((b) => b.addEventListener('click', () => select(b.dataset.sel ?? 'none')))
$('motion').addEventListener('change', sendSelection)

const DARK: Record<string, string> = {
  '--figma-color-bg': '#2c2c2c',
  '--figma-color-bg-secondary': '#383838',
  '--figma-color-bg-hover': '#333333',
  '--figma-color-text': '#ffffff',
  '--figma-color-text-secondary': '#b3b3b3',
  '--figma-color-text-tertiary': '#7a7a7a',
  '--figma-color-border': '#444444',
  '--figma-color-border-strong': '#5a5a5a',
  '--figma-color-bg-brand-tertiary': '#1d3a52',
  '--figma-color-bg-warning-tertiary': '#4a3a1a',
  '--figma-color-bg-danger-tertiary': '#4d2420',
  '--figma-color-text-warning': '#f5c26b',
  '--figma-color-text-danger': '#ff8b7a',
}
$('dark').addEventListener('change', () => {
  const root = iframe.contentDocument?.documentElement
  if (!root) return
  // Figma marks dark mode with this class on <html> when themeColors is on.
  root.classList.toggle('figma-dark', $('dark').checked)
  for (const [k, v] of Object.entries(DARK)) {
    if ($('dark').checked) root.style.setProperty(k, v)
    else root.style.removeProperty(k)
  }
})

iframe.addEventListener('load', () => {
  ;(iframe.contentWindow as Window & { __TREND_NO_DOWNLOAD?: boolean }).__TREND_NO_DOWNLOAD = true
  selection = [...LAYERS.map(nodeInfo), ANIM_NODE]
})
