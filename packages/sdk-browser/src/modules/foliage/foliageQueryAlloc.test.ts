// A foliage brush queries the world at once at every pointer move (`world.raycastNow`,
// `world.overlapNow`): while the foliage module runs, a query creates nothing beyond its input's
// check and its answer — whether the module runs is the modules' own word, read allocation-free
// (`WorldModules.runs`), the world's words asked only to word a refusal (`refuseModuleOff`) —,
// measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { rayQuery } from './engine.ts'
import { queriesOver } from './surface.fixture.ts'

test('a query at once while the foliage module runs creates nothing beyond its input and answer', (t) => {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  t.after(() => modules.dispose())
  const methods = queriesOver(modules)
  const ray = new Ray(new Vector3(0, 10, 0), new Vector3(0, -1, 0))
  const query = () => void methods.raycastNow(ray)
  const input = () => void rayQuery(ray)
  const bytes = (grown(query, [query, methods.raycastNow]) - grown(input, [input])) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes a query beyond its input`)
})
