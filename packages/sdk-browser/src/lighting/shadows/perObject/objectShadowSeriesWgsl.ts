// The density series of the translucent object shadows' subjects, which the projection onto the
// opaque surfaces (`../../../modules/shadows/perObject/objectShadowProjectWgsl.ts`) and the
// translucent surfaces' own shadow (`blend/objectShadow/objectShadowSelfWgsl.ts`) both read: a lit
// text the blends' programs compile whatever the shadows' module draws.
import { TWO_PI } from '../../../../../math/src/wgsl/constants.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'

/**
 * THE FOURIER SERIES OF THE SUBJECTS' DENSITY, read back by the projection onto the opaque surfaces and by the translucent surfaces' own shadow
 * (`blend/objectShadow/objectShadowSelfWgsl.ts`): from a texel of the two coefficient layers (the cosines, then the sines) and the normalized depth, the
 * density the casters add along the ray to the light up to that depth: the integral at depth 0 times the depth over two, plus the first three harmonics,
 * their high terms damped against ringing. The terms of a depth (`objectShadowBasis`) are the same for every texel read at it: a read of several texels
 * takes them once (`objectShadowSeriesOf`).
 */
export const OBJECT_SHADOW_SERIES_WGSL = wgslBlock(
  'OBJECT_SHADOW_SERIES_WGSL',
  [TWO_PI],
  `const RINGING_FACTOR=1.0;
const RINGING_TERMS=8.0;
struct ObjectShadowBasis{
 half:f32,
 sines:vec3f,
 cosines:vec3f,
}
fn objectShadowBasis(depth:f32)->ObjectShadowBasis{
 let frequencies=TWO_PI*vec3f(1.0,2.0,3.0);
 let terms=vec3f(1.0,2.0,3.0)/RINGING_TERMS;
 let scales=exp(-RINGING_FACTOR*terms*terms)/frequencies;
 let waves=frequencies*depth;
 return ObjectShadowBasis(depth*0.5,sin(waves)*scales,(1.0-cos(waves))*scales);
}
fn objectShadowSeriesOf(cosines:vec4f,sines:vec4f,b:ObjectShadowBasis)->f32{
 return cosines.x*b.half+dot(cosines.yzw,b.sines)+dot(sines.yzw,b.cosines);
}
fn objectShadowSeries(cosines:vec4f,sines:vec4f,depth:f32)->f32{
 return objectShadowSeriesOf(cosines,sines,objectShadowBasis(depth));
}`,
)
