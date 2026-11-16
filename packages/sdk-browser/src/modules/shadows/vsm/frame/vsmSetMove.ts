// A set the settings make again (`heldVsm`: the pool asked, the occlusion's pyramid and its second
// layer, the kept pages, the receivers' cover, the prefiltered distant shadow — a quality level's
// pool among them) whose pipelines are not all compiled: the set held stays, planned with the
// settings of its last plan, while the new set's pipelines compile off the frame; their landing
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
import type { VsmMapSettings } from '../../../../lighting/shadows/vsm/mapSettings.ts'
import {
  plannedShadowSettings,
  vsmMapSettings,
} from '../../../../lighting/shadows/vsm/frame/vsmMapSettings.ts'
import { firstImageShown, trackSwapped } from '../../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import { layoutCompiles } from './vsmPipelines.ts'

/** The name the next set's pipelines are tracked under while the set held stays. */
const MOVE_LABEL = 'shadows set programs'

/** A move of a session's set under way: the set held (`from`), kept until the next set's pipelines
 *  landed (`landed`); what is asked of the next one — the settings' (`asked`) and the maps its
 *  lights want (`wanted` page-table blocks, `sunMaps` clipmap maps) —; and the map settings the set
 *  held is planned with meanwhile (`maps`: its last plan's, copied once, at the move). */
type SetMove = {
  from: EngineVsm
  asked: VsmAsked
  wanted: number
  sunMaps: number
  maps: { -readonly [K in keyof VsmMapSettings]: VsmMapSettings[K] }
  landed: boolean
}

/** The move under way of each session, by its lights' state. */
const moves = new WeakMap<object, SetMove>()

/** Whether `move` asks of the next set what is asked now. */
function sameAsk(move: SetMove, asked: VsmAsked, wanted: number, sunMaps: number) {
  const was = move.asked
  return (
    move.wanted === wanted &&
    move.sunMaps === sunMaps &&
    was.poolPages === asked.poolPages &&
    was.occlusion === asked.occlusion &&
    was.dynamicHzb === asked.dynamicHzb &&
    was.cacheEnabled === asked.cacheEnabled &&
    was.coverMode === asked.coverMode &&
    was.prefilteredDistant === asked.prefilteredDistant &&
    was.classic === asked.classic &&
    was.overdraw === asked.overdraw
  )
}

/** The map settings of the last plan of `rt` (`plannedShadowSettings`), copied once, with the
 *  frame's records every plan rewrites (the depth of field's bias, the first-person clipmap, the
 *  moves); none before its first plan. */
function lastPlanMaps(rt: WebgpuPagesRuntime) {
  const shadows = plannedShadowSettings(rt)
  return shadows && { ...vsmMapSettings(rt), shadows: { ...shadows } }
}

/**
 * Whether the set `vsm` of the session `rt` stays this frame, though the settings make it again
 * (`asked`, for the lights of `list`, `wanted` page-table blocks): after the session's first image,
 * over the same kind of maps (neither switched between virtual and classic, nor the overdraw view's
 * counts asked or dropped), and while the pipelines of the set that replaces it compile — asked off
 * the frame at the move (`layoutCompiles`), tracked as a program swapped in, their landing told once
 * (`programLanded`). Planned meanwhile with the settings of its last plan (`heldMaps`). False — the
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
  const sunMaps = sunMapsFor(list)
  const move = moves.get(lights)
  const under = move?.from === vsm ? move : undefined
  if (under && sameAsk(under, asked, wanted, sunMaps)) return !under.landed
  const { layout } = vsm.res
  if (!firstImageShown(device)) return false
  if (layout.classic !== asked.classic || layout.overdraw !== asked.overdraw) return false
  const maps = under?.maps ?? lastPlanMaps(rt)
  if (!maps) return false
  const next = vsmLayout(engineVsmOptions(wanted, sunMaps, asked, mapSlotsPastOf(layout)))
  const compiles = layoutCompiles(rt, device, next)
  if (!compiles) return false
  const made: SetMove = { from: vsm, asked, wanted, sunMaps, maps, landed: false }
  moves.set(lights, made)
  const landing = Promise.allSettled(compiles).then(() => {
    if (moves.get(lights) !== made) return
    made.landed = true
    rt.run.gate.resourcesChanged(CAUSE.programLanded)
  })
  trackSwapped(device, landing, MOVE_LABEL)
  return true
}

/** The map settings the plan of `vsm` reads this frame (`planVsmFrame`): while it stays for a move
 *  (`setMoveHeld`), those of its last plan at this frame's numbers; else `maps`, the session's. */
export function heldMaps(
  rt: WebgpuPagesRuntime,
  vsm: EngineVsm,
  maps: VsmMapSettings,
): VsmMapSettings {
  const move = moves.get(rt.lights)
  if (move?.from !== vsm) return maps
  move.maps.frame = maps.frame
  move.maps.sceneFrame = maps.sceneFrame
  return move.maps
}

/** The session of `lights` moves its set no more: the set made again, kept as it is, freed, or
 *  the shadows stopped. A landing after it lands nothing. */
export const forgetSetMove = (lights: object) => void moves.delete(lights)
