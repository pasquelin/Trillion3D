import { MAX_10_BIT_FLOAT } from '../../../../math/src/constants.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'

/** The most a surface colour is written at, pre-exposure applied: the greatest value of a 10-bit
 *  float, halved, which leaves room above it for the additive elements (bloom, clouds, particles)
 *  — the number of the material's emission, whatever the target. */
const MAX_EMISSIVE = MAX_10_BIT_FLOAT * 0.5

/**
 * The ways a pass that writes light to the lit image applies the pre-exposure, over `factor`, the
 * WGSL expression of the number the pass was given (`PreExposure.now`):
 * - `preExposed(rgb)`, the light multiplied by it, nothing more;
 * - `preExposedClipped(rgb)`, the light multiplied by it and then held to `MAX_EMISSIVE`: the
 *   order of a surface's final write, where the sum of every term is multiplied by the
 *   pre-exposure first and the whole colour is clipped last;
 * - `unPreExposed(rgb)`, a light kept pre-exposed divided back by it, for a pass that sums it with
 *   light that is not (a pre-exposure of nothing is taken as the least float, never a division by zero).
 * One factor a program: the block is named by it.
 */
export const preExposedWgsl = (factor: string) =>
  wgslBlock(
    `preExposedWgsl(${factor})`,
    [],
    `fn preExposed(rgb:vec3f)->vec3f{return rgb*(${factor});}
fn preExposedClipped(rgb:vec3f)->vec3f{return min(rgb*(${factor}),vec3f(${wgslF32(MAX_EMISSIVE)}));}
fn unPreExposed(rgb:vec3f)->vec3f{return rgb/max(${factor},1e-20);}`,
  )

/** The pre-exposure of the lit image, the view's (`view.preExposure.x`): what every light a pass
 *  writes is multiplied by, and what every light kept pre-exposed from one pass to the next (the view
 *  probes' chain) is written under. */
export const VIEW_PRE_EXPOSED_WGSL = preExposedWgsl('view.preExposure.x')
