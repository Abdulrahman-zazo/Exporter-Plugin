import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sanitizeFileName, uniqueFileNames } from '../src/shared/naming'
import { canvasOrder, mergeCustomOrder, sortNodes } from '../src/shared/ordering'
import { fpsDurations, gifRepeat, nativeLoopCount, snapGifDelay, videoFpsFor } from '../src/ui/encoders/timing'
import { parseSettings, DEFAULT_SETTINGS } from '../src/ui/settings'

const node = (id: string, x: number, y: number, name = id, layerIndex = 0) => ({ id, name, x, y, width: 100, height: 100, layerIndex })

test('canvas order groups rows, then sorts by x', () => {
  const nodes = [node('c', 300, 5), node('a', 0, 0), node('d', 0, 200), node('b', 150, 30)]
  assert.deepEqual(canvasOrder(nodes, false).map((n) => n.id), ['a', 'b', 'c', 'd'])
  assert.deepEqual(canvasOrder(nodes, true).map((n) => n.id), ['c', 'b', 'a', 'd'])
})

test('name order is natural, layer order is top-most first', () => {
  const nodes = [node('1', 0, 0, 'Frame 10', 0), node('2', 0, 0, 'Frame 2', 2), node('3', 0, 0, 'frame 1', 1)]
  assert.deepEqual(sortNodes(nodes, 'name').map((n) => n.name), ['frame 1', 'Frame 2', 'Frame 10'])
  assert.deepEqual(sortNodes(nodes, 'layer').map((n) => n.id), ['2', '3', '1'])
})

test('custom order survives selection changes', () => {
  assert.deepEqual(mergeCustomOrder(['b', 'a', 'x'], ['a', 'b', 'c']), ['b', 'a', 'c'])
})

test('file names are sanitised and unique', () => {
  assert.equal(sanitizeFileName('a/b:c*?"<>|d  e. '), 'a b c d e')
  assert.equal(sanitizeFileName('   '), 'export')
  assert.equal(sanitizeFileName('x'.repeat(200)).length, 80)
  assert.deepEqual(uniqueFileNames(['Frame', 'frame', 'Frame', 'Other'], 'gif'), ['Frame.gif', 'frame-2.gif', 'Frame-3.gif', 'Other.gif'])
})

test('timing helpers', () => {
  assert.equal(snapGifDelay(5), 20)
  assert.equal(snapGifDelay(504), 500)
  const d = fpsDurations(30, 30, 10)
  assert.equal(d.reduce((a, b) => a + b, 0), 1000)
  assert.ok(d.every((x) => x >= 30 && x <= 40))
  assert.equal(fpsDurations(24, 24, 1).reduce((a, b) => a + b, 0), 1000)
  assert.deepEqual([0, 1, 2, 5].map(gifRepeat), [0, -1, 1, 4])
  assert.deepEqual([0, 1, 3].map(nativeLoopCount), [0, 1, 2])
  assert.deepEqual([8, 12, 15, 24, 30].map(videoFpsFor), [24, 12, 30, 24, 30])
})

test('settings parsing keeps valid values and drops junk', () => {
  assert.deepEqual(parseSettings(undefined), DEFAULT_SETTINGS)
  const s = parseSettings({ lang: 'ar', tab: 'pdf', gif: { scale: 3, colors: 7, bgColor: 'red' }, webp: { quality: 500 } })
  assert.equal(s.lang, 'ar')
  assert.equal(s.tab, 'pdf')
  assert.equal(s.gif.scale, 3)
  assert.equal(s.gif.colors, DEFAULT_SETTINGS.gif.colors)
  assert.equal(s.gif.bgColor, DEFAULT_SETTINGS.gif.bgColor)
  assert.equal(s.webp.quality, 100)
})
