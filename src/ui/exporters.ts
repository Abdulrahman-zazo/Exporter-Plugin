// Export pipelines: ask the sandbox for pixels / PDFs / video, encode here, save.
import type { AnimInfo, NodeInfo } from '../shared/messages'
import { sanitizeFileName, uniqueFileNames } from '../shared/naming'
import { requestBytes, SandboxError } from './bridge'
import { buildPalette, samplePixels } from './encoders/gifCore'
import { createGifSink } from './encoders/gifSink'
import { imagesToPdf, mergePdfs } from './encoders/pdf'
import { fpsDurations, gifRepeat, nativeLoopCount, snapGifDelay, videoFpsFor } from './encoders/timing'
import { openVideo } from './encoders/videoFrames'
import type { VideoReader } from './encoders/videoFrames'
import { assembleAnimatedWebp } from './encoders/webpAnim'
import type { StringKey, Translate } from './i18n'
import type { Settings } from './settings'
import { saveBlob, zipFiles } from './util/download'
import type { OutputFile } from './util/download'
import { bytesToBlob, canvasToBlob, canvasToWebp, createSurface, decodeImage, drawContained } from './util/image'
import type { Surface } from './util/image'

export const MAX_FRAMES = 600
const MAX_FRAME_PIXELS = 16_777_216
const MAX_SIDE = 8192
const SLOW_PIXELS = 150_000_000
/** Figma caps animated / video exports at 4K. */
const VIDEO_MAX = { w: 3840, h: 2160 }

export interface ExportInput {
  settings: Settings
  /** Selected layers in export order. */
  nodes: NodeInfo[]
  /** Unique animated top-level frames, in export order. */
  anims: AnimInfo[]
  /** Per-layer delay overrides for sequences (ms). */
  delays: Record<string, number>
  fileName: string
  pdfName: string
}

export interface Job {
  t: Translate
  progress(label: string, fraction: number | null): void
  notice(key: StringKey): void
  isCancelled(): boolean
}

export class Cancelled extends Error {
  constructor() {
    super('cancelled')
  }
}

export interface Outcome {
  /** The file that was saved (a single export or a zip). */
  saved: OutputFile
  /** Individual files, for the size list. */
  files: OutputFile[]
  /** Image preview is possible (single GIF / WebP). */
  previewable: boolean
}

// ---- planning (drives the summary line and the export button) --------------

export interface Plan {
  error: string | null
  warning: string | null
  summary: string[]
}

function videoSize(anim: AnimInfo, scale: number) {
  let w = anim.width * scale
  let h = anim.height * scale
  const k = Math.min(1, VIDEO_MAX.w / w, VIDEO_MAX.h / h)
  w = Math.round(w * k)
  h = Math.round(h * k)
  return { w, h }
}

const tooLarge = (w: number, h: number) => w * h > MAX_FRAME_PIXELS || w > MAX_SIDE || h > MAX_SIDE

export function planExport(input: ExportInput, t: Translate, env: { webp: boolean; motion: boolean }): Plan {
  const { settings: s, nodes, anims } = input
  const plan: Plan = { error: null, warning: null, summary: [] }
  const tab = s.tab
  const animated = tab === 'gif' || (tab === 'webp' && s.webp.mode === 'animated')

  if (tab === 'webp' && !env.webp) {
    plan.error = t('webpUnsupported')
    return plan
  }

  if (animated && s.anim.source === 'animation') {
    if (!env.motion) {
      plan.error = t('motionUnavailable')
      return plan
    }
    if (anims.length === 0) {
      plan.error = nodes.length ? t('needAnimation') : t('needSelection')
      return plan
    }
    const scale = tab === 'gif' ? s.gif.scale : s.webp.scale
    const first = videoSize(anims[0], scale)
    const frames = anims.map((a) => Math.max(1, Math.round(a.duration * s.anim.fps)))
    plan.summary.push(t('summarySize', { w: first.w, h: first.h }))
    if (anims.length === 1) {
      plan.summary.push(t('summaryFrames', { n: frames[0] }))
      plan.summary.push(t('summaryDuration', { s: anims[0].duration.toFixed(1) }))
    } else {
      plan.summary.push(t('summaryFiles', { n: anims.length }))
    }
    if (Math.max(...frames) > MAX_FRAMES) plan.error = t('tooManyFrames', { n: MAX_FRAMES })
    const skipped = nodes.filter((n) => !n.anim).length
    if (skipped) plan.warning = t('skippedLayers', { n: skipped })
    return plan
  }

  if (nodes.length === 0) {
    plan.error = t('needSelection')
    return plan
  }

  if (animated) {
    if (nodes.length < 2) {
      plan.error = t('needTwoFrames')
      return plan
    }
    const scale = tab === 'gif' ? s.gif.scale : s.webp.scale
    const w = Math.round(nodes[0].width * scale)
    const h = Math.round(nodes[0].height * scale)
    plan.summary.push(t('summarySize', { w, h }), t('summaryFrames', { n: nodes.length }))
    if (nodes.length > MAX_FRAMES) plan.error = t('tooManyFrames', { n: MAX_FRAMES })
    else if (tooLarge(w, h)) plan.error = t('frameTooLarge')
    else if (w * h * nodes.length > SLOW_PIXELS) plan.warning = t('slowWarning')
    return plan
  }

  const scale = tab === 'webp' ? s.webp.scale : s.pdf.mode === 'compressed' ? s.pdf.scale : 0
  if (scale && nodes.some((n) => tooLarge(n.width * scale, n.height * scale))) plan.error = t('frameTooLarge')
  if (tab === 'webp') {
    if (nodes.length === 1) {
      plan.summary.push(t('summarySize', { w: Math.round(nodes[0].width * scale), h: Math.round(nodes[0].height * scale) }))
    } else {
      plan.summary.push(t('summaryFiles', { n: nodes.length }))
    }
  } else {
    plan.summary.push(
      s.pdf.output === 'one' ? t('summaryPages', { n: nodes.length }) : t('summaryFiles', { n: nodes.length }),
    )
  }
  return plan
}

// ---- frame sources ----------------------------------------------------------

interface FrameSource {
  count: number
  width: number
  height: number
  /** Draws frame i into a reused surface. */
  draw(i: number): Promise<Surface>
  close(): void
}

function check(job: Job) {
  if (job.isCancelled()) throw new Cancelled()
}

/** One frame per selected layer, all fitted into the first layer's size. */
async function sequenceSource(nodes: NodeInfo[], scale: number, background: string | null, job: Job, share: number): Promise<FrameSource> {
  const pngs: Uint8Array[] = []
  for (let i = 0; i < nodes.length; i++) {
    check(job)
    job.progress(job.t('stepRender', { i: i + 1, n: nodes.length }), (i / nodes.length) * share)
    pngs.push(await requestBytes({ type: 'export-image', nodeId: nodes[i].id, constraint: { type: 'SCALE', value: scale } }))
  }
  const first = await decodeImage(pngs[0])
  const surface = createSurface(first.width, first.height)
  first.close()
  return {
    count: pngs.length,
    width: surface.canvas.width,
    height: surface.canvas.height,
    async draw(i) {
      const bmp = await decodeImage(pngs[i])
      drawContained(surface, bmp, background)
      bmp.close()
      return surface
    },
    close() {
      pngs.length = 0
    },
  }
}

/** Figma renders the animation as video (WebM, else MP4); we read it back frame by frame. */
async function openAnimation(anim: AnimInfo, fps: number, scale: number, job: Job): Promise<VideoReader> {
  const attempts = [
    { format: 'WEBM' as const, mime: 'video/webm' },
    { format: 'MP4' as const, mime: 'video/mp4' },
  ]
  let lastError: unknown = null
  for (const a of attempts) {
    check(job)
    job.progress(job.t('stepVideo'), null)
    let bytes: Uint8Array
    try {
      bytes = await requestBytes({
        type: 'export-animation',
        nodeId: anim.frameId,
        format: a.format,
        fps: videoFpsFor(fps),
        scale,
        quality: 'HIGH',
      })
    } catch (e) {
      if (e instanceof SandboxError && e.code !== 'failed') throw e
      lastError = e
      continue
    }
    try {
      const reader = await openVideo(bytes, a.mime)
      if (a.format === 'MP4') job.notice('fallbackMp4')
      return reader
    } catch (e) {
      lastError = e
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Could not read the animation.')
}

function videoSource(reader: VideoReader, fps: number): FrameSource {
  const count = Math.min(MAX_FRAMES, Math.max(1, Math.round(reader.duration * fps)))
  return {
    count,
    width: reader.width,
    height: reader.height,
    draw: (i) => reader.drawAt((i + 0.5) / fps),
    close: () => reader.close(),
  }
}

// ---- encoders ---------------------------------------------------------------

async function encodeGif(src: FrameSource, delays: number[], s: Settings, transparent: boolean, job: Job, from: number): Promise<Uint8Array> {
  const { colors, palette, dither } = s.gif
  let globalPalette = null
  if (palette === 'global') {
    job.progress(job.t('stepPalette'), from)
    const picks = Math.min(src.count, 12)
    const samples: Uint8ClampedArray[] = []
    for (let k = 0; k < picks; k++) {
      check(job)
      const i = Math.floor((k * src.count) / picks)
      const surface = await src.draw(i)
      samples.push(surface.ctx.getImageData(0, 0, src.width, src.height).data)
    }
    globalPalette = buildPalette(samplePixels(samples), colors, transparent)
  }
  const sink = await createGifSink({
    width: src.width,
    height: src.height,
    maxColors: colors,
    dither,
    transparent,
    repeat: gifRepeat(s.anim.loop),
    globalPalette,
  })
  try {
    let ack: Promise<void> = Promise.resolve()
    for (let i = 0; i < src.count; i++) {
      check(job)
      job.progress(job.t('stepEncode', { i: i + 1, n: src.count }), from + (i / src.count) * (1 - from))
      const surface = await src.draw(i)
      const pixels = surface.ctx.getImageData(0, 0, src.width, src.height).data
      await ack
      ack = sink.addFrame(pixels, delays[i])
    }
    await ack
    check(job)
    return await sink.finish()
  } finally {
    sink.dispose()
  }
}

async function encodeAnimatedWebp(src: FrameSource, durations: number[], s: Settings, job: Job, from: number): Promise<Uint8Array> {
  const frames: Uint8Array[] = []
  for (let i = 0; i < src.count; i++) {
    check(job)
    job.progress(job.t('stepWebp', { i: i + 1, n: src.count }), from + (i / src.count) * (1 - from))
    const surface = await src.draw(i)
    frames.push(await canvasToWebp(surface.canvas, s.webp.quality, s.webp.lossless))
  }
  return assembleAnimatedWebp(frames, durations, s.anim.loop)
}

// ---- tab exports ------------------------------------------------------------

const base = (name: string) => sanitizeFileName(name)

async function finishFiles(files: OutputFile[], zipName: string, job: Job, previewable: boolean): Promise<Outcome> {
  check(job)
  let saved = files[0]
  if (files.length > 1) {
    job.progress(job.t('stepPack'), 1)
    saved = { name: zipName, blob: await zipFiles(files) }
  }
  saveBlob(saved.blob, saved.name)
  return { saved, files, previewable: previewable && files.length === 1 }
}

async function exportGif(input: ExportInput, job: Job): Promise<Outcome> {
  const s = input.settings
  if (s.anim.source === 'sequence') {
    const background = s.gif.background === 'color' ? s.gif.bgColor : null
    const src = await sequenceSource(input.nodes, s.gif.scale, background, job, 0.4)
    try {
      const delays = input.nodes.map((n) => snapGifDelay(input.delays[n.id] ?? s.anim.delay))
      const bytes = await encodeGif(src, delays, s, background === null, job, 0.4)
      const name = base(input.nodes[0].name) + '.gif'
      return finishFiles([{ name, blob: bytesToBlob(bytes, 'image/gif') }], name, job, true)
    } finally {
      src.close()
    }
  }

  const files: OutputFile[] = []
  for (const anim of input.anims) {
    check(job)
    let bytes: Uint8Array | null = null
    if (s.gif.engine === 'hq') {
      let reader: VideoReader | null = null
      try {
        reader = await openAnimation(anim, s.anim.fps, s.gif.scale, job)
      } catch (e) {
        if (e instanceof Cancelled || (e instanceof SandboxError && e.code !== 'failed')) throw e
        job.notice('fallbackNative')
      }
      if (reader) {
        const src = videoSource(reader, s.anim.fps)
        try {
          bytes = await encodeGif(src, fpsDurations(src.count, s.anim.fps, 10), s, false, job, 0)
        } finally {
          src.close()
        }
      }
    }
    if (!bytes) {
      job.progress(job.t('stepVideo'), null)
      bytes = await requestBytes({
        type: 'export-animation',
        nodeId: anim.frameId,
        format: 'GIF',
        fps: s.anim.fps,
        scale: s.gif.scale,
        loopCount: nativeLoopCount(s.anim.loop),
      })
    }
    files.push({ name: base(anim.frameName) + '.gif', blob: bytesToBlob(bytes, 'image/gif') })
  }
  return finishFiles(dedupe(files), `${base(input.fileName)} - GIF.zip`, job, true)
}

async function exportWebp(input: ExportInput, job: Job): Promise<Outcome> {
  const s = input.settings
  if (s.webp.mode === 'images') {
    const files: OutputFile[] = []
    const n = input.nodes.length
    for (let i = 0; i < n; i++) {
      check(job)
      job.progress(job.t('stepRender', { i: i + 1, n }), i / n)
      const node = input.nodes[i]
      const png = await requestBytes({ type: 'export-image', nodeId: node.id, constraint: { type: 'SCALE', value: s.webp.scale } })
      const bmp = await decodeImage(png)
      const surface = createSurface(bmp.width, bmp.height)
      surface.ctx.drawImage(bmp, 0, 0)
      bmp.close()
      const bytes = await canvasToWebp(surface.canvas, s.webp.quality, s.webp.lossless)
      files.push({ name: base(node.name) + '.webp', blob: bytesToBlob(bytes, 'image/webp') })
    }
    return finishFiles(dedupe(files), `${base(input.fileName)} - WebP.zip`, job, true)
  }

  if (s.anim.source === 'sequence') {
    const src = await sequenceSource(input.nodes, s.webp.scale, null, job, 0.4)
    try {
      const durations = input.nodes.map((n) => Math.max(10, Math.round(input.delays[n.id] ?? s.anim.delay)))
      const bytes = await encodeAnimatedWebp(src, durations, s, job, 0.4)
      const name = base(input.nodes[0].name) + '.webp'
      return finishFiles([{ name, blob: bytesToBlob(bytes, 'image/webp') }], name, job, true)
    } finally {
      src.close()
    }
  }

  const files: OutputFile[] = []
  for (const anim of input.anims) {
    const reader = await openAnimation(anim, s.anim.fps, s.webp.scale, job)
    const src = videoSource(reader, s.anim.fps)
    try {
      const bytes = await encodeAnimatedWebp(src, fpsDurations(src.count, s.anim.fps, 1), s, job, 0)
      files.push({ name: base(anim.frameName) + '.webp', blob: bytesToBlob(bytes, 'image/webp') })
    } finally {
      src.close()
    }
  }
  return finishFiles(dedupe(files), `${base(input.fileName)} - WebP.zip`, job, true)
}

async function exportPdf(input: ExportInput, job: Job): Promise<Outcome> {
  const s = input.settings
  const title = input.pdfName.trim() || input.fileName
  const n = input.nodes.length
  const files: OutputFile[] = []

  if (s.pdf.mode === 'vector') {
    const pdfs: Uint8Array[] = []
    for (let i = 0; i < n; i++) {
      check(job)
      job.progress(job.t('stepRender', { i: i + 1, n }), (i / n) * 0.8)
      pdfs.push(await requestBytes({ type: 'export-pdf', nodeId: input.nodes[i].id }))
    }
    check(job)
    if (s.pdf.output === 'one') {
      job.progress(job.t('stepPdf'), 0.9)
      files.push({ name: base(title) + '.pdf', blob: bytesToBlob(await mergePdfs(pdfs, title), 'application/pdf') })
    } else {
      pdfs.forEach((bytes, i) => files.push({ name: base(input.nodes[i].name) + '.pdf', blob: bytesToBlob(bytes, 'application/pdf') }))
    }
  } else {
    const pages: { jpg: Uint8Array; width: number; height: number; name: string }[] = []
    for (let i = 0; i < n; i++) {
      check(job)
      job.progress(job.t('stepRender', { i: i + 1, n }), (i / n) * 0.8)
      const node = input.nodes[i]
      const png = await requestBytes({ type: 'export-image', nodeId: node.id, constraint: { type: 'SCALE', value: s.pdf.scale } })
      const bmp = await decodeImage(png)
      const surface = createSurface(bmp.width, bmp.height)
      surface.ctx.fillStyle = '#ffffff' // JPEG has no transparency
      surface.ctx.fillRect(0, 0, bmp.width, bmp.height)
      surface.ctx.drawImage(bmp, 0, 0)
      const jpg = new Uint8Array(await (await canvasToBlob(surface.canvas, 'image/jpeg', s.pdf.quality / 100)).arrayBuffer())
      pages.push({ jpg, width: bmp.width / s.pdf.scale, height: bmp.height / s.pdf.scale, name: node.name })
      bmp.close()
    }
    check(job)
    job.progress(job.t('stepPdf'), 0.9)
    if (s.pdf.output === 'one') {
      files.push({ name: base(title) + '.pdf', blob: bytesToBlob(await imagesToPdf(pages, title), 'application/pdf') })
    } else {
      for (const p of pages) {
        files.push({ name: base(p.name) + '.pdf', blob: bytesToBlob(await imagesToPdf([p], p.name), 'application/pdf') })
      }
    }
  }
  return finishFiles(dedupe(files), `${base(title)} - PDF.zip`, job, false)
}

/** Unique names inside one export (layers often share names). */
function dedupe(files: OutputFile[]): OutputFile[] {
  const names = uniqueFileNames(
    files.map((f) => f.name.replace(/\.[^.]+$/, '')),
    '',
  )
  return files.map((f, i) => ({ ...f, name: names[i] + (/\.[^.]+$/.exec(f.name)?.[0] ?? '') }))
}

export function runExport(input: ExportInput, job: Job): Promise<Outcome> {
  switch (input.settings.tab) {
    case 'gif':
      return exportGif(input, job)
    case 'webp':
      return exportWebp(input, job)
    case 'pdf':
      return exportPdf(input, job)
  }
}
