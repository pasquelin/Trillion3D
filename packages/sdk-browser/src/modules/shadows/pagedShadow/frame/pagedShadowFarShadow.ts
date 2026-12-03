import {
  readCutSetting,
  viewDistanceFactor,
} from '../../../../../../sdk-core/src/contracts/cutOptions.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { pagedShadowNinthStorage } from '../../../../lighting/shadows/pagedShadow/resources.ts'

/**
 * The draw distances the casters take (`PagedShadowRenderScene.drawDistance`): the view's factor, the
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

/**
 * The placements' records the casters' candidates bind in a session that draws copies of models'
 * instances that fade (`PagedShadowRenderScene.copies`), whose candidates then measure such a copy at its
 * whole copy's centre: none in a session that draws none, nor on a device that grants a shader stage
 * no ninth storage buffer (`pagedShadowNinthStorage`) — the candidates' text for copies binds nine —, whose
 * casters measure each mesh of such a copy at its own point, as a session of no copy does, while the
 * camera's cut culls the copy whole: there, past the band where the copy fades, a mesh's shadow may
 * go a little before or after the copy, never the copy itself.
 */
export const pagedShadowCandidatesCopies = (
  device: Pick<GPUDevice, 'limits'>,
  vis: { readonly fadesCopies: boolean; readonly placementGpu?: { readonly buffer: GPUBuffer } },
) => (vis.fadesCopies && pagedShadowNinthStorage(device) ? vis.placementGpu?.buffer : undefined)
