// The steps of the frame's shadow-map plan (`pagedShadowPlan.ts`, `planPagedShadowFrame`): the set held for the
// frame's lights, its projection reserved, and the lights' projection records.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { planVirtualShadowFrame, PagedShadowFrameLight } from '../frameSetup.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { frameLights } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowCastingLights.ts'
import {
  askedOfLayout,
  fullMapsFor,
  maskNeedsFor,
  sunMapsFor,
  pagedShadowAsked,
  type PagedShadowAsked,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import { dynamicHzbOf, pagedShadowCoverHolds } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { grantEnginePagedShadow } from './pagedShadowGrant.ts'
import { growEnginePagedShadow, regrowEnginePagedShadow } from './pagedShadowRegrow.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import { setMoveHeld } from './pagedShadowSetMove.ts'
import { forgetSetMove } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import {
  ensureMasks,
  masksGrowth,
  sharedMaskSize,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMask.ts'
import { ledgerRoom } from '../../../../gpu/core/deviceLedger.ts'
import { outOfMemoryContext } from '../../../../session/memory/outOfMemory.ts'
import { projectionReady, pagedShadowProjectionReserve } from '../projection/projectionStore.ts'
import { pagedShadowProjectionBytesToMake } from '../../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import { shadowSliceOf } from '../../../../lighting/direct/shadowSlice.ts'
import { PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'

type Lights = WebgpuPagesRuntime['lights']
type PagedShadow = NonNullable<Lights['pagedShadow']>

/** The plan's mask channel of each light id, emptied each frame (`assignChannels`). */
const channels = new Map<string, number>()

/** The set that holds the frame's maps of the lights seen from `cam`, its projection reserved;
 *  undefined when none can. More maps or suns than the tables hold: grown in place, else the set
 *  made again. Made again by the settings (`settingsRemake`): whether the set held stays while the
 *  next set's pipelines compile (`setMoveHeld`) is decided first, then is replaced; held, it is
 *  sized — grown in place where it is short — for the lights read again under the settings it is
 *  planned with (`planMapSettings`), never for those the new settings would read. */
export function heldPagedShadow(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera) {
  let pagedShadow = rt.lights.pagedShadow
  let list = frameLights(rt, 'plan', cam)
  const asked = pagedShadowAsked(rt)
  const remade = !!pagedShadow && settingsRemake(pagedShadow, asked)
  const held = !!pagedShadow && remade && setMoveHeld(rt, device, list, pagedShadow, asked, fullMapsFor(list))
  if (held) list = frameLights(rt, 'plan', cam)
  else forgetSetMove(rt.lights)
  const wanted = fullMapsFor(list)
  const short = !!pagedShadow && (pagedShadow.res.layout.fullMapCapacity < wanted || pagedShadow.sunMaps < sunMapsFor(list))
  if (!pagedShadow || (remade && !held) || (short && !growEnginePagedShadow(device, list, pagedShadow, wanted)))
    pagedShadow = grantEnginePagedShadow(rt, device, list, wanted)
  else if (!short && !held) pagedShadow = regrowEnginePagedShadow(rt, device, list, pagedShadow)
  return pagedShadow && reserveProjection(rt, device, pagedShadow, list) ? pagedShadow : undefined
}

/** Whether the settings `asked` make the set `pagedShadow` again. */
function settingsRemake(pagedShadow: EnginePagedShadow, asked: PagedShadowAsked) {
  // The pool size the setting asks moved: the pool is made again and its pages dropped, as the
  // reference makes a pool whose size changed again.
  if (pagedShadow.poolAsked !== asked.poolPages) return true
  const kept = askedOfLayout(pagedShadow.res.layout)
  // The occlusion culling turned on or off, or its second layer, the pages kept from one frame to
  // the next (`shadowCache`) turned on or off, or the cover of the local lights' receivers
  // (`shadowUseReceiverMaskLocal`) asked where the set's cover holds the suns' alone, or the cover
  // masks asked (`shadowUseReceiverMaskDirectional`) where the set made none: the set made again,
  // with its pyramid or without, its pages and cache drawn again. A cover that holds more than is
  // asked still works. The prefiltered distant shadow (`shadowPrefilteredDistant`)
  // turned on or off: the set made again, with its pools or without, as the reference makes its pool
  // again.
  return (
    kept.occlusion !== asked.occlusion ||
    kept.dynamicHzb !== dynamicHzbOf(asked.occlusion, asked.cacheEnabled, asked.dynamicHzb) ||
    kept.cacheEnabled !== asked.cacheEnabled ||
    kept.prefilteredDistant !== asked.prefilteredDistant ||
    kept.classic !== asked.classic ||
    kept.overdraw !== asked.overdraw ||
    !pagedShadowCoverHolds(kept.coverMode, asked.coverMode)
  )
}

/**
 * Makes what the frame projects with before any other shadow allocation of the frame — the masks,
 * a layer a sun and a texel a pixel for the local lights, the projection's view uniforms — when the
 * budget's room holds what they grow by: a larger canvas, more casting lights (`masksGrowth`). The
 * lists the raster then grows within the room cannot take theirs. Past it the lights read no
 * shadow this frame, said once a set, and the next frames ask again. The same while the engine's blue noise is not made
 * (the frames wait for it at their entry: `askBlueNoise`).
 */
function reserveProjection(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  pagedShadow: EnginePagedShadow,
  list: readonly PagedShadowFrameLight[],
) {
  const [width, height] = sharedMaskSize(rt, ...rt.gpu.allocatedSize)
  const needs = maskNeedsFor(rt, list)
  const growth = masksGrowth(pagedShadow, width, height, needs) + pagedShadowProjectionBytesToMake(pagedShadow.res)
  if (growth <= 0 || growth <= ledgerRoom(device)) {
    ensureMasks(device, pagedShadow, width, height, needs)
    return projectionReady(pagedShadowProjectionReserve(device, pagedShadow.res))
  }
  if (!pagedShadow.said.has('mask')) {
    pagedShadow.said.add('mask')
    rt.diag.engineDiagnostic(
      'gpu-out-of-memory',
      'The GPU budget holds no shadow mask at this size: the lights cast no shadow',
      outOfMemoryContext('shadow', growth),
    )
  }
  return false
}

/** The projection record of each shadowed light, in the plan's light order (`plan.projected`): the
 *  suns' first, their rank their layer in the suns' mask; every other light reads no shadow. */
export function assignChannels(
  store: Lights['store'],
  pagedShadow: PagedShadow,
  plan: ReturnType<typeof planVirtualShadowFrame>,
) {
  channels.clear()
  const records = Math.min(plan.projected.length, PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS)
  for (let k = 0; k < records; k++) channels.set(plan.projected[k].id, k)
  // i32 words on the GPU: −1 (no map) is 0xFFFFFFFF.
  if (pagedShadow.lightIdsData.length < store.count) pagedShadow.lightIdsData = new Uint32Array(store.count * 2)
  pagedShadow.lightIdsData.fill(0xffffffff)
  for (let slot = 0; slot < store.count; slot++) {
    const id = store.ids[slot],
      k = channels.get(id)
    // `params.y` = the record's rank and the light's two flags (`shadowSliceOf`).
    if (k === undefined) {
      store.assignSlice(slot, -1)
      continue
    }
    const light = plan.projected[k]
    store.assignSlice(slot, shadowSliceOf(k, light.kind === 'directional', light.entry.distant))
    pagedShadow.lightIdsData[slot] = light.firstId
  }
}
