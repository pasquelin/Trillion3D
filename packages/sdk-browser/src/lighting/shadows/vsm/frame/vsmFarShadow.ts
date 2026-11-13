import {
  resolveSettingsStamped,
  settingsWatch,
} from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  readCutSetting,
  viewDistanceFactor,
} from '../../../../../../sdk-core/src/contracts/cutOptions.ts'
import {
  SHADOW_RULES,
  type ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  sunCascades,
  type SunCascades,
} from '../../../../../../sdk-core/src/contracts/sunCascades.ts'
import { shadowOfLight } from '../../../../../../sdk-core/src/scene/light/lightShadow.ts'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { hasDistanceFields } from '../../../distanceField/frame.ts'
import { noDofBias } from '../dofBias.ts'
import type { VsmMapSettings, VsmMovedLights, VsmShadowMoves } from '../mapSettings.ts'
import type { CastDiffAsk } from '../../casters/castDiff.ts'
import { vsmNinthStorage } from '../resources.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/**
 * The draw distances the casters take (`VsmRenderScene.drawDistance`): the view's factor, the
 * cut's own (`viewDistanceFactor`; the field of view's scale is the primitives' alone, the casters'
 * test reads none), when the camera's cut holds a placement that names a distance, those of the
 * instances while the host did not turn their cull off (`cutDrawDistanceCulling`), written into
 * `into`; none otherwise.
 */
export function casterDrawDistance(
  rt: WebgpuPagesRuntime,
  cut: { readonly drawDistances: boolean } | null | undefined,
  into: { scale: number; instances: boolean },
) {
  if (!cut?.drawDistances) return undefined
  into.scale = viewDistanceFactor(rt)
  into.instances = readCutSetting(rt, 'cutDrawDistanceCulling')
  return into
}

/** The watch of each session's shadow settings (`followShadowSettings`), and how many readings it found
 *  differing from the one before: their revision, which moves at a change whether or not the context's
 *  writes are tracked (`settingsRevision` names none for a context not tracked). */
const watches = new WeakMap<
  object,
  { watch: ReturnType<typeof settingsWatch<typeof SHADOW_RULES>>; revision: number }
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
  held.watch.read(rt.context)
  if (held.watch.moved) held.revision++
  return held.revision
}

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

/** What a light that is no sun has of cascades: none. */
const NO_CASCADES: SunCascades = Object.freeze({ edge: 0 })

/**
 * The cascades of the sun `light` seen from a view whose near plane is `near`, under the view's
 * settings `shadows` (`sunCascades`): the edge of its near cascade — 0, none, when the culling is
 * off, the light has no near level or it is not a sun. The shadow maps take every cluster caster, whatever its distance: the
 * far-shadow test reaches the subjects gathered on the CPU alone, none of which is a cluster.
 */
export const sunCascadesOf = (
  rt: Pick<WebgpuPagesRuntime, 'context' | 'layout' | 'distanceFields'>,
  light: SceneLight,
  near: number,
  shadows: ShadowValues,
) =>
  light.kind === 'directional'
    ? sunCascades(shadowOfLight(light), near, shadows, hasDistanceFields(rt))
    : NO_CASCADES

/**
 * The placements' records the casters' candidates bind in a session that draws copies of models'
 * instances that fade (`VsmRenderScene.copies`), whose candidates then measure such a copy at its
 * whole copy's centre: none in a session that draws none, nor on a device that grants a shader stage
 * no ninth storage buffer (`vsmNinthStorage`) — the candidates' text for copies binds nine —, whose
 * casters measure each mesh of such a copy at its own point, as a session of no copy does, while the
 * camera's cut culls the copy whole: there, past the band where the copy fades, a mesh's shadow may
 * go a little before or after the copy, never the copy itself.
 */
export const vsmCandidatesCopies = (
  device: Pick<GPUDevice, 'limits'>,
  vis: { readonly fadesCopies: boolean; readonly placementGpu?: { readonly buffer: GPUBuffer } },
) => (vis.fadesCopies && vsmNinthStorage(device) ? vis.placementGpu?.buffer : undefined)
