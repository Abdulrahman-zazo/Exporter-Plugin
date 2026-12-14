// Runs GIF encoding in a Web Worker, or on the main thread if a worker cannot start
// (for example when the host's content security policy blocks Blob workers).
import workerSource from 'virtual:gif-worker'
import { GifBuilder } from './gifCore'
import type { GifConfig } from './gifCore'

export interface GifSink {
  /** Resolves when the frame has been encoded. The pixel buffer is transferred. */
  addFrame(rgba: Uint8ClampedArray, delayMs: number): Promise<void>
  finish(): Promise<Uint8Array>
  dispose(): void
  readonly inWorker: boolean
}

type Reply = { type: 'ready' } | { type: 'frame-done' } | { type: 'done'; bytes: Uint8Array } | { type: 'error'; message: string }

function startWorker(config: GifConfig): Promise<GifSink> {
  return new Promise((resolveStart, rejectStart) => {
    let url = ''
    let worker: Worker
    try {
      url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
      worker = new Worker(url)
    } catch (e) {
      if (url) URL.revokeObjectURL(url)
      rejectStart(e)
      return
    }
    // Replies arrive in the order requests were sent.
    const waiting: { resolve: (r: Reply) => void; reject: (e: Error) => void }[] = []
    let failed: Error | null = null
    let started = false
    const fail = (err: Error) => {
      failed = err
      for (const w of waiting.splice(0)) w.reject(err)
      if (!started) rejectStart(err)
    }
    const call = (msg: unknown, transfer: Transferable[] = []): Promise<Reply> => {
      if (failed) return Promise.reject(failed)
      return new Promise((resolve, reject) => {
        waiting.push({ resolve, reject })
        worker.postMessage(msg, transfer)
      })
    }
    worker.onmessage = (e: MessageEvent<Reply>) => {
      const reply = e.data
      if (reply.type === 'error') {
        fail(new Error(reply.message))
        return
      }
      waiting.shift()?.resolve(reply)
    }
    worker.onerror = (e) => {
      e.preventDefault()
      fail(new Error(e.message || 'GIF worker failed to start.'))
    }
    const timer = setTimeout(() => fail(new Error('GIF worker did not start in time.')), 4000)
    const dispose = () => {
      worker.terminate()
      URL.revokeObjectURL(url)
    }
    call({ type: 'init', config }).then(
      () => {
        clearTimeout(timer)
        started = true
        resolveStart({
          inWorker: true,
          addFrame: (rgba, delay) =>
            call({ type: 'frame', buffer: rgba.buffer, delay }, [rgba.buffer]).then(() => undefined),
          finish: () =>
            call({ type: 'finish' }).then((r) => {
              if (r.type !== 'done') throw new Error('Unexpected reply from the GIF worker.')
              return r.bytes
            }),
          dispose,
        })
      },
      (err) => {
        clearTimeout(timer)
        dispose()
        rejectStart(err)
      },
    )
  })
}

function mainThreadSink(config: GifConfig): GifSink {
  const builder = new GifBuilder(config)
  const breathe = () => new Promise<void>((r) => setTimeout(r, 0))
  return {
    inWorker: false,
    async addFrame(rgba, delay) {
      await breathe()
      builder.addFrame(rgba, delay)
    },
    async finish() {
      await breathe()
      return builder.finish()
    },
    dispose() {},
  }
}

export async function createGifSink(config: GifConfig): Promise<GifSink> {
  try {
    return await startWorker(config)
  } catch {
    return mainThreadSink(config)
  }
}
