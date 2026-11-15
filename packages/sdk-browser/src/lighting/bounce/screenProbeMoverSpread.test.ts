// The spread of the mover's level (#1598, `moverLevelSpreadWgsl.ts`): what a mover gives a wall is one field, which each probe meets
// with a few rays or none as the image's jitter draws them. Each uniform probe's level is the mean of its window's measures on its plane,
// so that the level a wall shows is steady image after image — its deviation the window's share of one probe's draw —, while a contact a
// hand off a mover keeps its tile. A world where no window met a mover spreads none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { PROBE_LEVEL_WORDS } from './screen/moverLevelWgsl.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'

const filter = probeFilterShader(8, [4, 2])
/** A float's 32 bits, and the float of 32 bits. */
const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
const float = (word: number) => new Float32Array(new Uint32Array([word]).buffer)[0]!
const FRAME = 40
const STAMP = (FRAME + 2) * 2
const FAR = 0x7f7fffff
/** The wall: SIDE × SIDE uniform probes, a tile of 16 pixels each, 16 cm apart on the plane z = 0 facing +z, ten metres from the eye. */
const SIDE = 12,
  STEP = 0.16
const pointOf = (x: number, y: number) => [x * STEP, y * STEP, 0]
/** What one direction that met the mover gives a probe, in the record's fixed point: a texel of light one, facing it. */
const RAY = 2 ** 24 / 64
/** The level of it, in the units of the pixels' light: its share of the sphere times 4π. */
const RAY_LEVEL = (RAY / 2 ** 24) * 4 * Math.PI

/** The wall's records at an image: every probe measured, `gained(x, y)` its light gained, and where some, a ray of it on the mover
 *  `nearest` metres off. */
function wall(gained: (x: number, y: number) => number, nearest = 6) {
  const words = new Array<number>(SIDE * SIDE * PROBE_LEVEL_WORDS).fill(0)
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const at = (y * SIDE + x) * PROBE_LEVEL_WORDS
      const come = gained(x, y)
      words[at] = STAMP
      pointOf(x, y).forEach((value, k) => (words[at + 1 + k] = bits(value)))
      words[at + 4] = come > 0 ? bits(nearest) : FAR
      for (let k = 0; k < 3; k++) words[at + 8 + k] = come
    }
  return words
}

/** Every uniform probe of the records `probeLevels` spread (`spLevelSpread`, the kernel's one thread each), in place. */
function spread(probeLevels: number[]) {
  const run = shaderRun<{ spLevelSpread: (tile: number[]) => void }>(filter, ['spLevelSpread'], {
    sp: {
      size: [SIDE * 16, SIDE * 16, 16, FRAME],
      grid: [SIDE, SIDE, SIDE, 0],
      counts: [10, SIDE * SIDE, 0, 0],
      weights: [-10000, 0, 0, 0],
      foliage: [0, 0, 0, 0],
    },
    probeLevels,
    spMaxRay: () => 1,
    spProbeOrDead: (tile: number[]) => ({
      P: pointOf(tile[0]!, tile[1]!),
      depth: 10,
      N: [0, 0, 1],
      speed: 0,
      foliage: false,
      hair: false,
    }),
  })
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) run.spLevelSpread([x, y])
  return probeLevels
}

/** The level the probe of tile (x, y) spread, its first channel; none where its stamp's bit is down. */
const levelAt = (probeLevels: number[], x: number, y: number) => {
  const at = (y * SIDE + x) * PROBE_LEVEL_WORDS
  return probeLevels[at]! & 1 ? float(probeLevels[at + 14]!) : 0
}

test('a wall a random few probes of which meet a mover each image shows a steady level: one probe’s draw over the window’s probes', () => {
  // Each probe meets the mover with one direction or none, the more likely across the wall: from a quarter of the probes at its left edge
  // to three quarters at its right. Over 120 images the level of a probe whose window lies on the wall deviates by the window's share of
  // the draws round it: one ray's level times the root of the sum of the tent's squared weights times p (1 − p), over the tent's sum —
  // 0.17 of one probe's draw where p is even. Read on its own probe, it deviated by that draw whole.
  let seed = 1598
  const next = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32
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
      const own = RAY_LEVEL * Math.sqrt(likely(x) * (1 - likely(x)))
      assert.ok(
        bound < 0.2 * own,
        `(${x}, ${y}): the window takes a fifth of one probe's draw at most`,
      )
    }
  assert.ok(worst < 1.35, `the level's deviation over the window's bound: ${worst}`)
})

test('round a mover met a hand off, the level keeps its place: a window probe counts within the nearer of their distances to it', () => {
  const levels = spread(wall((x, y) => (x === 6 && y === 6 ? RAY : 0), 0.1))
  assert.ok(levelAt(levels, 6, 6) > 0.8 * RAY_LEVEL, 'its own probe keeps most of it')
  assert.ok(levelAt(levels, 8, 6) < 0.001 * RAY_LEVEL, 'none two tiles off, 32 cm away')
})

test('a world where no window met a mover spreads none: every stamp’s bit down, no level written', () => {
  const still = wall(() => 0)
  const before = [...still]
  assert.deepEqual(spread(still), before)
})

test('a probe that did not measure this image neither spreads nor is read: the last image’s record and a stale one', () => {
  const levels = wall((x, y) => (x === 6 && y === 6 ? RAY : 0))
  // The probe met the mover, but its record is the last image's: none of the wall reads it, nor does it spread.
  levels[(6 * SIDE + 6) * PROBE_LEVEL_WORDS] = STAMP - 2
  const before = [...levels]
  assert.deepEqual(spread(levels), before)
})
