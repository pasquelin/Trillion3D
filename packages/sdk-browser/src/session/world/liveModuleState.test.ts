// The one reader of the refusals of a module's calls (`liveModuleState`): a module's state in a
// living world; none for no world, nor for a world disposed — whose manager reads every module off
// with no source to switch it on again —, so the terrain's makers, the glTF export, the foliage's
// queries, a ragdoll's fit and the world partition's calls answer as before their module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { liveModuleState } from './liveModuleState.ts'
import { createWorldModules } from './worldModules.ts'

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
