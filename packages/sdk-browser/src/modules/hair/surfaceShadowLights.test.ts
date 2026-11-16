// The strands' shadow on the surfaces finds each projected light by its store slot (`placeLights`):
// one walk of the image's lights gives each slot its entry and its place among the lights that draw
// a deep shadow, counted in the image's order, whatever order the projection names them in.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { placedLights, placeLights } from './surfaceShadowPass.ts'

test("each slot finds its light's entry and its deep shadow place, none for a light the image lacks", () => {
  const way = { kind: 'directional', direction: [0, -1, 0], color: [1, 1, 1], castsShadow: true }
  const lights = [
    { light: { ...way, id: 'c', castHairDeepShadow: true } },
    { light: { ...way, id: 'a' } },
    { light: { ...way, id: 'b', castHairDeepShadow: true } },
  ] as unknown as { light: SceneLight }[]
  const slots = new Map([
    ['a', 0],
    ['b', 1],
    ['c', 2],
    ['d', 3],
  ])
  const store = { count: 4, slotOf: (id: string) => slots.get(id) ?? -1 }
  placeLights(store, lights)
  assert.deepEqual([...placedLights.entry.subarray(0, 4)], [1, 2, 0, -1], 'entries by slot')
  assert.deepEqual(
    [...placedLights.deep.subarray(0, 3)],
    [-1, 1, 0],
    "the deep shadows' places in the image's order",
  )
  // The next image holds one light: the others' slots find none, not the last image's.
  placeLights(store, [lights[2]!])
  assert.deepEqual([...placedLights.entry.subarray(0, 4)], [-1, 0, -1, -1])
  assert.equal(placedLights.deep[1], 0)
})
