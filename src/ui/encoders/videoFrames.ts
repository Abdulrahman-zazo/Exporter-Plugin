// Read frames out of a video file (Figma's WEBM / MP4 export) by seeking a hidden <video>.

export interface VideoReader {
  width: number
  height: number
  /** Seconds. */
  duration: number
  /** Seek and draw the frame into the reader's canvas (reused between calls). */
  drawAt(time: number): Promise<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }>
  close(): void
}

function once(el: HTMLMediaElement, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      el.removeEventListener(event, ok)
      el.removeEventListener('error', bad)
    }
    const ok = () => {
      cleanup()
      resolve()
    }
    const bad = () => {
      cleanup()
      reject(new Error(`Video could not be read (${el.error?.message || 'unknown error'}).`))
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`Timed out waiting for video "${event}".`))
    }, timeoutMs)
    el.addEventListener(event, ok)
    el.addEventListener('error', bad)
  })
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error ?? new Error('Could not read video.'))
    r.readAsDataURL(blob)
  })
}

async function load(video: HTMLVideoElement, src: string): Promise<void> {
  const ready = once(video, 'loadeddata', 15000)
  video.src = src
  video.load()
  await ready
}

export async function openVideo(bytes: Uint8Array, mime: string): Promise<VideoReader> {
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime })
  if (!document.createElement('video').canPlayType(mime)) throw new Error(`This browser cannot play ${mime}.`)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;opacity:0;pointer-events:none'
  document.body.appendChild(video)
  let url: string | null = URL.createObjectURL(blob)
  const close = () => {
    video.removeAttribute('src')
    video.load()
    video.remove()
    if (url) URL.revokeObjectURL(url)
    url = null
  }
  try {
    try {
      await load(video, url)
    } catch {
      // Some hosts block blob: media. Try a data: URL instead.
      URL.revokeObjectURL(url)
      url = null
      await load(video, await readAsDataUrl(blob))
    }
    if (!Number.isFinite(video.duration)) {
      // Streams without a duration header (e.g. MediaRecorder output): seek far to resolve it.
      const settled = once(video, 'seeked', 5000)
      video.currentTime = 1e7
      await settled
    }
    const duration = video.duration
    const width = video.videoWidth
    const height = video.videoHeight
    if (!Number.isFinite(duration) || duration <= 0 || !width || !height) throw new Error('Video has no readable frames.')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Canvas is not available.')
    return {
      width,
      height,
      duration,
      async drawAt(time: number) {
        const t = Math.max(0, Math.min(duration - 0.001, time))
        if (Math.abs(video.currentTime - t) > 1e-4) {
          const seeked = once(video, 'seeked', 5000)
          video.currentTime = t
          await seeked
        }
        ctx.clearRect(0, 0, width, height)
        ctx.drawImage(video, 0, 0, width, height)
        return { canvas, ctx }
      },
      close,
    }
  } catch (e) {
    close()
    throw e
  }
}
