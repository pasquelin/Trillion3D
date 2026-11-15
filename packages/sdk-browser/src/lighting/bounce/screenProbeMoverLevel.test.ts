// The mover's level (#1598, `moverLevelWgsl.ts`): a still surface's uniform probe measures, at an image where a pose moved, the light a
// mover gives or hides in its directions against what they held before it came. The composite writes its record; the temporal filter of
// the probes keeps the background of a direction that meets the mover in the history — never the mover's light — and adds what the
// direction shows less that background; a probe that does not measure, and a still direction, write as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { compositeShader } from './screen/gatherWgsl.ts'
import { PROBE_LEVEL_WORDS } from './screen/moverLevelWgsl.ts'
import { probeFilterShader } from './screen/probeFilterWgsl.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { historyReads } from './probeHistory.fixture.ts'

/** A float's 32 bits, and the float of 32 bits. */
const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
const float = (word: number) => new Float32Array(new Uint32Array([word]).buffer)[0]!
/** The image the records are written at, and the stamp of its records (`spLevelStampOf`). */
const FRAME = 40
const STAMP = (FRAME + 2) * 2
/** The flags of an image where a pose moved and the history is read. */
const MOVING = F.posesMoving | F.movingHistory
/** The greatest finite float's bits: no moving hit. */
const FAR = 0x7f7fffff

const composite = compositeShader(8, 8, [4, 2])
type Probe = { P: number[]; depth: number; N: number[]; speed: number }
const STILL: Probe = { P: [1, 2, 3], depth: 4, N: [0, 0, 1], speed: 0 }

/** The composite's part of a probe of index `index` among 16 uniform ones under `flags`: whether it measures. */
function measures(probe: Probe, index: number, flags: number) {
  const { spLevelMeasures } = shaderRun<{ spLevelMeasures: (p: Probe, i: number) => boolean }>(
    composite,
    ['spLevelMeasures'],
    { sp: { counts: [10, 16, 0, 0], mode: [0, 0, flags, 0], motion: [0.005, 50, 0.9, 0] } },
  )
  return spLevelMeasures(probe, index)
}

test('a uniform probe of a still lit surface measures the mover’s level where a pose moved and the history is read, and only there', () => {
  assert.equal(measures(STILL, 3, MOVING), true)
  assert.equal(measures(STILL, 3, F.movingHistory), false, 'no pose moved: a still world')
  assert.equal(measures(STILL, 3, F.posesMoving), false, 'no history to carry')
  assert.equal(measures(STILL, 3, MOVING | F.probeTemporal), false, 'the setting’s history')
  assert.equal(measures(STILL, 16, MOVING), false, 'an adaptive probe')
  assert.equal(measures({ ...STILL, depth: -1 }, 3, MOVING), false, 'on no lit surface')
  // A probe on the car, a twentieth of a metre an image at four metres: its own light is the fast update's.
  assert.equal(measures({ ...STILL, speed: 0.05 }, 3, MOVING), false, 'on a mover')
})

test('a still lit surface’s probe, uniform or adaptive, keeps no share of moving rays where a pose moved: its light is the level’s to carry', () => {
  const held = (probe: Probe, flags: number) =>
    shaderRun<{ spLevelHeld: (p: Probe) => boolean }>(composite, ['spLevelHeld'], {
      sp: { mode: [0, 0, flags, 0], motion: [0.005, 50, 0.9, 0] },
    }).spLevelHeld(probe)
  assert.equal(held(STILL, MOVING), true)
  assert.equal(held(STILL, F.movingHistory), false, 'no pose moved: the fast update’s, as before')
  assert.equal(held({ ...STILL, speed: 0.05 }, MOVING), false, 'on a mover: the fast update’s')
  assert.equal(held(STILL, MOVING | F.forceMoving), false, 'every trace forced to move')
})

test('the composite’s record: this image’s stamp, the point, the nearest moving hit, the mean light of the texels that met no mover', () => {
  const probeLevels = new Array<number>(4 * PROBE_LEVEL_WORDS).fill(7)
  const run = shaderRun<{
    spLevelBegin: (lane: number) => void
    spLevelTexel: (moves: boolean, nearest: number, sums: number[], received: boolean) => void
    spLevelWrite: (index: number, probe: Probe) => void
  }>(composite, ['spLevelBegin', 'spLevelTexel', 'spLevelWrite'], {
    sp: { size: [64, 64, 16, FRAME] },
    probeLevels,
    levelStill: [9, 9, 9, 9],
    levelNearest: 9,
    spMaxRay: () => 1,
  })
  for (let lane = 0; lane < 64; lane++) run.spLevelBegin(lane)
  // The fixed point of a light: 2^32 over the 64 rays.
  const sums = (light: number[]) => light.map((x) => Math.round((x * 4294967295) / 64))
  run.spLevelTexel(false, 2, sums([0.5, 0.25, 0]), true)
  run.spLevelTexel(false, 3, sums([0.25, 0.25, 0.5]), true)
  run.spLevelTexel(false, -1, sums([0, 0, 0]), false)
  run.spLevelTexel(true, 1.5, sums([8, 8, 8]), true)
  run.spLevelTexel(true, 0.75, sums([8, 8, 8]), true)
  run.spLevelWrite(2, STILL)
  const at = 2 * PROBE_LEVEL_WORDS
  const record = probeLevels.slice(at, at + PROBE_LEVEL_WORDS)
  assert.equal(record[0], STAMP)
  assert.deepEqual(record.slice(1, 4).map(float), STILL.P)
  assert.equal(float(record[4]!), 0.75, 'the nearest of the texels whose hit moves')
  record
    .slice(5, 8)
    .forEach((word, k) =>
      assert.ok(Math.abs(float(word) - [0.375, 0.25, 0.25][k]!) < 1e-6, `still ${k}`),
    )
  assert.deepEqual(record.slice(8, 14), [0, 0, 0, 0, 0, 0], 'none gained nor lost yet')
  assert.deepEqual(record.slice(14), [7, 7, 7], 'the level is the spread’s')
  // A probe none of whose texels' hits moved has the farthest float for its nearest.
  for (let lane = 0; lane < 64; lane++) run.spLevelBegin(lane)
  run.spLevelWrite(1, STILL)
  assert.equal(probeLevels[PROBE_LEVEL_WORDS + 4], FAR)
})

const filter = probeFilterShader(8, [4, 2])

/** The direction of the texel (3, 5) of the octahedron, which the probes face: its cosine is one. */
const facing = shaderRun<{ equalAreaDecode: (uv: number[]) => number[] }>(
  filter,
  ['equalAreaDecode'],
  {},
).equalAreaDecode([3.5 / 8, 5.5 / 8])

/** The temporal filter of the probes for the texel (3, 5) of probe 0, which the composite left at `w` (negative: a ray of it met what
 *  moves) and a light of a half, its record stamped `stamp`, the background round it `behind` (`spLevelBackground`): what it writes for
 *  the spatial filter and in the history, and its record after. */
function filtered(w: number, stamp: number, behind = [0.25, 0.75, 0.5, 40]) {
  const stores = new Map<object, number[]>()
  const out = {},
    historyOut = {}
  const probeLevels = new Array<number>(4 * PROBE_LEVEL_WORDS).fill(0)
  probeLevels[0] = stamp
  const { probeFilter } = shaderRun<{ probeFilter: (id: number[]) => void }>(
    filter,
    ['probeFilter'],
    {
      sp: {
        grid: [2, 2, 2, 0],
        counts: [10, 4, 0, 0],
        size: [32, 32, 16, FRAME],
        mode: [0, 0, MOVING, 0],
      },
      filtered: out,
      historyOut,
      composite: {},
      probePixels: [0],
      probeMoving: [0],
      probeLevels,
      spProbeOrDead: () => ({ P: [0, 0, 0.5], depth: 1, N: facing, speed: 0 }),
      spLevelBackground: () => behind,
      spMaxRay: () => 1,
      textureLoad: () => [0.5, 0.5, 0.5, w],
      textureStore: (texture: object, _at: number[], value: number[]) =>
        void stores.set(texture, value),
    },
  )
  probeFilter([3, 5, 0])
  return {
    filtered: stores.get(out)!,
    history: stores.get(historyOut)!,
    gained: probeLevels.slice(8, 11),
    lost: probeLevels.slice(11, 14),
  }
}

/** A light along the normal as the record keeps it: a texel's share of the 64 of the sphere, in 2^24-ths of the brightest ray (one). */
const fixed = (light: number) => Math.round((light / 64) * 2 ** 24)

test('a direction that meets the mover keeps its background in the history, never the mover’s light, and gives the level what it changed', () => {
  const met = filtered(-100, STAMP)
  assert.deepEqual(
    met.filtered,
    [0.5, 0.5, 0.5, 100],
    'the spatial filter reads it as before, its code whole',
  )
  assert.deepEqual(
    met.history,
    [0.25, 0.75, 0.5, 40 * 8 + 1],
    'what stood there, at its own distance',
  )
  assert.deepEqual(met.gained, [fixed(0.25), 0, 0], 'the red the mover brought')
  assert.deepEqual(met.lost, [0, fixed(0.25), 0], 'the green it hid')
})

test('a still direction, or one whose probe does not measure, writes what it wrote before and gives nothing', () => {
  for (const [w, stamp, why] of [
    [100, STAMP, 'a still direction'],
    [-100, STAMP - 2, 'the last image’s record: no pose moved this image'],
    [-100, 0, 'a record never written'],
  ] as const) {
    const before = filtered(Math.abs(w), 0)
    const { filtered: out, history, gained, lost } = filtered(w, stamp)
    assert.deepEqual([out, history], [before.filtered, before.history], why)
    assert.deepEqual([...gained, ...lost], [0, 0, 0, 0, 0, 0], why)
  }
})

test('the background of a direction is what the last image’s probes on its plane saw there that was not the mover, else the probe’s still light', () => {
  // The probes (1, 1) to (2, 2) round the point: (2, 2) off its plane; (1, 1) and (2, 1) saw the wall behind, (1, 2) the mover itself.
  const words: Record<string, number[]> = {
    '1,1': [140, 1],
    '2,1': [150, 1],
    '1,2': [100, 1],
    '2,2': [140, 1],
  }
  const wordAt = (probe: number[]) => words[String(probe)]![0]! * 8 + words[String(probe)]![1]!
  const probeLevels = new Array<number>(16 * PROBE_LEVEL_WORDS).fill(0)
  ;[0.1, 0.2, 0.3].forEach((x, k) => (probeLevels[5 * PROBE_LEVEL_WORDS + 5 + k] = bits(x)))
  const reads = historyReads(wordAt)
  const run = shaderRun<{
    spLevelBackground: (
      probe: object,
      pixel: number[],
      t: number[],
      code: number,
      index: number,
    ) => number[]
  }>(filter, ['spLevelBackground'], { ...reads, probeLevels })
  const probe = { P: [0, 0, 0.5], depth: 1, N: [0, 0, 1] }
  // The history's radiance of a probe is its tile's place (`historyReads`): (1, 1) and (2, 1) give (1.5, 1).
  assert.deepEqual(run.spLevelBackground(probe, [0, 0], [0, 0], 100, 5), [1.5, 1, 0, 150])
  // Every probe round it saw the mover: the still light of the probe's own record, the farthest code.
  words['1,1'] = [100, 1]
  words['2,1'] = [101, 1]
  const still = run.spLevelBackground(probe, [0, 0], [0, 0], 100, 5)
  assert.deepEqual(
    still.map((x) => +x.toFixed(6)),
    [0.1, 0.2, 0.3, 255],
  )
})
