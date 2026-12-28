// Whether the suns' disks are read over the tiles their penumbra reaches (`../projection/sunDisksProjection.ts`): where they trace no ray.
import { PENUMBRA_SUNS } from '../denoise/denoiseWgsl.ts'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'

/**
 * Whether one of the first `PENUMBRA_SUNS` of the first `suns` lights of `lights` (the suns, `sunCount`) has a disk (its `sourceRadius`,
 * the sine of its angular radius) that spreads its shadow: not where the suns trace rays (`rayless` false: their rays spread their
 * penumbra), nor where their shadows are classic cascades, which keep no map to read it in.
 */
export function sunPenumbraOf(
  lights: readonly PagedShadowProjectionLight[],
  suns: number,
  rayless: boolean,
  classic: boolean,
) {
  if (!rayless || classic) return false
  for (let k = 0; k < Math.min(suns, PENUMBRA_SUNS); k++)
    if ((lights[k]!.sourceRadius ?? 0) > 0) return true
  return false
}
