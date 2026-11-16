// The places movers left (#1598, `lightChangesWgsl.ts`, the shipped WGSL run by `shaderRun`): a probe's ray that crosses the box a mover
// stood in at the last drawn image reaches light that changed though nothing it met moves. The red box of the indirect-light chart jumped
// 4 m and its glow stayed on the floor before its old place a second (the floor's red tint 5.02 with it, then 4.86 4.82 4.67 … 0.89 forty
// images on), where the place it arrived took its glow in one image: the rays that met it were a mover's. Every stage marks the rays
// through the place it left the same way. A ray whose hit lies on a mover is not marked by a box that holds its hit: that is the box the
// mover itself left, its own place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { moverListOf } from '../../movers/moverList.fixture.ts'
import { LEFT_BOXES } from './lightChanges.ts'
import { lightChangesShader, spLightChangesRead } from './lightChangesWgsl.ts'
import { traceSceneShader } from './traceSceneWgsl.ts'
import { traceTracedShader } from './traceTracedWgsl.ts'
import { traceScreenShader } from './traceWgsl.ts'

type Vec3 = number[]
const near = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((x, i) => Math.abs(x - b[i]!) < 1e-6)

/** Whether `spCrossesLeft` marks the segment `a`–`b`, the list holding the clusters `held` and the boxes `left` (low, high, at the cluster's
 *  rank), its end on what moves where `onMover`. */
function crosses(a: Vec3, b: Vec3, held: number, left?: number[][], onMover = false) {
  return shaderRun<{ spCrossesLeft: (a: Vec3, b: Vec3, onMover: boolean) => boolean }>(
    wgslModule(spLightChangesRead(0)),
    ['spCrossesLeft'],
    { spChanges: { head: [0, 0, held, 0], entries: [], left } },
  ).spCrossesLeft(a, b, onMover)
}

/** The box the red box left, a metre cube on the floor, kept as cluster 3's. */
const LEFT = Array.from({ length: 2 * LEFT_BOXES }, () => [0, 0, 0, 0])
LEFT[6] = [-0.5, 0, -0.5, 0]
LEFT[7] = [0.5, 1, 0.5, 0]

test('a ray that crosses the box a mover left is marked; one that passes over it or stops short of it is not', () => {
  const held = 1 << 3
  assert.equal(crosses([-2, 0.3, 0], [2, 0.3, 0], held, LEFT), true, 'through where it stood')
  assert.equal(crosses([-2, 0.3, 0], [0, 0.5, 0], held, LEFT), true, 'to the floor it stood on')
  assert.equal(crosses([-2, 1.5, 0], [2, 1.5, 0], held, LEFT), false, 'over it')
  assert.equal(crosses([-2, 0.3, 0], [-1, 0.3, 0], held, LEFT), false, 'short of it')
  assert.equal(crosses([-2, 0.3, 0], [2, 0.3, 0], 1 << 4, LEFT), false, 'another cluster held')
})

test('a ray whose hit lies on a mover is not marked by the box that holds its hit, its own place; by a box it crosses before it, it is', () => {
  const held = (1 << 3) | (1 << 4)
  const left = LEFT.map((v) => [...v])
  left[8] = [-0.5, 0, -3.5, 0]
  left[9] = [0.5, 1, -2.5, 0]
  assert.equal(crosses([-2, 0.3, 0], [0, 0.5, 0], 1 << 3, LEFT, true), false, 'its own box')
  assert.equal(crosses([-2, 0.3, 0], [0, 0.5, 0], 1 << 3, LEFT, false), true, 'a still hit there')
  assert.equal(
    crosses([0, 0.5, -5], [0, 0.5, 0], held, left, true),
    true,
    'through another’s place to its own',
  )
})

test('where no pose moved the list holds no box left, and a ray reads its head alone', () => {
  // No box given at all: a read of one would throw.
  assert.equal(crosses([-2, 0.3, 0], [2, 0.3, 0], 0), false)
})

/** What the build keeps of the boxes left, the movers' list listed this image or not (`listed`), holding `now` and `before`, taken by `offset`
 *  and grown by `grow`. */
function leftOf(listed: boolean, offset: Vec3, grow: number) {
  const out = { left: Array.from({ length: 2 * LEFT_BOXES }, () => [0, 0, 0, 0]) }
  const build = shaderRun<{
    spListLeft: (c: number, offset: Vec3, grow: number) => void
    spLeftHeld: () => number
  }>(lightChangesShader([4, 2]), ['spListLeft', 'spLeftHeld'], {
    moverList: moverListOf(
      [{ low: [3.5, 0, -0.5], high: [4.5, 1, 0.5] }],
      [{ low: [-0.5, 0, -0.5], high: [0.5, 1, 0.5] }],
    ),
    spChangesOut: out,
    spFlag: () => listed,
  })
  for (let c = 0; c < 64; c++) build.spListLeft(c, offset, grow)
  return { left: out.left, held: build.spLeftHeld() }
}

test('the build keeps the box each cluster left at its rank, taken to the lighting’s frame and grown past the rounding; none where no pose moved', () => {
  const { left, held } = leftOf(true, [1, 2, 3], 0.01)
  assert.equal(held, 1)
  assert.ok(near(left[0]!, [1 - 0.5 - 0.01, 2 - 0.01, 3 - 0.5 - 0.01, 0]), `${left[0]}`)
  assert.ok(near(left[1]!, [1 + 0.5 + 0.01, 2 + 1 + 0.01, 3 + 0.5 + 0.01, 0]), `${left[1]}`)
  assert.ok(
    left.slice(2).every((v) => v.every((x) => x === 0)),
    'a cluster the list does not hold',
  )
  assert.equal(leftOf(false, [0, 0, 0], 0).held, 0, 'a list not made this image holds none')
  // The kernel keeps them where the movers were listed, a thread a cluster, and says which in the head.
  const kernel = lightChangesShader([4, 2])
  assert.match(
    kernel,
    /spListMoverShadows\(directLights\.items\[i\],view\.display\.yzw-eye,grow\);\}\n {2}spListLeft\(lane,view\.display\.yzw-eye,grow\);\n \}/,
  )
  assert.match(kernel, /spChangesOut\.head=vec4u\([^\n]*,spLeftHeld\(\),0u\);/)
})

test('the scene stage marks a ray that crossed the place left, from its probe to where its light came from: its hit, or the far answer', () => {
  for (const hits of [true, false])
    for (const crossed of [true, false]) {
      const asked: Vec3[][] = []
      const { spSceneRay } = shaderRun<{
        spSceneRay: (...args: unknown[]) => { word: [number, number] }
      }>(traceSceneShader(8, [4, 4], false, [], undefined, false), ['spSceneRay'], {
        sp: { motion: [0.005, 0, 0, 0.0001], scene: [0.05, 0.01] },
        SP_FLAG_SCENE_TRACES: 1,
        spFlag: (bit: number) => bit === 1,
        spLocalReachBiased: () => 20,
        spMarch: () => ({
          lighting: [1, 1, 1],
          hit: hits,
          distance: hits ? 7 : 0,
          point: [8, 1, 1],
          instance: 0xffffffff,
        }),
        spFarOf: () => ({ radiance: [1, 1, 1], distance: 12, stored: 12 }),
        spHitWord: (distance: number, mark: number) => [distance, mark],
        spSkyLeak: () => [0, 0, 0],
        spLightChanged: () => false,
        spCrossesLeft: (a: Vec3, b: Vec3) => (asked.push([a, b]), crossed),
      })
      const { word } = spSceneRay(
        { P: [1, 1, 1], depth: 10, N: [0, 1, 0], speed: 0 },
        [1, 0, 0],
        0,
        [3, 4],
        8,
        0.5,
      )
      assert.equal(word[1], crossed ? 1 : 0, `hit ${hits}`)
      assert.ok(
        near(asked[0]![0]!, [1, 1, 1]) && near(asked[0]![1]!, [hits ? 8 : 13, 1, 1]),
        `${asked}`,
      )
    }
})

test('the traced stage marks a hit whose ray crossed the place left, from where the ray started to its hit; the screen and the far answer alike', () => {
  const asked: Vec3[][] = []
  const { spTracedMark } = shaderRun<{
    spTracedMark: (probe: object, ray: object, d: Vec3) => number
  }>(traceTracedShader(8, [4, 2], false), ['spTracedMark'], {
    sp: { traced: [0, 0.1, 0, 0] },
    spPoseHitMoving: () => false,
    spLightChanged: () => false,
    spCrossesLeft: (a: Vec3, b: Vec3) => (asked.push([a, b]), true),
  })
  const probe = { P: [1, 0, 0], N: [0, 1, 0], speed: 0, foliage: false }
  assert.equal(spTracedMark(probe, { distance: 2, speed: 0 }, [0, 0, 1]), 1)
  assert.ok(near(asked[0]![0]!, [1, 0.1, 0]) && near(asked[0]![1]!, [1, 0.1, 2]), `${asked}`)
  assert.match(
    traceScreenShader(8, [4, 2]),
    /seen\.mark=spRayMark\(probe\.P,hitPoint,hitPoint,true,/,
  )
  const far = traceSceneShader(8, [4, 4], false, [], undefined, false)
  assert.match(far, /let reached=ray\.probe\.P\+direction\*far\.distance;/)
  assert.match(
    far,
    /spHitWord\(far\.stored,spRayMark\(ray\.probe\.P,reached,reached,false,SpHitMotion\(false,0\.0\),far\.distance\)\)/,
  )
})
