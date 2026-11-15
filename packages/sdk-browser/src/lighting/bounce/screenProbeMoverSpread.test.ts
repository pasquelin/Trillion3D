// The spread of the mover's level (#1598, `moverLevelSpreadWgsl.ts`): each uniform probe's level is the mean of its window's measures on
// its plane, so that what is left drawn in a probe's measure — the background its directions took the image a box first covered them, the
// sub-directions a box's edge crosses as it slides — is spread over the probes round it, while a contact a hand off the mover keeps its
// tile. A world where no probe measured a level spreads none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { PROBE_LEVEL_WORDS } from './screen/moverLevelWgsl.ts'
import { MOVER_LIGHT_WORDS } from './screen/moversWgsl.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { clusters, COLUMN, moverBits } from './moverBoxes.fixture.ts'

const filter = probeFilterShader(8, [4, 2])
/** A float's 32 bits, and the float of 32 bits. */
const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
const float = (word: number) => new Float32Array(new Uint32Array([word]).buffer)[0]!
const FRAME = 40
const STAMP = (FRAME + 2) * 2
/** The wall: SIDE × SIDE uniform probes, a tile of 16 pixels each, 16 cm apart on the plane z = 0 facing +z. */
const SIDE = 12,
  STEP = 0.16
const pointOf = (x: number, y: number) => [x * STEP, y * STEP, 0]
/** What one texel that a box covers gives a probe, in the record's fixed point: a texel of light one, facing it. */
const RAY = 2 ** 24 / 64
/** The level of it, in the units of the pixels' light: its share of the sphere times 4π. */
const RAY_LEVEL = (RAY / 2 ** 24) * 4 * Math.PI

/** The wall's records at an image: every probe measured, `gained(x, y)` its light gained, every one `nearest` metres from the box. */
function wall(gained: (x: number, y: number) => number, nearest = 6) {
  const words = new Array<number>(SIDE * SIDE * PROBE_LEVEL_WORDS).fill(0)
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const at = (y * SIDE + x) * PROBE_LEVEL_WORDS
      words[at] = STAMP
      pointOf(x, y).forEach((value, k) => (words[at + 1 + k] = bits(value)))
      words[at + 4] = bits(nearest)
      const come = gained(x, y)
      for (let k = 0; k < 3; k++) words[at + 8 + k] = come
    }
  return words
}

/** The probes of tiles `tiles` of the records `probeLevels` spread (`spLevelSpread`, the kernel's one thread each), in place, over a
 *  grid of `side` probes a side whose probe of tile (x, y) stands at `at(x, y)`. */
function spread(
  probeLevels: number[],
  tiles = Array.from({ length: SIDE * SIDE }, (_, i) => [i % SIDE, Math.floor(i / SIDE)]),
  side = SIDE,
  at = pointOf,
) {
  const run = shaderRun<{ spLevelSpread: (tile: number[]) => void }>(filter, ['spLevelSpread'], {
    sp: {
      size: [side * 16, side * 16, 16, FRAME],
      grid: [side, side, side, 0],
      counts: [10, side * side, 0, 0],
      weights: [-10000, 0, 0, 0],
      foliage: [0, 0, 0, 0],
    },
    probeLevels,
    spMaxRay: () => 1,
    spProbeOrDead: (tile: number[]) => ({
      P: at(tile[0]!, tile[1]!),
      depth: 10,
      N: [0, 0, 1],
      speed: 0,
      foliage: false,
      hair: false,
    }),
  })
  for (const tile of tiles) run.spLevelSpread(tile)
  return probeLevels
}

/** The level the probe of tile (x, y) spread, its first channel; none where its stamp's bit is down. */
const levelAt = (probeLevels: number[], x: number, y: number, side = SIDE) => {
  const at = (y * side + x) * PROBE_LEVEL_WORDS
  return probeLevels[at]! & 1 ? float(probeLevels[at + 14]!) : 0
}

test('a wall a random few probes of which measure a texel each image shows a steady level: one probe’s draw over the window’s probes', () => {
  // Each probe measures a texel or none, the more likely across the wall: from a quarter of the probes at its left edge to three quarters at
  // its right. Over 120 images the level of a probe whose window lies on the wall deviates by the window's share of the draws round it —
  // 0.17 of one probe's draw where p is even.
  // The congruential generator modulo 2^32, its product taken whole (`Math.imul`): a product of two doubles past 2^53 loses its low bits,
  // so the state keeps some 2^23 values at most and its draws may come round within a few images — not the 120 independent images the
  // bound below is made for.
  let seed = 1598
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32
  const likely = (x: number) => 0.25 + (0.5 * x) / (SIDE - 1)
  const IMAGES = 120
  const tent = (d: number) => 1 - Math.abs(d) / 4
  const shown: number[][] = []
  for (let image = 0; image < IMAGES; image++) {
    const levels = spread(wall((x) => (next() < likely(x) ? RAY : 0)))
    for (let y = 3; y < SIDE - 3; y++)
      for (let x = 3; x < SIDE - 3; x++) (shown[y * SIDE + x] ??= []).push(levelAt(levels, x, y))
  }
  let worst = 0
  for (let y = 3; y < SIDE - 3; y++)
    for (let x = 3; x < SIDE - 3; x++) {
      const draws = shown[y * SIDE + x]!
      const mean = draws.reduce((a, b) => a + b, 0) / IMAGES
      const deviation = Math.sqrt(draws.reduce((a, b) => a + (b - mean) ** 2, 0) / (IMAGES - 1))
      let weights = 0,
        squares = 0,
        field = 0
      for (let j = -3; j <= 3; j++)
        for (let i = -3; i <= 3; i++) {
          const w = tent(i) * tent(j)
          const p = likely(x + i)
          weights += w
          squares += w * w * p * (1 - p)
          field += w * p
        }
      const bound = (RAY_LEVEL * Math.sqrt(squares)) / weights
      worst = Math.max(worst, deviation / bound)
      assert.ok(
        Math.abs(mean - (RAY_LEVEL * field) / weights) < (4 * bound) / Math.sqrt(IMAGES),
        `(${x}, ${y}): the level is the field's, ${mean} for ${(RAY_LEVEL * field) / weights}`,
      )
    }
  assert.ok(worst < 1.35, `the level's deviation over the window's bound: ${worst}`)
})

test('round a box a hand off, the level keeps its place: a window probe counts within the nearer of their distances to it', () => {
  const levels = spread(wall((x, y) => (x === 6 && y === 6 ? RAY : 0), 0.1))
  assert.ok(levelAt(levels, 6, 6) > 0.8 * RAY_LEVEL, 'its own probe keeps most of it')
  assert.ok(levelAt(levels, 8, 6) < 0.001 * RAY_LEVEL, 'none two tiles off, 32 cm away')
})

test('a world where no probe measured a level spreads none, and a probe that did not measure this image neither spreads nor is read', () => {
  const still = wall(() => 0)
  const before = [...still]
  assert.deepEqual(spread(still), before, 'every stamp’s bit down, no level written')
  const levels = wall((x, y) => (x === 6 && y === 6 ? RAY : 0))
  levels[(6 * SIDE + 6) * PROBE_LEVEL_WORDS] = STAMP - 2
  const stale = [...levels]
  assert.deepEqual(spread(levels), stale, 'the last image’s record')
})

test('as the column slides by three centimetres an image, the spread level of the wall behind it changes smoothly: the cover’s edges cross the sub-directions of each probe at their own images', () => {
  // A 7 × 7 window of probes 2.7 cm apart on the wall half a metre behind the column, facing it; the column's face shows a light of one
  // against a background of none. Each image every probe measures its 64 texels, then the middle one spreads.
  const TILE = 0.027
  const at = (x: number, y: number) => [0.4 + (x - 3) * TILE, 0.75 + (y - 3) * TILE, -2.25]
  const own: number[] = [],
    spreadLevels: number[] = []
  const light = new Array<number>(MOVER_LIGHT_WORDS).fill(0)
  ;[0, 2, 4, 6].forEach((k) => (light[4 * 8 + k] = 2 ** 20))
  for (let image = 0; image < 12; image++) {
    const dx = 0.03 * image
    const box = { low: [COLUMN.low[0]! + dx, 0, -1.75], high: [COLUMN.high[0]! + dx, 1.5, -1.125] }
    const probeLevels = new Array<number>(49 * PROBE_LEVEL_WORDS).fill(0)
    for (let i = 0; i < 49; i++) probeLevels[i * PROBE_LEVEL_WORDS] = STAMP
    const run = shaderRun<{
      spLevelTexel: (p: object, px: number[], t: number[], index: number, fresh: number[]) => object
    }>(filter, ['spLevelTexel'], {
      sp: { size: [112, 112, 16, FRAME], mode: [0, 0, F.moverLevel, 0], ...moverBits },
      view: { display: [0, 0, 0, 0] },
      moverList: clusters([box]),
      moverLightIn: light,
      probeLevels,
      spMaxRay: () => 1,
      spLevelTrack: () => ({ light: [0, 0, 0], code: 255, images: 7 }),
    })
    for (let i = 0; i < 49; i++) {
      const probe = { P: at(i % 7, Math.floor(i / 7)), depth: 4, N: [0, 0, 1], foliage: false }
      for (let t = 0; t < 64; t++) run.spLevelTexel(probe, [0, 0], [t % 8, t >> 3], i, [0, 0, 0, 0])
      probeLevels[i * PROBE_LEVEL_WORDS + 4] = bits(0.5)
      at(i % 7, Math.floor(i / 7)).forEach(
        (v, k) => (probeLevels[i * PROBE_LEVEL_WORDS + 1 + k] = bits(v)),
      )
    }
    const middle = 24 * PROBE_LEVEL_WORDS
    own.push(((probeLevels[middle + 8]! - probeLevels[middle + 11]!) * 4 * Math.PI) / 2 ** 24)
    spread(probeLevels, [[3, 3]], 7, at)
    spreadLevels.push(levelAt(probeLevels, 3, 3, 7))
  }
  // The flicker, |L(t-1) - 2 L(t) + L(t+1)|, over the light the background would give the wall were it the face's (π).
  const flicker = (levels: number[]) =>
    levels
      .slice(1, -1)
      .reduce((sum, L, i) => sum + Math.abs(levels[i]! - 2 * L + levels[i + 2]!), 0) /
    (levels.length - 2) /
    Math.PI
  assert.ok(flicker(spreadLevels) < 0.005, `the spread level's flicker ${flicker(spreadLevels)}`)
  assert.ok(
    flicker(spreadLevels) < 0.4 * flicker(own),
    `${flicker(spreadLevels)} spread, ${flicker(own)} its own probe's`,
  )
})
