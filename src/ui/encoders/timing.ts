// Frame timing helpers.

/** GIF delays are stored in 1/100 s; browsers clamp anything below 20 ms. */
export function snapGifDelay(ms: number): number {
  return Math.max(20, Math.round(ms / 10) * 10)
}

/**
 * Per-frame durations for `count` frames at `fps`, rounded to `unitMs`
 * with cumulative rounding so the total stays accurate.
 */
export function fpsDurations(count: number, fps: number, unitMs: number): number[] {
  const out: number[] = []
  let prev = 0
  for (let i = 1; i <= count; i++) {
    const t = Math.round((i * 1000) / fps / unitMs) * unitMs
    out.push(Math.max(unitMs, t - prev))
    prev = t
  }
  return out
}

/** UI loop setting (0 = forever, n = number of plays) -> gifenc `repeat`. */
export function gifRepeat(plays: number): number {
  if (plays <= 0) return 0
  if (plays === 1) return -1
  return plays - 1
}

/** UI loop setting -> Figma's native GIF `loopCount` (0 = forever). */
export function nativeLoopCount(plays: number): number {
  if (plays <= 0) return 0
  return Math.max(1, plays - 1)
}

/** Video frame rate to request from Figma for a target GIF/WebP frame rate (an exact multiple). */
export function videoFpsFor(targetFps: number): 12 | 24 | 30 | 60 {
  if (targetFps === 12) return 12
  if (targetFps === 8 || targetFps === 24) return 24
  return 30
}
