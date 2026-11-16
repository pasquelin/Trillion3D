// The one reader of the refusals of a module's calls (`liveModuleState`): a module's state in a
// living world; none for no world, nor for a world disposed — whose manager reads every module off
// with no source to switch it on again —, so the terrain's makers, the glTF export, the foliage's
// queries, a ragdoll's fit and the world partition's calls answer as before their module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { refuseFitOff } from '../../compiler/fitGate.ts'
import { foliageWordOf } from '../../modules/foliage/world/engine.ts'
import { liveModuleState } from './liveModuleState.ts'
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
  assert.equal(foliageWordOf(root)()?.enabled, false)
  modules.dispose()
  assert.ok((await scene.exportGltf()).json, 'written, as before its module')
  refuseFitOff(root)
  assert.equal(foliageWordOf(root)(), undefined, 'no word: a surface read goes on')
})
