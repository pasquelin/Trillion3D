// The anchor's tolerance on synthetic images (#1598): what a run may differ by — the A/A floor, a
// 64-sample reference's noise — holds; what a scene that is not the page's differs by — an object
// gone, an exposure 10 % off, the sun's shadow gone, half the scene gone — fails.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ANCHOR_GRID, coarseGrid, holdCells, sideBySide } from './anchorGrid.ts'

const [W, H] = [480, 320] // 10 × 10 pixels a cell

/** A scene: a sky (180 down to 167), a lit ground (160) with the sun's shadow over a fifth of it
 *  (70), and a box of 3 % of the screen (100 against the ground's 140 behind it). Each part can be
 *  left out; `scale` multiplies every display value, as an exposure does (1.1^(1/2.2) for 10 %:
 *  under 8 levels a pixel at these values, so it is caught by the mean's shift alone). */
function scene({ shadow = true, box = true, scale = 1, dark = false } = {}) {
  const rgba = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let value = y < H / 3 ? 180 - Math.floor(y / 8) : 160
      if (shadow && y >= H / 3 && x < W / 5) value = 70
      if (y >= H / 3 && x >= 200 && x < 280) value = 140
      if (box && y >= 200 && y < 262 && x >= 200 && x < 280) value = 100
      if (dark && y >= H / 2) value = 20
      const at = (y * W + x) * 4
      for (let c = 0; c < 3; c++) rgba[at + c] = Math.min(255, Math.round(value * scale))
      rgba[at + 3] = 255
    }
  return { width: W, height: H, rgba }
}

/** `image` with `amplitude` levels of noise on `share` of its pixels, from a fixed sequence. */
function noisy(image: ReturnType<typeof scene>, amplitude: number, share: number) {
  const rgba = image.rgba.slice()
  let seed = 7
  const next = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32
  for (let at = 0; at < rgba.length; at += 4)
    if (next() < share)
      for (let c = 0; c < 3; c++) {
        const delta = Math.round((next() * 2 - 1) * amplitude)
        rgba[at + c] = Math.max(0, Math.min(255, rgba[at + c] + delta))
      }
  return { ...image, rgba }
}

const anchor = coarseGrid(scene())
const hold = (image: ReturnType<typeof scene>) => holdCells(anchor, coarseGrid(image))

test('the grid is 48 × 32 cells of mean colour', () => {
  assert.equal(anchor.length, ANCHOR_GRID[0] * ANCHOR_GRID[1] * 3)
  assert.deepEqual(
    [...anchor.slice(0, 3)],
    [180, 180, 180],
    'the sky’s first cell: 8 rows of 180, 2 of 179',
  )
})

test('the A/A floor and a 64-sample reference’s noise hold', () => {
  const floor = hold(noisy(scene(), 2, 0.1))
  assert.ok(floor.holds && floor.share === 0, JSON.stringify(floor))
  const samples = hold(noisy(scene(), 8, 1))
  assert.ok(samples.holds && samples.worst.levels <= 3, JSON.stringify(samples))
})

test('an object gone, an exposure 10 % off, the sun’s shadow gone, half the scene gone fail', () => {
  const box = hold(scene({ box: false }))
  assert.ok(
    !box.holds && box.share > 0.02 && Math.abs(box.shift) < 0.025,
    `the box: ${JSON.stringify(box)}`,
  )
  const exposure = hold(scene({ scale: 1.1 ** (1 / 2.2) }))
  assert.ok(
    !exposure.holds && exposure.share === 0,
    `the exposure, by its shift alone: ${JSON.stringify(exposure)}`,
  )
  const sun = hold(scene({ shadow: false }))
  assert.ok(!sun.holds && sun.share > 0.1, `the shadow: ${JSON.stringify(sun)}`)
  const half = hold(scene({ dark: true }))
  assert.ok(!half.holds && half.share > 0.4, `half the scene: ${JSON.stringify(half)}`)
  assert.deepEqual(
    half.worst,
    { x: 10, y: 16, levels: 140 },
    'the worst cell named: lit ground gone dark',
  )
})

test('the picture holds the anchor, the cells now and their difference side by side', () => {
  const now = coarseGrid(scene({ box: false }))
  const { width, height, rgba } = sideBySide(anchor, now)
  assert.deepEqual([width, height], [48 * 8 * 3 + 16, 32 * 8])
  // The difference panel's cell of the box: four times 40 levels.
  const at = ((22 * 8 + 4) * width + 2 * (48 * 8 + 8) + 22 * 8 + 4) * 4
  assert.equal(rgba[at], 160)
})
