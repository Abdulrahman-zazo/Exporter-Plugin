// Assemble an animated WebP from still WebP files (as produced by canvas.toBlob).
// Pure byte manipulation, no DOM. Container layout per the WebP RIFF spec.

export interface WebpChunk {
  fourcc: string
  data: Uint8Array
}

export interface WebpFrameInfo {
  /** Image data chunks to place inside ANMF, in order: optional ALPH, then VP8 or VP8L. */
  chunks: WebpChunk[]
  width: number
  height: number
  alpha: boolean
}

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
const u24 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)
const fourcc = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])

export function readChunks(file: Uint8Array): WebpChunk[] {
  if (file.length < 12 || fourcc(file, 0) !== 'RIFF' || fourcc(file, 8) !== 'WEBP') {
    throw new Error('Not a WebP file.')
  }
  const end = Math.min(file.length, u32(file, 4) + 8)
  const chunks: WebpChunk[] = []
  let o = 12
  while (o + 8 <= end) {
    const id = fourcc(file, o)
    const size = u32(file, o + 4)
    const start = o + 8
    if (start + size > end) throw new Error(`Truncated WebP chunk ${id}.`)
    chunks.push({ fourcc: id, data: file.subarray(start, start + size) })
    o = start + size + (size & 1)
  }
  return chunks
}

export function readFrame(file: Uint8Array): WebpFrameInfo {
  const all = readChunks(file)
  const chunks = all.filter((c) => c.fourcc === 'ALPH' || c.fourcc === 'VP8 ' || c.fourcc === 'VP8L')
  const image = chunks.find((c) => c.fourcc === 'VP8 ' || c.fourcc === 'VP8L')
  if (!image) throw new Error('WebP file has no image data.')
  if (all.some((c) => c.fourcc === 'ANIM')) throw new Error('Expected a still WebP image.')
  let width: number
  let height: number
  let alpha = chunks.some((c) => c.fourcc === 'ALPH')
  const d = image.data
  if (image.fourcc === 'VP8L') {
    if (d[0] !== 0x2f) throw new Error('Bad VP8L signature.')
    const bits = u32(d, 1)
    width = (bits & 0x3fff) + 1
    height = ((bits >>> 14) & 0x3fff) + 1
    alpha = alpha || ((bits >>> 28) & 1) === 1
  } else {
    if (d[3] !== 0x9d || d[4] !== 0x01 || d[5] !== 0x2a) throw new Error('Bad VP8 signature.')
    width = (d[6] | (d[7] << 8)) & 0x3fff
    height = (d[8] | (d[9] << 8)) & 0x3fff
  }
  const vp8x = all.find((c) => c.fourcc === 'VP8X')
  if (vp8x) {
    width = u24(vp8x.data, 4) + 1
    height = u24(vp8x.data, 7) + 1
  }
  return { chunks, width, height, alpha }
}

class Writer {
  readonly bytes: Uint8Array
  private o = 0
  constructor(size: number) {
    this.bytes = new Uint8Array(size)
  }
  str(s: string) {
    for (let i = 0; i < s.length; i++) this.bytes[this.o++] = s.charCodeAt(i)
  }
  u8(v: number) {
    this.bytes[this.o++] = v & 0xff
  }
  u16(v: number) {
    this.u8(v)
    this.u8(v >>> 8)
  }
  u24(v: number) {
    this.u16(v)
    this.u8(v >>> 16)
  }
  u32(v: number) {
    this.u16(v)
    this.u16(v >>> 16)
  }
  raw(b: Uint8Array) {
    this.bytes.set(b, this.o)
    this.o += b.length
  }
  get offset() {
    return this.o
  }
}

const padded = (n: number) => n + (n & 1)
const MAX_DURATION = 0xffffff

/**
 * @param frames still WebP files, all with the same pixel size
 * @param durations per-frame duration in milliseconds
 * @param loopCount 0 = loop forever, otherwise the number of plays
 */
export function assembleAnimatedWebp(frames: Uint8Array[], durations: number[], loopCount: number): Uint8Array {
  if (frames.length === 0) throw new Error('No frames to encode.')
  if (durations.length !== frames.length) throw new Error('One duration per frame is required.')
  const infos = frames.map(readFrame)
  const { width, height } = infos[0]
  for (const f of infos) {
    if (f.width !== width || f.height !== height) throw new Error('All WebP frames must have the same size.')
  }
  const alpha = infos.some((f) => f.alpha)

  const anmfPayloadSizes = infos.map((f) => 16 + f.chunks.reduce((s, c) => s + 8 + padded(c.data.length), 0))
  const bodySize = 4 + (8 + 10) + (8 + 6) + anmfPayloadSizes.reduce((s, n) => s + 8 + padded(n), 0)
  const w = new Writer(8 + bodySize)

  w.str('RIFF')
  w.u32(bodySize)
  w.str('WEBP')

  w.str('VP8X')
  w.u32(10)
  w.u8(0x02 | (alpha ? 0x10 : 0)) // animation (+ alpha)
  w.u24(0)
  w.u24(width - 1)
  w.u24(height - 1)

  w.str('ANIM')
  w.u32(6)
  w.u32(0) // background colour (BGRA), transparent
  w.u16(Math.max(0, Math.min(0xffff, Math.round(loopCount))))

  infos.forEach((f, i) => {
    w.str('ANMF')
    w.u32(anmfPayloadSizes[i])
    w.u24(0) // X / 2
    w.u24(0) // Y / 2
    w.u24(f.width - 1)
    w.u24(f.height - 1)
    w.u24(Math.max(1, Math.min(MAX_DURATION, Math.round(durations[i]))))
    w.u8(0x02) // do not blend, do not dispose
    for (const c of f.chunks) {
      w.str(c.fourcc)
      w.u32(c.data.length)
      w.raw(c.data)
      if (c.data.length & 1) w.u8(0)
    }
    if (anmfPayloadSizes[i] & 1) w.u8(0)
  })

  if (w.offset !== w.bytes.length) throw new Error('Internal error while writing WebP.')
  return w.bytes
}
