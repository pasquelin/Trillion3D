// The shadows module's stop lets go of the scene's nodes the translucent object shadows' casters
// were found from (`releaseShadows`, `releaseTranslucentCasters`): the session holds none for them
// after it, and the next read finds them again from the scene.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  translucentCastersOf,
  translucentNodesOf,
} from '../../lighting/shadows/perObject/translucentCasters.ts'
import { castingScene, setup } from '../../blend/objectShadow/objectShadowPublish.fixture.ts'
import { releaseShadows } from './life.ts'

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
