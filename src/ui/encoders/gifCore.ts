// GIF building blocks shared by the worker, the main-thread fallback and tests.
import { GIFEncoder, quantize } from 'gifenc'
import { ALPHA_CUTOFF, mapToPalette } from './dither'
import type { Dither, Palette } from './dither'

export type { Dither, Palette }

export interface GifConfig {
  width: number
  height: number
  maxColors: number
  dither: Dither
  /** Keep 1-bit transparency (frames are not composited onto a background). */
  transparent: boolean
  /** gifenc repeat: 0 forever, -1 play once, n = extra repetitions. */
  repeat: number
  /** One palette for all frames, or null for a palette per frame. */
  globalPalette: Palette | null
}

/** Quantise pixels to at most `maxColors` entries (one of them reserved for transparency when asked). */
export function buildPalette(rgba: Uint8Array | Uint8ClampedArray, maxColors: number, transparent: boolean): Palette {
  if (!transparent) {
    return { colors: quantize(rgba, maxColors, { format: 'rgb565' }), transparentIndex: -1 }
  }
  // Quantise only the visible pixels, then append the transparent entry.
  const total = rgba.length >> 2
  let count = 0
  for (let i = 0; i < total; i++) if (rgba[i * 4 + 3] >= ALPHA_CUTOFF) count++
  const colors: number[][] = []
  if (count > 0) {
    const opaque = new Uint8Array(count * 4)
    let o = 0
    for (let i = 0; i < total; i++) {
      const p = i * 4
      if (rgba[p + 3] < ALPHA_CUTOFF) continue
      opaque[o] = rgba[p]
      opaque[o + 1] = rgba[p + 1]
      opaque[o + 2] = rgba[p + 2]
      opaque[o + 3] = 255
      o += 4
    }
    for (const c of quantize(opaque, Math.max(2, maxColors - 1), { format: 'rgb565' })) colors.push([c[0], c[1], c[2]])
  } else {
    colors.push([0, 0, 0])
  }
  colors.push([0, 0, 0])
  return { colors, transparentIndex: colors.length - 1 }
}

/**
 * Even sample of pixels from several frames, used to build a shared palette.
 * Keeps the total at or below `maxPixels`.
 */
export function samplePixels(frames: (Uint8Array | Uint8ClampedArray)[], maxPixels = 1_000_000): Uint8Array {
  const totalPixels = frames.reduce((sum, f) => sum + (f.length >> 2), 0)
  const stride = Math.max(1, Math.ceil(totalPixels / maxPixels))
  const out = new Uint8Array(Math.ceil(totalPixels / stride) * 4 + 4 * frames.length)
  let o = 0
  for (const f of frames) {
    const n = f.length >> 2
    for (let i = 0; i < n; i += stride) {
      const p = i * 4
      out[o++] = f[p]
      out[o++] = f[p + 1]
      out[o++] = f[p + 2]
      out[o++] = f[p + 3]
    }
  }
  return out.subarray(0, o)
}

/** Incremental GIF writer: add frames one by one, then finish. */
export class GifBuilder {
  private readonly gif = GIFEncoder()
  private frames = 0

  constructor(private readonly config: GifConfig) {}

  addFrame(rgba: Uint8Array | Uint8ClampedArray, delayMs: number): void {
    const { width, height, maxColors, dither, transparent, repeat, globalPalette } = this.config
    if (rgba.length !== width * height * 4) throw new Error('Frame size does not match the GIF size.')
    const palette = globalPalette ?? buildPalette(rgba, maxColors, transparent)
    const index = mapToPalette(rgba, width, height, palette, dither)
    const first = this.frames === 0
    const hasAlpha = palette.transparentIndex >= 0
    this.gif.writeFrame(index, width, height, {
      palette: first || !globalPalette ? palette.colors : undefined,
      delay: delayMs,
      repeat,
      transparent: hasAlpha,
      transparentIndex: hasAlpha ? palette.transparentIndex : 0,
      dispose: hasAlpha ? 2 : 1,
    })
    this.frames++
  }

  get frameCount(): number {
    return this.frames
  }

  finish(): Uint8Array {
    if (this.frames === 0) throw new Error('No frames to encode.')
    this.gif.finish()
    return this.gif.bytes()
  }
}
