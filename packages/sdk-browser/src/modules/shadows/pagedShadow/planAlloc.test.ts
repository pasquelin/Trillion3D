// A still view's frame of the shadow maps' CPU plan — the lights set up (a sun's clipmap, a spot's
// and a lamp's maps), their ids claimed, the tables packed, the plan kept and uploaded where it
// changed, kept as the engine's (`keepFramePlan`), its lights marked rendered and the frame finished
// (`frameSetup.ts`) — allocates nothing: what each frame writes is held by the frame state, its
// lights' lists and records, and written again in place, the engine's plan the plan's own record.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { lightRecordOf } from '../../../../../sdk-core/src/scene/light/lightRecord.ts'
import { SPOT, SUN, sunSet } from './sunSet.fixture.ts'
import { createPagedShadowFrameState } from './frameState.ts'
import { PAGED_SHADOW_DEFAULT_MAPS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import {
  commitVirtualShadowFrame,
  finishVirtualShadowFrame,
  markVirtualShadowRendered,
  planVirtualShadowFrame,
  type PagedShadowFramePlan,
} from './frameSetup.ts'
import { keepFramePlan } from './frame/pagedShadowPlan.ts'

// The lights as the store keeps them, in one shape (`lightRecordOf`): a frame reads them so.
const LAMP = lightRecordOf({
  ...{ id: 'lamp', kind: 'point', position: [-2, 2.5, -5], range: 8, emitterRadius: 0.1 },
  ...{ color: [1, 1, 1], intensity: 1, castsShadow: true },
})

test('a still view’s shadow plan is made, kept and finished at each frame with nothing allocated', () => {
  const { state: set, camera } = sunSet()
  // The plan's uploads go to a queue that keeps nothing: the kit's device records each write.
  const quiet = { queue: { writeBuffer() {} } } as unknown as GPUDevice
  const state = createPagedShadowFrameState(quiet, set.resources)
  const maps = { ...PAGED_SHADOW_DEFAULT_MAPS, frame: 0, sceneFrame: 0 }
  state.maps = maps
  const lights = [{ light: SUN }, { light: SPOT }, { light: LAMP }]
  const viewport = { width: 800, height: 600 }
  const engine: { plan: PagedShadowFramePlan | undefined } = { plan: undefined }
  const tiers = { twoSided: false, voxels: false }
  const frame = () => {
    maps.frame++
    maps.sceneFrame++
    state.cache.world.note(state.frameStamp + 1, camera.eye, '', camera.view, false)
    const plan = planVirtualShadowFrame(state, lights, camera, viewport)
    commitVirtualShadowFrame(state, plan)
    keepFramePlan(engine, plan, tiers, false)
    markVirtualShadowRendered(plan, plan.lights)
    finishVirtualShadowFrame(state, plan)
    set.resources.swapFrames()
    return plan
  }
  // The frames a still view's maps take to settle.
  for (let k = 0; k < 8; k++) frame()
  const settled = frame()
  assert.equal(settled.overflow, false, 'the tables hold the plan')
  assert.deepEqual(
    settled.lights.map((l) => l.id),
    ['sun', 'spot', 'lamp'],
  )
  assert.equal(engine.plan, settled, 'the engine keeps the plan’s own record')
  assert.equal(settled.tiers, tiers, 'the families written into it')
  const count = settled.projectionCount
  let other = 0
  const bytes = grown(() => {
    const plan = frame()
    if (plan.overflow || plan.projectionCount !== count || plan.lights.length !== 3) other++
    if (plan !== settled || engine.plan !== settled) other++
  }, [planVirtualShadowFrame, commitVirtualShadowFrame, keepFramePlan, finishVirtualShadowFrame])
  assert.equal(other, 0, 'the same plan at every frame, the engine’s the same record')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
