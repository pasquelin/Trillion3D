// The movers' rays (#1598, `moverRaysWgsl.ts`, `moverBoxWgsl.ts`): at an image the mover's level is measured, each ray of a probe is told
// to have met a mover by its box — the hit within the box's span along the ray, whatever either speed —, adds its light to the face of the
// box it entered by, and the uniform probes of still surfaces write their record: the stamp, the point, the exact distance to the nearest box,
// the mean light of their rays that met none. A still surface's ray that met a mover is no moving hit: the level carries its light.
import test from 'node:test'
import assert from 'node:assert/strict'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { assertProgramAssembles } from '../../gpu/core/wgslNames.fixture.ts'
import { moverLevelMeasured, screenProbeFlags } from './screen/modeFlags.ts'
import { PROBE_LEVEL_WORDS } from './screen/moverLevelWgsl.ts'
import { moverRaysShader } from './screen/moverRaysWgsl.ts'
import { traceSceneShader } from './screen/traceSceneWgsl.ts'
import { MOVER_FACE_WORDS, MOVER_FACES, MOVER_LIGHT_WORDS } from './screen/moversWgsl.ts'
import { IMAGE_READS } from './screen/imageReads.fixture.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { clusters, COLUMN, f32Of, FAR, hitWord, moverBits } from './moverBoxes.fixture.ts'

const program = moverRaysShader(8, [4, 2])
const FRAME = 40
const STAMP = (FRAME + 2) * 2

/** A ray of the probe: its direction, its weight, the distance its hit lies at, its light, and whether its hit moves against the probe. */
interface Ray {
  d: number[]
  w: number
  distance: number
  light: number[]
  moving?: boolean
}
/** A probe on the back wall, half a metre behind the column (`COLUMN`), facing it. */
const WALL = { P: [0, 0.75, -2.25], depth: 4, N: [0, 0, 1], speed: 0, foliage: false, hair: false }
const HIT = {},
  RADIANCE = {}

/** The movers' rays of one probe of index `index` over `boxes`, its rays `rays` (a lane each), under `flags`: the faces' sums, its record,
 *  and the hit words written, by lane. */
function probeRays(
  rays: Ray[],
  { probe = WALL, index = 3, flags = F.moverLevel, boxes = [COLUMN] } = {},
) {
  const moverLight = new Array<number>(MOVER_LIGHT_WORDS).fill(0)
  // Room for the uniform probes and the first adaptive one (index 16), whose record is read too.
  const probeLevels = new Array<number>(17 * PROBE_LEVEL_WORDS).fill(7)
  const laneOf = (at: number[]) => (at[1]! % 8) * 8 + (at[0]! % 8)
  const stored: number[][] = []
  const run = shaderRun<{
    spMoverRay: (atlas: number[], index: number, t: number[], probe: object) => void
    spMoverRaysEnd: (lane: number, index: number, probe: object) => void
  }>(program, ['spMoverRay', 'spMoverRaysEnd'], {
    sp: { mode: [0, 0, flags, 0], counts: [10, 16, 0, 0], size: [64, 64, 16, FRAME], ...moverBits },
    view: { display: [0, 0, 0, 0] },
    moverList: clusters(boxes),
    moverLight,
    probeLevels,
    moverClaim: 0,
    moverFaces: new Array<number>(MOVER_FACES * 4).fill(0),
    moverStill: [0, 0, 0, 0],
    hitIo: HIT,
    radianceIn: RADIANCE,
    spMaxRay: () => 1,
    spMoverDirection: (_atlas: number[], _index: number, t: number[]) => {
      const ray = rays[t[1]! * 8 + t[0]!]!
      return [...ray.d, ray.w]
    },
    textureLoad: (texture: object, at: number[]) => {
      const ray = rays[laneOf(at)]!
      return texture === HIT ? [(hitWord(ray.distance) | (ray.moving ? 1 : 0)) >>> 0] : [laneOf(at)]
    },
    unpackLight: (word: number) => rays[word]!.light,
    textureStore: (texture: object, at: number[], value: number[]) => {
      assert.equal(texture, HIT, 'the hit words alone')
      stored.push([laneOf(at), value[0]!])
    },
  })
  rays.forEach((_, lane) => run.spMoverRay([1, 0], index, [lane % 8, lane >> 3], probe))
  for (let lane = 0; lane < 64; lane++) run.spMoverRaysEnd(lane, index, probe)
  const face = (c: number, f: number) => {
    const at = (c * MOVER_FACES + f) * MOVER_FACE_WORDS
    return [0, 1, 2, 3].map((k) => moverLight[at + 2 * k]! + 2 ** 32 * moverLight[at + 2 * k + 1]!)
  }
  return {
    face,
    record: probeLevels.slice(index * PROBE_LEVEL_WORDS, (index + 1) * PROBE_LEVEL_WORDS),
    stored,
  }
}

const ONE = 2 ** 20
/** Rays of the wall's probe: two that meet the column by its low z face, one that goes past it, one up into the room, one that meets the
 *  column at the very edge of its span (the slack of a ray's start), the rest none. */
const AT_COLUMN: Ray = { d: [0, 0, 1], w: 1, distance: 0.5, light: [0.5, 0.25, 0.125] }
const WALL_RAYS: Ray[] = [
  AT_COLUMN,
  { d: [0, 0, 1], w: 0.25, distance: 0.75, light: [0.25, 0.25, 0.25] },
  { d: [0, 0, 1], w: 1, distance: 3, light: [0.125, 0.125, 0.125] },
  { d: [0, 1, 0], w: 1, distance: 2.25, light: [0.375, 0.375, 0.375] },
]

test('the program assembles: the composite’s rays, read again', () => {
  assertProgramAssembles(program, 'moverRays')
})

test('a still surface’s ray that met a mover is no moving hit; one that met none, and a mover’s own rays, keep their words', () => {
  // The third goes up into the room and crosses no box: what moves there moves outside every box (a surface moving by its vectors alone).
  const rays = [
    { ...AT_COLUMN, moving: true },
    { ...AT_COLUMN, moving: false },
    { ...AT_COLUMN, d: [0, 1, 0], distance: 3, moving: true },
  ]
  // Only the first: met the column, and moved — its bit cleared, its distance kept.
  assert.deepEqual(probeRays(rays).stored, [[0, hitWord(0.5)]])
  assert.deepEqual(probeRays(rays, { probe: { ...WALL, speed: 0.001 } }).stored, [], 'on a mover')
  assert.deepEqual(probeRays(rays, { flags: F.posesMoving }).stored, [], 'the level not measured')
})

test('a ray whose hit lies within a box’s span along it met that mover: its light and weight go to the face it entered by, summed over the probe', () => {
  const { face } = probeRays(WALL_RAYS)
  // The column's low z face, the one a ray going up z enters by: face 4 of cluster 0.
  assert.deepEqual(face(0, 4), [
    0.5 * ONE + 0.25 * 0.25 * ONE,
    0.25 * ONE + 0.25 * 0.25 * ONE,
    0.125 * ONE + 0.25 * 0.25 * ONE,
    1.25 * ONE,
  ])
  for (let f = 0; f < MOVER_FACES; f++)
    if (f !== 4) assert.deepEqual(face(0, f), [0, 0, 0, 0], `face ${f}: no ray entered by it`)
  // The same rays from a probe that moves: the mover's light is the light of the rays, whatever the probe's speed.
  assert.deepEqual(probeRays(WALL_RAYS, { probe: { ...WALL, speed: 0.03 } }).face(0, 4), face(0, 4))
})

test('the record of a uniform probe of a still surface: this image’s stamp, its point, the exact distance to the box, the mean light of its rays that met none', () => {
  const { record } = probeRays(WALL_RAYS)
  assert.equal(record[0], STAMP)
  assert.deepEqual(record.slice(1, 4).map(f32Of), WALL.P)
  assert.equal(f32Of(record[4]!), 0.5, 'the column half a metre off')
  // The past ray (an eighth) and the one up (three eighths), a weight of one each: a quarter.
  assert.deepEqual(record.slice(5, 8).map(f32Of), [0.25, 0.25, 0.25])
  assert.deepEqual(record.slice(8, 14), [0, 0, 0, 0, 0, 0], 'none gained nor lost yet')
  assert.deepEqual(record.slice(14), [7, 7, 7], 'the level is the spread’s')
})

test('no record where the probe moves, is adaptive, or the level is not measured; a probe inside a box measures none of it', () => {
  const kept = new Array<number>(PROBE_LEVEL_WORDS).fill(7)
  assert.deepEqual(
    probeRays(WALL_RAYS, { probe: { ...WALL, speed: 0.001 } }).record,
    kept,
    'on a mover',
  )
  assert.deepEqual(probeRays(WALL_RAYS, { index: 16 }).record, kept, 'an adaptive probe')
  assert.deepEqual(probeRays(WALL_RAYS, { flags: F.posesMoving }).record, kept, 'not measured')
  // A still point inside the column's box (what a merged cluster holds besides its movers): the box is none of its.
  const inside = probeRays(WALL_RAYS, { probe: { ...WALL, P: [0, 0.75, -1.5] } })
  assert.deepEqual(inside.face(0, 4), [0, 0, 0, 0])
  assert.equal(inside.record[4], FAR)
})

test('the nearer of two boxes whose spans hold the hit is the one met; a hit past the box is not the mover’s', () => {
  const behind = { low: [-0.375, 0, -0.75], high: [0.375, 1.5, -0.25] }
  const { face } = probeRays([AT_COLUMN, { ...AT_COLUMN, distance: 1.75 }], {
    boxes: [COLUMN, behind],
  })
  assert.deepEqual(face(0, 4), [0.5 * ONE, 0.25 * ONE, 0.125 * ONE, ONE])
  assert.deepEqual(face(1, 4), [0.5 * ONE, 0.25 * ONE, 0.125 * ONE, ONE])
  assert.deepEqual(probeRays([{ ...AT_COLUMN, distance: 1.25 }]).face(0, 4), [0, 0, 0, 0])
})

test('a face’s sum holds 64 bits: the high word takes one where the low one wraps', () => {
  const moverLight = new Array<number>(MOVER_LIGHT_WORDS).fill(0)
  moverLight[0] = 0xfffffff0
  const { spMoverStore } = shaderRun<{
    spMoverStore: (c: number, f: number, fixed: number[]) => void
  }>(program, ['spMoverStore'], { moverLight })
  spMoverStore(0, 0, [0x20, 1, 0, 0])
  assert.equal(moverLight[1], 1, 'the low word wrapped')
  assert.equal(moverLight[3], 0, 'the green did not')
})

test('the level is measured where a pose moved, the clusters were listed and the history is read, and neither every probe’s history nor every trace forced to move is asked', () => {
  const settings = screenProbeSettings({ screenProbes: 'ultra' })
  const moving = { ...IMAGE_READS, posesMoving: true, movers: true }
  assert.equal(moverLevelMeasured(settings, moving), true)
  assert.equal(screenProbeFlags(settings, moving) & F.moverLevel, F.moverLevel)
  assert.equal(
    moverLevelMeasured(settings, { ...moving, posesMoving: false }),
    false,
    'a still world',
  )
  assert.equal(
    moverLevelMeasured(settings, { ...moving, movers: false }),
    false,
    'no list this image',
  )
  assert.equal(moverLevelMeasured(settings, { ...moving, history: false }), false, 'no history')
  for (const option of [
    { screenProbeTemporalFilterProbes: true },
    { screenProbeDebugForceTracesMoving: true },
  ]) {
    const other = screenProbeSettings({ screenProbes: 'ultra', ...option })
    assert.equal(moverLevelMeasured(other, moving), false, JSON.stringify(option))
  }
  assert.equal(screenProbeFlags(settings, IMAGE_READS) & F.moverLevel, 0)
})

test('a ray the march answered keeps its reach as its end: a still probe’s ray whose hit moves met the box it crosses before that end, as a traced ray that hit the mover', () => {
  // The march stores the reach it was marched to (3.6 m), not where it hit; its hit word tells the hit's placement moved (`spMarchMoving`).
  const marched = { ...AT_COLUMN, distance: 3.625, moving: true }
  const still = probeRays([marched])
  assert.deepEqual(
    still.face(0, 4),
    probeRays([AT_COLUMN]).face(0, 4),
    'the face’s light, as traced',
  )
  assert.deepEqual(still.stored, [[0, hitWord(3.625)]], 'its bit cleared: the level carries it')
  // Its hit still: what the march met lay elsewhere, behind or beside the column. A probe that moves: its own rays tell no box so.
  assert.deepEqual(probeRays([{ ...marched, moving: false }]).face(0, 4), [0, 0, 0, 0])
  const moving = probeRays([marched], { probe: { ...WALL, speed: 0.001 } })
  assert.deepEqual(moving.face(0, 4), [0, 0, 0, 0])
  assert.deepEqual(moving.stored, [])
  // A ray whose end lies before the box's entry crosses none before it: the march hit something nearer.
  assert.deepEqual(probeRays([{ ...marched, distance: 0.375 }]).face(0, 4), [0, 0, 0, 0])
})

/** Whether the march's hit on a placement that went `speed` metres since the last drawn frame moves for `probe`, under `flags`
 *  (`spMarchMoving`, the scene stage's march through the global distance field). */
function marchMoving(speed: number, probe = WALL, flags = F.posesMoving | F.moverLevel) {
  const { spMarchMoving } = shaderRun<{ spMarchMoving: (p: object, m: object) => boolean }>(
    traceSceneShader(8, [4, 4], false, [], undefined, false),
    ['spMarchMoving'],
    {
      sp: { mode: [0, 0, flags, 0], motion: [0.005, 0, 0, 0], ...moverBits },
      view: { display: [0, 0, 0, 0] },
      stHitVelocity: () => [speed, 0, 0],
    },
  )
  return spMarchMoving(probe, { hit: true, instance: 3, point: [0, 0.75, -1.75] })
}

test('the march tells a still probe’s hit moving where its placement moved at all, the level measured: no share of a depth at a turn', () => {
  // Four metres deep, a share of 0.005: 2 cm an image. The column at the apex of a turn moves a millimetre in the image.
  assert.equal(marchMoving(0.001), true, 'the apex, the level measured')
  assert.equal(marchMoving(0), false, 'a placement that did not move')
  assert.equal(
    marchMoving(0.001, WALL, F.posesMoving),
    false,
    'the level not measured: the share of the depth, as before',
  )
  assert.equal(marchMoving(0.03, WALL, F.posesMoving), true)
  assert.equal(
    marchMoving(0.001, { ...WALL, speed: 0.002 }),
    false,
    'a probe on a mover: their speeds alike',
  )
})
