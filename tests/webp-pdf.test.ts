import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { countPages, imagesToPdf, mergePdfs } from '../src/ui/encoders/pdf'
import { assembleAnimatedWebp, readChunks, readFrame } from '../src/ui/encoders/webpAnim'

const b64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'))

// 1×1 still WebP files in the three layouts browsers produce.
const LOSSY = b64('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA')
const LOSSLESS = b64('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==')
const LOSSY_ALPHA = b64(
  'UklGRkoAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAwAAAARBxAR/Q9ERP8DAABWUDggGAAAABQBAJ0BKgEAAQAAAP4AAA3AAP7mtQAAAA==',
)
// Smallest valid JPEG (1×1, greyscale).
const JPEG = b64(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
)

test('reads still WebP frames', () => {
  assert.deepEqual(
    [LOSSY, LOSSLESS, LOSSY_ALPHA].map((f) => {
      const r = readFrame(f)
      return [r.width, r.height, r.alpha, r.chunks.map((c) => c.fourcc).join('+')]
    }),
    [
      [1, 1, false, 'VP8 '],
      [1, 1, true, 'VP8L'],
      [1, 1, true, 'ALPH+VP8 '],
    ],
  )
})

test('assembles a well-formed animated WebP', () => {
  const out = assembleAnimatedWebp([LOSSY, LOSSY_ALPHA, LOSSLESS], [100, 250, 33], 3)
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
  assert.equal(view.getUint32(4, true), out.length - 8)
  const chunks = readChunks(out)
  assert.deepEqual(chunks.map((c) => c.fourcc), ['VP8X', 'ANIM', 'ANMF', 'ANMF', 'ANMF'])
  const vp8x = chunks[0].data
  assert.equal(vp8x[0], 0x12) // animation + alpha
  assert.equal(chunks[1].data[4] | (chunks[1].data[5] << 8), 3) // loop count
  const durations = chunks.slice(2).map((c) => c.data[12] | (c.data[13] << 8) | (c.data[14] << 16))
  assert.deepEqual(durations, [100, 250, 33])
  // Every frame's nested chunks parse back.
  for (const anmf of chunks.slice(2)) {
    const inner = anmf.data.subarray(16)
    const wrapped = new Uint8Array(12 + inner.length)
    wrapped.set([0x52, 0x49, 0x46, 0x46], 0)
    new DataView(wrapped.buffer).setUint32(4, inner.length + 4, true)
    wrapped.set([0x57, 0x45, 0x42, 0x50], 8)
    wrapped.set(inner, 12)
    assert.ok(readChunks(wrapped).some((c) => c.fourcc === 'VP8 ' || c.fourcc === 'VP8L'))
  }
})

test('rejects frames of different sizes', () => {
  const big = new Uint8Array(LOSSY)
  big[26] = 2 // VP8 width -> 2
  assert.throws(() => assembleAnimatedWebp([LOSSY, big], [10, 10], 0))
})

test('merges PDFs in order', async () => {
  const make = async (w: number) => {
    const d = await PDFDocument.create()
    d.addPage([w, 100])
    return d.save()
  }
  const merged = await mergePdfs([await make(100), await make(200), await make(300)], 'Test')
  const doc = await PDFDocument.load(merged)
  assert.deepEqual(doc.getPages().map((p) => p.getWidth()), [100, 200, 300])
  assert.equal(doc.getTitle(), 'Test')
})

test('builds an image PDF with one page per image', async () => {
  const bytes = await imagesToPdf(
    [
      { jpg: JPEG, width: 400, height: 300 },
      { jpg: JPEG, width: 1080, height: 1920 },
    ],
    'Images',
  )
  assert.equal(await countPages(bytes), 2)
  const doc = await PDFDocument.load(bytes)
  assert.deepEqual(doc.getPage(1).getSize(), { width: 1080, height: 1920 })
})
