// The glTF export is a module, on by default: a world that says nothing exports its scene as it
// always did. Off, an export of its scene is refused (`MODULE_OFF`) before the writer is fetched,
// naming how to switch it on, and again where the writer arrives after the stop; on again, it
// writes. A scene of no world exports whatever any world says. The module holds nothing.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { GLTF_EXPORT_MODULE } from '../../../../sdk-core/src/modules/gltfExport/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { families } from '../../session/host/families.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Scene } from '../../session/world/scene.ts'
import { registerWorld } from '../../session/world/session.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import type { WorldParts } from '../../session/world/worldParts.ts'
import { readGlb } from './kit.fixture.ts'

/** A world over `scene`, registered as a world is: its scene names it, and its word is its
 *  modules' (`world.modules`). */
function exportWorld(t: TestContext, scene: Scene) {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  t.after(() => modules.dispose())
  const parts = {} as WorldParts
  const access = { session: () => null, last: () => null, awaitPages: async () => {}, parts }
  registerWorld({ scene, modules: modules.page }, access)
  return modules.page
}

test('the glTF export module is on by default, with no part nor settings family', () => {
  const { name, enabledByDefault, requires, parts } = GLTF_EXPORT_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['gltfExport', true, [], []])
  const owned = Object.values(MODULE_SETTING_FAMILIES).filter((owner) => owner === 'gltfExport')
  assert.deepEqual(owned, [])
})

test('off, an export of a world’s scene is refused before the writer is fetched; on again, written', async (t) => {
  const scene = new Scene()
  const modules = exportWorld(t, scene)
  modules.set('gltfExport', false)
  await assert.rejects(scene.exportGlb(), (error: unknown) => {
    const { code, message } = error as { code: string; message: string }
    assert.equal(code, 'MODULE_OFF')
    assert.match(message, /scene\.exportGlb/)
    assert.match(message, /world\.modules\.set\('gltfExport', true\)/)
    return true
  })
  await assert.rejects(scene.exportGltf(), { code: 'MODULE_OFF' })
  assert.equal(families.gltfExport.arrived, false, 'the writer never fetched')
  modules.set('gltfExport', true)
  const { json } = readGlb((await scene.exportGlb()).glb)
  assert.equal(
    (json as { asset: { version: string } }).asset.version,
    '2.0',
    'written once it runs',
  )
})

test('an export whose writer arrives after the stop is refused; a scene of no world exports', async (t) => {
  const scene = new Scene()
  const modules = exportWorld(t, scene)
  const writing = scene.exportGltf()
  modules.set('gltfExport', false)
  await assert.rejects(writing, { code: 'MODULE_OFF' })
  const alone = await new Scene().exportGltf()
  assert.ok(alone.json, 'no world’s word holds a scene of none')
})

test('a subtree of a world whose module is off is refused, though another scene asks the export', async (t) => {
  const scene = new Scene()
  const root = new Object3D()
  scene.add(root)
  exportWorld(t, scene).set('gltfExport', false)
  await assert.rejects(new Scene().exportGlb(root), { code: 'MODULE_OFF' })
  await assert.rejects(new Scene().exportGltf(root), { code: 'MODULE_OFF' })
})
