// The translucent light volume's stages compiled ahead for the blended layers about to join
// (`blend/frontPass.ts`, `prepareLayerStages`): where one is lit from the volume and the settings
// make it, the `translucentLightVolume` family is fetched — its use known as the layers join, off any
// frame — and its code compiles the stages (`prepareTranslucentLightVolume`), so the image they join in
// makes the volume and finds them made, whether the family was there before or not. Read side,
// always loaded: it reads the layers and the settings, and loads the code through the families.
import { translucentLightVolumeOf } from '../../materials/surface/blendLightSource.ts'
import { families, familiesArriving } from '../../session/host/families.ts'
import type { BlendedSurface } from '../../blend/pipelines.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { translucentLightVolumeOn } from './world/gate.ts'

/**
 * The volume's stages compiled for the blended `layers` about to join, no frame waiting
 * (`prepareTranslucentLightVolume`): its family fetched first where it has not arrived, and awaited
 * through the families' one wait (`familiesArriving`, `aside`) — a round refused, or refused within
 * its pause (`resting`), or the session closed, leaves the stages to the image that makes the
 * volume, which fetches the code again through its row, so no join waits a pause out. Nothing
 * fetched nor compiled where no layer is lit from the volume, the session has no device, or the
 * translucent light volume module is off or the settings turn the volume off (`translucentLightVolumeOn`).
 */
export async function translucentLightVolumeAhead(
  rt: WebgpuPagesRuntime,
  layers: readonly BlendedSurface[],
) {
  if (!rt.gpu.device || !translucentLightVolumeOf(layers)) return undefined
  if (!translucentLightVolumeOn(rt.context)) return undefined
  await familiesArriving(['translucentLightVolume'], { signal: rt.signal })?.catch(() => undefined)
  return families.translucentLightVolume.held()?.prepareTranslucentLightVolume(rt, layers)
}
