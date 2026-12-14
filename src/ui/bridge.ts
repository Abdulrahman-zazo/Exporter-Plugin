// Messaging with the Figma sandbox. Requests are matched to replies by requestId.
import type { ErrorCode, ResultMessage, SandboxMessage, SelectionMessage, UiMessage, UiRequest } from '../shared/messages'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
export type RequestBody = DistributiveOmit<UiRequest, 'requestId'>

export class SandboxError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message)
  }
}

let nextId = 1
const pending = new Map<number, { resolve: (r: ResultMessage) => void; reject: (e: Error) => void }>()
const selectionListeners = new Set<(m: SelectionMessage) => void>()
let lastSelection: SelectionMessage | null = null

export function send(msg: UiMessage): void {
  parent.postMessage({ pluginMessage: msg }, '*')
}

export function request(body: RequestBody): Promise<ResultMessage> {
  const requestId = nextId++
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    send({ ...body, requestId } as UiRequest)
  })
}

export async function requestBytes(body: RequestBody): Promise<Uint8Array> {
  const reply = await request(body)
  if (!reply.bytes) throw new SandboxError('failed', 'Figma returned no data.')
  return reply.bytes
}

export function onSelection(listener: (m: SelectionMessage) => void): () => void {
  selectionListeners.add(listener)
  if (lastSelection) listener(lastSelection)
  return () => selectionListeners.delete(listener)
}

window.addEventListener('message', (event: MessageEvent) => {
  const msg = (event.data && event.data.pluginMessage) as SandboxMessage | undefined
  if (!msg || typeof msg !== 'object') return
  if (msg.type === 'selection') {
    lastSelection = msg
    for (const l of selectionListeners) l(msg)
    return
  }
  const waiter = pending.get(msg.requestId)
  if (!waiter) return
  pending.delete(msg.requestId)
  if (msg.type === 'result') waiter.resolve(msg)
  else waiter.reject(new SandboxError(msg.code, msg.message))
})
