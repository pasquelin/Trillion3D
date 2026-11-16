import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { ndcToPixel } from '../../../../../math/src/wgsl/projection.ts'
import { STILL_PAST_WGSL } from './vectorsWgsl.ts'

/** The scale of the plane test of a point of the last image (`exp2(scale · (distance / depth)²)`) and the weight over which it stands
 *  on a plane. */
const PLANE_SCALE = -10000
const PLANE_MIN_WEIGHT = 0.1

/** Whether the point `Q` of the last image stands on the plane of the point `P` of normal `N`, at the view depth `depth`
 *  (`spOnPlane`): its distance from that plane, over the depth, weighs `exp2(-10000 · (distance / depth)²)` over a tenth — about
 *  1.8 % of the depth. What a probe's history (`probeFilterWgsl.ts`) and the surface a uniform probe stays on (`placeWgsl.ts`) are told by. */
export const SP_ON_PLANE = wgslBlock(
  'SP_ON_PLANE',
  [],
  `const SP_FILTER_PLANE_SCALE:f32=${PLANE_SCALE};
const SP_FILTER_MIN_WEIGHT:f32=${PLANE_MIN_WEIGHT};
fn spOnPlane(Q:vec3f,P:vec3f,N:vec3f,depth:f32)->bool{
 let away=abs(dot(Q,N)-dot(P,N))/depth;
 return exp2(SP_FILTER_PLANE_SCALE*away*away)>SP_FILTER_MIN_WEIGHT;
}`,
)

/**
 * WHERE A PROBE STOOD IN THE LAST IMAGE, among the last image's uniform probes: `spHistoryTile` is where the point of `probe`, standing on
 * pixel `pixel`, stood in the last image, in the tiles of that image's jitter (`xy`: the four uniform probes round it are the one at its
 * floor and the three after it), `z` one; none where it stood off that image or behind its eye. The point goes there by its own motion
 * (`spMotionOf`), or, still, by the camera's alone, the change of sub-pixel jitter between the two images taken out (`stillPast`).
 * `spHistoryNeighbour` is the last image's uniform probe `i` of the four round it, held in its grid. What the temporal filter of the probes
 * reads its history by (`probeFilterWgsl.ts`). A program that names it declares the surfaces' vectors (`spVectors`).
 */
export const SP_HISTORY_TILE = wgslBlock(
  'SP_HISTORY_TILE',
  [ndcToPixel, STILL_PAST_WGSL],
  `fn spHistoryTile(probe:SpProbe,pixel:vec2u)->vec3f{
 let clip=reflectionView.radianceViewProj*vec4f(probe.P,1.0);
 let size=reflectionView.radiance.xy;
 if(clip.w<=0.0){return vec3f(0.0);}
 let px=ndcToPixel(spMotionOf(vec2i(pixel),probe.P,stillPast(clip)).ndc,size);
 if(any(px<vec2f(0.0))||any(px>size)){return vec3f(0.0);}
 return vec3f((px-vec2f(0.5)-vec2f(spTileJitter(sp.mode.y)))/f32(sp.size.z),1.0);
}
fn spHistoryNeighbour(at:vec2f,i:u32)->vec2u{
 return vec2u(clamp(at+vec2f(f32(i&1u),f32(i>>1u)),vec2f(0.0),vec2f(sp.grid.xy-vec2u(1u))));
}`,
)
