import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { PI } from '../../../../math/src/wgsl/constants.ts'
import { fastAcos, fastAtan } from '../../../../math/src/wgsl/geometry.ts'
import { edgeWeight } from '../../../../math/src/wgsl/youngHistory.ts'
import { REFLECTION_SURFACES_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../lighting/reflections/texelWgsl.ts'

/**
 * WHAT A NEIGHBOUR OF A REFLECTING PIXEL WEIGHS ON ITS SURFACE, the one law of the reflections' spatial reads — the last filter's taps
 * (`bilateralTop`) and the rays a restarted history measures its noise on (`temporalRaysSpread`):
 * - `reflectionLobeHalfAngle`: the half angle of a lobe of roughness `rough` past which a neighbour's normal weighs nothing, the angle
 *   whose tangent is the lobe's (`reflectionLobeTangent`) plus 0.01 radian, four times as wide as the history is `share` young, held
 *   between 0.01 radian and a right angle;
 * - `reflectionNeighbourEdge`: what the neighbour at `tap` of the surface `layer` weighs on the plane of the pixel at `P`, of normal `N`
 *   and linear depth `depth`: none where it holds no surface's normal (the front surface absent there this image), else its edge
 *   (`edgeWeight`) — its distance from the pixel's plane over the depth, by the depth weight's scale (`ReflectionView.reach.w`), and the
 *   angle between the two normals over `halfAngle`, read to within 0.009 radian (`fastAcos`). Nothing across a surface's edge.
 */
export const REFLECTION_NEIGHBOUR_EDGE_WGSL = wgslBlock(
  'REFLECTION_NEIGHBOUR_EDGE_WGSL',
  [REFLECTION_SURFACES_WGSL, REFLECTION_TEXEL_WGSL, PI, fastAcos, fastAtan, edgeWeight],
  `fn reflectionLobeHalfAngle(rough:f32,share:f32)->f32{
 return clamp((fastAtan(reflectionLobeTangent(rough))+0.01)*mix(1.0,4.0,share),0.01,0.5*PI);
}
fn reflectionNeighbourEdge(tap:vec2i,layer:u32,P:vec3f,N:vec3f,depth:f32,halfAngle:f32)->f32{
 let normal=surfaceNormalAt(tap).xyz;
 if(!(dot(normal,normal)>0.0)){return 0.0;}
 let off=abs(dot(surfacePointAt(layer,tap)-P,N))/depth;
 let angle=fastAcos(saturate(dot(N,normalize(normal))));
 return edgeWeight(-reflectionView.reach.w,off,1.0-saturate(angle/halfAngle));
}`,
)
