import {
  resolveSettingsInto,
  settingsRecord,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  DISTANCE_FIELD_OCCLUSION_RULES,
  resolveDistanceFieldOcclusion,
  type DistanceFieldOcclusionSettings,
  type DistanceFieldOcclusionValues,
} from '../../../../sdk-core/src/contracts/distanceFieldOcclusionOptions.ts'
import type { SkyLightPart } from '../../../../sdk-core/src/modules/sky/engine.ts'
import type { DistanceFieldScene } from '../../lighting/distanceField/scene.ts'
import { screenProbesCast } from '../../lighting/bounce/screen/cast.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { viewOf } from '../../materials/surface/surfaceOutputs.ts'
import type { DfaoInputs } from '../../lighting/distanceField/ao/frame.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameRecord, type Written } from '../frameRecord.ts'
import { wantsContractLighting } from '../prepare/lit.ts'

/** What the gates hand: the distance fields, the sky light and the occlusion's settings. */
interface SkyOcclusionGate {
  readonly scene: DistanceFieldScene
  readonly part: SkyLightPart
  readonly settings: DistanceFieldOcclusionSettings
}

/** The occlusion's settings as each image reads them, written in place: a record made whole once
 *  (`settingsRecord`), where an empty one filled by its reading turned into a dictionary, each
 *  number it took a new copy. */
const values: DistanceFieldOcclusionValues = settingsRecord(DISTANCE_FIELD_OCCLUSION_RULES)

/** What a gate that holds hands (`skyOcclusionGate`), its settings with it: written in place at
 *  each ask and read by the caller at once. */
const held = frameRecord<Written<SkyOcclusionGate>>({
  scene: undefined as unknown as DistanceFieldScene,
  part: undefined as unknown as SkyLightPart,
  settings: {} as DistanceFieldOcclusionSettings,
})

/** The place of the normals in the surfaces' views. */
const NORMALS_VIEW = viewOf('normalRough')

/**
 * WHETHER THE SKY LIGHT IS OCCLUDED BY THE DISTANCE FIELDS THIS IMAGE, the gate: the view is the main one
 * (a capture's views are no reflection capture's and the field follows the main camera), its lighting and sky light
 * are on, no screen probes light the pixels, the sky light is dynamic (movable) and casts shadows, the occlusion is
 * allowed (`distanceFieldOcclusion` and a quality of 1 or more) and the scene has distance-field objects. With
 * `volumetric`, the fog's gate: the light casts a volumetric shadow as well, the global distance field is on, and
 * the view is a perspective one. None where it fails.
 */
export function skyOcclusionGate(
  rt: WebgpuPagesRuntime,
  volumetric: boolean,
  perspective = true,
): SkyOcclusionGate | undefined {
  const scene = rt.distanceFields?.scene
  const part = scene && rt.distanceFields?.skyLight
  if (!scene || !part || rt.views.active !== rt.views.main) return undefined
  const { overrides } = rt.views.active
  if (!overrides.lighting || !overrides.skyLighting || screenProbesCast(rt)) return undefined
  const { light } = part
  if (light.mobility !== 'movable' || !light.castShadows || scene.meshes.count === 0)
    return undefined
  const settings = resolveDistanceFieldOcclusion(
    resolveSettingsInto(DISTANCE_FIELD_OCCLUSION_RULES, rt.context, values),
    held.settings,
  )
  if (!settings.allowed) return undefined
  if (volumetric && (!light.castVolumetricShadow || !perspective)) return undefined
  if (volumetric && !rt.distanceFields!.settings.globalDistanceField) return undefined
  held.scene = scene
  held.part = part
  return held
}

/** The global distance field the fog's samples find the sky's visibility in, where the fog's gate holds
 *  (`skyOcclusionGate` with `volumetric`) for a view that is `perspective` or not; none, the sky is wholly visible. */
export const fogSkyField = (rt: WebgpuPagesRuntime, perspective: boolean) =>
  skyOcclusionGate(rt, true, perspective)?.scene

/**
 * Whether the image will draw the sky occlusion, decided at the frame's entry from what the encoding decides on (`encodeSkyOcclusion`): the gate holds, no bounce lights the pixels and
 * the sources stand (the depth pyramid and the normals the frame has, the lit view). The one source of the lit program's key for the occlusion
 * (`pickKeyOf`): the program the frame asks at its entry is the one the encoding binds, whatever the state the image before left.
 */
export function skyOcclusionPlanned(rt: WebgpuPagesRuntime) {
  if (rt.bounce.wanted || !skyOcclusionGate(rt, false)) return false
  return !!sourcesOf(rt, false)
}

/** What the occlusion draws from (`sourcesOf`), written into the record it is given. */
export type SkyOcclusionSources = Pick<DfaoInputs, 'depth' | 'surfaceNormals' | 'vectors'>

/** The device the occlusion is drawn on where the frame gives it what it draws from — the depth pyramid this image built, the
 *  surfaces' normals, the vectors of motion the velocity stage measured —, written into `into` where it is given; none while the
 *  frame lacks the first two. */
export function sourcesOf(rt: WebgpuPagesRuntime, drawn = true, into?: SkyOcclusionSources) {
  const { gpu, vis, run } = rt
  const depth = vis.gpuHiz?.depth()
  const normals = gpu.surfaces?.views()[NORMALS_VIEW]
  if (!gpu.device || !depth || !normals || (drawn && !run.depthDrawn)) return undefined
  if (!wantsContractLighting(rt) || !drawsLit(run.diagnostic)) return undefined
  if (into) {
    const { velocity } = gpu
    into.depth = depth
    into.surfaceNormals = normals
    into.vectors = velocity?.active && velocity.measured ? velocity.vectors : undefined
  }
  return gpu.device
}
