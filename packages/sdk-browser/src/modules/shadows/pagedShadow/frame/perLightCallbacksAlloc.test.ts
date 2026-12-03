// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import type { PagedShadowPerLightMask } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMask.ts'
import { perLightAfterLayer, type MaskContributor } from './maskContributors.ts'
import { perLightSelfShadow } from './pagedShadowSelfShadow.ts'
import { perLightRayTraced } from './pagedShadowRayTraced.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'

// What the per-light path hands each light's layer — the first-person self shadow, the ray traced
// shadow, then the denoise and the contributors once the layer is complete — is one callback a frame
// (a mask) keeps, its frame's lights, views, plan and contributors written into its record: where
// each frame made closures and chained them, and each layer made the mask's size.

const lights = [{} as PagedShadowProjectionLight]
const views = [{} as GPUTextureView]
const traced = { samples: [0], denoised: [false] } as unknown as Parameters<
  typeof perLightRayTraced
>[2]

test('the per-light callbacks are the frame’s own, handed again allocating nothing', () => {
  const frame = {} as PagedShadowFrame
  const self = perLightSelfShadow(frame, lights, views)
  const rays = perLightRayTraced(frame, lights, traced, views)
  assert.ok(self && rays)
  let other = 0
  const bytes = grown(() => {
    if (perLightSelfShadow(frame, lights, views) !== self) other++
    if (perLightRayTraced(frame, lights, traced, views) !== rays) other++
  }, [perLightSelfShadow, perLightRayTraced])
  assert.equal(other, 0, 'the same callbacks at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})

test('a complete layer is handed to the contributors through the mask’s one callback, allocating nothing', () => {
  const device = {} as GPUDevice
  const mask = { texture: { width: 16, height: 16 } } as unknown as PagedShadowPerLightMask
  const held = {}
  let laid = 0
  const contributors: MaskContributor[] = [{ local: () => void laid++, holdKey: 1 }]
  const encoder = {} as GPUCommandEncoder,
    layer = {} as GPUTextureView,
    rect = [0, 0, 16, 16] as const
  const afterLayer = perLightAfterLayer(device, held, mask, undefined, contributors)
  assert.ok(afterLayer)
  afterLayer(encoder, lights[0], layer, rect)
  assert.equal(laid, 1)
  let other = 0
  const bytes = grown(() => {
    const again = perLightAfterLayer(device, held, mask, undefined, contributors)
    if (again !== afterLayer) other++
    again?.(encoder, lights[0], layer, rect)
  }, [perLightAfterLayer])
  assert.equal(other, 0, 'the same callback at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
