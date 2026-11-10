// A rectangle's barn doors in the path tracer (`SceneLight.barnDoorAngle`, `barnDoorLength`), as the reference clips its rectangle by them
// (`PathTracingRectLight.ush`, `GetRect`): the record carries the store's two door lanes, a sample aims at the part of the face the doors
// leave the point and none where they hide it all, a ray that meets the face behind a door sees nothing, and one that meets the part shown
// sees the density of drawing it. The volume's lights and the surfaces' read the doors the same way (`rectBarnDoors.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { buildPathTracingLights, PT_LIGHT, PT_LIGHT_AT, PT_LIGHT_FLOATS } from './lightRecords.ts'
import { PT_LIGHTS_WGSL, PT_T_MAX } from './lightsWgsl.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

type Vec3 = [number, number, number]

/** A rect 2 by 1 at (0, 0, 10) facing −z, its width along x, doors of `doors` (cosine, length; none at 0). */
const rect = (doors: [number, number]) => ({
  position: [0, 0, 10, PT_LIGHT.rect],
  axis: [0, 0, -1, 0],
  colour: [1, 1, 1, 0],
  tangent: [0, 1, 0, 0],
  size: [2, 1, ...doors],
  shares: [1, 1, 0, 1],
  extra: [1, 0, 0, 0],
})

const lightsOf = (light: ReturnType<typeof rect>) =>
  shaderRun<{
    ptSampleLight: (
      id: number,
      e: number[],
      point: Vec3,
      normal: Vec3,
    ) => { radianceOverPdf: Vec3; pdf: number; direction: Vec3; distance: number }
    ptTraceLight: (
      o: Vec3,
      d: Vec3,
      tMin: number,
      tMax: number,
      id: number,
    ) => { radiance: Vec3; pdf: number; hitT: number }
  }>(PT_LIGHTS_WGSL, ['ptSampleLight', 'ptTraceLight'], {
    directLights: { lights: [light] },
    ptSkyEval: () => [0, 0, 0, 0],
    ptSkySample: () => ({ radiance: [0, 0, 0], pdf: 0, direction: [0, 0, 1] }),
    ptSkyEstimate: () => 0,
  })

const unit = (v: number[]): Vec3 => {
  const l = Math.hypot(...v)
  return [v[0]! / l, v[1]! / l, v[2]! / l]
}

test('the record carries a rect’s door lanes, zero where its doors shade nothing', () => {
  const store = createSceneLightStore()
  const rect = (id: string): SceneLight => ({
    id,
    kind: 'rect',
    position: [0, 0, 5],
    direction: [0, 0, -1],
    right: [1, 0, 0],
    size: [2, 1],
    color: [1, 1, 1],
    intensity: 1,
    range: 20,
    castsShadow: false,
  })
  store.add({ ...rect('doors'), barnDoorAngle: 30, barnDoorLength: 0.3 })
  store.add(rect('flat'))
  const { data } = buildPathTracingLights(store, [0, 0, 0], false)
  const lane = (rank: number, at: number) => data[rank * PT_LIGHT_FLOATS + at]!
  assert.equal(lane(0, PT_LIGHT_AT.barnDoorCosine), Math.fround(Math.cos(30 * DEG2RAD)))
  assert.equal(lane(0, PT_LIGHT_AT.barnDoorLength), Math.fround(0.3))
  assert.deepEqual(
    [lane(1, PT_LIGHT_AT.barnDoorCosine), lane(1, PT_LIGHT_AT.barnDoorLength)],
    [0, 0],
  )
})

test('a point beside the doors is drawn the part of the face they leave it, and a ray to the part behind a door meets nothing', () => {
  // Doors straight out (cosine 1), 2 m long: from (1.5, 0, 0), the face shows from x = −1 to x = (10 − 1.5 · 2) / 8 = 0.875.
  const { ptSampleLight, ptTraceLight } = lightsOf(rect([1, 2]))
  const P: Vec3 = [1.5, 0, 0]
  const xs: number[] = []
  for (const e of [
    [0.02, 0.5],
    [0.98, 0.5],
    [0.5, 0.02],
    [0.5, 0.98],
  ]) {
    const s = ptSampleLight(0, e, P, [0, 0, 1])
    const x = P[0] + (s.direction[0] * 10) / s.direction[2]
    assert.ok(x >= -1 - 1e-4 && x <= 0.875 + 1e-4, `${x}`)
    xs.push(x)
    const met = ptTraceLight(P, s.direction, 0, PT_T_MAX, 0)
    assert.ok(Math.abs(met.pdf - s.pdf) < 2e-3 * s.pdf && Math.abs(met.hitT - s.distance) < 1e-3)
  }
  assert.ok(minOf(xs) < -0.9 && maxOf(xs) > 0.8, `spread over the part shown: ${xs}`)
  const behind = ptTraceLight(P, unit([0.95 - P[0], 0, 10]), 0, PT_T_MAX, 0)
  assert.equal(behind.pdf, 0, 'the face behind a door is not met')
  assert.ok(ptTraceLight(P, unit([0.5 - P[0], 0, 10]), 0, PT_T_MAX, 0).pdf > 0)
})

test('a face the doors hide whole gives no sample and meets no ray; doors that shade nothing leave the face whole', () => {
  // Below the doors’ tips and outside them: the point at (3, 0, 9) sees none of the face.
  const hidden = lightsOf(rect([1, 2]))
  const s = hidden.ptSampleLight(0, [0.5, 0.5], [3, 0, 9], [0, 0, 1])
  assert.deepEqual([...s.radianceOverPdf, s.pdf], [0, 0, 0, 0], 'no sample: no light, no density')
  assert.equal(hidden.ptTraceLight([3, 0, 9], unit([-3, 0, 1]), 0, PT_T_MAX, 0).pdf, 0)
  const flat = lightsOf(rect([0, 0]))
  assert.ok(flat.ptTraceLight([3, 0, 9], unit([-3, 0, 1]), 0, PT_T_MAX, 0).pdf > 0)
})
