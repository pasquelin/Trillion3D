// A set the settings make again (`heldVsm`: the pool asked, the occlusion's pyramid and its second
// layer, the kept pages, the receivers' cover, the prefiltered distant shadow — a quality level's
// pool among them), over the same kind of maps (neither switched between virtual and classic, nor
// the overdraw view's counts asked or dropped), whose
// pipelines are not all compiled: the set held stays, planned and drawn with the settings of its
// last plan (`planMapSettings`), while the new set's pipelines compile off the frame; their landing
// swaps the new set in at the next frame, told once (`programLanded`). No image between two
// shadowed settings goes without its shadows, and no frame waits.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { VsmFrameLight } from '../frameSetup.ts'
import type { EngineVsm } from './engineVsm.ts'
import {
  engineVsmOptions,
  mapSlotsPastOf,
  sunMapsFor,
  type VsmAsked,
} from '../../../../lighting/shadows/vsm/frame/vsmLightMaps.ts'
import { vsmLayout } from '../../../../lighting/shadows/vsm/layout.ts'
import {
  dropMapSettings,
  holdMapSettings,
  plannedShadowSettings,
  vsmMapSettings,
  type HeldMapSettings,
} from '../../../../lighting/shadows/vsm/frame/vsmMapSettings.ts'
import { firstImageShown, trackSwapped } from '../../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import { layoutCompiles } from './vsmPipelines.ts'

/** The name the next set's pipelines are tracked under while the set held stays. */
const MOVE_LABEL = 'shadows set programs'

/** A move of a session's set under way: the set held (`from`), kept until the next set's pipelines
 *  landed (`landed`), and what the settings ask of the next one (`asked`). */
type SetMove = { from: EngineVsm; asked: VsmAsked; landed: boolean }

/** The move under way of each session, by its lights' state. */
const moves = new WeakMap<object, SetMove>()

/** Whether the settings ask of the next set what `was` asked. The lights it is made for are those
 *  of the move's frame; more of them later grow it in place, as any set (`heldVsm`). */
const sameAsk = (was: VsmAsked, asked: VsmAsked) =>
  was.poolPages === asked.poolPages &&
  was.occlusion === asked.occlusion &&
  was.dynamicHzb === asked.dynamicHzb &&
  was.cacheEnabled === asked.cacheEnabled &&
  was.coverMode === asked.coverMode &&
  was.prefilteredDistant === asked.prefilteredDistant &&
  was.classic === asked.classic &&
  was.overdraw === asked.overdraw

/** The copies of the settings a set held was planned with (`lastPlanMaps`). */
const copies = new WeakSet<object>()

/** The map settings the last plan of the set `vsm` of `rt` read: the copy it was planned with while
 *  held, kept through a move forgotten meanwhile (no light casting, a second move); else those of
 *  the session's last plan (`plannedShadowSettings`), copied once, with the frame's records every
 *  plan rewrites (the depth of field's bias, the first-person clipmap, the moves). None before its
 *  first plan. */
function lastPlanMaps(rt: WebgpuPagesRuntime, vsm: EngineVsm) {
  const planned = vsm.state.maps
  if (copies.has(planned)) return planned as HeldMapSettings
  const shadows = plannedShadowSettings(rt)
  if (!shadows) return undefined
  const copy: HeldMapSettings = { ...vsmMapSettings(rt), shadows: { ...shadows } }
  copies.add(copy)
  return copy
}

/**
 * Whether the set `vsm` of the session `rt` stays this frame, though the settings make it again
 * (`asked`, for the lights of `list`, `wanted` page-table blocks): after the session's first image,
 * while the pipelines of the set that replaces it compile — asked off the frame at the move
 * (`layoutCompiles`, over the session's own settings), tracked as a program swapped in, their landing
 * told once (`programLanded`). Planned and drawn meanwhile with the settings of its last plan
 * (`holdMapSettings`), dropped at the landing: the frame that swaps reads the session's. False — the
 * set made again now — once they landed, where each was compiled already, before the first image
 * (which waits for them) or where the set was never planned. A move asked during another's compile
 * asks its own pipelines, the first's landing forgotten, the set held planned as it was.
 */
export function setMoveHeld(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  list: readonly VsmFrameLight[],
  vsm: EngineVsm,
  asked: VsmAsked,
  wanted: number,
) {
  const { lights } = rt
  const move = moves.get(lights)
  const under = move?.from === vsm ? move : undefined
  if (under && sameAsk(under.asked, asked)) return !under.landed
  if (!firstImageShown(device)) return false
  if (vsm.res.layout.classic !== asked.classic || vsm.res.layout.overdraw !== asked.overdraw)
    return false
  const maps = lastPlanMaps(rt, vsm)
  if (!maps) return false
  // The next set's pipelines are those of the session's settings, not of the set held.
  forgetSetMove(lights)
  const options = engineVsmOptions(wanted, sunMapsFor(list), asked, mapSlotsPastOf(vsm.res.layout))
  const compiles = layoutCompiles(rt, device, vsmLayout(options))
  if (!compiles) return false
  const made: SetMove = { from: vsm, asked, landed: false }
  moves.set(lights, made)
  holdMapSettings(lights, vsm, maps)
  const landing = Promise.allSettled(compiles).then(() => {
    if (moves.get(lights) !== made) return
    made.landed = true
    dropMapSettings(lights)
    rt.run.gate.resourcesChanged(CAUSE.programLanded)
  })
  trackSwapped(device, landing, MOVE_LABEL)
  return true
}

/** The session of `lights` moves its set no more, and plans with its own settings: the set made
 *  again, kept as it is, freed, or the shadows stopped. A landing after it lands nothing. */
export function forgetSetMove(lights: object) {
  moves.delete(lights)
  dropMapSettings(lights)
}
