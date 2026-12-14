// Map RGBA pixels onto a palette, with optional dithering.
// Pure functions: used by the GIF worker, the main-thread fallback and the tests.

export type Dither = 'fs' | 'ordered' | 'none'

export interface Palette {
  /** RGB entries, at most 256. */
  colors: number[][]
  /** Index of the fully transparent entry, or -1 when the palette is opaque. */
  transparentIndex: number
}

/** Pixels with alpha below this become transparent (GIF has 1-bit alpha). */
export const ALPHA_CUTOFF = 128

type Lookup = (r: number, g: number, b: number) => number

/**
 * Nearest palette colour, cached per RGB666 bucket. Uses a cheap perceptual
 * weighting (green matters most, blue least). The transparent entry is never chosen.
 */
export function createLookup(palette: Palette): Lookup {
  const n = palette.colors.length
  const pr = new Int32Array(n)
  const pg = new Int32Array(n)
  const pb = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    pr[i] = palette.colors[i][0]
    pg[i] = palette.colors[i][1]
    pb[i] = palette.colors[i][2]
  }
  const skip = palette.transparentIndex
  const cache = new Int16Array(1 << 18).fill(-1)
  return (r, g, b) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2)
    let idx = cache[key]
    if (idx >= 0) return idx
    let best = Infinity
    idx = 0
    for (let i = 0; i < n; i++) {
      if (i === skip) continue
      const dr = r - pr[i]
      const dg = g - pg[i]
      const db = b - pb[i]
      const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db
      if (d < best) {
        best = d
        idx = i
      }
    }
    cache[key] = idx
    return idx
  }
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

function orderedSpread(colorCount: number): number {
  if (colorCount >= 256) return 16
  if (colorCount >= 128) return 20
  if (colorCount >= 64) return 28
  return 36
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)

/** Returns one palette index per pixel. */
export function mapToPalette(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  palette: Palette,
  dither: Dither,
): Uint8Array {
  const out = new Uint8Array(width * height)
  const lookup = createLookup(palette)
  const ti = palette.transparentIndex
  const hasAlpha = ti >= 0

  if (dither === 'none' || dither === 'ordered') {
    const spread = orderedSpread(palette.colors.length)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        const p = i * 4
        if (hasAlpha && rgba[p + 3] < ALPHA_CUTOFF) {
          out[i] = ti
          continue
        }
        if (dither === 'none') {
          out[i] = lookup(rgba[p], rgba[p + 1], rgba[p + 2])
        } else {
          const t = ((BAYER4[((y & 3) << 2) | (x & 3)] + 0.5) / 16 - 0.5) * spread
          out[i] = lookup(clamp(Math.round(rgba[p] + t)), clamp(Math.round(rgba[p + 1] + t)), clamp(Math.round(rgba[p + 2] + t)))
        }
      }
    }
    return out
  }

  // Floyd–Steinberg, serpentine scan. Error rows are padded by one pixel on each side.
  const pr = palette.colors.map((c) => c[0])
  const pg = palette.colors.map((c) => c[1])
  const pb = palette.colors.map((c) => c[2])
  let cur = new Float32Array((width + 2) * 3)
  let next = new Float32Array((width + 2) * 3)
  for (let y = 0; y < height; y++) {
    const ltr = (y & 1) === 0
    const dir = ltr ? 1 : -1
    for (let k = 0; k < width; k++) {
      const x = ltr ? k : width - 1 - k
      const i = y * width + x
      const p = i * 4
      if (hasAlpha && rgba[p + 3] < ALPHA_CUTOFF) {
        out[i] = ti
        continue
      }
      const e = (x + 1) * 3
      const r = clamp(Math.round(rgba[p] + cur[e]))
      const g = clamp(Math.round(rgba[p + 1] + cur[e + 1]))
      const b = clamp(Math.round(rgba[p + 2] + cur[e + 2]))
      const idx = lookup(r, g, b)
      out[i] = idx
      const er = r - pr[idx]
      const eg = g - pg[idx]
      const eb = b - pb[idx]
      const f = e + dir * 3 // next pixel in scan direction
      const bk = e - dir * 3 // previous pixel in scan direction
      cur[f] += (er * 7) / 16
      cur[f + 1] += (eg * 7) / 16
      cur[f + 2] += (eb * 7) / 16
      next[bk] += (er * 3) / 16
      next[bk + 1] += (eg * 3) / 16
      next[bk + 2] += (eb * 3) / 16
      next[e] += (er * 5) / 16
      next[e + 1] += (eg * 5) / 16
      next[e + 2] += (eb * 5) / 16
      next[f] += er / 16
      next[f + 1] += eg / 16
      next[f + 2] += eb / 16
    }
    const swap = cur
    cur = next
    next = swap
    next.fill(0)
  }
  return out
}
