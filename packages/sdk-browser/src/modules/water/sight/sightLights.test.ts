import test from 'node:test'
import assert from 'node:assert/strict'
import { light } from '../../../../../sdk-core/src/world/light/light.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { createWorldLights } from '../../../session/world/lights.ts'
import { createSunFall, lightCasts } from './sightLights.ts'

test('the sun the water’s patterns follow is the first the store holds of those that cast', () => {
  const scene = object.group(),
    slots = new Map<string, number>(),
    lights = createWorldLights(scene),
    read = createSunFall(() => ({ lightSlot: (id) => slots.get(id) ?? -1 }))
  const low = light.directional({ intensity: 3 }),
    high = light.directional({ intensity: 3 })
  low.position.set(10, -1, 0)
  high.position.set(0, 10, 0)
  low.castShadow = high.castShadow = true
  scene.add(low, high)
  const sunFall = () => read(lights.ahead()),
    casts = () => lightCasts(lights.ahead())
  assert.ok(sunFall() < 0, 'none in the store yet: the scene’s first')
  const names: string[] = []
  const api = { addLight: ({ id }: { id: string }) => void names.push(id) }
  lights.sync(api as never)
  names.forEach((id, k) => slots.set(id, names.length - k))
  assert.equal(sunFall(), 1, 'the store’s first, whatever the scene’s order')
  high.visible = false
  assert.ok(sunFall() < 0, 'the one left')
  low.castShadow = false
  assert.deepEqual([sunFall(), casts()], [0, false])
  high.visible = true
  assert.deepEqual([sunFall(), casts()], [1, true])
})
