// The one reader of the refusals of a module's calls (`liveModuleState`): a module's state in a
// living world; none for no world, nor for a world disposed — whose manager reads every module off
// with no source to switch it on again —, so the terrain's makers, the glTF export, the foliage's
// queries, a ragdoll's fit and the world partition's calls answer as before their module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { refuseFitOff } from '../../compiler/engine.ts'
import { foliageWordsOf } from '../../modules/foliage/world/engine.ts'
import { liveModuleState, refuseModuleOff } from './liveModuleState.ts'
import { Scene } from './scene.ts'
import { registerWorld } from './session.ts'
import { createWorldModules } from './worldModules.ts'
import type { WorldParts } from './worldParts.ts'

test("a module's state for a living world's calls; none for no world, nor once it is disposed", () => {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  modules.page.set('terrain', false)
  const living = liveModuleState(modules.page, 'terrain')
  assert.deepEqual([living?.enabled, living?.by], [false, 'page'])
  modules.dispose()
  assert.equal(modules.page.state('terrain').enabled, false, 'its manager reads it off')
  assert.equal(liveModuleState(modules.page, 'terrain'), undefined, 'a world gone: no word')
  assert.equal(liveModuleState(undefined, 'terrain'), undefined, 'no world: no word')
})

test("a world disposed whose scene still names it: its export, its fit and its surfaces' word refuse nothing", async (t) => {
  const scene = new Scene()
  const root = new Object3D()
  scene.add(root)
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  t.after(() => modules.dispose())
  const access = { session: () => null, last: () => null, awaitPages: async () => {} }
  registerWorld({ scene, modules: modules.page }, { ...access, parts: {} as WorldParts })
  for (const name of ['gltfExport', 'compiler', 'foliage'] as const) modules.page.set(name, false)
  await assert.rejects(scene.exportGltf(), { code: 'MODULE_OFF' })
  assert.throws(() => refuseFitOff(root), { code: 'MODULE_OFF' })
  assert.equal(liveModuleState(foliageWordsOf(root)(), 'foliage')?.enabled, false)
  modules.dispose()
  assert.ok((await scene.exportGltf()).json, 'written, as before its module')
  refuseFitOff(root)
  assert.equal(
    liveModuleState(foliageWordsOf(root)(), 'foliage'),
    undefined,
    'no word: a read goes on',
  )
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
