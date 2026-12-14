import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mapToPalette } from '../src/ui/encoders/dither'
import { buildPalette, GifBuilder, samplePixels } from '../src/ui/encoders/gifCore'

function gradient(w: number, h: number, shift: number, holes = false): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4
      px[p] = (x * 255) / (w - 1)
      px[p + 1] = (y * 255) / (h - 1)
      px[p + 2] = (shift * 40) % 256
      px[p + 3] = holes && (x + y) % 7 === 0 ? 0 : 255
    }
  }
  return px
}

/** Walk the GIF block structure and count frames; checks the format is well-formed. */
function inspectGif(bytes: Uint8Array) {
  assert.equal(String.fromCharCode(...bytes.subarray(0, 6)), 'GIF89a')
  const width = bytes[6] | (bytes[7] << 8)
  const height = bytes[8] | (bytes[9] << 8)
  let o = 13
  if (bytes[10] & 0x80) o += 3 * (1 << ((bytes[10] & 7) + 1))
  let frames = 0
  let loop: number | null = null
  const delays: number[] = []
  const transparent: boolean[] = []
  const skipSubBlocks = () => {
    while (bytes[o] !== 0) o += bytes[o] + 1
    o++
  }
  while (o < bytes.length) {
    const b = bytes[o]
    if (b === 0x3b) return { width, height, frames, loop, delays, transparent, trailer: true }
    if (b === 0x21) {
      const label = bytes[o + 1]
      if (label === 0xf9) {
        delays.push((bytes[o + 4] | (bytes[o + 5] << 8)) * 10)
        transparent.push((bytes[o + 3] & 1) === 1)
      }
      if (label === 0xff && String.fromCharCode(...bytes.subarray(o + 3, o + 11)) === 'NETSCAPE') {
        loop = bytes[o + 16] | (bytes[o + 17] << 8)
      }
      o += 2
      skipSubBlocks()
    } else if (b === 0x2c) {
      frames++
      const packed = bytes[o + 9]
      o += 10
      if (packed & 0x80) o += 3 * (1 << ((packed & 7) + 1))
      o++ // LZW minimum code size
      skipSubBlocks()
    } else {
      throw new Error(`Unexpected GIF block 0x${b.toString(16)} at ${o}`)
    }
  }
  return { width, height, frames, loop, delays, transparent, trailer: false }
}

for (const dither of ['fs', 'ordered', 'none'] as const) {
  test(`dither ${dither} produces valid palette indices`, () => {
    const w = 37
    const h = 23
    const px = gradient(w, h, 1)
    const pal = buildPalette(px, 16, false)
    const idx = mapToPalette(px, w, h, pal, dither)
    assert.equal(idx.length, w * h)
    assert.ok(idx.every((i) => i < pal.colors.length))
  })
}

test('floyd-steinberg keeps the average colour closer than plain mapping', () => {
  const w = 64
  const h = 64
  const px = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) px.set([128, 128, 128, 255], i * 4)
  const pal = { colors: [[0, 0, 0], [255, 255, 255]], transparentIndex: -1 }
  const mean = (idx: Uint8Array) => idx.reduce((s, i) => s + pal.colors[i][0], 0) / idx.length
  assert.ok(Math.abs(mean(mapToPalette(px, w, h, pal, 'fs')) - 128) < 4)
  assert.ok(Math.abs(mean(mapToPalette(px, w, h, pal, 'none')) - 128) > 100)
})

test('transparent pixels map to the transparent entry', () => {
  const w = 20
  const h = 10
  const px = gradient(w, h, 2, true)
  const pal = buildPalette(px, 64, true)
  assert.ok(pal.transparentIndex >= 0 && pal.colors.length <= 64)
  const idx = mapToPalette(px, w, h, pal, 'fs')
  for (let i = 0; i < w * h; i++) {
    assert.equal(idx[i] === pal.transparentIndex, px[i * 4 + 3] < 128)
  }
})

test('GIF with per-frame palettes, loop forever', () => {
  const g = new GifBuilder({ width: 40, height: 30, maxColors: 256, dither: 'fs', transparent: false, repeat: 0, globalPalette: null })
  for (let i = 0; i < 4; i++) g.addFrame(gradient(40, 30, i), 120)
  const info = inspectGif(g.finish())
  assert.deepEqual(
    { w: info.width, h: info.height, frames: info.frames, loop: info.loop, trailer: info.trailer },
    { w: 40, h: 30, frames: 4, loop: 0, trailer: true },
  )
  assert.deepEqual(info.delays, [120, 120, 120, 120])
})

test('GIF with a shared palette, transparency, played once', () => {
  const frames = [0, 1, 2].map((i) => gradient(16, 16, i, true))
  const globalPalette = buildPalette(samplePixels(frames), 32, true)
  const g = new GifBuilder({ width: 16, height: 16, maxColors: 32, dither: 'ordered', transparent: true, repeat: -1, globalPalette })
  for (const f of frames) g.addFrame(f, 50)
  const info = inspectGif(g.finish())
  assert.equal(info.frames, 3)
  assert.equal(info.loop, null)
  assert.ok(info.transparent.every(Boolean))
})

test('frame size mismatch is rejected', () => {
  const g = new GifBuilder({ width: 10, height: 10, maxColors: 16, dither: 'none', transparent: false, repeat: 0, globalPalette: null })
  assert.throws(() => g.addFrame(gradient(5, 5, 0), 100))
})
