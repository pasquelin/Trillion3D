// The shadow settings the session holds and the scene frame as the maps' setup reads them, and what
// may have moved what a still classic sun's cascades show: numbers and rules the lighting, the
// contact shadows, the light shapes, the surface atlas and the inspection read whatever the maps do.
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
import type {
  PagedShadowMapSettings,
  PagedShadowMovedLights,
  PagedShadowMapMoves,
} from '../mapSettings.ts'
import type { CastDiffAsk } from '../../casters/castDiff.ts'
import type { PagedShadowAsked } from './pagedShadowLightMaps.ts'
import type { PagedShadowLayout } from '../layout.ts'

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

/** The light store before any plan's note: no light, its counts unknown. */
const NO_LIGHTS: PagedShadowMovedLights = {
  slotOf: () => -1,
  revision: [],
  membersEpoch: Number.NaN,
}

/** The map settings of each session (`sessionMapSettings`): its shadow settings resolved, its frame
 *  numbers and the records its plans write — the depth of field's bias, the first-person clipmap,
 *  the moves. Two worlds on one page never read each other's. */
const sessionSettings = new WeakMap<object, SessionMapSettings>()

/** A session's map settings record: a plan writes its numbers and moves into it. */
type SessionMapSettings = HeldMapSettings & { moves: PagedShadowMapMoves }

/** The map settings record of the session `rt`, made at its first read and rewritten by each
 *  `pagedShadowMapSettings` after: the one the session's plans keep (`EnginePagedShadow.state.maps`). Not resolved
 *  here. */
export function sessionMapSettings(rt: object): SessionMapSettings {
  let held = sessionSettings.get(rt)
  if (!held) {
    const moves: PagedShadowMapMoves = {
      lights: NO_LIGHTS,
      settings: Number.NaN,
      casters: true,
      texels: Number.NaN,
    }
    held = {
      ...{ shadows: {} as ShadowValues, frame: 0, sceneFrame: 0 },
      ...{ dof: noDofBias(), firstPerson: { active: false } },
      moves,
    }
    sessionSettings.set(rt, held)
  }
  return held
}

/** The shadow settings the session holds and the scene frame, as the maps' setup reads them
 *  (`PagedShadowMapSettings`): the session's one record (`sessionMapSettings`), rewritten by each call.
 *  Allocation-free after the session's first. */
export function pagedShadowMapSettings(rt: WebgpuPagesRuntime): PagedShadowMapSettings {
  const held = sessionMapSettings(rt)
  resolveSettingsStamped(SHADOW_RULES, rt.context, held.shadows)
  held.frame = rt.run.frame
  held.sceneFrame = rt.views.mainImages
  return held
}

/** Map settings a plan may write its frame's numbers into: a copy a set held for a move keeps (`SetMove.maps`). */
export type HeldMapSettings = {
  -readonly [K in keyof PagedShadowMapSettings]: PagedShadowMapSettings[K]
}

/** A move of a session's set under way (`setMoveHeld`, `modules/shadows/pagedShadow/frame/pagedShadowSetMove.ts`), its one record: the set
 *  held (`from`), planned and drawn with a copy of its last plan's settings (`maps`) until the pipelines of the set the
 *  settings ask (`asked`) landed (`landed`), the session planning with its own settings from then on. */
export interface SetMove {
  /** The set held; a set granted in its place during the move, of its flags, takes its place
   *  (`grantEnginePagedShadow`). */
  from: object
  readonly maps: HeldMapSettings
  readonly asked: PagedShadowAsked
  /** The tables the set asked is made with, and the blend programs whose layers' marks were compiled over them last. */
  readonly next: PagedShadowLayout
  marked: object | undefined
  landed: boolean
}

/** The move under way of each session, by its lights' state. */
const setMoves = new WeakMap<object, SetMove>()

/** The move under way of the session of `lights`; none where its set is held for none. */
export const setMoveOf = (lights: object) => setMoves.get(lights)

/** The session of `lights` holds its set for `move`, in place of any move before it. */
export const holdSetMove = (lights: object, move: SetMove) => void setMoves.set(lights, move)

/** The session of `lights` moves its set no more, and plans with its own settings: the set made
 *  again, kept as it is, freed, or the shadows stopped. A landing after it lands nothing. */
export const forgetSetMove = (lights: object) => void setMoves.delete(lights)

/** The move of `rt`'s set that still holds it: under way, its pipelines not landed, over the set the session holds. */
export function setMoveHolding(rt: WebgpuPagesRuntime) {
  const move = setMoves.get(rt.lights)
  return move && !move.landed && move.from === rt.lights.pagedShadow ? move : undefined
}

/** The settings a shadow mask's pipelines are chosen by: the lights a pixel's one-pass mask keeps, and the rays of each kind of light. */
export type MaskCounts = Pick<
  ShadowValues,
  'shadowOnePassProjectionMaxLightsPerPixel' | 'shadowRayCountDirectional' | 'shadowRayCountLocal'
>

/** The mask's counts a session's frames are planned with (`followMaskLights`,
 *  `modules/shadows/pagedShadow/frame/pagedShadowPipelines.ts`): `planned`, those of its last plan; while the
 *  pipelines of a count asked — another mask format's projection, the filter of a light that now traces rays, the
 *  disks of a sun that no longer does — compile, `maps`, a copy of the
 *  session's settings at the counts planned, which the frames of the set `from` plan and draw with —
 *  the masks written, projected, filtered and lit by what is compiled, every light shadowed — until they
 *  land, the count and its pipelines then swapped in one image. */
interface MaskLightsHold {
  planned: MaskCounts
  maps: HeldMapSettings | undefined
  from: object | undefined
}

/** The mask's hold of each session, by its lights' state. */
const maskHolds = new WeakMap<object, MaskLightsHold>()

/** The mask's hold of the session of `lights`, made at its first ask planned with the counts of `asked`. */
export function maskLightsOf(lights: object, asked: MaskCounts) {
  let hold = maskHolds.get(lights)
  if (!hold) {
    const planned = {
      shadowOnePassProjectionMaxLightsPerPixel: asked.shadowOnePassProjectionMaxLightsPerPixel,
      shadowRayCountDirectional: asked.shadowRayCountDirectional,
      shadowRayCountLocal: asked.shadowRayCountLocal,
    }
    maskHolds.set(lights, (hold = { planned, maps: undefined, from: undefined }))
  }
  return hold
}

/** The map settings the frame's maps are planned and drawn with — the plan's, the cache's key, the
 *  frame's lights, the projection's, the raster's, the marking's —: while the set `rt` holds stays
 *  for a move (`SetMove`), the settings of its last plan at this frame's numbers; while its mask's
 *  format waits for its pipelines (`MaskLightsHold`), the session's settings at the counts it was
 *  planned with; else the session's (`pagedShadowMapSettings`). Allocation-free. */
export function planMapSettings(rt: WebgpuPagesRuntime): PagedShadowMapSettings {
  const maps = pagedShadowMapSettings(rt)
  const mask = maskHolds.get(rt.lights)
  const held =
    setMoveHolding(rt)?.maps ??
    (mask && mask.from === rt.lights.pagedShadow ? mask.maps : undefined)
  if (!held) return maps
  held.frame = maps.frame
  held.sceneFrame = maps.sceneFrame
  return held
}

/** What may have moved this frame what a classic sun's cascades show (`PagedShadowMapSettings.moves`), noted
 *  by the plan once the placements are followed (`ask`, `followRoots`) and before the world's change
 *  boxes are read: the light store, each sun reading its own light's revision in it; the shadow
 *  settings' revision, read here (`followShadowSettings`); whether a caster changed (a box
 *  the world declared, a cluster whose finer group came in, or a run of the placements' diff or of their state per view, each of which may
 *  append a change; the room the list is asked each frame, `reserveCasts`, is none); and the writes of
 *  the texture atlases' texels, which a masked caster's cutout reads (`TileCounters.texelsWritten`:
 *  the tiles served and every host picture copied in, a page's canvas or video included). */
export function noteShadowMoves(
  rt: WebgpuPagesRuntime,
  ask: Pick<CastDiffAsk, 'diff' | 'state'> | null,
) {
  const { moves } = sessionMapSettings(rt)
  moves.lights = rt.lights.store
  moves.settings = followShadowSettings(rt)
  moves.casters =
    rt.lights.changes.count() > 0 ||
    rt.lights.finer.count() > 0 ||
    (!!ask && (ask.diff || ask.state))
  moves.texels = rt.vis.textures?.residency.tally.texelsWritten() ?? 0
}

/** Whether the suns take a first-person clipmap this frame (`shadowFirstPersonClipmap` of the
 *  settings the plan reads, `planned`; an object in the scene standing for a first-person one): the
 *  plan's, once the placements' words are written. */
export const pagedShadowFirstPersonActive = (rt: WebgpuPagesRuntime, planned: ShadowValues) =>
  planned.shadowFirstPersonClipmap && rt.lights.mobility.worldSpace > 0
