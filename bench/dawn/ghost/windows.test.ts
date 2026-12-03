// The disocclusion windows on maps whose means inside each mask are known by construction: two
// windows of eight frames, an empty mask that opens none, a frame left out that leaves a null.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DisocclusionWindows, WINDOW_FRAMES } from './windows.ts'

/** Frame `f`'s map of four pixels: f/64, 0.5, 0.25 + f/64 and 1 — the last in no mask. */
const map = (f: number) => Float32Array.of(f / 64, 0.5, 0.25 + f / 64, 1)
/** Pixel 0 uncovered at frame 10, pixels 1 and 2 at frame 12. */
const MASKS = new Map([
  [10, Uint8Array.of(1, 0, 0, 0)],
  [11, new Uint8Array(4)],
  [12, Uint8Array.of(0, 1, 1, 0)],
])

// Window 10 reads pixel 0, (10 + i) / 64 = (20 + 2i) / 128 at offset i; window 12 reads the mean
// of pixels 1 and 2, (0.5 + 0.25 + (12 + i) / 64) / 2 = (60 + i) / 128: the larger.
test('each window reads its mask over its eight frames; mean and worst are taken offset by offset', () => {
  const windows = new DisocclusionWindows()
  for (let f = 10; f < 20; f++) windows.add(f, map(f), MASKS.get(f) ?? null)
  const found = windows.result()
  const offsets = Array.from({ length: WINDOW_FRAMES }, (_, i) => i)
  assert.deepEqual(found.windows, [
    { frame: 10, pixels: 1, errors: offsets.map((i) => (20 + 2 * i) / 128) },
    { frame: 12, pixels: 2, errors: offsets.map((i) => (60 + i) / 128) },
  ])
  assert.deepEqual(
    found.mean,
    offsets.map((i) => (80 + 3 * i) / 256),
  )
  assert.deepEqual(
    found.worst,
    offsets.map((i) => (60 + i) / 128),
  )
})

test('a frame left out, or past the path’s end, leaves a null; none where no window holds one', () => {
  const windows = new DisocclusionWindows()
  for (const f of [10, 11, 13]) windows.add(f, map(f), MASKS.get(f) ?? null)
  const found = windows.result()
  const expected = [10 / 64, 11 / 64, null, 13 / 64, null, null, null, null]
  assert.deepEqual(found.windows, [{ frame: 10, pixels: 1, errors: expected }])
  assert.deepEqual(found.mean, expected)
  assert.deepEqual(found.worst, expected)
})

test('a path with no disocclusion has no window', () => {
  const windows = new DisocclusionWindows()
  for (let f = 0; f < 12; f++) windows.add(f, map(f), f ? new Uint8Array(4) : null)
  assert.deepEqual(windows.result(), {
    windows: [],
    mean: Array(WINDOW_FRAMES).fill(null),
    worst: Array(WINDOW_FRAMES).fill(null),
  })
})

test('frames come in ascending order', () => {
  const windows = new DisocclusionWindows()
  windows.add(5, map(5), null)
  assert.throws(() => windows.add(5, map(5), null), /BENCH_GHOST_ORDER/)
  assert.throws(() => windows.add(4, map(4), null), /BENCH_GHOST_ORDER/)
})
