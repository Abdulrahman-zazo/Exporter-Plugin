// Message contract between the Figma sandbox (code.ts) and the UI iframe.
// Both sides import from here; keep it free of DOM and Figma globals.

/** The top-level frame that owns a Figma animation. Video export only works on it. */
export interface AnimInfo {
  frameId: string
  frameName: string
  width: number
  height: number
  /** Longest timeline duration in seconds. */
  duration: number
}

export interface NodeInfo {
  id: string
  name: string
  type: string
  width: number
  height: number
  /** Canvas position (absolute bounding box). */
  x: number
  y: number
  /** Index of the node inside its parent (bottom-most layer is 0). */
  layerIndex: number
  /** Animation this layer takes part in, or null when it has none / motion is unavailable. */
  anim: AnimInfo | null
}

export type ExportConstraint = { type: 'SCALE' | 'WIDTH' | 'HEIGHT'; value: number }

export type AnimationFormat = 'GIF' | 'WEBM' | 'MP4'

/** Scales Figma accepts for video / animated exports. */
export const VIDEO_SCALES = [0.5, 0.75, 1, 1.5, 2, 3, 4] as const
export const NATIVE_GIF_FPS = [8, 12, 15, 24, 30] as const
export const VIDEO_FPS = [12, 24, 30, 60] as const

// ---- UI -> sandbox -------------------------------------------------------

export interface ExportImageRequest {
  type: 'export-image'
  requestId: number
  nodeId: string
  constraint: ExportConstraint
}
export interface ExportPdfRequest {
  type: 'export-pdf'
  requestId: number
  nodeId: string
}
export interface ExportAnimationRequest {
  type: 'export-animation'
  requestId: number
  nodeId: string
  format: AnimationFormat
  fps: number
  scale: number
  /** GIF only. 0 loops forever. */
  loopCount?: number
  /** WEBM / MP4 only. */
  quality?: 'LOW' | 'MEDIUM' | 'HIGH'
}
export interface LoadSettingsRequest {
  type: 'load-settings'
  requestId: number
}

/** Requests that expect a `result` or `error` reply with the same requestId. */
export type UiRequest = ExportImageRequest | ExportPdfRequest | ExportAnimationRequest | LoadSettingsRequest

export type UiMessage =
  | { type: 'ui-ready' }
  | { type: 'save-settings'; settings: unknown }
  | { type: 'notify'; message: string; error?: boolean }
  | UiRequest

// ---- sandbox -> UI -------------------------------------------------------

export interface SelectionMessage {
  type: 'selection'
  fileName: string
  /** False when this Figma build does not expose the motion API. */
  motionSupported: boolean
  /** True when the selection had more than MAX_NODES layers. */
  truncated: boolean
  nodes: NodeInfo[]
}
export interface ResultMessage {
  type: 'result'
  requestId: number
  bytes?: Uint8Array
  settings?: unknown
}
export type ErrorCode = 'not-found' | 'no-animation' | 'unsupported' | 'failed'
export interface ErrorMessage {
  type: 'error'
  requestId: number
  code: ErrorCode
  message: string
}

export type SandboxMessage = SelectionMessage | ResultMessage | ErrorMessage

export const MAX_NODES = 200
export const SETTINGS_KEY = 'trend-export:settings:v1'
