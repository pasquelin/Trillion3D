import {
  readCutSetting,
  viewDistanceFactor,
} from '../../../../../../sdk-core/src/contracts/cutOptions.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  sunCascades,
  type SunCascades,
} from '../../../../../../sdk-core/src/contracts/sunCascades.ts'
import { shadowOfLight } from '../../../../../../sdk-core/src/scene/light/lightShadow.ts'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { hasDistanceFields } from '../../../distanceField/frame.ts'
import { vsmNinthStorage } from '../resources.ts'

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
