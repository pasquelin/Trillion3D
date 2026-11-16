import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { REFLECTION_SIDE } from '../../lighting/reflections/constants.ts'
import { REFLECTION_TRACE_BINDINGS as B } from '../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTION_SURFACES_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../lighting/reflections/texelWgsl.ts'
import { YCOCG_WGSL } from '../../post/taa/ycocgWgsl.ts'
import { REFLECTION_FRESH_IN_WGSL } from '../../lighting/reflections/resolveWgsl.ts'
import { REFLECTION_NEIGHBOUR_EDGE_WGSL } from './neighbourEdgeWgsl.ts'

/** The border of the resolved pixels a tile of the accumulation stages around its own, the
 *  neighbourhood's reach (a 5 × 5 window's half), and the side of what it stages. */
export const TEMPORAL_BORDER = 2
const SHARED = REFLECTION_SIDE + 2 * TEMPORAL_BORDER

/**
 * THE NEIGHBOURHOOD of the temporal accumulation (`REFLECTION_TEMPORAL_WGSL`): the tile's resolved pixels (`temporalIn`,
 * `resolveWgsl.ts`) and a border of two staged once in workgroup memory, denoised and in YCoCg, as halves (two `pack2x16float`
 * words), corners and pixels past the viewport left out; a pixel's window, 5 × 5 but its corners, its own resolved value weighing
 * one, gives their mean, the centre, and `clampScale` standard deviations, the extent, and the least and the most of the 3 × 3 round
 * it, its own included; and whether a pixel of that window weighed a ray that went through a place a mover left (`temporalLeftAround`).
 */
export const REFLECTION_TEMPORAL_WINDOW_WGSL = wgslBlock(
  'REFLECTION_TEMPORAL_WINDOW_WGSL',
  [
    REFLECTION_SURFACES_WGSL,
    REFLECTION_TEXEL_WGSL,
    YCOCG_WGSL,
    REFLECTION_FRESH_IN_WGSL,
    REFLECTION_NEIGHBOUR_EDGE_WGSL,
  ],
  `@group(0) @binding(${B.temporalIn}) var temporalIn:texture_2d<u32>;
/** The tile's resolved pixels and their border, denoised, in YCoCg, their weight in \`w\`, as halves; in the luminance's sign, which no
 *  light sets, whether the pixel weighed a ray that went through a place a mover left (\`resolvedLeft\`). */
var<workgroup> temporalShared:array<vec2u,${SHARED * SHARED}>;
fn temporalShare(s:vec2i)->vec4f{
 let p=temporalShared[u32(s.y)*${SHARED}u+u32(s.x)];
 return vec4f(unpack2x16float(p.x&~REFLECTION_RESOLVED_LEFT),unpack2x16float(p.y));
}
/** Whether a resolved pixel of the window round the pixel of the tile \`local\` — 5 × 5 but its corners, its own included — weighed a ray
 *  that went through a place a mover left this image: the rays of the neighbourhood the clamp reads, so that a lobe's tail, which one
 *  pixel's few rays cross by chance, is told by its neighbours' many (\`temporalPixel\`). */
fn temporalLeftAround(local:vec2u)->bool{
 for(var k=0;k<25;k++){
  if(k==0||k==4||k==20||k==24){continue;}
  let s=vec2i(local)+vec2i(${TEMPORAL_BORDER})+vec2i(k%5-2,k/5-2);
  if((temporalShared[u32(s.y)*${SHARED}u+u32(s.x)].x&REFLECTION_RESOLVED_LEFT)!=0u){return true;}
 }
 return false;
}
/** Stages the resolved pixels of the tile at pixel \`origin\` and their border, thread \`lane\`'s share,
 *  a fixed count of turns: the window's corners and the pixels past the viewport weigh nothing. */
fn temporalStage(origin:vec2i,lane:u32){
 let size=vec2i(reflectionViewport());
 for(var turn=0u;turn<${ceilDiv(SHARED * SHARED, REFLECTION_SIDE * REFLECTION_SIDE)}u;turn++){
  let i=lane+turn*${REFLECTION_SIDE * REFLECTION_SIDE}u;
  if(i<${SHARED * SHARED}u){
   let s=vec2i(i32(i%${SHARED}u),i32(i/${SHARED}u));
   let at=origin+s-vec2i(${TEMPORAL_BORDER});
   let corner=(s.x==0||s.x==${SHARED - 1})&&(s.y==0||s.y==${SHARED - 1});
   var v=vec4f(0.0);
   var left=0u;
   if(!corner&&all(at>=vec2i(0))&&all(at<size)){
    let t=textureLoad(temporalIn,at,0).xy;
    if(freshValid(t)){v=vec4f(toYcocg(reflectionDenoised(texelRadiance(t))),1.0);left=t.x&REFLECTION_RESOLVED_LEFT;}
   }
   temporalShared[i]=vec2u(pack2x16float(v.xy)|left,pack2x16float(v.zw));
  }
 }
}
/** A window of the neighbourhood around the pixel of the tile \`local\` whose own
 *  value is \`centre\`: its mean, the centre, its extent, and the least and the most of the 3 × 3 round it that hold a value, its own
 *  included (\`low\`, \`high\`), in YCoCg. */
struct TemporalWindow{centre:vec3f,extent:vec3f,low:vec3f,high:vec3f,}
fn temporalWindow(local:vec2u,centre:vec3f)->TemporalWindow{
 var sum=centre;
 var square=centre*centre;
 var n=1.0;
 var low=centre;
 var high=centre;
 for(var k=0;k<25;k++){
  let o=vec2i(k%5-2,k/5-2);
  if((abs(o.x)==2&&abs(o.y)==2)||all(o==vec2i(0))){continue;}
  let v=temporalShare(vec2i(local)+vec2i(${TEMPORAL_BORDER})+o);
  sum+=v.xyz;
  square+=v.xyz*v.xyz;
  n+=v.w;
  if(all(abs(o)<=vec2i(1))&&v.w>0.5){low=min(low,v.xyz);high=max(high,v.xyz);}
 }
 let m=sum/n;
 return TemporalWindow(m,reflectionView.denoise.y*sqrt(max(square/n-m*m,vec3f(0.0))),low,high);
}
/** The spread of the light this image's rays round the pixel at \`coord\` brought (\`freshIn\`), on its surface \`layer\` — its point \`P\`, its
 *  lobe of roughness \`rough\` —, the mean square of their luminances' distance from their mean in the denoiser's space, which a restart's
 *  second moment adds to its light's square (\`temporalPixel\`): the rays of the 3 × 3 blocks round its own, each traced
 *  from its block's picked pixel (\`reflectionPickedPixel\`) and weighed by that pixel's edge on the pixel's surface
 *  (\`reflectionNeighbourEdge\`, at the young filter's half angle): nothing across an edge. Each block casts its own ray, drawn apart from
 *  its neighbours', so their spread is one ray's noise: never under the noise of the resolved light, which weighs one ray or several —
 *  where the resolved pixels share their rays, the spread of the window's own (\`temporalWindow\`'s extent) lies far under it. None where
 *  one ray alone weighs. What a history that restarts holds of its own noise before its images tell it (\`temporalPixel\`). */
fn temporalRaysSpread(coord:vec2i,layer:u32,P:vec3f,rough:f32)->f32{
 let N=normalize(surfaceNormalAt(coord).xyz);
 let depth=surfaceLinearDepth(P);
 let halfAngle=reflectionLobeHalfAngle(rough,1.0);
 let block=vec2i(reflectionBlock());
 let last=(vec2i(reflectionViewport())-vec2i(1))/block;
 let own=coord/block;
 var sum=0.0;
 var square=0.0;
 var total=0.0;
 for(var k=0;k<9;k++){
  let g=own+vec2i(k%3-1,k/3-1);
  if(any(g<vec2i(0))||any(g>last)){continue;}
  let t=textureLoad(freshIn,g,0).xy;
  if(!freshValid(t)){continue;}
  let w=reflectionNeighbourEdge(vec2i(reflectionPickedPixel(vec2u(g))),layer,P,N,depth,halfAngle);
  if(!(w>0.0)){continue;}
  let l=luminance(reflectionDenoised(texelRadiance(t)));
  sum+=w*l;
  square+=w*l*l;
  total+=w;
 }
 if(!(total>0.0)){return 0.0;}
 let mean=sum/total;
 return max(square/total-mean*mean,0.0);
}`,
)
