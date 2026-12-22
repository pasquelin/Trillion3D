// A set the settings make again (`heldPagedShadow`: the pool asked, the occlusion's pyramid and its second
// layer, the kept pages, the receivers' cover, the prefiltered distant shadow, the maps switched
// between virtual and classic, the overdraw view's counts — a quality level's pool among them) whose
// pipelines are not all compiled: the set held stays, planned and drawn with the settings of its
// last plan (`planMapSettings`), while the new set's pipelines compile off the frame; their landing
// swaps the new set in at the next frame, told once (`programLanded`). No image between two
// shadowed settings goes without its shadows, and no frame waits.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { PagedShadowFrameLight } from '../frameSetup.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import {
  enginePagedShadowOptions,
  mapSlotsPastOf,
  sunMapsFor,
  type PagedShadowAsked,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import {
  forgetSetMove,
  holdSetMove,
  plannedShadowSettings,
  setMoveOf,
  sessionMapSettings,
  type HeldMapSettings,
  type SetMove,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMapSettings.ts'
import { PAGED_SHADOW_DEFAULT_MAPS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { firstImageShown, trackOutcome } from '../../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import { layoutCompiles } from './pagedShadowPipelines.ts'
import { layerMarksCompiles, sourceInPlace } from '../layerMarks/layerMarksStage.ts'
import { pagedShadowVisualizeCompiles } from '../projection/visualizePass.ts'

/** The name the next set's pipelines are tracked under while the set held stays. */
const MOVE_LABEL = 'shadows set programs'

/** What a landing of those pipelines that threw is said as. */
const MOVE_FAILED = 'shadow-set-move-failed'

/** Whether the settings ask of the next set what `was` asked. The lights it is made for are those
 *  of the move's frame; more of them later grow it in place, as any set (`heldPagedShadow`). */
const sameAsk = (was: PagedShadowAsked, asked: PagedShadowAsked) =>
  was.poolPages === asked.poolPages &&
  was.occlusion === asked.occlusion &&
  was.dynamicHzb === asked.dynamicHzb &&
  was.cacheEnabled === asked.cacheEnabled &&
  was.coverMode === asked.coverMode &&
  was.prefilteredDistant === asked.prefilteredDistant &&
  was.classic === asked.classic &&
  was.overdraw === asked.overdraw

/** The map settings the last plan of the set `pagedShadow` of `rt` read: those the move under way holds it
 *  with (`move`); the copy it was planned with while held, kept through a move forgotten meanwhile
 *  (no light casting) — neither the session's settings nor a set's first; else those of the
 *  session's last plan (`plannedShadowSettings`), copied once, with the frame's records every plan
 *  rewrites (the depth of field's bias, the first-person clipmap, the moves). None before its first
 *  plan. */
function lastPlanMaps(
  rt: WebgpuPagesRuntime,
  pagedShadow: EnginePagedShadow,
  move: SetMove | undefined,
): HeldMapSettings | undefined {
  if (move?.from === pagedShadow) return move.maps
  const planned = pagedShadow.state.maps
  const session = sessionMapSettings(rt)
  if (planned !== session && planned !== PAGED_SHADOW_DEFAULT_MAPS)
    return planned as HeldMapSettings
  const shadows = plannedShadowSettings(rt)
  if (!shadows) return undefined
  return { ...session, shadows: { ...shadows } }
}

/**
 * Whether the set `pagedShadow` of the session `rt` stays this frame, though the settings make it again
 * (`asked`, for the lights of `list`, `wanted` page-table blocks): after the session's first image,
 * while the pipelines of the set that replaces it compile — asked off the frame at the move
 * (`layoutCompiles`, over the session's own settings), each tracked as a program swapped in (a refused
 * one no landing in the ledger), their end
 * told once (`programLanded`). Planned and drawn meanwhile with the settings of its last plan
 * (`SetMove.maps`), dropped at the landing: the frame that swaps reads the session's. False — the
 * set made again now — once they landed, where each was compiled already, before the first image
 * (which waits for them) or where the set was never planned. A move asked during another's compile
 * asks its own pipelines, the first's landing forgotten, the set held planned as it was.
 */
export function setMoveHeld(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  list: readonly PagedShadowFrameLight[],
  pagedShadow: EnginePagedShadow,
  asked: PagedShadowAsked,
  wanted: number,
) {
  const { lights } = rt
  const move = setMoveOf(lights)
  const under = move?.from === pagedShadow ? move : undefined
  if (under && sameAsk(under.asked, asked))
    return !under.landed || awaitsLayerMarks(rt, device, under)
  if (!firstImageShown(device)) return false
  const maps = lastPlanMaps(rt, pagedShadow, move)
  if (!maps) return false
  // The next set's pipelines are those of the session's settings, not of the set held.
  forgetSetMove(lights)
  const options = enginePagedShadowOptions(
    wanted,
    sunMapsFor(list),
    asked,
    mapSlotsPastOf(pagedShadow.res.layout),
  )
  const next = pagedShadowLayout(options)
  const set = layoutCompiles(rt, device, next)
  // The view the diagnostic mode shows is drawn over the set swapped in from its first image.
  const view = pagedShadowVisualizeCompiles(device, rt.run.diagnostic, pagedShadow.res.layout, next)
  const compiles = set && view ? [...set, ...view] : (set ?? view)
  if (!compiles) return false
  const marked = sourceInPlace(rt)
  const made: SetMove = { from: pagedShadow, maps, asked, next, marked, landed: false }
  holdSetMove(lights, made)
  trackMove(rt, device, made, compiles)
  return true
}

/** Whether the set of `move`, its pipelines landed, waits on for the marks of the blended layers: blend programs that took the place of those
 *  drawn at the move, or a first layer that joined since, have none compiled over its tables yet. Asked once for each such programs, so that a
 *  refused stage holds no set. */
function awaitsLayerMarks(rt: WebgpuPagesRuntime, device: GPUDevice, move: SetMove) {
  const source = sourceInPlace(rt)
  if (source === move.marked) return false
  move.marked = source
  const late = layerMarksCompiles(rt, device, move.next, sessionMapSettings(rt).shadows)
  if (!late.length) return false
  move.landed = false
  trackMove(rt, device, move, late)
  return true
}

/** The move `made` landed once `compiles` end, unless another took its place meanwhile. */
function trackMove(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  made: SetMove,
  compiles: Promise<undefined>[],
) {
  // Each compile itself on the ledger, their end apart (`trackOutcome`): a refused one is no
  // landing, and owes a page's read no image.
  trackOutcome(
    device,
    compiles,
    'swapped',
    MOVE_LABEL,
    () => {
      if (setMoveOf(rt.lights) !== made) return
      made.landed = true
      rt.run.gate.resourcesChanged(CAUSE.programLanded)
    },
    (error: unknown) => rt.diag.diagnosticFailure(MOVE_FAILED, error),
  )
}
