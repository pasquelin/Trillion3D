import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** The steps a render texel is told in along each axis. */
const STEPS = 16
/** The lengths a step of the code lies apart: over eight times what a half float rounds of it. */
const CODES = 128
/** The least share of the scene a layer lets through where the water under it still tells its place. */
const SEEN_THROUGH = 0.99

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
 * The place the history update takes the render texel `at` at (`placeOf`). The bed alone lies off the texels' centres: what stands in the
 * water or before it was sampled at them. So the bed is moved only where the eight texels around show water too; beside anything else it
 * stays at the texel's centre, and the outline of what stands there is drawn as without the water. Where a layer covers one of the nine
 * (`placeLayers`, the share of the scene it lets through), no place is told at all.
 *
 * Four gathers a pixel that shows the bed, four more in an image that draws layers, none elsewhere. A normal of the water has a height
 * other than 0, and is 0 where none is drawn; an image without layers binds one texel (`frameStandIns.ts`).
 */
export const SHOWN_PLACE_WGSL = wgslBlock(
  'SHOWN_PLACE_WGSL',
  [SAMPLE_PLACE_WGSL],
  `fn shownPlace(at:vec2i)->vec3f{
 let told=placeOf(textureLoad(place,at,0).xyz);
 if(told.z==0.0){return told;}
 let size=vec2f(textureDimensions(place));
 let layers=vec2f(textureDimensions(placeLayers));
 let drawn=view.resurrection.zw;
 let scale=select(vec2f(1.0),drawn/view.render.xy,drawn.x>0.0)/layers;
 var least=vec4f(1.0);var dry=vec4<bool>(false);
 // Each corner of the texel gathers the four texels about it.
 for(var k=0;k<4;k++){
  let corner=vec2f(at+vec2i(k&1,k>>1u));
  if(layers.x>1.0){least=min(least,textureGather(3,placeLayers,placePoint,corner*scale));}
  dry=dry|(textureGather(1,place,placePoint,corner/size)==vec4f(0.0));
 }
 if(any(least<vec4f(${SEEN_THROUGH}))){return vec3f(0.0);}
 return vec3f(select(told.xy,vec2f(0.0),any(dry)),1.0);
}`,
)
