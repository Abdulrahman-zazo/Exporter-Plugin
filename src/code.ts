// Figma sandbox side. The only place that may call `figma.*`.
// All heavy work (encoding, zipping, PDF merging) happens in the UI iframe.

import { MAX_NODES, NATIVE_GIF_FPS, SETTINGS_KEY, VIDEO_FPS, VIDEO_SCALES } from './shared/messages'
import type {
  AnimInfo,
  ErrorCode,
  ExportAnimationRequest,
  NodeInfo,
  SandboxMessage,
  UiMessage,
  UiRequest,
} from './shared/messages'

figma.showUI(__html__, { width: 380, height: 640, themeColors: true, title: 'Trend Export' })

let motionSupported = true

function post(msg: SandboxMessage): void {
  figma.ui.postMessage(msg)
}

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message
  return String(e)
}

class PluginError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message)
  }
}

// ---- selection -------------------------------------------------------------

function isFrameLike(node: SceneNode): boolean {
  return node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE' || node.type === 'COMPONENT_SET'
}

/** The animation a layer takes part in. The motion API is gated, so every access is guarded. */
function readAnim(node: SceneNode): AnimInfo | null {
  if (!motionSupported) return null
  try {
    const timelines = node.timelines
    if (!timelines) {
      motionSupported = false
      return null
    }
    let duration = 0
    for (const t of timelines) if (t.duration > duration) duration = t.duration
    if (!(duration > 0)) return null
    const frame = node.parent && node.parent.type === 'PAGE' && isFrameLike(node) ? node : node.getTopLevelFrame()
    if (!frame) return null
    return { frameId: frame.id, frameName: frame.name, width: frame.width, height: frame.height, duration }
  } catch (e) {
    if (/not a supported API/i.test(errorText(e))) motionSupported = false
    return null
  }
}

function describe(node: SceneNode): NodeInfo {
  const box = 'absoluteBoundingBox' in node ? node.absoluteBoundingBox : null
  const parent = node.parent
  return {
    id: node.id,
    name: node.name,
    type: node.type,
    width: box ? box.width : 'width' in node ? node.width : 0,
    height: box ? box.height : 'height' in node ? node.height : 0,
    x: box ? box.x : 'x' in node ? node.x : 0,
    y: box ? box.y : 'y' in node ? node.y : 0,
    layerIndex: parent ? parent.children.indexOf(node) : 0,
    anim: readAnim(node),
  }
}

function sendSelection(): void {
  const selection = figma.currentPage.selection
  const nodes = selection.slice(0, MAX_NODES).map(describe)
  post({
    type: 'selection',
    fileName: figma.root.name,
    motionSupported,
    truncated: selection.length > MAX_NODES,
    nodes,
  })
}

// ---- exports ---------------------------------------------------------------

async function getExportable(id: string): Promise<SceneNode> {
  const node = await figma.getNodeByIdAsync(id)
  if (!node || node.type === 'PAGE' || node.type === 'DOCUMENT' || !('exportAsync' in node)) {
    throw new PluginError('not-found', 'Layer not found. It may have been deleted.')
  }
  return node as SceneNode
}

function pick<T extends number>(allowed: readonly T[], value: number, label: string): T {
  if ((allowed as readonly number[]).indexOf(value) === -1) {
    throw new PluginError('failed', `Unsupported ${label}: ${value}`)
  }
  return value as T
}

async function exportAnimation(req: ExportAnimationRequest): Promise<Uint8Array> {
  const node = await getExportable(req.nodeId)
  const frame = node.parent && node.parent.type === 'PAGE' ? node : node.getTopLevelFrame()
  if (!frame) throw new PluginError('no-animation', 'This layer is not inside a top-level frame.')
  const constraint = { type: 'SCALE' as const, value: pick(VIDEO_SCALES, req.scale, 'scale') }
  try {
    if (req.format === 'GIF') {
      const loopCount = Math.max(0, Math.min(1000, Math.round(req.loopCount ?? 0)))
      return await frame.exportAsync({ format: 'GIF', fps: pick(NATIVE_GIF_FPS, req.fps, 'frame rate'), loopCount, constraint })
    }
    const fps = pick(VIDEO_FPS, req.fps, 'frame rate')
    const quality = req.quality ?? 'HIGH'
    if (req.format === 'WEBM') return await frame.exportAsync({ format: 'WEBM', fps, quality, constraint })
    return await frame.exportAsync({ format: 'MP4', fps, quality, constraint })
  } catch (e) {
    const text = errorText(e)
    if (/not a supported API|not available/i.test(text)) throw new PluginError('unsupported', text)
    if (/animat/i.test(text)) throw new PluginError('no-animation', text)
    throw e
  }
}

async function handle(req: UiRequest): Promise<void> {
  try {
    switch (req.type) {
      case 'export-image': {
        const node = await getExportable(req.nodeId)
        const bytes = await node.exportAsync({ format: 'PNG', constraint: req.constraint })
        post({ type: 'result', requestId: req.requestId, bytes })
        break
      }
      case 'export-pdf': {
        const node = await getExportable(req.nodeId)
        const bytes = await node.exportAsync({ format: 'PDF' })
        post({ type: 'result', requestId: req.requestId, bytes })
        break
      }
      case 'export-animation': {
        const bytes = await exportAnimation(req)
        post({ type: 'result', requestId: req.requestId, bytes })
        break
      }
      case 'load-settings': {
        const settings = await figma.clientStorage.getAsync(SETTINGS_KEY)
        post({ type: 'result', requestId: req.requestId, settings })
        break
      }
    }
  } catch (e) {
    post({
      type: 'error',
      requestId: req.requestId,
      code: e instanceof PluginError ? e.code : 'failed',
      message: errorText(e),
    })
  }
}

// Exports run one at a time so a large export never competes with another.
let queue: Promise<void> = Promise.resolve()

figma.ui.onmessage = (msg: UiMessage) => {
  switch (msg.type) {
    case 'ui-ready':
      sendSelection()
      return
    case 'save-settings':
      figma.clientStorage.setAsync(SETTINGS_KEY, msg.settings).catch(() => undefined)
      return
    case 'notify':
      figma.notify(msg.message, { error: msg.error === true })
      return
    default:
      queue = queue.then(() => handle(msg))
  }
}

figma.on('selectionchange', sendSelection)
figma.on('currentpagechange', sendSelection)
