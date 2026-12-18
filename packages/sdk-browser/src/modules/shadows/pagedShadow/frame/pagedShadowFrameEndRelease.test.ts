// A shadow frame end lets go of what the frame's passes and its projection's image named, held by
// nothing else once the next frame writes them again: red where the view passes' lists kept the
// lights of a frame that drew more than the next; and red where the projection's image kept its
// context, masks, source, grid, the strands', the self shadow's and the rays' inputs, or its
// denoise the image's depth, normals and camera.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { finishPagedShadowFrame } from './pagedShadowFrameEnd.ts'
import { pagedShadowViewPasses } from '../../../../lighting/shadows/pagedShadow/render/renderViewPasses.ts'
import { afterMasksOf, projectionDenoise, projectionImage } from './projectionImage.ts'
import type { PagedShadowViewLight } from '../../../../lighting/shadows/pagedShadow/mapViews.ts'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import { perLightRayTraced, rayTracedPlan, type RayTracedPlan } from './pagedShadowRayTraced.ts'
import {
  SHADOW_RULES,
  type ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { resolveSettings } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { perLightSelfShadow } from './pagedShadowSelfShadow.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import { drawnScratch } from './pagedShadowFrameEnd.fixture.ts'
import { denoiseFrontSuns } from './pagedShadowFrontShadow.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/** Whether each of `named` is collected once the frame end of a session with no shadows ran. */
function letGoAtFrameEnd(named: readonly WeakRef<object>[]) {
  finishPagedShadowFrame({ lights: {} } as never, {} as GPUCommandEncoder)
  return collectUntil(() => named.every((held) => !held.deref()))
}

/** A frame whose view passes took twenty lights, past the run the sort merges through its scratch
 *  (`sortStable`), out of the order of their ids, then a frame of another light alone: the twenty,
 *  removed, held weakly. */
function drawnThenRemoved() {
  const lights = Array.from({ length: 20 }, (_, k): PagedShadowViewLight => ({
    kind: 'point',
    count: 1,
    firstId: 20 - k,
  }))
  pagedShadowViewPasses(lights, Infinity)
  pagedShadowViewPasses([{ kind: 'point', count: 1, firstId: 0 }], Infinity)
  return lights.map((light) => new WeakRef(light))
}

test('the lights a frame’s view passes were taken in, removed since, are let go at the frame end: neither the list of the lights in the order of their ids nor the sort’s scratch keeps them', async () => {
  assert.ok(
    await letGoAtFrameEnd(drawnThenRemoved()),
    'every light the frame of twenty took collected',
  )
})

/** An image that projected and denoised (`encodePagedShadowProjection`): the projection's image naming its
 *  context and camera, its masks, its source with the image's depth and normals, the shadowed lights'
 *  grid, the strands' shadow, the self shadow's views and the rays' plan, and the denoise over them;
 *  every one held weakly. */
function projectedImage() {
  const image = projectionImage
  const view = [1],
    projection = [1],
    depth = {},
    normals = {}
  image.context = { camera: { view, projection }, width: 8, height: 8 } as never
  image.source = { depth, normalRough: normals } as never
  image.mask = {} as never
  image.grid = {} as never
  image.hairShadow = {} as never
  image.selfLocals = [{}] as never
  image.traced = {} as never
  image.iterations.locals = 2
  image.denoise = projectionDenoise(image)
  const { context, source, mask, grid, hairShadow, selfLocals, traced } = image
  const named: object[] = [context, source, mask, grid!, hairShadow!, selfLocals!, traced!]
  return [...named, view, projection, depth, normals].map((held) => new WeakRef(held))
}

test('a frame end lets go of what the projection’s image named, written again by the next image that projects: its context, masks, source, grid, the strands’ shadow, the self shadow’s views, the rays’ plan, and the depth, normals and camera its denoise read', async () => {
  const named = projectedImage()
  assert.ok(projectionImage.denoise, 'the image denoised')
  finishPagedShadowFrame({ lights: {} } as never, {} as GPUCommandEncoder)
  assert.deepEqual(
    [projectionImage.denoise, projectionImage.iterations.locals],
    [undefined, 2],
    'no denoise named, its passes kept',
  )
  assert.ok(await collectUntil(() => named.every((held) => !held.deref())), 'every one collected')
})

/** A frame whose per-light layers were handed their callbacks (`takePerLightPath`): the rays' and the
 *  self shadow's records naming its lights, the rays' plan and the surfaces' views, and the added
 *  shadows' record the capsules', the self shadow's and the rays' callbacks; every one held weakly. */
function handedCallbacks(frame: PagedShadowFrame) {
  const lights = [{} as PagedShadowProjectionLight]
  const views = [{} as GPUTextureView]
  const traced = { samples: [0], denoised: [false] } as unknown as RayTracedPlan
  const capsule = () => {},
    self = () => {},
    rays = () => {}
  perLightRayTraced(frame, lights, traced, views)
  perLightSelfShadow(frame, lights, views)
  afterMasksOf(frame, capsule, self, rays)
  return [lights, views, traced, capsule, self, rays].map((held) => new WeakRef(held))
}

// Fails where the records the per-light callbacks are handed, kept by frame as long as the set, keep
// the image's lights, the rays' plan (the scene's rays in it), the surfaces' views or the added
// shadows' callbacks past the frame's end.
test('a frame end lets go what its per-light layers’ callbacks were handed: the lights, the rays’ plan, the views and the added shadows', async () => {
  const scratch = drawnScratch({} as GPUCommandEncoder)
  const named = handedCallbacks(scratch.frame as unknown as PagedShadowFrame)
  finishPagedShadowFrame(
    { lights: { pagedShadow: { frameScratch: scratch } } } as never,
    {} as GPUCommandEncoder,
  )
  assert.ok(await collectUntil(() => named.every((held) => !held.deref())), 'every one collected')
})

/** An image whose lamp casts its shadow by rays (`rayTracedPlan`): the plan, written in place, naming
 *  the scene trace the lighting made for it, held weakly. */
function tracedImage() {
  const rays = { frame: 1 }
  const frame = {
    rt: {
      surfaceAtlas: { lighting: { rays } },
      run: { frame: 1 },
      lights: { store: { light: () => ({ id: 'lamp', kind: 'point' }) } },
    },
    plan: { projected: [{ id: 'lamp' }] },
  } as unknown as PagedShadowFrame
  const shadows = resolveSettings(SHADOW_RULES, {
    rayTracedShadows: true,
    rayTracedShadowsDenoiser: false,
  } as never) as ShadowValues
  const plan = rayTracedPlan(frame, shadows, [{ type: 'point' } as PagedShadowProjectionLight])
  assert.equal(plan?.rays, rays, 'the lamp traced')
  return new WeakRef(rays)
}

// Fails where the rays' plan, one record every image that traces writes in place, keeps its scene
// trace past the frame's end: a stretch of images without rays, or a session closed, kept it alive.
test('a frame end lets go the scene trace the rays’ plan named', async () => {
  assert.ok(await letGoAtFrameEnd([tracedImage()]), 'the scene trace collected')
})

test('a frame end lets go of what the front layer’s shadow named: the layer’s depth and normals, and the camera and gate its denoise read (#1679)', async () => {
  const named = (() => {
    const { device } = fakeDevice()
    const texture = () =>
      device.createTexture({
        size: [4, 4, 1],
        format: 'r32float',
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      })
    const mask = texture()
    const layer = { depth: texture().createView(), normals: texture().createView() }
    const view = { view: [1], projection: [1], width: 4, height: 4, ...layer, gate: {} } as never
    const steps = { pass: () => ({}) } as never
    denoiseFrontSuns(
      device,
      {},
      steps,
      { view, iterations: { suns: 1, locals: 0 } },
      layer,
      {
        mask,
        view: mask.createView(),
      },
      1,
    )
    const { view: v } = view as { view: object }
    return [layer.depth, layer.normals, v].map((held) => new WeakRef(held))
  })()
  finishPagedShadowFrame({ lights: {} } as never, {} as GPUCommandEncoder)
  assert.ok(await collectUntil(() => named.every((held) => !held.deref())), 'every one collected')
})
