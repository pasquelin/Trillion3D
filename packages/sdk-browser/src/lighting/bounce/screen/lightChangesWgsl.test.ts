// The image's light changes (#1598, `lightChangesWgsl.ts`, the shipped WGSL run in JavaScript by `shaderRun`): a surface whose direct
// light may have changed since the last image — in a mover's shadow from a light, now or before, or in the reach of a light that changed — is
// told so to every stage that meets it, which marks its ray a mover's kept over no image (the memory by direction keeps none of its light).
// The column of the colour-bounce room walking past a lamp: the floor and the wall its shadow crosses took the light it hid at a tenth an
// image. Where nothing changed, no point is marked: a still world's rays as before. A point on a mover is not in the shadow of the box it
// lies in: that one is its own, and moves with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fromF32Bits } from '../../../../../math/src/float/bits.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import {
  LIGHT_FLAG,
  LIGHT_KIND,
  LIGHT_KIND_MARKER,
  LIGHT_UNDRAWN_SHIFT,
} from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { moverListOf } from '../../movers/moverList.fixture.ts'
import { lightChangesShader, spLightChangesRead } from './lightChangesWgsl.ts'
import { traceScreenShader } from './traceWgsl.ts'
import { traceTracedShader } from './traceTracedWgsl.ts'

type Vec3 = number[]
const READER = wgslModule(spLightChangesRead(0))
/** Whether the vectors agree to the single precision the list keeps its boxes in. */
const near = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((x, i) => Math.abs(x - b[i]!) < 1e-6)

/** Whether `spLightChanged` marks the point `p` under the list of `entries` (three `vec4f` each), every point marked where `every`, `p` on
 *  what moves where `onMover`. */
function changedAt(p: Vec3, entries: number[][], every = false, onMover = false) {
  return shaderRun<{ spLightChanged: (p: Vec3, onMover: boolean) => boolean }>(
    READER,
    ['spLightChanged'],
    { spChanges: { head: [entries.length / 3, every ? 1 : 0, 0, 0], entries } },
  ).spLightChanged(p, onMover)
}

/** The column: half a metre square, two metres high, on the floor at the origin. */
const LOW = [-0.5, 0, -0.5, 0]
const HIGH = [0.5, 2, 0.5, 0]

test('where nothing changed no point is marked; where the list overflowed every one is', () => {
  for (const p of [
    [0, 0, 0],
    [0.8, 0, 0],
    [100, 3, -7],
  ])
    assert.equal(changedAt(p, []), false, `${p}`)
  assert.equal(changedAt([100, 3, -7], [], true), true)
})

test('a lamp’s shadow of a mover’s box: a point whose segment to the lamp crosses the box, within the lamp’s range', () => {
  const lamp = [[0, 4, 0, 10], LOW, HIGH]
  assert.equal(changedAt([0.8, 0, 0], lamp), true, 'the floor in the column’s shadow')
  assert.equal(changedAt([2, 0, 0], lamp), false, 'the floor the shadow does not reach')
  assert.equal(changedAt([0.3, 2.5, 0.1], lamp), false, 'over the column, toward the lamp')
  assert.equal(
    changedAt([0.8, 0, 0], [[0, 4, 0, 3], LOW, HIGH]),
    false,
    'past the lamp’s range: it lights nothing there',
  )
})

test('a sun’s shadow of a mover’s box: the ray from the point toward the sun crosses the box', () => {
  const sun = [[0.6, 0.8, 0, 0], LOW, HIGH]
  assert.equal(changedAt([-1, 0, 0], sun), true)
  assert.equal(changedAt([-3, 0, 0], sun), false, 'the ray passes over the column')
  assert.equal(changedAt([1, 0, 0], sun), false, 'the sun on that side')
})

test('the reach of a light that changed: its sphere, and for a spot its cone', () => {
  const spot = [
    [0, 4, 0, -10],
    [0, -1, 0, Math.cos(Math.PI / 6)],
    [0, 0, 0, 0],
  ]
  assert.equal(changedAt([0.5, 0, 0], spot), true, 'in the cone')
  assert.equal(changedAt([4, 0, 0], spot), false, 'out of the cone')
  const lamp = [
    [0, 4, 0, -10],
    [0, 0, 0, -2],
    [0, 0, 0, 0],
  ]
  assert.equal(changedAt([4, 0, 0], lamp), true, 'a lamp reaches every way')
  assert.equal(changedAt([12, 0, 0], lamp), false, 'past its range')
})

test('on a mover, the shadow of a box that holds the point is its own, not marked; another box’s shadow, a light that changed and an overflow are', () => {
  const lamp = [[0, 4, 0, 10], LOW, HIGH]
  const side = [0.5, 1, 0]
  assert.equal(changedAt(side, lamp), true, 'a still point on the column’s side: in its shadow')
  assert.equal(
    changedAt(side, lamp, false, true),
    false,
    'the column’s own side: its shadow moves with it',
  )
  assert.equal(
    changedAt([0.8, 0, 0], lamp, false, true),
    true,
    'a mover outside the box, in its shadow',
  )
  const changed = [
    [0, 4, 0, -10],
    [0, 0, 0, -2],
    [0, 0, 0, 0],
  ]
  assert.equal(changedAt(side, changed, false, true), true, 'a light that changed reaches it')
  assert.equal(changedAt(side, [], true, true), true, 'an overflow marks every point')
})

/** A light's record as the stage reads it (`DirectLight`): its point and range, its direction, its kind word (rank, shadows, drawn), its shape. */
function lightOf(
  rank: number,
  at: Vec3,
  range: number,
  casts = true,
  drawn = true,
  shape = [0, 0, 0, 0],
) {
  const word =
    LIGHT_KIND_MARKER |
    rank |
    (casts ? LIGHT_FLAG.castsShadow : 0) |
    (drawn ? 0 : 2 ** LIGHT_UNDRAWN_SHIFT)
  return {
    positionRange: [...at, range],
    colorIntensity: [1, 1, 1, 1],
    directionCone: rank === LIGHT_KIND.directional ? [-0.6, -0.8, 0, 0] : [0, -1, 0, -2],
    params: [fromF32Bits(word), 0, 0, 1],
    shape,
    capsule: [0, 0, 0, 0],
    contactGi: [0, 0, 0, 0],
    traits: [0, 0, 0, 0],
  }
}

/** The entries the build appends for `light` against the column, which moved 15 cm along x since the last image, taken to the lighting's
 *  frame by `offset` and grown by `grow`. */
function shadowsOf(light: object, offset = [0, 0, 0], grow = 0) {
  const appended: number[][][] = []
  shaderRun<{ spListMoverShadows: (light: object, offset: Vec3, grow: number) => void }>(
    lightChangesShader([4, 2]),
    ['spListMoverShadows'],
    {
      moverList: moverListOf(
        [{ low: [-0.5, 0, -0.5], high: [0.5, 2, 0.5] }],
        [{ low: [-0.65, 0, -0.5], high: [0.35, 2, 0.5] }],
      ),
      spAppendChange: (a: number[], b: number[], c: number[]) => void appended.push([a, b, c]),
    },
  ).spListMoverShadows(light, offset, grow)
  return appended
}

test('the build appends the shadow of a mover’s box, now and before as one, from each light that casts shadows and reaches it', () => {
  const lamps = shadowsOf(lightOf(LIGHT_KIND.point, [0, 4, 0], 10))
  assert.equal(lamps.length, 1)
  const [light, low, high] = lamps[0]!
  assert.ok(
    near(light!, [0, 4, 0, 10]) && near(low!, [-0.65, 0, -0.5, 0]) && near(high!, [0.5, 2, 0.5, 0]),
  )
  const [sun] = shadowsOf(lightOf(LIGHT_KIND.directional, [0, 0, 0], 0))
  assert.ok(
    near(sun![0]!, [0.6, 0.8, 0, 0]),
    `toward the sun, its shadow every way it falls: ${sun![0]}`,
  )
  assert.deepEqual(
    shadowsOf(lightOf(LIGHT_KIND.point, [20, 4, 0], 5)),
    [],
    'a lamp whose range misses the box',
  )
  assert.deepEqual(
    shadowsOf(lightOf(LIGHT_KIND.point, [0, 4, 0], 10, false)),
    [],
    'a lamp that casts none',
  )
  assert.deepEqual(
    shadowsOf(lightOf(LIGHT_KIND.point, [0, 4, 0], 10, true, false)),
    [],
    'one the view leaves out',
  )
})

test('the box is taken to the lighting’s frame and grown past the rounding and by the lamp’s source', () => {
  const [moved] = shadowsOf(
    lightOf(LIGHT_KIND.point, [0, 4, 0], 10, true, true, [0.25, 0, 0, 0]),
    [1, 2, 3],
    0.01,
  )
  assert.ok(near(moved![1]!, [1 - 0.65 - 0.26, 2 - 0.26, 3 - 0.5 - 0.26, 0]), `${moved![1]}`)
  assert.ok(near(moved![2]!, [1.5 + 0.26, 4 + 0.26, 3.5 + 0.26, 0]), `${moved![2]}`)
})

test('every stage marks a hit whose light changed as it marks a mover’s, kept over none, at the point it met', () => {
  assert.match(
    traceScreenShader(8, [4, 2]),
    /seen\.mark=spRayMark\(probe\.P,hitPoint,hitPoint,true,SpHitMotion\(spHitMoving\(probe,previous\.speed\),probe\.speed\+previous\.speed\),seen\.distance\);/,
  )
  const lit: Vec3[] = []
  const { spTracedMark } = shaderRun<{
    spTracedMark: (probe: object, ray: object, d: Vec3) => number
  }>(traceTracedShader(8, [4, 2], false), ['spTracedMark'], {
    sp: { traced: [0, 0.1, 0, 0] },
    spPoseHitMoving: () => false,
    spLightChanged: (p: Vec3) => (lit.push(p), true),
  })
  const probe = { P: [1, 0, 0], N: [0, 1, 0], speed: 0, foliage: false }
  assert.equal(spTracedMark(probe, { distance: 2, speed: 0 }, [0, 0, 1]), 1)
  assert.ok(lit.length === 1 && near(lit[0]!, [1, 0.1, 2]), `${lit}`)
})
