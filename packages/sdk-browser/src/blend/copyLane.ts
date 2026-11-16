import { wgslBlock, wgslFn } from '../../../math/src/wgsl/decl.ts'
import { COPY_RANDOM_PARTS, INSTANCE_FADE_WGSL } from '../materials/graph/instanceWgsl.ts'
import type { SurfaceProgram } from '../materials/graph/surfaceProgram.ts'
import type { CloudVertexText } from './cloudVertexText.ts'

/**
 * WHAT A COPY OF A MODEL'S INSTANCES GIVES A TRANSLUCENT GRAPH (`perInstanceRandom`,
 * `perInstanceFadeAmount`): its item's random number and the share its fade takes away, measured by
 * the vertex stage from the eye to the centre of the item's bounds as the opaque resolve measures it
 * (`mgInstanceFadeOut`), handed to the fragment in the fourth lane of the barycentric weights
 * (`VSOut.bary`), as the reference hands its `PerInstanceParams` over (`LocalVertexFactory.ush`). It
 * is the one lane every blend stage has free, the extras holding seven at most
 * (`../modules/water/waterBodyLane.ts`): the random number is held to the part of 16 384 it lies in, read back
 * at the part's middle — under 1, as the reference's draws are, and the very number every other
 * pass reads, a copy's row carrying it at a part's middle (`COPY_RANDOM_PARTS`) —, above the fade to
 * a part in 511 and a guard of 256 between them. The lane is the same at the three corners, so the
 * interpolation leaves it whole up to a rounding the guard takes in.
 */
export const BLEND_COPY_LANE_WGSL = wgslBlock(
  'BLEND_COPY_LANE_WGSL',
  [INSTANCE_FADE_WGSL],
  `fn blendCopyLane(it:BlendItem)->f32{
 let fadeOut=mgInstanceFadeOut(it.fade,(it.world*vec4f(it.wpoCentre,1.0)).xyz,uni.eye);
 return min(floor(saturate(it.random)*${COPY_RANDOM_PARTS}.0),${COPY_RANDOM_PARTS - 1}.0)*1024.0+256.0+round(saturate(fadeOut)*511.0);
}`,
)

/** The random number and the share faded away a fragment's lane holds (`blendCopyLane`). */
export const BLEND_COPY_OF_WGSL = wgslFn(
  'blendCopyOf',
  [],
  `fn blendCopyOf(lane:f32)->vec2f{
 let part=floor(lane/1024.0);
 return vec2f((part+0.5)/${COPY_RANDOM_PARTS}.0,saturate((lane-part*1024.0-256.0)/511.0));
}`,
)

/** Whether a graph of `programs` reads what a copy carries (`Uses.instance`). */
export const readsCopies = (programs: readonly SurfaceProgram[]) =>
  programs.some((program) => program.compiled.uses.instance)

/** `words`, the vertex stage's words of a program over the graphs `programs`, marked to hand over
 *  what a copy carries where one of them reads it (`CloudVertexText.copies`). */
export const withCopies = (
  words: CloudVertexText,
  programs: readonly SurfaceProgram[] = [],
): CloudVertexText =>
  readsCopies(programs) ? { ...words, key: `${words.key}, copies`, copies: true } : words
