import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** The steps a render texel is told in along each axis. */
const STEPS = 16
/** The lengths a step of the code lies apart: over eight times what a half float rounds of it. */
const CODES = 128
/** The bit of a render texel's word beside the scene colour that says its bed stays at its centre (`placeHoldWgsl.ts`): the one the
 *  reprojection leaves (`REPROJECT_BITS`). */
export const HELD_BIT = 128

/**
 * WHERE A RENDER TEXEL'S COLOUR WAS SAMPLED, off the texel's centre, carried by the length of the normal its shading writes: a pass
 * that reads its colour at a texel of an image, not between four of them, shows what lies up to half a texel away, and says it.
 *
 * - `withPlace` is the unit normal `N` as long as `place` says: a fraction of a texel right and down, half a texel at most either way,
 *   told in `1/${STEPS}` of one, a place of none told as that. One of length 1 tells no place.
 * - `placeOf` reads it back from the normal as half floats keep it (`xy`), and whether a place is told (`z` 1): none by a normal of
 *   length 1, or none.
 */
export const SAMPLE_PLACE_WGSL = wgslBlock(
  'SAMPLE_PLACE_WGSL',
  [],
  `fn withPlace(N:vec3f,place:vec2f)->vec3f{
 let steps=clamp(floor((place+0.5)*${STEPS}.0),vec2f(0.0),vec2f(${STEPS - 1}.0));
 let code=select(1.0+steps.x+steps.y*${STEPS}.0,0.0,all(place==vec2f(0.0)));
 return N*(1.0+(1.0+code)/${CODES}.0);
}
fn placeOf(carried:vec3f)->vec3f{
 let code=i32(round((length(carried)-1.0)*${CODES}.0))-2;
 if(code<0){return vec3f(0.0,0.0,select(0.0,1.0,code==-1));}
 return vec3f((vec2f(vec2i(code%${STEPS},code/${STEPS}))+0.5)/${STEPS}.0-0.5,1.0);
}`,
)

/**
 * The place the history update takes the render texel `at` at (`placeOf`): its centre where its bed is held (`HELD_BIT`), so that the outline
 * of what stands in the water or before it is drawn as without the water. One load of the normals a history pixel, and one word of the scene
 * colour's buffer where a place is told.
 */
export const SHOWN_PLACE_WGSL = wgslBlock(
  'SHOWN_PLACE_WGSL',
  [SAMPLE_PLACE_WGSL],
  `fn shownPlace(at:vec2i)->vec3f{
 let told=placeOf(textureLoad(place,at,0).xyz);
 if(all(told.xy==vec2f(0.0))||(sceneWordAt(at)&${HELD_BIT}u)==0u){return told;}
 return vec3f(0.0,0.0,1.0);
}`,
)
