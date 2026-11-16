// The one refusal of a module's calls (`refuseModuleOff`): a module off in a living world, or any
// module of a world disposed — whose modules no word switches on again —, refuses the terrain's
// makers, the glTF export, the foliage's queries, a ragdoll's fit and the world partition's calls;
// a scene whose world was disposed names none, and a call on it answers as before its module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { refuseFitOff } from '../../compiler/engine.ts'
import { foliageWordsOf } from '../../modules/foliage/world/engine.ts'
import { refuseModuleOff } from './liveModuleState.ts'
import { Scene } from './scene.ts'
import { forgetScene, registerWorld } from './session.ts'
import { createWorldModules } from './worldModules.ts'
import type { WorldParts } from './worldParts.ts'

test('a world disposed refuses every module, naming no switch; no world refuses nothing', () => {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  modules.dispose()
  for (const name of ['terrain', 'foliage', 'worldPartition'] as const)
    assert.throws(() => refuseModuleOff('a call', name, modules.page), {
      code: 'MODULE_OFF',
      message: `a call asks the ${name} module of a world disposed: its modules are off for good, no word switches them on again.`,
      details: { module: name },
    })
  assert.doesNotThrow(() => refuseModuleOff('a call', 'terrain', undefined), 'no world')
})

test("a world disposed refuses its scene's export, fit and surfaces; its scene forgotten, they answer as before their module", async (t) => {
  const scene = new Scene()
  const root = new Object3D()
  scene.add(root)
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  t.after(() => modules.dispose())
  const access = { session: () => null, last: () => null, awaitPages: async () => {} }
  registerWorld({ scene, modules: modules.page }, { ...access, parts: {} as WorldParts })
  modules.dispose()
  const gone = { code: 'MODULE_OFF', message: /of a world disposed/ }
  await assert.rejects(scene.exportGltf(), gone)
  assert.throws(() => refuseFitOff(root), gone)
  assert.throws(() => refuseModuleOff('surface', 'foliage', foliageWordsOf(root)()), gone)
  forgetScene(scene) // as the world's disposal does (`runtime.ts`)
  assert.ok((await scene.exportGltf()).json, 'written, as before its module')
  refuseFitOff(root)
  assert.equal(foliageWordsOf(root)(), undefined, 'no world: a read goes on')
})

test("one refusal of a module's calls: its part too, and none asked of the manager where the module's own word says it runs", () => {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  modules.page.set('terrain', { grass: false })
  assert.doesNotThrow(() => refuseModuleOff('terrain.create', 'terrain', modules.page))
  assert.throws(() => refuseModuleOff('terrain.grass', 'terrain', modules.page, false, 'grass'), {
    code: 'MODULE_OFF',
    details: { module: 'terrain', part: 'grass' },
  })
  modules.page.set('terrain', false)
  assert.throws(() => refuseModuleOff('terrain.create', 'terrain', modules.page), {
    code: 'MODULE_OFF',
  })
  const unasked = { state: () => assert.fail('the manager asked') }
  assert.doesNotThrow(() => refuseModuleOff('a hot call', 'terrain', unasked, true))
  modules.dispose()
})
