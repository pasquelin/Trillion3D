// The fog spheres' API (`./fogSphereApi.ts`): each write goes through the store and asks the engine to
// read it again, what is handed out is a copy, a session without the store refuses.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneFogSphereStore } from '../../../sdk-core/src/scene/fogSphere/store.ts'
import { createExplorerFogSphereApi } from './fogSphereApi.ts'

test('the fog spheres: added, changed, removed and listed through the store, the engine told each time, the list a copy', () => {
  const store = createSceneFogSphereStore()
  let refreshed = 0,
    checked = 0
  const api = createExplorerFogSphereApi({
    check: () => checked++,
    store,
    engine: { refreshFogVolumes: () => refreshed++ } as never,
  })
  api.addFogSphere({ id: 'valley', heightDensity: 2 })
  api.setFogSphere('valley', { albedo: [1, 0.5, 0.25] })
  assert.deepEqual([refreshed, checked], [2, 2])
  const [listed] = api.fogSpheres()
  assert.deepEqual([listed.id, listed.heightDensity, listed.albedo], ['valley', 2, [1, 0.5, 0.25]])
  // Changing the copy changes nothing held.
  Reflect.set(listed.albedo, 0, 0)
  Reflect.set(listed.matrix, 12, 99)
  assert.deepEqual([store.get('valley')!.albedo[0], store.get('valley')!.matrix[12]], [1, 0])
  assert.throws(() => api.addFogSphere({ id: 'valley' }), {
    code: 'DUPLICATE_SCENE_FOG_SPHERE',
  })
  api.removeFogSphere('valley')
  assert.deepEqual([api.fogSpheres().length, refreshed], [0, 3])
  // A session with no store refuses.
  const none = createExplorerFogSphereApi({
    check: () => {},
    store: undefined,
    engine: {} as never,
  })
  assert.throws(() => none.addFogSphere({ id: 'a' }), { code: 'SCENE_LIGHTS_UNAVAILABLE' })
})
