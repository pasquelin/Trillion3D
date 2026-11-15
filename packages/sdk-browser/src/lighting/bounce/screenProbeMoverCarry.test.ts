// The mover's level carried into the pixels' history (#1598, `moverLevelCarryWgsl.ts`, the temporal pass): this image's level round the
// pixel in, the last image's where its point stood out. What an image adds the next takes out — over any run of images the carries sum to
// the last level less the first, so nothing drawn in an image's level stays in a history —; a direction the mover leaves is the still light's
// again the image it leaves; carried only where both images measured; an image the level is not measured (a still world, the image a mover
// stops) asks nothing and writes its words bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { PROBE_LEVEL_WORDS } from './screen/moverLevelWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { temporalShader } from './screen/temporalWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

const temporal = temporalShader(1, [4, 2], true, 1)
const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
const STEP = 0.16
/** The records of a wall of 4 × 4 uniform probes 16 cm apart on z = 0 facing +z, measured at image `frame`, the probe of tile (x, y) at
 *  the level `level(x, y)` (its stamp's bit up where it is not none) and at the depth off the wall `off(x, y)`. */
function records(frame: number, level: (x: number, y: number) => number, off = () => 0) {
  const words = new Array<number>(16 * PROBE_LEVEL_WORDS).fill(0)
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const at = (y * 4 + x) * PROBE_LEVEL_WORDS
      const value = level(x, y)
      words[at] = (frame + 2) * 2 + (value !== 0 ? 1 : 0)
      ;[x * STEP, y * STEP, off()].forEach((p, k) => (words[at + 1 + k] = bits(p)))
      for (let k = 0; k < 3; k++) words[at + 14 + k] = bits(value)
    }
  return words
}

/** The carry of the wall's pixel (24, 24) at image `frame`, this image's records `now`, the last's `last`, the view still (its point stood
 *  where it stands, at the middle of the probes (1, 1) to (2, 2)). */
function carry(frame: number, now: number[], last: number[]) {
  const { spLevelCarry } = shaderRun<{ spLevelCarry: (pixel: number[], s: object) => number[] }>(
    temporal,
    ['spLevelCarry'],
    {
      sp: {
        size: [64, 64, 16, frame],
        grid: [4, 4, 4, 0],
        mode: [0, 0, 0, 0],
        weights: [-10000, 0, 0, 0],
        foliage: [0, 0, 0, 0],
      },
      levelsNow: now,
      levelsLast: last,
      spTileJitter: () => [0, 0],
      spHistoryTile: (_probe: object, pixel: number[]) => [pixel[0]! / 16, pixel[1]! / 16, 1],
      spDepthOf: () => 10,
    },
  )
  return spLevelCarry([24, 24], { P: [1.5 * STEP, 1.5 * STEP, 0], N: [0, 0, 1], foliage: false })
}

test('what an image carries in the next takes out: over any run the carries sum to the last level less the first, whatever each draw', () => {
  let seed = 1598
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32
  // The four probes round the pixel weigh a quarter each; a draw of none (the stamp's bit down) is a level of none.
  const draws: number[][] = []
  const at = (t: number) => (x: number, y: number) => draws[t]![y * 4 + x]!
  const shown = (t: number) =>
    [
      [1, 1],
      [2, 1],
      [1, 2],
      [2, 2],
    ].reduce((sum, [x, y]) => sum + Math.fround(at(t)(x!, y!)) / 4, 0)
  const IMAGES = 60
  for (let t = 0; t <= IMAGES; t++)
    draws.push(Array.from({ length: 16 }, () => (next() < 0.3 ? 0 : 2 * next() - 0.5)))
  let carried = 0
  for (let t = 1; t <= IMAGES; t++)
    carried += carry(100 + t, records(100 + t, at(t)), records(99 + t, at(t - 1)))[0]!
  assert.ok(
    Math.abs(carried - (shown(IMAGES) - shown(0))) < 1e-5,
    `${carried} carried, ${shown(IMAGES) - shown(0)} the last level less the first`,
  )
})

test('carried only where both images measured round the pixel, and by the probes on its plane alone', () => {
  const lit = (x: number, y: number) => 0.125 * (1 + x + y)
  const now = records(51, lit)
  assert.deepEqual(
    carry(
      51,
      now,
      records(50, () => 0),
    ),
    [0.5, 0.5, 0.5],
    'the level came',
  )
  assert.deepEqual(
    carry(
      51,
      now,
      records(49, () => 0.25),
    ),
    [0, 0, 0],
    'the image a mover starts',
  )
  assert.deepEqual(carry(51, records(50, lit), records(50, lit)), [0, 0, 0], 'nothing measured now')
  // The probe (1, 1) half a metre off the wall: the three others alone.
  const off = records(51, lit, () => 0)
  off[(1 * 4 + 1) * PROBE_LEVEL_WORDS + 3] = bits(0.5)
  const three = carry(
    51,
    off,
    records(50, () => 0),
  )[0]!
  assert.ok(Math.abs(three - (0.5 + 0.5 + 0.625) / 3) < 1e-6, `${three}`)
})

/** A settled wall pixel under a fresh light `fresh`, its history `history`, the carry `carried`, where the level is measured unless `still`. */
const wall = (fresh: number, history: number, carried?: number[], still = false) =>
  temporalPixel(
    {
      fresh: [fresh, fresh, fresh, 0.001],
      occlusion: [0, 1, 0, 0.6],
      hood: [
        [0, 1, 0, 0.6],
        [0.05, 0.05, 0.05, 0.05],
      ],
      kept: {
        light: [history, history, history],
        occlusion: [0, 1, 0, 0.6],
        counts: [LONGEST, 0, LONGEST],
      },
      carried,
    },
    F.temporal |
      F.occlusion |
      F.occlusionTemporal |
      F.youngHistory |
      F.movingHistory |
      F.posesMoving |
      (still ? 0 : F.moverLevel),
  )

test('a direction the mover leaves is the still light’s the image it leaves, one it comes into the mover’s, the count kept', () => {
  const left = wall(0.5, 0.75, [-0.25, -0.25, -0.25])
  assert.deepEqual(left.light, [0.5, 0.5, 0.5], 'the half it gave the wall gone at once')
  assert.equal(left.frames, LONGEST)
  const came = wall(0.75, 0.5, [0.25, 0.25, 0.25])
  assert.deepEqual(came.light, [0.75, 0.75, 0.75])
  // Uncarried, the history keeps ten elevenths of what it held.
  assert.ok(wall(0.5, 0.75).light[0]! > 0.7)
  // A carry past what the history holds leaves it at none.
  assert.deepEqual(wall(0, 0.125, [-0.25, -0.25, -0.25]).light, [0, 0, 0])
})

test('an image the level is not measured — a still world, the image a mover stops — asks no carry and writes its words as before; a carry of none changes no word', () => {
  const before = wall(0.7, 0.5, undefined, true)
  const moving = wall(0.7, 0.5, [0, 0, 0])
  assert.equal(before.carryAsked, false)
  assert.equal(moving.carryAsked, true)
  assert.deepEqual([...moving.word, ...moving.shading], [...before.word, ...before.shading])
})

test('a wall carried by a level drawn afresh each image shows that draw once: its mover light deviates by the level’s, with no walk', () => {
  // The still light a half, the mover's a quarter on top; the level is that quarter with a deviation of a twentieth, drawn each image; the
  // fresh light holds the mover's quarter with a raw deviation of a tenth. The history's mover part is the level plus a slow average of
  // the gap: over 300 images it deviates by the level's own twentieth and a little — where carried in and never out, each draw stayed for
  // the history's length, a walk of the level's deviation over the root of twice its share: 2.3 times as far.
  let seed = 11
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32
  const gauss = () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next())
  let history = 0.75
  let level = 0.25
  const parts: number[] = []
  for (let image = 0; image < 300; image++) {
    const drawn = 0.25 + 0.05 * gauss()
    const out = wall(0.75 + 0.1 * gauss(), history, [drawn - level, drawn - level, drawn - level])
    history = out.light[0]!
    level = drawn
    if (image >= 50) parts.push(history - 0.5)
  }
  const mean = parts.reduce((a, b) => a + b, 0) / parts.length
  const deviation = Math.sqrt(parts.reduce((a, b) => a + (b - mean) ** 2, 0) / parts.length)
  assert.ok(Math.abs(mean - 0.25) < 0.02, `the mover's light ${mean}`)
  assert.ok(deviation < 0.065, `its deviation ${deviation}, the level's 0.05`)
})
