// Each session resolves its shadow settings into a record of its own (`pagedShadowMapSettings`), which its
// plan keeps (`EnginePagedShadow.state.maps`): two worlds on one page with different shadow settings each
// read theirs — where every session resolved into one module-wide object, the last to resolve
// rewrote what the other's plan and its ray-traced lights (`rayTracedShadowsTraced`) read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneLightStore } from '../../../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { rayTracedShadowsTraced } from '../../rayTraced/rayTracedLights.ts'
import { sessionMapSettings, pagedShadowMapSettings } from './pagedShadowMapSettings.ts'

/** A session of `context`'s settings whose sun casts, its set planned with what its plan read. */
function session(context: object) {
  const store = createSceneLightStore()
  store.add(SUN)
  return {
    context,
    run: { frame: 3 },
    views: { mainImages: 2 },
    lights: { store, pagedShadow: undefined as unknown },
  } as unknown as WebgpuPagesRuntime
}

/** The set of `rt` planned now: it keeps the settings its plan read (`planPagedShadowFrame`). */
const plan = (rt: WebgpuPagesRuntime) =>
  ((rt.lights as { pagedShadow: unknown }).pagedShadow = {
    state: { maps: pagedShadowMapSettings(rt) },
  })

test('two worlds on one page each read their own shadow settings, their plans theirs', () => {
  const traced = session({ rayTracedShadows: true })
  const mapped = session({ rayTracedShadows: false })
  plan(traced)
  plan(mapped)
  const own = pagedShadowMapSettings(traced)
  assert.notEqual(own, pagedShadowMapSettings(mapped), 'a record each session')
  assert.equal(own.shadows.rayTracedShadows, true, 'the other session resolving rewrote none of it')
  assert.equal(rayTracedShadowsTraced(traced), true, 'its sun traced by its own settings')
  assert.equal(rayTracedShadowsTraced(mapped), false, 'the other keeps its maps')
  assert.equal(pagedShadowMapSettings(traced), own, 'the same record each image: nothing made')
  assert.equal(sessionMapSettings(traced), own, 'the record the plan keeps, unresolved')
  assert.notEqual(own.moves, sessionMapSettings(mapped).moves, 'nor their moves shared')
})
