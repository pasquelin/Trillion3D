// The shadows module's stop lets go of the scene's nodes the translucent object shadows' casters
// were found from (`releaseShadows`, `releaseTranslucentCasters`): the session holds none for them
// after it, and the next read finds them again from the scene. The module running with no light
// taking a shadow (`shadowQuality` 0) lets go of them too (`planPagedShadowFrame`): nothing reads them then.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  translucentCastersOf,
  translucentNodesOf,
} from '../../lighting/shadows/perObject/translucentCasters.ts'
import { castingScene, setup } from '../../blend/objectShadow/objectShadowPublish.fixture.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { releaseShadows } from './life.ts'
import { planPagedShadowFrame } from './pagedShadow/frame/pagedShadowPlan.ts'

installGpuGlobals()

test("the stop lets go of the translucent casters' nodes; the next read finds them again", () => {
  const s = setup('texture', 1)
  castingScene(s, true)
  const main = {}
  Object.assign(s.rt as object, { lights: {}, views: { active: main, main, persistent: [] } })
  const rt = s.rt as unknown as WebgpuPagesRuntime
  const casters = translucentCastersOf(rt, false)
  assert.equal(casters.length, 1, 'the root that asks its shadow casts')
  const { node } = casters[0]!
  assert.equal(translucentNodesOf(rt).has(node), true)
  releaseShadows(rt)
  assert.equal(translucentNodesOf(rt).has(node), false, 'no node held')
  assert.equal(translucentCastersOf(rt, false)[0]?.node, node, 'found again')
})

test("the module running at shadowQuality 0, the plan lets go of the translucent casters' nodes", () => {
  const s = setup('texture', 1)
  // No light takes a shadow (`shadowsOn`): nothing reads the casters while the quality stays at 0.
  castingScene(s, true, { shadowQuality: 0 })
  const store = createSceneLightStore()
  Object.assign(s.rt as object, {
    lights: { store, changes: { settled() {} }, finer: { owed: false } },
  })
  const rt = s.rt as unknown as WebgpuPagesRuntime
  const { node } = translucentCastersOf(rt, false)[0]!
  planPagedShadowFrame(rt, s.device, undefined as never)
  assert.equal(translucentNodesOf(rt).has(node), false, 'no node held while no light shadows')
  assert.equal(translucentCastersOf(rt, false)[0]?.node, node, 'found again')
  // The shadows on, no light casting: the casters are read by the blends' table, and kept.
  Object.assign(rt.context, { shadowQuality: undefined })
  planPagedShadowFrame(rt, s.device, undefined as never)
  assert.equal(translucentNodesOf(rt).has(node), true, 'kept while a light may take a shadow')
})
