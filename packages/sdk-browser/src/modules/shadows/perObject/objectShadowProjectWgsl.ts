import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { FLOAT32_MAX, TWO_PI } from '../../../../../math/src/wgsl/constants.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { transformHalfExtent } from '../../../../../math/src/wgsl/geometry.ts'
import { viewDepthOfDevice } from '../../../../../math/src/wgsl/projection.ts'
import { bilinear1, clampToExtent } from '../../../../../math/src/wgsl/sampling.ts'
import { workgroupSumLoop } from '../../../gpu/core/workgroupSumWgsl.ts'
import { hizDepthWgsl } from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import { VSM_SUN_MASK_FORMAT } from '../../../lighting/shadows/vsm/projection/maskFormat.ts'

/**
 * THE PROJECTION OF THE TRANSLUCENT OBJECT SHADOWS: where a light's shadow is projected onto the opaque surfaces, each subject of the light is
 * read back. The pixel's place in the world (from the scene depth) is carried into the subject's light frame (`Subject.clip`); inside the
 * subject's rectangle the two coefficient layers of its atlas give the density the translucent casters add along the ray to the light up to the
 * pixel's depth (a Fourier series of the opacity, its high terms damped against ringing), and the transmission is the exponential of minus that
 * density, read at the four texels round the pixel's place and weighed bilinearly. The shadow fades with the subject's own fade and, for a sun,
 * past the end of the subject's depth range; the subjects of a light combine by their minimum. The depth the casters were drawn at is the
 * normalized distance from the light, 0 at the subject's near end. A light's subjects are read in one draw, whatever atlas each lies in.
 *
 * A sun's pass reads every pixel of the image, so that its cost would grow with the pixels times the subjects: each tile of `TILE_SIDE` x `TILE_SIDE`
 * pixels first bounds the places its pixels see, its invocations share the subjects out and keep those whose rectangle, depth range and fade that
 * box can meet, and its pixels read only those. A tile that keeps more than `TILE_SUBJECTS` reads them all, and a tile that keeps none leaves the
 * mask as it is. A sun's frame is affine: the box is carried whole, its centre and its half extents through the absolute of the matrix.
 */

export const OBJECT_SHADOW_PROJECT_BINDINGS = {
  params: 0,
  subjects: 1,
  coefficients: 2,
  depth: 5,
  sunMask: 8,
} as const

/** Words of the per-draw uniform: the clip-to-view matrix, the view-to-world rotation, the viewport, the depth terms and the subject range. */
export const OBJECT_SHADOW_PARAM_FLOATS = 16 + 16 + 4 + 4 + 4
/** Words of one subject's record: the clip matrix, the offset into the light's translated space and the layer of its atlas's cosines, the rectangle's scale and offset, the depth terms, the interior. */
export const OBJECT_SHADOW_SUBJECT_FLOATS = 16 + 4 + 4 + 4 + 4
/** The side, in pixels, of a tile of the suns' pass: a workgroup. */
export const TILE_SIDE = 16
/** The most subjects a tile of the suns' pass keeps a list of, one an invocation; one that meets more reads the light's every subject. */
const TILE_SUBJECTS = TILE_SIDE * TILE_SIDE

const B = OBJECT_SHADOW_PROJECT_BINDINGS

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

const CORE = wgslBlock(
  'OBJECT_SHADOW_PROJECT_WGSL',
  [
    OBJECT_SHADOW_SERIES_WGSL,
    viewDepthOfDevice,
    hizDepthWgsl(0, B.depth),
    bilinear1,
    clampToExtent,
  ],
  `
struct ObjectShadowParams{
 clipToView:mat4x4f,
 viewToWorld:mat4x4f,
 viewport:vec4f,
 depthTerms:vec4f,
 range:vec4f,
}
struct ObjectShadowSubject{
 clip:mat4x4f,
 origin:vec4f,
 tile:vec4f,
 depth:vec4f,
 interior:vec4f,
}
@group(0) @binding(${B.params}) var<uniform> shadowParams:ObjectShadowParams;
@group(0) @binding(${B.subjects}) var<storage,read> shadowSubjects:array<ObjectShadowSubject>;
// The atlases' coefficient layers: atlas a at layers 2a (the cosines) and 2a+1 (the sines).
@group(0) @binding(${B.coefficients}) var coefficients:texture_2d_array<f32>;
fn objectShadowNdc(pixel:vec2f)->vec2f{
 let v=shadowParams.viewport;
 return vec2f(2.0*(pixel.x-v.x)/v.z-1.0,1.0-2.0*(pixel.y-v.y)/v.w);
}
fn objectShadowViewXY(ndc:vec2f,depth:f32)->vec2f{
 let p=shadowParams.clipToView*vec4f(ndc,0.5,1.0);
 if(shadowParams.range.w<0.5){return p.xy/p.w;}
 let v=p.xyz/p.w;
 return v.xy/(-v.z)*depth;
}
// The surface's offset from the eye at the pixel, in centimetres, w 1; all 0 where the pixel holds no surface.
fn objectShadowRelative(pixel:vec2f)->vec4f{
 let z=hizOpaqueDepth(vec2i(pixel));
 // Reverse depth: a pixel that holds no surface reads 0.
 if(z<=0.0){return vec4f(0.0);}
 let depth=viewDepthOfDevice(shadowParams.depthTerms,z);
 let view=vec4f(objectShadowViewXY(objectShadowNdc(pixel),depth),-depth,0.0);
 return vec4f((shadowParams.viewToWorld*view).xyz*100.0,1.0);
}
// The place in a subject's atlas of a point of its clip space.
fn objectShadowTileUv(s:ObjectShadowSubject,ndc:vec2f)->vec2f{
 return vec2f(ndc.x*s.tile.x+s.tile.z,-ndc.y*s.tile.y+s.tile.w);
}
// The light the casters let through at a texel of the atlas whose cosines lie at layer, for the terms of a depth.
fn objectShadowTexel(p:vec2i,side:vec2i,layer:i32,b:ObjectShadowBasis)->f32{
 let texel=clampToExtent(p,side);
 let density=objectShadowSeriesOf(textureLoad(coefficients,texel,layer,0),textureLoad(coefficients,texel,layer+1,0),b);
 return clamp(exp(-density),0.0,1.0);
}
// The light let through at uv of an atlas: the four texels round it weighed bilinearly. A caster's edge is drawn whole or not at all in a texel,
// and the exponential of a density read between texels would step at it: the light read at the texels and weighed fades over one texel.
fn objectShadowTransmission(uv:vec2f,layer:i32,depth:f32)->f32{
 let side=vec2i(textureDimensions(coefficients));
 let at=uv*vec2f(side)-0.5;
 let base=vec2i(floor(at));
 let b=objectShadowBasis(depth);
 return bilinear1(
  objectShadowTexel(base,side,layer,b),
  objectShadowTexel(base+vec2i(1,0),side,layer,b),
  objectShadowTexel(base+vec2i(0,1),side,layer,b),
  objectShadowTexel(base+vec2i(1,1),side,layer,b),
  fract(at),
 );
}
// The visibility through one subject of the surface at the eye's offset relative: 1 outside its rectangle, in front of its casters
// (the density there is none) or past its fade.
fn objectShadowThrough(s:ObjectShadowSubject,relative:vec3f)->f32{
 let c=s.clip*vec4f(relative+s.origin.xyz,1.0);
 if(c.w<=0.0){return 1.0;}
 let uv=objectShadowTileUv(s,c.xy/c.w);
 if(any(uv<s.interior.xy)||any(uv>s.interior.zw)){return 1.0;}
 let shadowZ=1.0-c.z*s.depth.x;
 let weight=s.depth.y*(1.0-saturate((shadowZ-s.depth.z)*s.depth.w));
 if(shadowZ<=0.0||weight<=0.0){return 1.0;}
 return mix(1.0,objectShadowTransmission(uv,i32(s.origin.w),saturate(shadowZ)),weight);
}
// The visibility of the surface at the pixel against every subject of the draw: 1 unshadowed.
fn objectShadowVisibility(pixel:vec2f)->f32{
 let relative=objectShadowRelative(pixel);
 if(relative.w==0.0){return 1.0;}
 var visibility=1.0;
 let first=u32(shadowParams.range.x);
 for(var k=0u;k<u32(shadowParams.range.y);k++){
  visibility=min(visibility,objectShadowThrough(shadowSubjects[first+k],relative.xyz));
 }
 return visibility;
}`,
)

const LOCAL_WGSL = wgslBlock(
  'OBJECT_SHADOW_PROJECT_LOCAL_WGSL',
  [CORE],
  `
@vertex
fn objectShadowVertex(@builtin(vertex_index) corner:u32)->@builtin(position) vec4f{
 var quad=array<vec2f,3>(vec2f(-1.0,-1.0),vec2f(3.0,-1.0),vec2f(-1.0,3.0));
 return vec4f(quad[corner],0.0,1.0);
}
// A light's layer holds the square root of its visibility in every channel; the draw takes the minimum.
@fragment
fn objectShadowFragment(@builtin(position) position:vec4f)->@location(0) vec4f{
 return vec4f(sqrt(objectShadowVisibility(position.xy)));
}`,
)

const SUN_WGSL = wgslBlock(
  'OBJECT_SHADOW_PROJECT_SUN_WGSL',
  [CORE, FLOAT32_MAX, transformHalfExtent],
  `
@group(0) @binding(${B.sunMask}) var sunMask:texture_storage_2d_array<${VSM_SUN_MASK_FORMAT},read_write>;
const TILE_SUBJECTS=${TILE_SUBJECTS}u;
const TILE_LANES=${TILE_SIDE * TILE_SIDE}u;
var<workgroup> tileLow:array<vec3f,TILE_LANES>;
var<workgroup> tileHigh:array<vec3f,TILE_LANES>;
var<workgroup> tileSubjects:array<u32,TILE_SUBJECTS>;
var<workgroup> tileCount:atomic<u32>;
// Whether a sun's subject can shadow a place of the box from low to high (offsets from the eye, centimetres): the box carried into its light
// frame, which is affine (its centre carried, its half extents through the absolute of the matrix; w is 1), meets its rectangle, reaches past
// its near end and comes before its shadow has faded out.
fn objectShadowMeets(s:ObjectShadowSubject,low:vec3f,high:vec3f)->bool{
 if(s.depth.y<=0.0){return false;}
 let c=s.clip*vec4f((low+high)*0.5+s.origin.xyz,1.0);
 let e=transformHalfExtent(s.clip,(high-low)*0.5);
 let uv=objectShadowTileUv(s,c.xy);
 let uvHalf=e.xy*s.tile.xy;
 let zLow=1.0-(c.z+e.z)*s.depth.x;
 let zHigh=1.0-(c.z-e.z)*s.depth.x;
 if(any(uv+uvHalf<s.interior.xy)||any(uv-uvHalf>s.interior.zw)||zHigh<=0.0){return false;}
 // Past the fade's end the subject lets everything through.
 return s.depth.w<=0.0||zLow<s.depth.z+1.0/s.depth.w;
}
@compute @workgroup_size(${TILE_SIDE},${TILE_SIDE},1)
fn objectShadowSun(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) lane:u32){
 let size=textureDimensions(sunMask);
 let inside=all(id.xy<size);
 var relative=vec4f(0.0);
 if(inside){relative=objectShadowRelative(vec2f(id.xy)+vec2f(0.5));}
 // The box of the places the tile's pixels see; a pixel with no surface widens nothing.
 let seen=relative.w>0.0;
 tileLow[lane]=select(vec3f(FLOAT32_MAX),relative.xyz,seen);
 tileHigh[lane]=select(vec3f(-FLOAT32_MAX),relative.xyz,seen);
 if(lane==0u){atomicStore(&tileCount,0u);}
 ${workgroupSumLoop(TILE_SIDE * TILE_SIDE, 'tileLow[lane]=min(tileLow[lane],tileLow[lane+stride]);tileHigh[lane]=max(tileHigh[lane],tileHigh[lane+stride]);')}
 let low=tileLow[0];
 let high=tileHigh[0];
 let first=u32(shadowParams.range.x);
 let count=u32(shadowParams.range.y);
 // The subjects shared out among the tile's invocations, the ones the box meets kept.
 if(all(low<=high)){
  for(var k=lane;k<count;k+=TILE_LANES){
   if(objectShadowMeets(shadowSubjects[first+k],low,high)){
    let at=atomicAdd(&tileCount,1u);
    if(at<TILE_SUBJECTS){tileSubjects[at]=first+k;}
   }
  }
 }
 workgroupBarrier();
 let kept=atomicLoad(&tileCount);
 if(!seen||kept==0u){return;}
 var shadow=1.0;
 if(kept>TILE_SUBJECTS){
  for(var k=0u;k<count;k++){shadow=min(shadow,objectShadowThrough(shadowSubjects[first+k],relative.xyz));}
 }else{
  for(var k=0u;k<kept;k++){shadow=min(shadow,objectShadowThrough(shadowSubjects[tileSubjects[k]],relative.xyz));}
 }
 let layer=i32(shadowParams.range.z);
 let held=textureLoad(sunMask,id.xy,layer).x;
 if(shadow<held){textureStore(sunMask,id.xy,layer,vec4f(shadow,0.0,0.0,0.0));}
}`,
)

/** The program that projects a local light's subjects into its layer of the per-light mask. */
export const objectShadowLocalShader = () => wgslProgram('', [LOCAL_WGSL])
/** The program that projects a sun's subjects into its layer of the suns' mask. */
export const objectShadowSunShader = () => wgslProgram('', [SUN_WGSL])
