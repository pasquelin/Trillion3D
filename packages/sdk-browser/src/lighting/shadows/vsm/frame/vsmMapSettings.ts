// The shadow settings the session holds and the scene frame as the maps' setup reads them, and what
// may have moved what a still classic sun's cascades show: numbers and rules the lighting, the
// contact shadows, the light shapes, the surface cache and the inspection read whatever the maps do.
import {
  resolveSettingsStamped,
  settingsWatch,
} from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SHADOW_RULES,
  type ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { noDofBias } from '../dofBias.ts'
import type { VsmMapSettings, VsmMovedLights, VsmShadowMoves } from '../mapSettings.ts'
import type { CastDiffAsk } from '../../casters/castDiff.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** The watch of each session's shadow settings (`followShadowSettings`), how many readings it found
 *  differing from the one before — their revision, which moves at a change whether or not the
 *  context's writes are tracked (`settingsRevision` names none for a context not tracked) —, and its
 *  last reading, the watch's own object: the settings the session's last plan read. */
const watches = new WeakMap<
  object,
  {
    watch: ReturnType<typeof settingsWatch<typeof SHADOW_RULES>>
    revision: number
    read?: ShadowValues
  }
>()

/**
 * The revision of the shadow settings of `rt`, their reading compared to the one before (`watches`):
 * what a still classic sun's cascades are held against (`noteShadowMoves`). The first reading moves it
 * once; a reading again with nothing written moves nothing. It breaks no frame: a write of the settings
 * at a still view draws every view again, as a write of any setting does (`followSettings`,
 * `frame/gate/gateState.ts`); the maps' cache follows what its pages hold on its own
 * (`followCacheContent`).
 */
function followShadowSettings(rt: WebgpuPagesRuntime) {
  let held = watches.get(rt)
  if (!held) watches.set(rt, (held = { watch: settingsWatch(SHADOW_RULES), revision: 0 }))
  held.read = held.watch.read(rt.context)
  if (held.watch.moved) held.revision++
  return held.revision
}

/** The shadow settings the last plan of `rt` read (`noteShadowMoves`), none before its first: the
 *  watch's object, which the next plan rewrites — a reader that keeps them copies them. */
export const plannedShadowSettings = (rt: WebgpuPagesRuntime) => watches.get(rt)?.read

/** The shadow settings the session holds, resolved into the one object each call rewrites. */
const shadows = {} as ShadowValues
/** The light store before any plan's note: no light, its counts unknown. */
const NO_LIGHTS: VsmMovedLights = { slotOf: () => -1, revision: [], membersEpoch: Number.NaN }
const moves: VsmShadowMoves = frameRecord({
  lights: NO_LIGHTS,
  settings: Number.NaN,
  casters: true,
  texels: Number.NaN,
})
const mapSettings = {
  ...{ shadows, frame: 0, sceneFrame: 0 },
  ...{ dof: noDofBias(), firstPerson: { active: false } },
  moves,
}

/** The shadow settings the session holds and the scene frame, as the maps' setup reads them
 *  (`VsmMapSettings`): the one object, rewritten by each call. */
export function vsmMapSettings(rt: WebgpuPagesRuntime): VsmMapSettings {
  resolveSettingsStamped(SHADOW_RULES, rt.context, shadows)
  mapSettings.frame = rt.run.frame
  mapSettings.sceneFrame = rt.views.mainImages
  return mapSettings
}

/** What may have moved this frame what a classic sun's cascades show (`VsmMapSettings.moves`), noted
 *  by the plan once the placements are followed (`ask`, `followRoots`) and before the world's change
 *  boxes are read: the light store, each sun reading its own light's revision in it; the shadow
 *  settings' revision, read here (`followShadowSettings`); whether a caster changed (a box
 *  the world declared, or a run of the placements' diff or of their state per view, each of which may
 *  append a change; the room the list is asked each frame, `reserveCasts`, is none); and the writes of
 *  the texture atlases' texels, which a masked caster's cutout reads (`TileCounters.texelsWritten`:
 *  the tiles served and every host picture copied in, a page's canvas or video included). */
export function noteShadowMoves(
  rt: WebgpuPagesRuntime,
  ask: Pick<CastDiffAsk, 'diff' | 'state'> | null,
) {
  moves.lights = rt.lights.store
  moves.settings = followShadowSettings(rt)
  moves.casters = rt.lights.changes.count() > 0 || (!!ask && (ask.diff || ask.state))
  moves.texels = rt.vis.textures?.residency.tally.texelsWritten() ?? 0
}

/** Whether the suns take a first-person clipmap this frame (`shadowFirstPersonClipmap`, an object in the
 *  scene standing for a first-person one): the plan's, once the placements' words are written. */
export const vsmFirstPersonActive = (rt: WebgpuPagesRuntime) =>
  shadows.shadowFirstPersonClipmap && rt.lights.mobility.worldSpace > 0
