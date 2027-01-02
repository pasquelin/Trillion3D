import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { WAVE_TERMS } from '../../../geometry/cluster/waveTermsWgsl.ts'
import { WAVE_FLOATS } from '../../deformation/engine.ts'
import {
  CAUSTIC_DRAW_BINDINGS as D,
  CAUSTIC_DRAW_WORDS,
  CAUSTIC_REACH_AT as R,
  CAUSTIC_REACH_BINDINGS as B,
  CAUSTIC_REACH_KEPT,
  CAUSTIC_REACH_STEP,
  CAUSTIC_REACH_WORDS,
  CAUSTIC_ROW_VERTICES,
  CAUSTIC_WINDOW_VERTEX,
  CAUSTIC_MAP_SIDE,
  CAUSTIC_QUADS,
  CAUSTIC_SLICES,
  CAUSTIC_WINDOWS,
  WATER_INDEX,
} from './layout.ts'
import { RIPPLE_RATIO, RIPPLE_SIDE } from '../ripples/layout.ts'
import { RIPPLE_SLOPE_WGSL } from '../ripples/ripplesWgsl.ts'
import { causticMapWgsl, causticPlaceWgsl } from './causticsReadWgsl.ts'

const N = CAUSTIC_SLICES.length

/** The slope the ripples add at the point at of window layer's surface: the images the water's fragments read, at the level whose
 *  texel is a quad of the grid: what is left of them is as fine as the grid draws without a facet. */
const CAUSTIC_RIPPLES_WGSL = wgslBlock(
  'CAUSTIC_RIPPLES_WGSL',
  [causticMapWgsl(D.map), RIPPLE_SLOPE_WGSL],
  `@group(0) @binding(${D.images}) var rippleImages:texture_2d_array<f32>;
@group(0) @binding(${D.sampler}) var rippleSampler:sampler;
fn causticRipple(layer:u32,at:vec2f)->vec2f{
 let p=rippleFrames(at)*causticMap.perMetre+causticMap.slide;
 let level=log2(causticMap.windows[layer].w*causticMap.perMetre*${wgslF32(RIPPLE_SIDE / CAUSTIC_QUADS)});
 let near=textureSampleLevel(rippleImages,rippleSampler,p.xy,0,level).xy;
 let wide=textureSampleLevel(rippleImages,rippleSampler,p.zw,1,level${wgslF32(Math.log2(RIPPLE_RATIO))}).xy;
 return rippleSlope(near,wide)*causticMap.strength;
}`,
)

/**
 * THE DRAW OF THE MAP. Each vertex of a flat grid is a point of the rest surface: the waves carry it (`WAVE_TERMS`, the
 * formula the physics and the drawn surface read), the sun's ray is refracted at its normal and followed down to the
 * slice's depth. The light a triangle brings is what its surface catches of the sun — its area seen from the sun, carried
 * back to the rest plane along the sun's rays —, over the area it falls on: summed by the additive blend, the light is only
 * moved. An instance is a row of the grid, a strip, for a slice the image shows (`reach`). With `ripples`, the normal is
 * the one the water's fragments show, turned by the fine ripples.
 */
const causticDrawWgsl = (ripples: boolean) =>
  wgslBlock(
    `causticDrawWgsl(${ripples})`,
    [ripples ? CAUSTIC_RIPPLES_WGSL : causticMapWgsl(D.map)],
    `@group(0) @binding(${D.waves}) var<storage,read> positions:array<f32>;
@group(0) @binding(${D.reach}) var<storage,read> causticReach:array<u32,${CAUSTIC_REACH_WORDS}>;
/** Where the light that meets the rest point at falls at depth, in the map's coordinates (xy), and the point of the
 *  rest plane the same light would have crossed (zw); through the waves window layer draws. */
fn causticLanding(layer:u32,at:vec2f,depth:f32)->vec4f{
 let p=vec3f(at.x,0.0,at.y);
 var d=vec3f(0.0);
 var n=vec3f(0.0,1.0,0.0);
 for(var i=0u;i<causticMap.waves;i++){
  let b=(layer*causticMap.waves+i)*${WAVE_FLOATS}u;
  ${WAVE_TERMS}
 }
 let sun=causticMap.sun.xyz;
 let ray=refract(sun,${ripples ? 'rippledNormal(normalize(n),causticRipple(layer,at+d.xz))' : 'normalize(n)'},${1 / WATER_INDEX});
 let place=at+d.xz;
 let fall=max(depth+d.y,0.0)/max(-ray.y,0.05);
 return vec4f(place+ray.xz*fall-causticMap.shear*depth,place-sun.xz*(d.y/sun.y));
}
struct CausticVertex{@builtin(position) position:vec4f,@location(0) source:vec2f,@location(1) @interpolate(flat) slice:u32,}
@vertex fn vsCaustic(@builtin(vertex_index) vertex:u32,@builtin(instance_index) instance:u32)->CausticVertex{
 let layer=vertex/${CAUSTIC_WINDOW_VERTEX}u;
 let along=vertex%${CAUSTIC_WINDOW_VERTEX}u;
 let slice=causticReach[${R.slices}u+layer*${N}u+instance/${CAUSTIC_QUADS}u];
 let window=causticMap.windows[layer];
 let cell=vec2f(f32(along/2u),f32(instance%${CAUSTIC_QUADS}u+along%2u))/${CAUSTIC_QUADS}.0;
 let landing=causticLanding(layer,window.xy+(cell-vec2f(0.5))*window.w,causticMap.slices[slice]);
 let across=(landing.xy-window.xy)*2.0/window.z;
 // The source in texels of the window: its area a pixel is then the light's concentration.
 return CausticVertex(vec4f(across.x,-across.y,0.5,1.0),landing.zw*(${CAUSTIC_MAP_SIDE}.0/window.z),slice);
}
@fragment fn fsCaustic(in:CausticVertex)->@location(0) vec4f{
 let across=dpdx(in.source);
 let down=dpdy(in.source);
 // Held under the half float's range: a triangle seen edge on has no width.
 let light=min(abs(across.x*down.y-across.y*down.x),256.0);
 return light*vec4f(vec4u(in.slice)==vec4u(0u,1u,2u,3u));
}`,
  )

/** The view an image's floor is read from, its depth and where each of its pixels lies. */
const CAUSTIC_PIXEL_WGSL = wgslBlock(
  'CAUSTIC_PIXEL_WGSL',
  [causticPlaceWgsl(B.map, B.view)],
  `@group(0) @binding(${B.depth}) var causticDepth:texture_depth_2d;
/** The point pixel shows, from the eye (xyz), and whether it shows one (w): the background has none. */
fn causticPoint(pixel:vec2u)->vec4f{
 let z=textureLoad(causticDepth,pixel,0);
 // Reversed depth: 0 is the background.
 if(z<=0.0){return vec4f(0.0);}
 let across=(vec2f(pixel)+vec2f(0.5))/causticView.size*2.0-vec2f(1.0);
 let point=causticView.toScene*vec4f(across.x,-across.y,z,1.0);
 return vec4f(point.xyz/point.w,1.0);
}`,
)

/**
 * WHAT AN IMAGE SHOWS OF THE MAP (`reach`). One pixel of each square of 8 by 8, another at each image, marks the slices its floor lies
 * between and the window it reads; the draws are then made of those alone, each kept for the images the square takes to be read
 * whole twice (`CAUSTIC_REACH_KEPT`): what a single pixel shows does not blink. A pool of one depth draws two slices of the near window out of eight. A
 * floor between two marks whose slice was not drawn reads even light there (`causticWindow`).
 */
const CAUSTIC_REACH_WGSL = wgslBlock(
  'CAUSTIC_REACH_WGSL',
  [CAUSTIC_PIXEL_WGSL],
  `@group(0) @binding(${B.reach}) var<storage,read_write> causticReach:array<atomic<u32>,${CAUSTIC_REACH_WORDS}>;
/** The pixel of a square the image of count turn reads: every one once a round, neighbours far apart in time. */
fn causticTurn(turn:u32)->vec2u{
 let at=(turn*37u)%${CAUSTIC_REACH_STEP ** 2}u;
 return vec2u(at%${CAUSTIC_REACH_STEP}u,at/${CAUSTIC_REACH_STEP}u);
}
@compute @workgroup_size(8,8,1) fn csCausticMark(@builtin(global_invocation_id) id:vec3u){
 let pixel=causticView.rect.xy+id.xy*${CAUSTIC_REACH_STEP}u+causticTurn(atomicLoad(&causticReach[${R.turn}u]));
 if(any(pixel>=causticView.rect.zw)){return;}
 let point=causticPoint(pixel);
 let depth=select(0.0,causticDepthOf(point.xyz),point.w>0.0);
 if(depth<=0.0){return;}
 let bits=dot(vec4u(causticWeights(depth)>vec4f(0.0)),vec4u(1u,2u,4u,8u));
 let at=causticAt(point.xyz,depth);
 let near=causticInside(0u,at);
 if(near>0.0){atomicOr(&causticReach[${R.used}u],bits);}
 if(near<1.0&&causticInside(1u,at)>0.0){atomicOr(&causticReach[${R.used + 1}u],bits);}
}
@compute @workgroup_size(1) fn csCausticList(){
 atomicStore(&causticReach[${R.turn}u],atomicLoad(&causticReach[${R.turn}u])+1u);
 for(var layer=0u;layer<${CAUSTIC_WINDOWS}u;layer++){
  let marked=atomicLoad(&causticReach[${R.used}u+layer]);
  var used=0u;
  var count=0u;
  for(var slice=0u;slice<${N}u;slice++){
   let at=${R.kept}u+layer*${N}u+slice;
   let kept=select(max(atomicLoad(&causticReach[at]),1u)-1u,${CAUSTIC_REACH_KEPT}u,((marked>>slice)&1u)==1u);
   atomicStore(&causticReach[at],kept);
   if(kept==0u){continue;}
   used=used|(1u<<slice);
   atomicStore(&causticReach[${R.slices}u+layer*${N}u+count],slice);
   count++;
  }
  atomicStore(&causticReach[${R.used}u+layer],used);
  let draw=layer*${CAUSTIC_DRAW_WORDS}u;
  atomicStore(&causticReach[draw],${CAUSTIC_ROW_VERTICES}u);
  atomicStore(&causticReach[draw+1u],count*${CAUSTIC_QUADS}u);
  atomicStore(&causticReach[draw+2u],layer*${CAUSTIC_WINDOW_VERTEX}u);
  atomicStore(&causticReach[draw+3u],0u);
 }
}`,
)

/** The draw of the map; with `ripples`, the fine ripples added to the waves. */
export const causticDrawShader = (ripples = false) => wgslModule(causticDrawWgsl(ripples))
export const causticReachShader = () => wgslModule(CAUSTIC_REACH_WGSL)
