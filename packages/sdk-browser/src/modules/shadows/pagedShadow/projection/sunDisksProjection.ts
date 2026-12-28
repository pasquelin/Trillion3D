/**
 * THE SUNS' DISKS OVER THE TILES A PENUMBRA REACHES (`projectionEntryWgsl.ts`, `SUN_DISK_WGSL`): where the suns trace no ray, the tiles
 * their projection told a penumbra of are listed (`../denoise/denoisePass.ts`, `encodePenumbraTiles`), and each of their pixels reads
 * the part of the disk its map hides (`../../../../lighting/shadows/pagedShadow/trace/traceDiskWgsl.ts`), written over the share the
 * filtered read gave it: encoded right after the projection, before any other shadow is laid into the mask. The opaque surfaces', and the
 * nearest translucent layer's on its own depth and normals. While a kernel compiles, the filtered read's shares stand.
 */
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { listSwapped, stageSwapped } from '../../../../lighting/deferred/fullscreen.ts'
import {
  pagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { DenoiseHolder } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { PAGED_SHADOW_SUN_DISKS_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { encodePenumbraTiles, penumbraStages, type DenoiseView } from '../denoise/denoisePass.ts'
import { firstPersonSuns, pipelinesFor, sunDisksPass, tablesGroup } from './projectionPipelines.ts'
import { pagedShadowProjectionReserve, pagedShadowSunDisksGroup } from './projectionStore.ts'
import {
  groupExtras,
  passGroupFor,
  type PagedShadowProjectionFrame,
  type PagedShadowProjectionSource,
} from './projectionPass.ts'

const DISKS_PASS: GPUComputePassDescriptor = { label: PAGED_SHADOW_SUN_DISKS_PASS }

/**
 * Reads the disks of the suns of `frame` over the tiles of `source` their projection into `mask` told a penumbra of (`view` its depth,
 * normals and size), with the lists `held` keeps, the nearest translucent layer's receivers with `front`. Whether it was encoded.
 * The strands' shadow is not read: it falls on the surfaces under classic maps alone, whose suns have no disk.
 */
export function encodeSunDisks(
  steps: ComputeRun,
  res: PagedShadowResources,
  held: DenoiseHolder,
  frame: PagedShadowProjectionFrame,
  view: DenoiseView,
  source: PagedShadowProjectionSource,
  mask: GPUTextureView,
  front: boolean,
) {
  const { device } = frame
  const p = pipelinesFor(device, res.layout)
  const { groupLayout, pipeline } = sunDisksPass(
    p,
    front ? 'front' : firstPersonSuns(frame.lights) ? 'opaqueFirstPerson' : 'opaque',
  )
  // All asked, whatever the first answers (`stageSwapped`).
  const swapped = stageSwapped(device, pipeline, frame.gate)
  if (!(listSwapped(device, penumbraStages(device), frame.gate) && swapped)) return false
  const compiled = pipeline.get()
  const tiles = compiled && encodePenumbraTiles(device, held, steps, view, mask, frame.lights)
  if (!tiles) return false
  const state = pagedShadowProjectionReserve(device, res)
  const asked = groupExtras()
  asked.filterableMerged = res.filterable?.merged
  asked.diskList = tiles.list
  asked.diskFlags = tiles.flags
  const pass = steps.pass(DISKS_PASS)
  pass.setBindGroup(
    0,
    pagedShadowPerFrameSet(state.tables, res, tablesGroup, p, p.pagedShadowLayout),
  )
  pass.setPipeline(compiled)
  pass.setBindGroup(
    1,
    passGroupFor(
      device,
      state,
      pagedShadowSunDisksGroup(state, front),
      groupLayout,
      frame.hizDepth,
      source,
      mask,
      asked,
    ),
  )
  pass.dispatchWorkgroupsIndirect(tiles.args, 0)
  return true
}
