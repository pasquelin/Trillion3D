import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { pixelToNdc } from '../../../../../math/src/wgsl/projection.ts'
import { fieldLayout } from '../../../gpu/core/fieldLayout.ts'
import { vsmViewDepthOfDeviceZ } from '../../../lighting/shadows/vsm/projection/projectionDataWgsl.ts'
import { BEND_WAVE } from '../../../lighting/contactShadow/bendDispatches.ts'
import { BEND_OUTPUT_FORMAT } from '../../../lighting/contactShadow/bendTarget.ts'
import { CONTACT_REACH, contactFade } from '../../../lighting/contactShadow/contactMarchWgsl.ts'
import { hitCastsContactShadow } from '../../../lighting/contactShadow/contactShadowWgsl.ts'

/** The most steps a pixel's ray reads along its line: a ray longer on the screen is cut there, its far end faded as any ray's. */
const BEND_MOST_STEPS = 8 * BEND_WAVE
/** The entries of the line a workgroup holds at once: two wavefronts, the one its rays start in and the next. */
const HELD = 2 * BEND_WAVE
/** A ray constant past every ray, for an entry that stops none. */
const NONE = 1e30
/** The entries of a block, whose range a ray is tested against before its entries (`bendBlock`, `bendMeet`), and the blocks held. */
const BLOCK = 8
const BLOCKS = HELD / BLOCK
/** How far off one plane depths may lie and be of it, a share of their step: a plane's by their rounding, an edge's by its whole step. */
const PLANE_SLACK = 0.25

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

/**
 * THE WAVEFRONT CONTACT SHADOW (`contactShadowMethod` 1): each workgroup holds a line of pixels toward the light's place on the screen
 * (`bendWave`, the reference's layout, `bendDispatches.ts`), each lane a pixel of it, and every pixel's ray along the line reads the
 * depth of every pixel it passes, shared: none is stepped over.
 *
 * A point of the line takes the depth under it (`bendPointAt`): pixel centres along the major axis, and across it the pixel's depth
 * carried toward the point along the plane it lies on with its neighbours — exact on a plane, whatever the line's phase; at an edge
 * (an object's side against what lies behind, however near), the pixel's own. Divided by its distance to the light's pixel (less the
 * light's depth), a depth is a constant of the rays: each pixel's ray is one number (`ray`), and an entry stops the rays between two
 * numbers (`bendBound`): those behind its surface by less than twice the thickness (a share of that depth), the caster's pixel's own
 * where the line comes onto it over its edge across its side; and where the line's surface runs on from the entry before (`bendRunsOn`:
 * a plane or a crease, never an edge), every ray in front of it there and behind it here, gone through it however steeply. A pixel's
 * answer is its ray's first entry so met (`bendMeet`): one answer, never a pattern of where the samples fall. A ray tests a block of
 * `BLOCK` entries' range (`bendBlock`) before its entries and passes over whole the blocks that stop nothing of it.
 *
 * The ray reaches as far as the light's own (`bendReach`: its length as the lit passes take it, projected), a sixteenth past it, fading
 * from fifteen sixteenths (`contactFade`, the march's law), `BEND_MOST_STEPS` at most; the workgroup reads one wavefront more for each
 * 64 steps its farthest ray needs, two at the least, none past one where no ray of it needs a step (sky, or a pixel off the image).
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
var<workgroup> bendEdge:array<f32,${HELD}>;
var<workgroup> bendEnds:array<f32,2>;
var<workgroup> bendRange:array<vec2f,${HELD}>;
var<workgroup> bendBlockRange:array<vec2f,${BLOCKS}>;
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
/** A point of a line: the depth under it, its pixel's own, and a caster's where the line came onto it from behind (its own off-plane). */
struct BendPoint{surface:f32,pixel:f32,edge:f32}
/** The point \`xy\` of a line whose major axis is x where \`xMajor\`: its pixel's depth mixed with its neighbour's across the line on the
 *  point's side by the offset, where the two lie on one plane with the pixel behind the one or past the other (a second difference within
 *  \`PLANE_SLACK\` of its span); else the pixel's own: an edge however small, whose depth no mix may move with where the line passes. */
fn bendPointAt(xy:vec2f,xMajor:bool)->BendPoint{
 let read=vec2i(floor(xy));
 let off=fract(select(xy.x,xy.y,xMajor))-0.5;
 let side=select(vec2i(1,0),vec2i(0,1),xMajor)*select(-1,1,off>0.0);
 let near=bendDepthAt(read);
 let across=bendDepthAt(read+side);
 let behind=bendDepthAt(read-side);
 let beyond=bendDepthAt(read+2*side);
 let both=abs(behind+across-2.0*near)<=${wgslF32(PLANE_SLACK)}*abs(across-behind);
 let surface=select(near,mix(near,across,abs(off)),both||abs(near+beyond-2.0*across)<=${wgslF32(PLANE_SLACK)}*abs(beyond-near));
 return BendPoint(surface,near,select(near,surface,both));
}
/** Entry \`slot\` of the two wavefronts held: the point of the line there. */
fn bendHold(slot:u32,point:BendPoint){bendSurface[slot]=point.surface;bendEdge[slot]=point.edge;}
/** The depth held for entry \`e\` of the line: the one before the line (−1) and the one after those held (\`ahead\`) apart, \`bendEnds\`. */
fn bendHeldAt(e:i32,ahead:i32)->f32{
 if(e<0){return bendEnds[0];}
 if(e==ahead){return bendEnds[1];}
 return bendSurface[u32(e)&${HELD - 1}u];
}
/** Whether the line's surface runs on from depth \`z1\` to the next, \`z2\` (\`z0\` the one before, \`z3\` the one after): the step between
 *  them lies between the steps before and after it, within \`PLANE_SLACK\` of itself — the surfaces on either side meet between the two
 *  (one plane, a crease, a curve). A step past both is an edge however small, an object's side against what lies behind it: a ray in
 *  front of the one and behind the other passed behind the object, and went through nothing. */
fn bendRunsOn(z0:f32,z1:f32,z2:f32,z3:f32)->bool{
 let rise=z2-z1;let before=z1-z0;let after=z3-z2;
 let slack=${wgslF32(PLANE_SLACK)}*abs(rise);
 return rise>=min(before,after)-slack&&rise<=max(before,after)+slack;
}
/** The rays entry \`e\` (\`ahead\` the first not held; \`xy\` its point, \`stride\` the step to it) stops, \`along\` pixels from the light's in
 *  \`direction\`: ray constants from \`bendRange.x\` to below \`.y\` — none for the first entry, nor within a pixel and a half of the light's. */
fn bendBound(e:i32,ahead:i32,along:f32,direction:f32,xy:vec2f,stride:vec2f,xMajor:bool){
 let slot=u32(e)&${HELD - 1}u;
 var least=${wgslF32(NONE)};
 var most=-${wgslF32(NONE)};
 if(e>0&&along>=1.5){
  let z=bendSurface[slot];
  let zPrev=bendHeldAt(e-1,ahead);
  let runsOn=bendRunsOn(bendHeldAt(e-2,ahead),zPrev,z,bendHeldAt(e+1,ahead));
  // Onto a caster over its edge (toward the eye, not running on) from across its side behind the point: \`BendPoint.edge\`.
  let minor=select(xy.x,xy.y,xMajor);
  let back=floor(minor-select(stride.x,stride.y,xMajor))-floor(minor);
  let caster=select(z,bendEdge[slot],!runsOn&&z>zPrev&&select(back>0.0,(back<0.0),fract(minor)>0.5));
  // Behind it by less than twice the thickness, a share of its depth; and behind the surface under the point, whichever is nearer.
  least=(caster*(1.0-2.0*bend.tune.x)-bend.light.z)/along;
  most=(max(caster,z)-bend.light.z)/along;
  // In front of the surface at the entry before, behind it here, where it runs on between the two: through it.
  let before=(zPrev-bend.light.z)/(along-direction);
  if(before<most&&runsOn){least=min(least,before);}
 }
 bendRange[slot]=vec2f(least,most);
}
/** Block \`block\` of the entries held: the range of the rays any of its \`BLOCK\` entries stops, from the least of their \`bendRange.x\` to
 *  below the greatest of their \`bendRange.y\` — a ray outside it is stopped by none of them. */
fn bendBlock(block:u32){
 var least=${wgslF32(NONE)};var most=-${wgslF32(NONE)};
 for(var i=0u;i<${BLOCK}u;i++){let range=bendRange[block*${BLOCK}u+i];least=min(least,range.x);most=max(most,range.y);}
 bendBlockRange[block]=vec2f(least,most);
}
/** The nearest entry the ray \`ray\` of lane \`lane\` meets among steps 64·\`chunk\` + 1 to 64·\`chunk\` + 64 of its line, up to \`last\`: its
 *  step (1 the next pixel), 0 for none. The steps go a block at a time: a block whose range (\`bendBlock\`) holds the ray is tested entry
 *  by entry, in order, any other passed over whole — none of its entries stops the ray, so the answer is the whole list's. */
fn bendMeet(lane:u32,chunk:u32,ray:f32,last:u32)->u32{
 let first=chunk*${BEND_WAVE}u+1u;
 let end=min(first+${BEND_WAVE - 1}u,last);
 var s=first;
 while(s<=end){
  let entry=lane+s;
  let blockEnd=min(end,s+${BLOCK - 1}u-(entry&${BLOCK - 1}u));
  let blockRange=bendBlockRange[(entry/${BLOCK}u)&${BLOCKS - 1}u];
  if(blockRange.x<=ray&&ray<blockRange.y){
   for(var t=s;t<=blockEnd;t++){
    let range=bendRange[(lane+t)&${HELD - 1}u];
    if(range.x<=ray&&ray<range.y){return t;}
   }
  }
  s=blockEnd+1u;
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
  // A wavefront on (each lane's next entry, a wave further), and the entries about the two: before the line, and after them.
  let wavefront=wave.delta*direction;
  let stride=wavefront/${BEND_WAVE}.0;
  bendHold(${BEND_WAVE}u+lane,bendPointAt(wave.xy+wavefront,wave.xMajor));
  if(lane==${BEND_WAVE - 1}u){bendEnds[0]=bendPointAt(wave.xy-wavefront,wave.xMajor).surface;}
  if(lane==0u){bendEnds[1]=bendPointAt(wave.xy+2.0*wavefront,wave.xMajor).surface;}
  workgroupBarrier();
  let entry=i32(lane);
  bendBound(entry,${HELD},wave.along,direction,wave.xy,stride,wave.xMajor);
  bendBound(entry+${BEND_WAVE},${HELD},wave.along+${BEND_WAVE}.0*direction,direction,wave.xy+wavefront,stride,wave.xMajor);
  workgroupBarrier();
  if(lane<${BLOCKS}u){bendBlock(lane);}
  workgroupBarrier();
  for(var chunk=0u;chunk<chunks;chunk++){
   if(met==0u){met=bendMeet(lane,chunk,ray,last);}
   if(chunk+1u<chunks){
    // The wavefront after the two held takes the slots of the one every ray is done with, the entry after it held apart: at once, as no
    // ray reads depths (the bounds were drawn from them a phase before); every ray's steps of this chunk end before the next barrier.
    let k=f32(chunk+2u);
    let next=entry+${BEND_WAVE}*i32(chunk+2u);
    let xy=wave.xy+wavefront*k;
    bendHold(u32(next)&${HELD - 1}u,bendPointAt(xy,wave.xMajor));
    if(lane==0u){bendEnds[1]=bendPointAt(wave.xy+wavefront*(k+1.0),wave.xMajor).surface;}
    workgroupBarrier();
    bendBound(next,${BEND_WAVE}*i32(chunk+3u),wave.along+${BEND_WAVE}.0*k*direction,direction,xy,stride,wave.xMajor);
    workgroupBarrier();
    if(lane<${BEND_WAVE / BLOCK}u){bendBlock(((${BEND_WAVE}u*(chunk+2u))/${BLOCK}u+lane)&${BLOCKS - 1}u);}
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
