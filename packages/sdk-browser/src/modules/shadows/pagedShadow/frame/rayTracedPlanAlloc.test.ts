// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SHADOW_RULES,
  type ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { resolveSettings } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import { letGoRayTracedPlan, rayTracedPlan } from './pagedShadowRayTraced.ts'
import { selfShadowLights } from './pagedShadowSelfShadow.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'

// Which lights of an image cast by rays (`rayTracedPlan`) and which give the first-person objects a
// self shadow (`selfShadowLights`) are records every image writes in place: where each image made the
// plan, its three lists and a closure, and the self shadow's answer. Measured as the optimiser
// compiles them, escape analysis off, on a process of their own (`heapGrowth.fixture.ts`, imported
// first): an object made an image weighs sixteen bytes at least.

const shadows = resolveSettings(SHADOW_RULES, {
  rayTracedShadows: true,
  rayTracedShadowsDenoiser: false,
  shadowFirstPersonSelfShadow: false,
} as never) as ShadowValues
const lights = [
  { type: 'directional' },
  { type: 'point' },
] as unknown as PagedShadowProjectionLight[]
const stored: Record<string, object> = {
  sun: { id: 'sun', kind: 'directional' },
  lamp: { id: 'lamp', kind: 'point' },
}
const rays = { frame: 1 }
const frame = {
  rt: {
    gpu: {},
    surfaceAtlas: { lighting: { rays } },
    run: { frame: 1 },
    lights: { store: { light: (id: string) => stored[id] } },
  },
  plan: { projected: [{ id: 'sun' }, { id: 'lamp' }] },
} as unknown as PagedShadowFrame

test('the image’s rays plan is one record written again at each image, allocating nothing', () => {
  const plan = rayTracedPlan(frame, shadows, lights)
  assert.ok(plan, 'both lights cast by rays')
  assert.deepEqual(
    [plan.rays, plan.samples[0], plan.samples[1], plan.suns, plan.locals, plan.canDenoise],
    [rays, 1, 1, true, true, false],
  )
  let other = 0
  const bytes = grown(() => {
    if (rayTracedPlan(frame, shadows, lights) !== plan) other++
  }, [rayTracedPlan])
  assert.equal(other, 0, 'the same plan at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  letGoRayTracedPlan()
  assert.equal(plan.rays, undefined, 'the scene trace let go at the frame’s end')
})

test('the self shadow’s lights are one record written again at each image, allocating nothing', () => {
  const rt = frame.rt
  const given = selfShadowLights(rt, shadows, lights)
  assert.deepEqual(given, { suns: false, locals: false })
  let other = 0
  const bytes = grown(() => {
    if (selfShadowLights(rt, shadows, lights) !== given) other++
  }, [selfShadowLights])
  assert.equal(other, 0, 'the same record at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
