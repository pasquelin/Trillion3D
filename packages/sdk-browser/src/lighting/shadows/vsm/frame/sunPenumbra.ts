// The penumbra the suns' disk spreads their shadow by where they trace no ray (`../../../../modules/shadows/vsm/denoise/penumbraWgsl.ts`): what the
// frame hands its pass of each of its first suns — the direction toward it and the tangent of its angular radius.
import { length3 } from '../../../../../../math/src/vector/vector.ts'
import { PENUMBRA_SUNS } from '../../../../modules/shadows/vsm/denoise/denoiseWgsl.ts'
import { PENUMBRA_SUN_WORDS, type DenoisePenumbra } from '../../../../modules/shadows/vsm/denoise/denoisePass.ts'
import type { VsmProjectionLight } from '../../../../modules/shadows/vsm/projection/projectionPass.ts'

/** The one record every frame writes in place. */
const penumbra: DenoisePenumbra = { suns: new Float32Array(PENUMBRA_SUN_WORDS), occluders: 0 }

/** The largest sine of a sun's angular radius read: a disk of a half turn would take an infinite tangent. */
const MOST_SINE = 0.999

/**
 * The frame's suns' penumbra: of the first `suns` lights of `lights` (the suns, `sunCount`), the first `PENUMBRA_SUNS` each
 * written as the direction toward it (the light travels along its `direction`) and the tangent of its angular radius (its
 * `sourceRadius` is the sine of it), 0 for a sun of no disk; their occluders' distances lie past their `suns` layers of the
 * mask. None where no sun has a disk, where the suns trace rays (`occluders` false: their rays spread their penumbra), or
 * where their shadows are classic cascades, whose trace keeps no occluder's distance.
 */
export function sunPenumbraOf(
  lights: readonly VsmProjectionLight[],
  suns: number,
  occluders: boolean,
  classic: boolean,
): DenoisePenumbra | undefined {
  if (!occluders || classic || suns <= 0) return undefined
  const words = penumbra.suns
  words.fill(0)
  let any = false
  for (let k = 0; k < Math.min(suns, PENUMBRA_SUNS); k++) {
    const light = lights[k]!
    const sine = Math.min(light.sourceRadius ?? 0, MOST_SINE)
    if (!(sine > 0)) continue
    const d = light.direction
    const length = length3(d[0]!, d[1]!, d[2]!) || 1
    for (let i = 0; i < 3; i++) words[4 * k + i] = -d[i]! / length
    words[4 * k + 3] = sine / Math.sqrt(1 - sine * sine)
    any = true
  }
  penumbra.occluders = suns
  return any ? penumbra : undefined
}
