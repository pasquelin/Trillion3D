// The light that moved (#1598, `movedLightWgsl.ts`): what a mover gives and takes reaches every pixel's history the image the probes'
// rays find it. A probe texel whose hit moves now or moved at the last image adds the change of what it shows (`spMovedAdd`), the grain
// of the still ones never; a pixel reads the share of its light that came or went from the four probes on its plane round it
// (`spMovedShare`) and its history is carried by it (`spMovedLight`), what came at its share of the light now — never divided by the light
// before —, its count untouched. A still world measures nothing and writes the words it wrote before, bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { PROBE_MOVED_WORDS, imagesToFollow } from './screen/movedLightWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { temporalShader } from './screen/temporalWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

const filter = probeFilterShader(8, [4, 2])
const temporal = temporalShader(1, [4, 2], true, 1)
/** A float's 32 bits, as the record keeps a point and a depth. */
const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
/** The record's flags: a ray met what moves this image; the probe's moved light is measured. */
const NOW = 1,
  GATED = 2
/** A record's words (`PROBE_MOVED_WORDS`): its flags, its point and depth, its light along its normal, the light that came and went, and
 *  the spread of a probe that stands alone among the measured ones round it (`spMovedSpread`): its own change and light, where it is measured. */
const record = (flags: number, P: number[], light = 0, came = 0, went = 0) => {
  const words = new Array<number>(PROBE_MOVED_WORDS).fill(0)
  words[0] = flags
  P.forEach((x, k) => (words[1 + k] = bits(x)))
  words[4] = bits(1)
  for (let k = 0; k < 3; k++) [words[5 + k], words[8 + k], words[11 + k]] = [light, came, went]
  const measured = (flags & GATED) !== 0
  words[15] = measured ? 1 : 0
  for (let k = 0; k < 3; k++)
    [words[16 + k], words[19 + k]] = measured ? [bits(came - went), bits(light)] : [0, 0]
  return words
}

/** The temporal filter of the probes for the texel (0, 0) of a probe whose composite wrote the code `w` (negative: a ray of it met what
 *  moves): what it writes for the spatial filter and for the next image, and what it gave the moved light (`spMovedAdd`). */
function filtered(w: number) {
  const stores = new Map<object, number[]>()
  const out = {},
    historyOut = {}
  const added: { moves: boolean; shown: number[] }[] = []
  const { probeFilter } = shaderRun<{ probeFilter: (id: number[]) => void }>(
    filter,
    ['probeFilter'],
    {
      sp: { grid: [4, 4, 4, 0], mode: [0, 0, F.movingHistory | F.exactLight, 0] },
      filtered: out,
      historyOut,
      composite: {},
      probePixels: [0],
      probeMoving: [0],
      spProbeOrDead: () => ({ P: [0, 0, 0.5], depth: 1, N: [0, 0, 1] }),
      spMovedAdd: (...args: unknown[]) =>
        void added.push({ shown: args[4] as number[], moves: args[5] as boolean }),
      textureLoad: () => [0.5, 0.5, 0.5, w],
      textureStore: (texture: object, _at: number[], value: number[]) =>
        void stores.set(texture, value),
    },
  )
  probeFilter([0, 0, 0])
  return { filtered: stores.get(out)!, history: stores.get(historyOut)!, added }
}

test('a texel some ray of which met what moves keeps its code whole for the spatial filter, its history word negative, and gives its change', () => {
  const moving = filtered(-100)
  assert.deepEqual(moving.filtered, [0.5, 0.5, 0.5, 100], 'the code, whole')
  assert.deepEqual(
    moving.history,
    [0.5, 0.5, 0.5, -(100 * 8 + 1)],
    'the hit that moved, for the image after',
  )
  assert.deepEqual(moving.added, [{ shown: [0.5, 0.5, 0.5], moves: true }])
  const still = filtered(100)
  assert.deepEqual(still.filtered, [0.5, 0.5, 0.5, 100])
  assert.deepEqual(still.history, [0.5, 0.5, 0.5, 100 * 8 + 1], 'a still texel’s words as before')
  assert.deepEqual(still.added, [{ shown: [0.5, 0.5, 0.5], moves: false }])
})

/** What a texel of a probe of record flags `flags` adds to its record (the light that came, the light that went, in the record's
 *  fixed point), showing `shown` where the last image's probes on its plane showed `before` (`found` of them, one of them a hit that
 *  moved where `moved`), its hit moving now where `moves`. The probe faces the texel's direction: its cosine is one. */
function added(
  flags: number,
  shown: number[],
  before: { radiance: number[]; found: number; moved: boolean },
  moves: boolean,
) {
  const probeMoved = record(flags, [0, 0, 0])
  const run = shaderRun<{
    spMovedAdd: (...args: unknown[]) => void
    spMovedDirection: (t: number[]) => number[]
  }>(filter, ['spMovedAdd', 'spMovedDirection'], {
    sp: { grid: [4, 4, 4, 0] },
    probeMoved,
    spMaxRay: () => 1,
    spShownBefore: () => before,
  })
  const N = run.spMovedDirection([3, 5])
  run.spMovedAdd(0, { P: [0, 0, 0], depth: 1, N }, [0, 0], [3, 5], shown, moves)
  return { came: probeMoved.slice(8, 11), went: probeMoved.slice(11, 14) }
}

/** A light along the normal as the record keeps it: a texel's share of the 64 of the sphere, in 2^24-ths of the brightest ray (one). */
const fixed = (light: number) => Math.round((light / 64) * 2 ** 24)

test('a texel whose hit moves now, or moved at the last image, adds what came and what went; a still one adds nothing, however it changed', () => {
  const before = { radiance: [0.2, 0.2, 0.5], found: 2, moved: false }
  const now = added(GATED | NOW, [0.6, 0.2, 0.1], before, true)
  assert.deepEqual(now.came, [fixed(0.4), 0, 0], 'the red a car brought')
  assert.deepEqual(now.went, [0, 0, fixed(0.4)], 'the blue it hid')
  const left = added(
    GATED,
    [0.2, 0.2, 0.5],
    { radiance: [0.6, 0.2, 0.1], found: 1, moved: true },
    false,
  )
  assert.deepEqual(left.came, [0, 0, fixed(0.4)], 'a direction the car left: the sky back')
  assert.deepEqual(left.went, [fixed(0.4), 0, 0])
  // The grain of a still texel is what the history averages: none of it enters.
  const still = added(GATED, [0.6, 0.2, 0.1], before, false)
  assert.deepEqual([...still.came, ...still.went], [0, 0, 0, 0, 0, 0])
  const unmeasured = added(NOW, [0.6, 0.2, 0.1], before, true)
  assert.deepEqual(
    [...unmeasured.came, ...unmeasured.went],
    [0, 0, 0, 0, 0, 0],
    'a record not measured',
  )
  const bare = added(GATED | NOW, [0.6, 0.2, 0.1], { ...before, found: 0 }, true)
  assert.deepEqual(
    [...bare.came, ...bare.went],
    [0, 0, 0, 0, 0, 0],
    'no probe of the last image on its plane',
  )
})

/** The share of the light of the pixel (24, 24) of a wall at z = 0 facing +z that moved, from the records `records` of the uniform probes
 *  (1, 1), (2, 1), (1, 2) and (2, 2) round it (a grid of 4 × 4 tiles of 16 pixels, no jitter: each weighs a quarter by its place). */
function shareOf(records: number[][]) {
  const probeMoved = new Array<number>(16 * PROBE_MOVED_WORDS).fill(0)
  ;[5, 6, 9, 10].forEach((index, k) =>
    records[k]!.forEach((word, at) => (probeMoved[index * PROBE_MOVED_WORDS + at] = word)),
  )
  const { spMovedShare } = shaderRun<{ spMovedShare: (pixel: number[], s: object) => number[] }>(
    temporal,
    ['spMovedShare'],
    {
      sp: {
        size: [64, 64, 16, 0],
        grid: [4, 4, 4, 0],
        mode: [0, 0, 0, 0],
        weights: [-10000, 0, 0, 0],
        foliage: [0, 0, 0, 0],
      },
      probeMoved,
      spTileJitter: () => [0, 0],
      spDepthOf: () => 10,
    },
  )
  return spMovedShare([24, 24], { P: [0, 0, 0], N: [0, 0, 1], foliage: false })
}

const ON_WALL = [0, 0, 0]
const still = record(0, ON_WALL)

test('a pixel no measured probe stands round reads no share: its history is not touched', () => {
  assert.deepEqual(shareOf([still, still, still, still]), [0, 0, 0])
  // A car's probe 5 m in front of the wall, measured and all its light changed: off the wall's plane, it weighs nothing.
  const car = record(GATED | NOW, [0, 0, 5], 1000, 1000)
  assert.deepEqual(shareOf([car, still, still, still]), [0, 0, 0])
})

test('the share that came is the change over the light now, the share that went the change over the light before', () => {
  const lit = record(GATED | NOW, ON_WALL, 1000, 480)
  assert.deepEqual(shareOf([lit, lit, lit, lit]), [0.48, 0.48, 0.48])
  // A probe on the wall no mover reached changed none: the change is over every probe on the plane, the light over the measured ones.
  assert.deepEqual(shareOf([lit, lit, still, still]), [0.24, 0.24, 0.24])
  // A wall in shade a car comes into the sun beside: the light before is near none, the share is what came over the light now.
  const sunlit = record(GATED | NOW, ON_WALL, 500, 480)
  assert.deepEqual(
    shareOf([sunlit, sunlit, sunlit, sunlit]).map((x) => +x.toFixed(6)),
    [0.96, 0.96, 0.96],
  )
  const gone = record(GATED, ON_WALL, 20, 0, 480)
  assert.deepEqual(
    shareOf([gone, gone, gone, gone]).map((x) => +x.toFixed(6)),
    [-0.96, -0.96, -0.96],
  )
})

test('a history carried rises at most by the light the pixel reads now and falls at most to none', () => {
  const { spMovedLight } = shaderRun<{
    spMovedLight: (history: number[], fresh: number[], share: number[]) => number[]
  }>(temporal, ['spMovedLight'], {})
  // The shaded wall's history, the car's light come: the light now, never the history over the light before (24 times it).
  assert.deepEqual(
    spMovedLight([0.02, 0.02, 0.02], [0.5, 0.5, 0.5], [0.96, 0, 1]),
    [0.5, 0.02, 0.52],
  )
  assert.deepEqual(
    spMovedLight([0.5, 0.5, 0.5], [0.02, 0.02, 0.02], [-0.96, -1, 0]).map((x) => +x.toFixed(6)),
    [0.02, 0, 0.5],
  )
})

/** A settled wall pixel at a half under a fresh light `fresh`, its probes' share of moving rays a hundredth (no fast update), the share
 *  `moved` of its light come or gone, under `flags`. */
const wall = (
  fresh: number,
  moved?: number[],
  flags = F.temporal | F.youngHistory | F.movingHistory,
) =>
  temporalPixel(
    {
      fresh: [fresh, fresh, fresh, 0.01],
      occlusion: [0, 1, 0, 0.6],
      hood: [
        [0, 1, 0, 0.6],
        [0.05, 0.05, 0.05, 0.05],
      ],
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.6], counts: [LONGEST, 0, LONGEST] },
      moved,
    },
    flags,
  )

test('the light a car brings or takes is in the wall’s history the image it moves, its count kept', () => {
  const came = wall(1, [0.5, 0.5, 0.5])
  assert.deepEqual(came.light, [1, 1, 1], 'the half that came: the history at the light now')
  assert.equal(came.frames, LONGEST, 'its images kept')
  const went = wall(0.25, [-0.5, -0.5, -0.5])
  assert.deepEqual(went.light, [0.25, 0.25, 0.25], 'the half that went')
  // Without the share, the history would take a twentieth of the change at its one image in eleven.
  assert.ok(wall(1).light[0]! < 0.55)
})

test('a still world — no ray on a mover now nor at the last image — writes the words it wrote before, bit for bit', () => {
  const before = wall(0.7, undefined, F.temporal | F.youngHistory)
  const still = wall(0.7, [0, 0, 0])
  assert.equal(before.movedAsked, false)
  assert.equal(still.movedAsked, true)
  assert.deepEqual([...still.word, ...still.shading], [...before.word, ...before.shading])
})

test('the screen probes follow a mover the image their rays find it where the cache and the scene stage cast through the triangles: the screen’s light one image old; where the cache is marched, by no count', () => {
  const screen = (screenProbeScreenTraces: boolean) =>
    ({ values: { screenProbeScreenTraces } }) as never
  assert.equal(imagesToFollow(screen(true), true), 1)
  assert.equal(imagesToFollow(screen(false), true), 0)
  // The global distance field merges a mover in: the marched cache holds it where its rays last met it.
  assert.equal(imagesToFollow(screen(true), false), Infinity)
  assert.equal(imagesToFollow(screen(false), false), Infinity)
})
