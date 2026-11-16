import type { ResolvedVolumetricFog } from '../../../../sdk-core/src/scene/core/fogVolumetric.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { heldSkyLight } from '../../frame/render/skyLightHeld.ts'
import { bakedLightVolumeOf } from '../bakedLight/engine.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import type { FogVolumeInputs } from './gpu.ts'
import { setFogStaticLight, type FogStaticLightSources } from './staticLight.ts'

/** What the rules read this image, rewritten in place (`fillFogStaticLight`). */
const sources = frameRecord<FogStaticLightSources>({
  medium: { staticLightingScatteringIntensity: 0 },
  lit: false,
  skyLighting: false,
  lightmap: undefined,
  sky: undefined,
  translucentBounce: false,
})

/**
 * What the volume takes of the baked light this image, written into `inputs` (`setFogStaticLight`): the
 * lightmap the `bakedLightVolume` setting lets the image read (made at the first image that asks,
 * `bakedLightVolumeOf`; none for a scene without one), and the rules of its intensity and of the sky
 * light, read off the view's switches — `lighting` for the image's lighting, `skyLighting` for the sky
 * light's — and the sky light the frame holds.
 */
export function fillFogStaticLight(
  inputs: Pick<FogVolumeInputs, 'staticLight' | 'lightmap' | 'translucentBounce'>,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  medium: ResolvedVolumetricFog,
) {
  const { overrides } = rt.views.active
  inputs.lightmap = bakedLightVolumeOf(rt, device)
  sources.medium = medium
  sources.lit = overrides.lighting
  sources.skyLighting = overrides.skyLighting
  sources.lightmap = inputs.lightmap?.data
  sources.sky = heldSkyLight(rt)
  sources.translucentBounce = !!inputs.translucentBounce
  setFogStaticLight(inputs.staticLight, sources)
}
