// GIF encoding worker. Bundled to a string and started from a Blob URL.
import { GifBuilder } from '../encoders/gifCore'
import type { GifConfig } from '../encoders/gifCore'

type Incoming =
  | { type: 'init'; config: GifConfig }
  | { type: 'frame'; buffer: ArrayBuffer; delay: number }
  | { type: 'finish' }

interface WorkerScope {
  onmessage: ((e: MessageEvent<Incoming>) => void) | null
  postMessage(message: unknown, transfer?: Transferable[]): void
}

const scope = self as unknown as WorkerScope
let builder: GifBuilder | null = null

scope.onmessage = (e) => {
  const msg = e.data
  try {
    if (msg.type === 'init') {
      builder = new GifBuilder(msg.config)
      scope.postMessage({ type: 'ready' })
    } else if (msg.type === 'frame') {
      if (!builder) throw new Error('Encoder not initialised.')
      builder.addFrame(new Uint8ClampedArray(msg.buffer), msg.delay)
      scope.postMessage({ type: 'frame-done' })
    } else if (msg.type === 'finish') {
      if (!builder) throw new Error('Encoder not initialised.')
      const bytes = builder.finish()
      builder = null
      scope.postMessage({ type: 'done', bytes }, [bytes.buffer])
    }
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
