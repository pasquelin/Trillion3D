/**
 * THE THIN WATER'S SUN SHADOW (`projectionWgsl.ts`, input `water`): the suns' projection run over the
 * tiles that hold water, on the water's own depth and normals (the surface the shading wrote), a layer of the
 * mask a sun of the frame — the share of its shadow at each water pixel. The frame's projection context is
 * the opaque one's (`writePagedShadowProjectionFrame`, its view uniform and light records), so the same maps, the same
 * bias and the same noise shade the water as the surfaces under it; the water pass multiplies its separated sun
 * by the layer of the forward sun (`modules/water/passes/waterSunShadow.ts`).
 */
import { storageTexture } from '../../../../gpu/core/storageTexture.ts'
import { compiledOrSwapped, type LandingGate } from '../../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { namedEntries } from '../../../../gpu/core/computeBindings.ts'
import { hizDepthBindEntries } from '../../../../visibility/hiz/gpu/pyramidTexture.ts'
import {
  pagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { PAGED_SHADOW_PROJECTION_BINDING } from './projectionWgsl.ts'
import { PAGED_SHADOW_PROJECTION_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { pipelinesFor, sunsPipeline, tablesGroup } from './projectionPipelines.ts'
import {
  pagedShadowProjectionReserve,
  pagedShadowSunMaskState,
  type PagedShadowSunMaskKey,
  type PagedShadowSunMaskState,
} from './projectionStore.ts'
import { PAGED_SHADOW_SUN_MASK_FORMAT } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { sunCount } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import type { PagedShadowProjectionFrame } from './projectionPass.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { arrayView } from '../../../../gpu/core/textureViews.ts'

/** What the water's sun projection reads: the water's depth and the normals its shading wrote (zero where
 *  there is no water), the list of the tiles that hold water, their count (a uniform) and the indirect
 *  dispatch over the list (`modules/water/passes/waterTileWgsl.ts`). */
export interface PagedShadowWaterSunSource {
  depth: GPUTextureView
  normals: GPUTextureView
  tiles: GPUBuffer
  count: GPUBuffer
  dispatch: GPUBuffer
}

const WATER_PASS: GPUComputePassDescriptor = { label: PAGED_SHADOW_PROJECTION_PASS }

/** Whether the suns' program over the water is compiled; one that is not is swapped in
 *  (`compiledOrSwapped`): asked before the session's first image, the first image waiting for it,
 *  and after it started with no frame held — the water turned on later never freezes the image —,
 *  the water's sun drawn unshadowed by the maps until it lands and the landing telling `gate`. */
export function waterSunProjectionReady(
  device: GPUDevice,
  res: PagedShadowResources,
  gate: LandingGate,
) {
  const p = pipelinesFor(device, res.layout)
  return compiledOrSwapped(device, sunsPipeline(p, 'water'), gate, CAUSE.programLanded)
}

/** The view of the sun mask `held` holds (the water's, the nearest translucent layer's, `PagedShadowSunMaskState`) for `layers`
 *  layers at `width` × `height`, made again, labelled `label`, when its size moved. */
export function ensureSunMask(
  device: GPUDevice,
  held: PagedShadowSunMaskState,
  width: number,
  height: number,
  layers: number,
  label: string,
) {
  const mask = held.mask
  if (mask && mask.width === width && mask.height === height && mask.depthOrArrayLayers === layers)
    return held.view!
  if (mask) retire(device, mask)
  held.mask = storageTexture(device, label, [width, height, layers], PAGED_SHADOW_SUN_MASK_FORMAT)
  return (held.view = arrayView(held.mask))
}

/**
 * Projects the frame's suns onto the water's surface (`source`) over the tiles that hold water: one dispatch
 * indirect from the list, into a layer of the returned mask a sun of `frame` (`writePagedShadowProjectionFrame`,
 * written this frame). None, and nothing encoded, while the program compiles, the frame has no sun or the
 * blue noise is not made.
 */
export function encodeWaterSunProjection(
  steps: ComputeRun,
  res: PagedShadowResources,
  frame: PagedShadowProjectionFrame,
  source: PagedShadowWaterSunSource,
) {
  const { device, width, height, lights } = frame
  const suns = sunCount(lights)
  const state = pagedShadowProjectionReserve(device, res)
  if (!suns || !state.blueNoiseView || !state.uniform) return undefined
  const p = pipelinesFor(device, res.layout)
  const compiled = sunsPipeline(p, 'water').get()
  if (!compiled) return undefined
  const held = pagedShadowSunMaskState(state, 'water')
  const mask = ensureSunMask(device, held, width, height, suns, 'pagedShadow.projection.water.mask')
  const group = held.group
  const { next } = group.identity
  next[0] = p.water!.sunsLayout
  next[1] = source.depth
  next[2] = source.normals
  next[3] = frame.hizDepth
  next[4] = mask
  next[5] = source.tiles
  next[6] = source.count
  next[7] = res.filterable?.merged
  next[8] = state.uniform
  next[9] = state.blueNoiseView
  if (group.identity.moved())
    group.group = device.createBindGroup({
      label: 'pagedShadow.projection.water',
      layout: p.water!.sunsLayout,
      entries: [
        ...namedEntries(PAGED_SHADOW_PROJECTION_BINDING, {
          view: { buffer: state.uniform },
          sceneDepth: source.depth,
          normalRough: source.normals,
          blueNoise: state.blueNoiseView,
          mask,
          strandsCounts: { buffer: source.count },
          strandsTiles: { buffer: source.tiles },
          ...(res.filterable?.merged && { filterableMerged: { buffer: res.filterable.merged } }),
        }),
        ...hizDepthBindEntries(PAGED_SHADOW_PROJECTION_BINDING.hizDepth, frame.hizDepth),
      ],
    })
  const pass = steps.pass(WATER_PASS)
  pass.setBindGroup(
    0,
    pagedShadowPerFrameSet(state.tables, res, tablesGroup, p, p.pagedShadowLayout),
  )
  pass.setPipeline(compiled)
  pass.setBindGroup(1, group.group!)
  pass.dispatchWorkgroupsIndirect(source.dispatch, 0)
  return mask
}

/** The sun mask `key` of `res` given back, retired with the image that may still name it, the pass's group with it; made again by
 *  the first image that projects the suns there. Whether it held one. */
export function releaseSunMask(
  res: PagedShadowResources | undefined,
  device: GPUDevice,
  key: PagedShadowSunMaskKey,
) {
  const state = res?.projection
  const mask = state?.[key]?.mask
  if (!state || !mask) return false
  retire(device, mask)
  state[key] = undefined
  return true
}

/** The water module stopped: the mask of the water's sun shadow given back (`releaseSunMask`). */
export const releaseWaterSunProjection = (
  res: PagedShadowResources | undefined,
  device: GPUDevice,
) => releaseSunMask(res, device, 'water')
