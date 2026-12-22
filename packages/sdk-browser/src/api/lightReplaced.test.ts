// A lamp of the world given a field that brings a program (`createWorldLights`): the light store keeps
// it lit as it was until that program landed (`createLightHold`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../sdk-core/src/scene/light/contracts.ts'
import { createSceneLightStore } from '../../../sdk-core/src/scene/light/store.ts'
import { light, type SpotLight } from '../../../sdk-core/src/world/light/light.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { createWorldLights } from '../session/world/lights.ts'
import { Scene } from '../session/world/scene.ts'
import { createExplorerLightApi } from './lightApi.ts'

for (const [field, give] of [
  ['a contact shadow', (lamp: SpotLight) => void (lamp.contactShadowLength = 0.1)],
  ['a light pattern', (lamp: SpotLight) => void (lamp.lightPattern = material.lightPattern({}))],
] as const)
  test(`a lit lamp of the world given ${field} never leaves the store while its program compiles`, () => {
    const store = createSceneLightStore()
    const lightProgramsLand = (one: SceneLight) =>
      !!one.contactShadowLength || one.lightPattern !== undefined
    const engine = { id: 'e', refreshSceneLights() {}, lightProgramsLand }
    const api = createExplorerLightApi({ check() {}, store, imported: [], engine } as never)
    const scene = new Scene(),
      lamp = light.spot({ position: [1, 2, 1], castShadow: true })
    scene.add(lamp)
    const lights = createWorldLights(scene)
    lights.sync(api)
    give(lamp)
    lights.sync(api)
    assert.deepEqual([store.count, store.unlit], [1, false])
  })
