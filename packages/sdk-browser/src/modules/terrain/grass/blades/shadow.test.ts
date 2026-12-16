// The blades' shadows sow the image's own blades (`shadow.ts`): the seeding's uniform with its
// rings and fade made endless, every other word the image's; from any eye, the same blades at the
// same places and sizes — a page drawn from one eye and cached holds what a page drawn from another
// would, so the shadows neither move nor flicker as the camera goes —; within half the first ring
// the image's very blades, past it a superset of them, every blade drawn casting.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import { ensureGroundClipmap, followEye } from './groundClipmap.ts'
import { clipmapDevice, hillsTerrain } from './groundClipmap.fixture.ts'
import {
  bladeCell,
  bladeLeaf,
  bladeSeed,
  bladeSeedOf,
  bladeSeedValues,
  createBladeSeedValues,
  writeBladeSeed,
  type BladeSeedValues,
  type GroundRead,
} from './seed.ts'
import { BLADE_SEED } from './seedWgsl.ts'
import {
  BLADE_SHADOW_ENDLESS,
  bladeShadowSeedValues,
  writeBladeShadow,
  writeBladeShadowSeed,
} from './shadow.ts'
import {
  BLADE_SHADOW,
  BLADE_SHADOW_CACHED,
  BLADE_SHADOW_CELLS,
  BLADE_SHADOW_ROOM,
} from './shadowWgsl.ts'

const blades = checkedGrass(
  { layer: 'grass', varieties: [{ blades: {}, density: 20000 } as never] },
  [{ name: 'rock' }, { name: 'grass' }],
).blades[0] as CheckedBlades

/** The hills about `(x, z)` as the twin reads them. */
function groundNear(x: number, z: number): GroundRead {
  const kit = clipmapDevice(),
    data = hillsTerrain(1.5, 8)
  const clip = ensureGroundClipmap(kit.device, data, 1, {}, null)
  followEye(clip, x, z)
  kit.take(clip)
  return { texels: kit.texels, origins: clip.origins, grid: data.grid }
}

/** The image's seeding from `eye`, looking along x, `focal` pixels at a unit depth. */
function imageValues(eye: [number, number, number], focal = 300) {
  const m = new Array<number>(16).fill(0)
  m[2 * 4] = 1
  m[1 * 4 + 1] = 1
  m[0 * 4 + 3] = 1
  m[14] = 0.1
  return bladeSeedValues(
    blades,
    1,
    bladeSeedOf('meadow', 0),
    {
      eye,
      lift: 1.7,
      localToClip: m,
      forward: [1, 0, 0],
      focal,
      near: 0.1,
      width: 640,
      height: 480,
      pyramid: false,
      albedo: false,
    },
    [-10, 30],
  )!
}

const shadowOf = (values: BladeSeedValues) => bladeShadowSeedValues(values, createBladeSeedValues())

/** A blade as the shadows read it: whether it grows, its root and its packed words. */
const castOf = (s: ReturnType<typeof bladeSeed>) =>
  s.kept ? { root: s.root, height: s.height, width: s.width, packed: s.packed } : null

test("the shadows' uniform is the image's with its rings and fade endless", () => {
  const values = imageValues([60, 3, 60])
  const image = new ArrayBuffer(4 * BLADE_SEED.words),
    shadow = new ArrayBuffer(4 * BLADE_SEED.words)
  writeBladeSeed(image, values)
  writeBladeShadowSeed(shadow, values)
  const a = new Uint32Array(image),
    b = new Uint32Array(shadow),
    f = new Float32Array(shadow),
    { d0, start, end } = BLADE_SEED.at
  for (let k = 0; k < a.length; k++)
    if (k === d0 || k === start || k === end) assert.equal(f[k], Math.fround(BLADE_SHADOW_ENDLESS))
    else assert.equal(b[k], a[k], `word ${k}`)
  const twin = shadowOf(values)
  assert.equal(twin.d0, BLADE_SHADOW_ENDLESS)
  assert.equal(twin.cell, values.cell)
  assert.notEqual(values.d0, BLADE_SHADOW_ENDLESS, "the image's own values untouched")
})

test('the shadows sow the same blades from any eye: a page cached from one is the page of another', () => {
  const ground = groundNear(60, 60)
  const near = shadowOf(imageValues([55, 3, 58])),
    far = shadowOf(imageValues([130, 9, 20], 1200))
  let kept = 0
  const cell = near.cell
  for (let z = Math.floor(50 / cell); z < Math.floor(56 / cell); z++)
    for (let x = Math.floor(50 / cell); x < Math.floor(56 / cell); x++) {
      const a = castOf(bladeSeed(near, ground, x, z, 0)),
        b = castOf(bladeSeed(far, ground, x, z, 0))
      assert.deepEqual(a, b, `cell ${x}, ${z}`)
      if (a) kept++
    }
  assert.ok(kept > 100, `${kept} blades`)
})

test("the shadows cast the image's blades: the same within half the first ring, a superset past it", () => {
  const eye: [number, number, number] = [60, 3, 60]
  const ground = groundNear(eye[0], eye[2])
  // A narrow view: its first ring is short, its thinning starts within the meadow tested.
  const values = imageValues(eye, 300),
    shadow = shadowOf(values)
  const half = values.d0 / 2
  assert.ok(half < 20, `${half} m`)
  let same = 0,
    thinned = 0,
    close = 0
  const span = Math.ceil(30 / values.cell)
  const cx = Math.floor(eye[0] / values.cell),
    cz = Math.floor(eye[2] / values.cell)
  for (let k = 0; k <= 2; k++) {
    const step = 2 ** k
    for (let j = -span; j <= span; j += 3 * step)
      for (let i = -span; i <= span; i += 3 * step) {
        const x = (cx + i) >> k,
          z = (cz + j) >> k
        if (!bladeLeaf(values, x, z, k)) continue
        const drawn = bladeSeed(values, ground, x, z, k)
        if (!drawn.kept) continue
        // The blade a leaf of level k carries is its level-0 cell's: the shadows sow it there.
        const [bx, bz] = bladeCell(values, x, z, k)
        const cast = bladeSeed(shadow, ground, bx, bz, 0)
        assert.deepEqual(castOf(cast), castOf(drawn), `a drawn blade casts, ${x}, ${z} of ${k}`)
        same++
      }
  }
  // Within half the first ring every level-0 blade is drawn: the shadows' are the image's.
  for (let j = -span; j <= span; j += 2)
    for (let i = -span; i <= span; i += 2) {
      const x = cx + i,
        z = cz + j
      const p = [(x + 0.5) * values.cell - eye[0], (z + 0.5) * values.cell - eye[2]]
      const d = Math.hypot(p[0]!, p[1]!, values.lift)
      const cast = castOf(bladeSeed(shadow, ground, x, z, 0))
      if (d < half - 2 * values.cell) {
        if (!bladeLeaf(values, x, z, 0)) continue
        assert.deepEqual(cast, castOf(bladeSeed(values, ground, x, z, 0)), `near ${x}, ${z}`)
        if (cast) close++
      } else if (cast && !bladeSeed(values, ground, x, z, 0).kept) thinned++
    }
  assert.ok(same > 50, `${same} drawn blades cast`)
  assert.ok(close > 20, `${close} blades near`)
  assert.ok(thinned > 0, 'past half the first ring the image thins what the shadows keep')
})

test("the shadows' own uniform: the eye in two floats, the levels, the reach, the rooms, the flags", () => {
  const words = new ArrayBuffer(4 * BLADE_SHADOW.words)
  const eye = [123456.789, 12.5, -98765.4321]
  writeBladeShadow(words, {
    ...{ eye, windLevel: 9, lastLevel: 11, reach: 0.61, cached: true },
    ...{ distance: 30, still: [1.5, -2] },
  })
  const f = new Float32Array(words),
    i = new Int32Array(words),
    u = new Uint32Array(words),
    at = BLADE_SHADOW.at
  for (let k = 0; k < 3; k++) {
    const sum = f[at.eyeHigh + k]! + f[at.eyeLow + k]!
    assert.ok(Math.abs(sum - eye[k]!) < 1e-6, `${sum} for ${eye[k]}`)
  }
  assert.deepEqual([i[at.windLevel], i[at.lastLevel]], [9, 11])
  assert.equal(f[at.reach], Math.fround(0.61))
  assert.deepEqual(
    [u[at.room], u[at.cells], u[at.flags]],
    [BLADE_SHADOW_ROOM, BLADE_SHADOW_CELLS, BLADE_SHADOW_CACHED],
  )
  assert.deepEqual([f[at.distance], f[at.still], f[at.still + 1]], [30, 1.5, -2])
  writeBladeShadow(words, {
    ...{ eye, windLevel: -1, lastLevel: -1, reach: 0, cached: false },
    ...{ distance: 0, still: [0, 0] },
  })
  assert.deepEqual([i[at.windLevel], i[at.lastLevel], u[at.flags]], [-1, -1, 0])
  // The variety's casts in the view before this one: none unless said.
  assert.equal(u[at.turn], 0)
  writeBladeShadow(
    words,
    { eye, windLevel: 9, lastLevel: 11, reach: 0.61, cached: true, distance: 30, still: [0, 0] },
    7,
  )
  assert.equal(u[at.turn], 7)
})
