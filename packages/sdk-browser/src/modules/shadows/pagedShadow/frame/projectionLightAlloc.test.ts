// The lights of a frame's projection (`writeProjectionLight`), read at each frame the shadows
// project, are written into records the frame keeps, one a rank, with nothing allocated: every
// kind's fields in one shape, a spot's cone written into held angles — where each frame made a
// record a light, a local light's twice over (its fields, then spread with its kind), a spot's cone
// pair, a light with no direction its own, and a rectangle the pair of its sides its source's radius
// was read from (`writeSourceRadius`). Measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made
// a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { spotConesOf } from '../../../../../../sdk-core/src/scene/light/fields.ts'
import { lightRecordOf } from '../../../../../../sdk-core/src/scene/light/lightRecord.ts'
import { createProjectionLight, writeProjectionLight } from './pagedShadowPlan.ts'

test('a frame’s projected lights are written into the records it keeps, with nothing allocated', () => {
  const base = { color: [1, 1, 1] as [number, number, number], castsShadow: true }
  const given: SceneLight[] = [
    { ...base, id: 'sun', kind: 'directional', direction: [0.3, -1, 0.2], shadowBias: 0.7 },
    {
      ...base,
      id: 'point',
      kind: 'point',
      position: [1.5, 2, 3],
      range: 12.5,
      emitterRadius: 0.25,
    },
    {
      ...base,
      id: 'spot',
      kind: 'spot',
      position: [-1, 4, 2],
      direction: [0, -1, 0.1],
      range: 20,
      innerConeAngle: 0.3,
      outerConeAngle: 0.7,
      shadowSharpen: 0.5,
    },
    {
      ...base,
      id: 'rect',
      kind: 'rect',
      position: [2, 3, -1],
      direction: [0, 0, -1],
      range: 8,
      size: [1.5, 0.5],
    },
  ]
  // The lights as the store keeps them, in one shape (`lightRecordOf`): a frame reads them so.
  const lights = given.map((light) => lightRecordOf(light))
  const records = lights.map(() => createProjectionLight())
  const write = () => {
    for (let k = 0; k < lights.length; k++)
      writeProjectionLight(lights[k]!, 8192 + 6 * k, k === 0 ? 4 : undefined, records[k]!)
  }
  write()
  const [sun, point, spot, rect] = records
  assert.deepEqual(
    [sun!.type, sun!.mapId, sun!.firstPersonMapId, sun!.direction, sun!.shadowBias, sun!.radius],
    ['directional', 8192, 4, lights[0]!.direction, 0.7, 0],
  )
  assert.ok(sun!.sourceRadius > 0, 'the engine’s sun disk')
  assert.deepEqual(
    [point!.type, point!.position, point!.radius, point!.sourceRadius, point!.direction],
    ['point', lights[1]!.position, 12.5, 0.25, [0, -1, 0]],
  )
  assert.equal(point!.firstPersonMapId, undefined)
  assert.deepEqual(
    [spot!.type, spot!.coneAngle, spot!.shadowSharpen],
    ['spot', spotConesOf(lights[2]!)[1], 0.5],
  )
  assert.deepEqual([rect!.type, rect!.sourceRadius, rect!.coneAngle], ['rect', 0.75, 0])
  const cone = spot!.coneAngle,
    reach = point!.radius
  let other = 0
  const bytes = grown(() => {
    write()
    if (spot!.coneAngle !== cone || point!.radius !== reach || rect!.sourceRadius !== 0.75) other++
  }, [writeProjectionLight])
  assert.equal(other, 0, 'the same records at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
