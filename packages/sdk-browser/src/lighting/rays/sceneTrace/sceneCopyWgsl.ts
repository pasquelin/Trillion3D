import { wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'
import { INSTANCE_FADE_WGSL } from '../../../materials/graph/program.ts'

/** The words a placement takes in the scene trace's table from `stParams.copyWord`, where the
 *  session draws copies of models' instances: its random number, its fade group's word at the view's
 *  scale (`copyFades.ts`) and the centre of its bounds in its primitive's space — zeros for a
 *  placement of no copy, and the centre for a copy of no fade. */
export const SCENE_COPY_WORDS = 5

/** The copy words of a root written at `at` of `words` (`floats` the same words), with the `stamp`
 *  of what they depend on besides the roots: while the roots and the stamp stand, the words made
 *  from them stand. */
export type TracedCopyReader<Root> = ((
  root: Root,
  words: Uint32Array,
  floats: Float32Array,
  at: number,
) => void) & { readonly stamp: readonly unknown[] }

/**
 * `stCopyOf(placement)`: the random number of placement `placement`'s copy and the share its fade
 * takes away (`perInstanceRandom`, `perInstanceFadeAmount`), read from its copy words
 * (`SCENE_COPY_WORDS` from `stParams.copyWord`): the fade measured from the trace's eye to the
 * centre of its bounds placed by its world, as the raster's resolve measures it from the image's;
 * zeros where the table holds no copy words. The host lists the scene trace.
 */
export const SCENE_COPY_WGSL = wgslFn(
  'stCopyOf',
  [INSTANCE_FADE_WGSL, NO_INDEX],
  `fn stCopyOf(placement:u32)->vec2f{
 if(stParams.copyWord==NO_INDEX){return vec2f(0.0);}
 let at=stParams.copyWord+placement*${SCENE_COPY_WORDS}u;
 let random=bitcast<f32>(stTable[at]);
 let fade=stTable[at+1u];
 if(fade==0u){return vec2f(random,0.0);}
 let local=bitcast<vec3f>(vec3u(stTable[at+2u],stTable[at+3u],stTable[at+4u]));
 let placed=(worldsWorldAtEye(placement,stParams.eyeXY,stEyeZ())*vec4f(local,1.0)).xyz;
 return vec2f(random,mgInstanceFadeOut(fade,placed,vec3f(0.0)));
}`,
)
