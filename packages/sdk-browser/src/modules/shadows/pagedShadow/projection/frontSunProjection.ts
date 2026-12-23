/**
 * THE NEAREST TRANSLUCENT LAYER'S SUN SHADOW (#1679): the suns' projection of the opaque surfaces (`projectionWgsl.ts`, input
 * `gbuffer`, the same module) run once more over the view, on the front layer the transparents' front pass wrote
 * (`lighting/reflections/frontLayer.ts`) in the place of the opaque surfaces: its depth, its normals and its flags, its
 * pixel the receiver its fragment's own trace makes (`PAGED_SHADOW_FRONT_LAYER`: thin where its front pass marked it thin, no
 * thin transmission's opacity nor coat read). The front pass writes its flags where a lit transparent covers the opaque surface, none
 * elsewhere, so the kernel traces those pixels alone and writes the others lit: the same receiver, bias, rays and noise as an
 * opaque pixel's, into a mask of the opaque suns' format and layers (`PAGED_SHADOW_SUN_MASK_FORMAT`, a share a sun and, for suns of
 * no ray, their occluders' distances), which the shadow mask denoise then filters as the opaque one (`../denoise/denoisePass.ts`).
 *
 * Cost: one dispatch of the suns' kernel over the view, the layer's pixels traced and every other written lit, and the mask's 4
 * bytes a pixel a layer (as the opaque suns' mask).
 */
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { stageSwapped } from '../../../../lighting/deferred/fullscreen.ts'
import {
  pagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { PAGED_SHADOW_PROJECTION_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { sunCount } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import { pipelinesFor, sunsPipeline, tablesGroup } from './projectionPipelines.ts'
import { pagedShadowSunMaskState, pagedShadowProjectionReserve } from './projectionStore.ts'
import {
  encodeSunsProjection,
  type PagedShadowProjectionFrame,
  type PagedShadowProjectionSource,
} from './projectionPass.ts'
import { ensureSunMask, releaseSunMask } from './waterSunProjection.ts'

const FRONT_PASS: GPUComputePassDescriptor = { label: PAGED_SHADOW_PROJECTION_PASS }

/**
 * Projects the frame's suns (`frame`, `writePagedShadowProjectionFrame`, written this frame) onto the front layer `source` — its
 * depth, normals and flags, the opaque surfaces' thin transmission's and lobes' targets in the places it never reads —, into a mask of the opaque suns'
 * mask's size and layers
 * (`like`), returned with it, and the words of its tiles into `sunTiles` where its penumbra is drawn; none, and nothing encoded, where the frame has no sun, the blue noise is not made or the suns' program
 * still compiles (the opaque projection is held then too).
 */
export function encodeFrontSunProjection(
  steps: ComputeRun,
  res: PagedShadowResources,
  frame: PagedShadowProjectionFrame,
  source: PagedShadowProjectionSource,
  like: GPUTexture,
  sunTiles?: GPUBuffer,
) {
  const { device } = frame
  const state = pagedShadowProjectionReserve(device, res)
  if (!sunCount(frame.lights) || !state.blueNoiseView || !state.uniform) return undefined
  const p = pipelinesFor(device, res.layout)
  // The opaque pass's module, its pixel the fragment's receiver (`PAGED_SHADOW_FRONT_LAYER`), swapped in (`stageSwapped`): none
  // while it compiles.
  const stage = sunsPipeline(p, 'gbuffer', true)
  if (!stageSwapped(device, stage, frame.gate) || !stage.get()) return undefined
  const held = pagedShadowSunMaskState(state, 'front')
  const view = ensureSunMask(
    device,
    held,
    like.width,
    like.height,
    like.depthOrArrayLayers,
    'pagedShadow.projection.front.mask',
  )
  // The opaque pass's encoding over the front layer: the prefiltered distant shadow where the set holds it, no strands.
  const pass = steps.pass(FRONT_PASS)
  pass.setBindGroup(
    0,
    pagedShadowPerFrameSet(state.tables, res, tablesGroup, p, p.pagedShadowLayout),
  )
  encodeSunsProjection(
    pass,
    stage,
    p.sunsLayout,
    state,
    res,
    frame,
    source,
    held.group,
    view,
    sunTiles,
  )
  return { mask: held.mask!, view }
}

/** The nearest translucent layer's sun mask given back (`releaseSunMask`) — an image that projects no sun onto the layer —; made
 *  again by the next that does. Whether it held one. */
export const releaseFrontSunProjection = (
  res: PagedShadowResources | undefined,
  device: GPUDevice,
) => releaseSunMask(res, device, 'front')
