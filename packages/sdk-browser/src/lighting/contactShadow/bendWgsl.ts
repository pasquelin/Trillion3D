import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { pixelToNdc } from '../../../../math/src/wgsl/projection.ts'
import { fieldLayout } from '../../gpu/core/fieldLayout.ts'
import { vsmViewDepthOfDeviceZ } from '../shadows/vsm/projection/projectionDataWgsl.ts'
import { BEND_WAVE } from './bendDispatches.ts'
import { CONTACT_REACH, SURFACE_EDGE, contactFade } from './contactMarchWgsl.ts'
import { hitCastsContactShadow } from './contactShadowWgsl.ts'

/** The most steps a pixel's ray reads along its line: a ray longer on the screen is cut there, its far end faded as any ray's. */
const BEND_MOST_STEPS = 8 * BEND_WAVE
/** The entries of the line a workgroup holds at once: two wavefronts, the one its rays start in and the next. */
const HELD = 2 * BEND_WAVE
/** A ray constant past every ray, for an entry that stops none. */
const NONE = 1e30

/**
 * THE KERNEL'S UNIFORM, one a dispatch: `light` the light's coordinate (`BendDispatchList.light`); `wave` the wavefront offset of the
 * dispatch (x, y, pixels) and the depth's size; `tune` the surface thickness (a share of a surface's depth) in `x`, the light's ray as
 * the lit passes fold it (its `contactGi.x`: a share of the screen's height, or metres where negative) in `y` and the clip w of the
 * light in `z` (`BendDispatchList.clipW`); `intensity` the casting and non-casting intensities of the light, the depth where the fade
 * begins (metres) and the reciprocal of its length; `depthWords` the words that turn a device depth into a view depth
 * (`vsmWriteDepthFromDeviceZ`); `source` the light in the world — its position (`w` 1) or the unit direction toward it (`w` 0); `camera`
 * the camera as one homogeneous point (`EngineCamera.viewPoint`) and `contact` its forward axis and the tangent of half its field
 * (`View.contact`), what the lit passes' rays take their length by; `inverseViewProjection` the inverse of the matrix the depth was
 * drawn with.
 */
export const BEND_PARAMS = fieldLayout('BendParams', [
  ['light', 'vec4f'],
  ['wave', 'vec4i'],
  ['tune', 'vec4f'],
  ['intensity', 'vec4f'],
  ['depthWords', 'vec4f'],
  ['source', 'vec4f'],
  ['camera', 'vec4f'],
  ['contact', 'vec4f'],
  ['inverseViewProjection', 'mat4x4f'],
] as const)

export const BEND_ENTRY = 'bendShadow'
/** The kernel's bindings, group 0. */
export const BEND_BINDING = { params: 0, depth: 1, flags: 2, output: 3 } as const
/** The format of the shadow the kernel writes: 1 where lit, less where shadowed (a core storage format). */
export const BEND_OUTPUT_FORMAT: GPUTextureFormat = 'r32float'

/**
 * THE WAVEFRONT CONTACT SHADOW (`contactShadowMethod` 1): each workgroup holds a line of pixels toward the light's place on the screen
 * (`bendWave`, the reference's layout, `bendDispatches.ts`), each lane a pixel of it, and every pixel's ray along the line reads the
 * depth of every pixel it passes, shared: none is stepped over.
 *
 * A point of the line takes the depth under it (`bendPointAt`): the line runs through pixel centres along its major axis, and across it
 * the pixel's depth is mixed with its neighbour's by how far the point lies off the centre, where the two are of one surface — a plane's
 * depth is affine on the screen, so the depth under the line is exact on one, and no answer turns on where in a pixel the line passes.
 * Divided by its distance to the light's pixel (less the light's depth), a depth is a constant of the rays: each pixel's ray toward the
 * light is one number (`ray`), the same at every point of its line, and an entry stops the rays between two numbers (`bendBound`): those
 * that pass behind its surface by less than twice the thickness (a share of that surface's depth); where the entry before is of the
 * same surface, every ray that was in front of it there and is behind it here — it went through the surface between the two, however
 * steeply; and where the line comes to the entry over a caster's edge (a jump toward the eye), the caster's depth is its pixel's own,
 * the depth image's, wherever in that pixel the line passes. A pixel's answer is its ray's first entry so met (`bendMeet`): one answer,
 * no average of a few, so that a ray that passes behind an object is met or not by what lies behind, never by where the samples fall.
 *
 * The ray reaches as far as the light's own (`bendReach`: its length as the lit passes take it, toward the light's centre, projected),
 * a sixteenth past it, its occlusion fading from fifteen sixteenths (`contactFade`, the march's law), `BEND_MOST_STEPS` at most; the
 * workgroup reads one wavefront more of its line for each 64 steps its farthest ray needs, two at the least, none past one where
 * no ray of it needs a step (sky, or a pixel off the image).
 */
const SHADOW_BLOCK = wgslBlock(
  'BEND_SHADOW_WGSL',
  [vsmViewDepthOfDeviceZ, hitCastsContactShadow, pixelToNdc, contactFade],
  `
override INTENSITY_MODE:u32=0u;
${BEND_PARAMS.wgsl}
@group(0) @binding(${BEND_BINDING.params}) var<uniform> bend:BendParams;
@group(0) @binding(${BEND_BINDING.depth}) var bendDepth:texture_depth_2d;
@group(0) @binding(${BEND_BINDING.flags}) var bendFlags:texture_2d<u32>;
@group(0) @binding(${BEND_BINDING.output}) var bendOut:texture_storage_2d<${BEND_OUTPUT_FORMAT},write>;
var<workgroup> bendSurface:array<f32,${HELD}>;
var<workgroup> bendPixel:array<f32,${HELD}>;
var<workgroup> bendFrom:array<f32,${HELD}>;
var<workgroup> bendTo:array<f32,${HELD}>;
var<workgroup> bendSteps:atomic<u32>;
var<workgroup> bendChunks:u32;

/** The depth at a pixel, the far plane (0, reverse depth) off the image: what the reference's border sampler answers. */
fn bendDepthAt(p:vec2i)->f32{
 if(any(p<vec2i(0))||any(p>=bend.wave.zw)){return 0.0;}
 return textureLoad(bendDepth,p,0);
}
struct BendWave{delta:vec2f,xy:vec2f,along:f32,xMajor:bool}
/** The pixel of thread \`lane\` of the wavefront of group \`group\`, and the step to the next along the ray: the wavefront lies on a ring
 *  about the light's pixel, its pixels spaced along the line to it by the larger of their two offsets. */
fn bendWave(group:vec3u,lane:u32)->BendWave{
 var xy=vec2i(group.yz)*${BEND_WAVE}+bend.wave.xy;
 let lightPixel=floor(bend.light.xy)+0.5;
 let fraction=bend.light.xy-lightPixel;
 let reverse=bend.light.w>0.0;
 let s=sign(xy);
 let horizontal=abs(xy.x+s.y)<abs(xy.y-s.x);
 let axis=select(vec2i(0,-s.x),vec2i(s.y,0),horizontal);
 xy=axis*i32(group.x)+xy;
 let xyf=vec2f(xy);
 let xMajor=abs(xyf.x)>abs(xyf.y);
 let major=select(xyf.y,xyf.x,xMajor);
 let start=abs(major);
 let end=start-${BEND_WAVE}.0;
 var fractionMajor=select(fraction.y,fraction.x,xMajor);
 fractionMajor=select(fractionMajor,-fractionMajor,major>0.0);
 let startXY=xyf+lightPixel;
 let endXY=mix(bend.light.xy,startXY,(end+fractionMajor)/(start+fractionMajor));
 let stepIndex=f32(lane^select(${BEND_WAVE - 1}u,0u,reverse));
 return BendWave(startXY-endXY,mix(startXY,endXY,stepIndex/${BEND_WAVE}.0),start-stepIndex+fractionMajor,xMajor);
}
/** A point of a line: the device depth under it (\`surface\`) and its pixel's own (\`pixel\`). */
struct BendPoint{surface:f32,pixel:f32}
/** The point \`xy\` of a line whose major axis is x where \`xMajor\`: its pixel's depth mixed with the pixel's beside it across the line,
 *  on the point's side, by how far the point is off the centre — where the two are of one surface; at an edge, the pixel's own. */
fn bendPointAt(xy:vec2f,xMajor:bool)->BendPoint{
 let read=vec2i(floor(xy));
 let off=fract(select(xy.x,xy.y,xMajor))-0.5;
 let side=select(-1,1,off>0.0);
 let near=bendDepthAt(read);
 let across=bendDepthAt(read+select(vec2i(side,0),vec2i(0,side),xMajor));
 return BendPoint(select(mix(near,across,abs(off)),near,abs(near-across)>abs(near)*${wgslF32(SURFACE_EDGE)}),near);
}
/** Entry \`slot\` of the two wavefronts held: the point of the line there. */
fn bendHold(slot:u32,point:BendPoint){
 bendSurface[slot]=point.surface;
 bendPixel[slot]=point.pixel;
}
/** The depth a caster is met by where the line comes onto it over its edge, at the point \`xy\` it reached by the step \`stride\` (its
 *  pixel's own depth \`near\`, the depth under the point \`under\`): where the line came into the pixel's row across it from another and the
 *  pixel of that row beside it is not of its surface, the edge runs along the line, and the depth is the pixel's own — the depth image's,
 *  the same wherever in the pixel the line passes; else the edge runs across the line, and the depth under the point runs along it. */
fn bendEdgeAt(xy:vec2f,stride:vec2f,xMajor:bool,near:f32,under:f32)->f32{
 let minor=floor(select(xy.x,xy.y,xMajor));
 let before=floor(select(xy.x-stride.x,xy.y-stride.y,xMajor));
 if(minor==before){return under;}
 let back=i32(before-minor);
 let beside=bendDepthAt(vec2i(floor(xy))+select(vec2i(back,0),vec2i(0,back),xMajor));
 return select(under,near,abs(beside-near)>abs(near)*${wgslF32(SURFACE_EDGE)});
}
/** The rays entry \`slot\` stops, \`along\` pixels from the light's along a line marched in \`direction\` (\`prev\` the slot of the entry
 *  before it, \`hasPrev\` whether it has one; \`xy\` its point, \`stride\` the line's step to it): as ray constants, those from \`bendFrom\` to
 *  below \`bendTo\` — none for an entry within a pixel and a half of the light's, or past it. */
fn bendBound(slot:u32,prev:u32,hasPrev:bool,along:f32,direction:f32,xy:vec2f,stride:vec2f,xMajor:bool){
 var least=${wgslF32(NONE)};
 var most=-${wgslF32(NONE)};
 if(along>=1.5){
  let z=bendSurface[slot];
  let zPrev=select(0.0,bendSurface[prev],hasPrev);
  let jump=abs(z-zPrev)>abs(zPrev)*${wgslF32(SURFACE_EDGE)};
  // Over a caster's edge (a jump toward the eye), the caster where its edge runs (\`bendEdgeAt\`).
  var caster=z;
  if(hasPrev&&jump&&z>zPrev){caster=bendEdgeAt(xy,stride,xMajor,bendPixel[slot],z);}
  // Behind it by less than twice the thickness, a share of its depth; and behind the surface under the point, whichever is nearer.
  least=(caster*(1.0-2.0*bend.tune.x)-bend.light.z)/along;
  most=(max(caster,z)-bend.light.z)/along;
  // In front of the same surface at the entry before, behind it here: through it between the two.
  let before=(zPrev-bend.light.z)/(along-direction);
  if(hasPrev&&!jump&&before<most){least=min(least,before);}
 }
 bendFrom[slot]=least;
 bendTo[slot]=most;
}
/** The nearest entry the ray \`ray\` of lane \`lane\` meets among steps 64·\`chunk\` + 1 to 64·\`chunk\` + 64 of its line, up to \`last\`: its
 *  step (1 the next pixel), 0 for none. */
fn bendMeet(lane:u32,chunk:u32,ray:f32,last:u32)->u32{
 let first=chunk*${BEND_WAVE}u+1u;
 let end=min(first+${BEND_WAVE - 1}u,last);
 for(var s=first;s<=end;s++){
  let slot=(lane+s)&${HELD - 1}u;
  if(bendFrom[slot]<=ray&&ray<bendTo[slot]){return s;}
 }
 return 0u;
}
/** The light's own pixel where lane \`wave\` writes it, else none (−1): no wave holds it — a ring's lines end a step short of the light,
 *  a line along x never on its column, one along y never on its row —, so the lanes a step or less from it write it, lit, as a pixel with
 *  no ray of its own. */
fn bendLightPixelOf(wave:BendWave)->vec2i{
 return select(vec2i(-1),vec2i(floor(bend.light.xy)),wave.along<2.0);
}
/** How many steps of its line the ray of the point \`xy\` of device depth \`z\`, \`along\` pixels from the light's, spans: the light's own
 *  ray from the point — its length as the lit passes take it (\`OWN_LENGTH\`, \`contactShadowWgsl.ts\`), toward the light's centre —, its
 *  end projected. The line's points are P' + μ (L' − P'), L' the light's: the end's μ is the share of the way to the light its world
 *  point lies at, weighed by the clip w of both ends; an end at or behind the eye's plane, the whole line. */
fn bendReach(xy:vec2f,z:f32,along:f32)->f32{
 let h=bend.inverseViewProjection*vec4f(pixelToNdc(xy,vec2f(bend.wave.zw)),z,1.0);
 let P=h.xyz/h.w;
 let toLight=bend.source.xyz-P*bend.source.w;
 let scale=select(bend.contact.w*dot(P-bend.camera.xyz,bend.contact.xyz),1.0,bend.camera.w==0.0);
 let record=bend.tune.y;
 let share=abs(record)*select(scale,1.0,record<0.0)/select(1.0,length(toLight),bend.source.w>0.0);
 let wP=1.0/h.w;
 let w=wP+share*(bend.tune.z-wP*bend.source.w);
 if(w<=0.0){return ${wgslF32(BEND_MOST_STEPS)};}
 return min(abs(share*bend.tune.z/w)*along,${wgslF32(BEND_MOST_STEPS)});
}
@compute @workgroup_size(${BEND_WAVE})
fn ${BEND_ENTRY}(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 if(lane==0u){atomicStore(&bendSteps,0u);}
 let wave=bendWave(group,lane);
 let direction=-bend.light.w;
 let writeXY=vec2i(floor(wave.xy));
 let shown=all(writeXY>=vec2i(0))&&all(writeXY<bend.wave.zw);
 let own=bendPointAt(wave.xy,wave.xMajor);
 bendHold(lane,own);
 // Every point of the line at the depth of this pixel's ray there divides to this one number.
 let ray=(own.surface-bend.light.z)/wave.along;
 var reach=0.0;
 if(shown&&own.surface>0.0&&wave.along>=1.5){reach=bendReach(wave.xy,own.surface,wave.along);}
 let last=min(u32(ceil(reach*${wgslF32(CONTACT_REACH)})),${BEND_MOST_STEPS}u);
 workgroupBarrier();
 atomicMax(&bendSteps,last);
 workgroupBarrier();
 if(lane==0u){bendChunks=(atomicLoad(&bendSteps)+${BEND_WAVE - 1}u)/${BEND_WAVE}u;}
 let chunks=workgroupUniformLoad(&bendChunks);
 var met=0u;
 if(chunks>0u){
  // A wavefront on: the next entry of each lane's, its point one wave further along the line.
  let wavefront=wave.delta*direction;
  let stride=wavefront/${BEND_WAVE}.0;
  bendHold(${BEND_WAVE}u+lane,bendPointAt(wave.xy+wavefront,wave.xMajor));
  workgroupBarrier();
  bendBound(lane,(lane+${HELD - 1}u)&${HELD - 1}u,lane>0u,wave.along,direction,wave.xy,stride,wave.xMajor);
  bendBound(${BEND_WAVE}u+lane,${BEND_WAVE - 1}u+lane,true,wave.along+${BEND_WAVE}.0*direction,direction,wave.xy+wavefront,stride,wave.xMajor);
  workgroupBarrier();
  for(var chunk=0u;chunk<chunks;chunk++){
   if(met==0u){met=bendMeet(lane,chunk,ray,last);}
   if(chunk+1u<chunks){
    // The wavefront after the two held takes the slots of the one every ray is done with.
    let k=f32(chunk+2u);
    let slot=(${BEND_WAVE}u*(chunk+2u)+lane)&${HELD - 1}u;
    let xy=wave.xy+wavefront*k;
    workgroupBarrier();
    bendHold(slot,bendPointAt(xy,wave.xMajor));
    workgroupBarrier();
    bendBound(slot,(slot+${HELD - 1}u)&${HELD - 1}u,true,wave.along+${BEND_WAVE}.0*k*direction,direction,xy,stride,wave.xMajor);
    workgroupBarrier();
   }
  }
 }
 var lit=1.0;
 if(met>0u){
  var occlusion=bend.intensity.x;
  if(INTENSITY_MODE==0u){
   let hit=vec2i(floor(wave.xy+f32(met)*direction*wave.delta/${BEND_WAVE}.0));
   var flags=0u;
   if(all(hit>=vec2i(0))&&all(hit<bend.wave.zw)){flags=textureLoad(bendFlags,hit,0).r;}
   occlusion=select(bend.intensity.y,bend.intensity.x,hitCastsContactShadow(flags));
  }else if(INTENSITY_MODE==1u){
   let fade=saturate((vsmViewDepthOfDeviceZ(own.pixel,bend.depthWords)-bend.intensity.z)*bend.intensity.w);
   occlusion=mix(bend.intensity.y,bend.intensity.x,fade);
  }
  lit=1.0-occlusion*contactFade(f32(met)/reach);
 }
 if(shown){textureStore(bendOut,writeXY,vec4f(lit,0.0,0.0,0.0));}
 let lightPixel=bendLightPixelOf(wave);
 if(all(lightPixel>=vec2i(0))&&all(lightPixel<bend.wave.zw)){textureStore(bendOut,lightPixel,vec4f(1.0,0.0,0.0,0.0));}
}
`,
)

/** The program of the screen-space shadow marched from a light's pixel (`BEND_ENTRY`), its intensity mode a pipeline constant (`INTENSITY_MODE`). */
export const BEND_WGSL = wgslProgram('', [SHADOW_BLOCK])
