// A foliage brush queries the world at once at every pointer move (`world.raycastNow`,
// `world.overlapNow`): while the foliage module runs, a query creates nothing beyond its input's
// check and its answer — whether the module runs is its life's word, read allocation-free
// (`foliageDrawnIn`), the world's modules asked only to word a refusal (`refuseModuleOff`) —,
// measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { createWorldSettings } from '../../session/world/settings.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { worldSceneMethods } from '../../session/world/sceneMethods.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import type { Guides } from '../guides/engine.ts'
import { rayQuery } from './engine.ts'
import { foliageDrawnIn } from './world/engine.ts'

test('a query at once while the foliage module runs creates nothing beyond its input and answer', (t) => {
  const settings = createWorldSettings()
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  t.after(() => modules.dispose())
  const runtime = {
    moveNamed: () => {},
    explorer: null,
    models: new Set<LoadedModel>(),
    opened: async () => false,
    leftBehind: () => undefined,
  }
  const methods = worldSceneMethods(
    () => ({}) as never,
    {} as HTMLCanvasElement,
    () => null,
    runtime,
    () => undefined,
    {} as Guides,
    modules.page,
    () => foliageDrawnIn(settings),
  )
  const ray = new Ray(new Vector3(0, 10, 0), new Vector3(0, -1, 0))
  const query = () => void methods.raycastNow(ray)
  const input = () => void rayQuery(ray)
  const bytes = (grown(query, [query, methods.raycastNow]) - grown(input, [input])) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes a query beyond its input`)
})
