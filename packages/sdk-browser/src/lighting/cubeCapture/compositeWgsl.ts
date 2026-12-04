import { wgslBlock, type WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import { SKY_CUBE_WGSL } from '../../modules/sky/read/engine.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeTextureEntry,
} from '../../gpu/core/computeBindings.ts'
import {
  CAPTURE_BEYOND_MARGIN,
  CAPTURE_NEXT_REACH,
  CAPTURE_SKY_SEEN,
  CAPTURE_DIFFUSE_LEAST_REACH,
  CAPTURE_DIFFUSE_MIPS_FROM_LAST,
  CAPTURE_NORMAL_ADJUST,
  MAX_CUBE_CAPTURES,
} from './layout.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'

/**
 * WHAT A PROGRAM READS OF THE CUBE CAPTURES: the cube array they were captured into, a sampler, and the block of their records
 * (`../../modules/cubeCaptures/records.ts`). `cubeCapturesAt(P, N, R, roughness, wantSpecular, wantDiffuse)` is the local light a surface at `P` of normal `N` reflecting along `R`
 * takes from the captures that reach it, under the operator the captures are composited with:
 * - the captures in the block's order (the smallest first, `cubeCaptureSorted`), each read where `P` is inside its reach — a sphere
 *   by its radius, a box by the sphere that holds it — until what they let through is under a thousandth;
 * - the vector the cube is read along is the ray intersected with the capture's shape: a sphere (`sphereCaptureVector`, fading from 0.6
 *   of the radius to its edge) or a box (`boxCaptureVector`, fading over the box's transition inside its faces), taken from the capture's
 *   own point, offset included. The box's fade is by the Euclidean distance to the shrunken box, which makes the fade follow the diagonal;
 * - the mip is the roughness's (`roughnessMip`, the sky light's law, which the cube captures share), the colour is
 *   multiplied by the capture's brightness, its fade and its weight left; `rgb` is the sum, `a` what the captures let through, which
 *   the sky light takes (started at 1);
 * - a box capture that covers the point (its fade above 0) weighs its specular texel against the distance it saw along the same vector,
 *   the nearest of the four texels about it (`captureSeen`): past the box's exit by the margin (`CAPTURE_BEYOND_MARGIN`), short of the sky
 *   (`CAPTURE_SKY_SEEN`), it shows what lay beyond an opening of the box, too near if projected onto it. In its place, at its share, is
 *   read the box capture the ray goes on in (`captureEnteredNext`, looked for again only where what was found last, a capture or
 *   none, does not hold for this opening, `captureNextHolds`): the
 *   nearest whose box, P outside it, holds the ray past the opening — overlapping the first under it or not — and is entered before the
 *   point the capture saw (its distance from P, both measured from the same point) and a few of its box's sizes past the opening
 *   (`CAPTURE_NEXT_REACH`), and that sees the point the capture saw (`captureSeesPoint`: behind a wall it would see the wall's other face
 *   first), read along its own box with its brightness; with none, the texel is kept. The look tests each capture's
 *   sphere first, its box only where the ray crosses that sphere past the opening;
 * - with the block's diffuse flag, the same loop reads each cube along the normal, at the mip of 8 texels, adjusting the distance to
 *   the capture along the normal by half a metre (less light leaks through a thin wall) and the box lookup's reach to ten metres at
 *   least, and the loop stops on the diffuse weight left (`diffuse`, the same two-part answer).
 * Without a capture, `rgb` is zero and `a` is one.
 */
export interface CubeCaptureBindings {
  readonly group: number
  /** The cube array of the captures, every mip. */
  readonly cube: number
  /** The cube array of their distances, mip 0 (`CAPTURE_DISTANCE_FORMAT`). */
  readonly distance: number
  /** The nearest sampler the distances are read with, texel by texel. */
  readonly distanceSampler: number
  /** The trilinear sampler. */
  readonly sampler: number
  /** The block of the records, a uniform. */
  readonly block: number
}

const STRUCTS = `struct CubeCapture{pos:vec4f,props:vec4f,offset:vec4f,boxX:vec4f,boxY:vec4f,boxZ:vec4f,scales:vec4f,spare:vec4f,}
struct CubeCaptureBlock{header:vec4f,items:array<CubeCapture,${MAX_CUBE_CAPTURES}>,}
struct CubeCaptureLight{specular:vec4f,diffuse:vec4f,}`

const FUNCTIONS = `
const CAPTURE_NORMAL_ADJUST:f32=${wgslF32(CAPTURE_NORMAL_ADJUST)};
const CAPTURE_DIFFUSE_LEAST_REACH:f32=${wgslF32(CAPTURE_DIFFUSE_LEAST_REACH)};
const CAPTURE_DIFFUSE_MIPS_FROM_LAST:f32=${wgslF32(CAPTURE_DIFFUSE_MIPS_FROM_LAST)};
const CAPTURE_BEYOND_MARGIN:f32=${wgslF32(CAPTURE_BEYOND_MARGIN)};
const CAPTURE_SKY_SEEN:f32=${wgslF32(CAPTURE_SKY_SEEN)};
const CAPTURE_NEXT_REACH:f32=${wgslF32(CAPTURE_NEXT_REACH)};
/** The distance from the box of half extents extent (about the origin) to p: Euclidean, zero inside. */
fn boxDistance(extent:vec3f,p:vec3f)->f32{return length(max(abs(p)-extent,vec3f(0.0)));}
fn captureLocal(c:CubeCapture,v:vec3f)->vec3f{return mat3x3f(c.boxX.xyz,c.boxY.xyz,c.boxZ.xyz)*v;}
/** A direction held off zero on each axis, so that its inverse is finite whatever the shader's division by zero gives: an axis-aligned ray stays parallel to the planes it never meets. */
fn captureAxisSafe(d:vec3f)->vec3f{return select(d,vec3f(1.0e-20),abs(d)<vec3f(1.0e-20));}
/** The distance along d at which the ray from P leaves the box of the capture (its local frame holds the box at plus and minus one). */
fn boxLeaveDistance(c:CubeCapture,P:vec3f,d:vec3f)->f32{
 let start=captureLocal(c,P-c.pos.xyz);
 let inv=1.0/captureAxisSafe(captureLocal(c,d));
 let far=max(inv*(vec3f(-1.0)-start),inv*(vec3f(1.0)-start));
 return min(far.x,min(far.y,far.z));
}
/** The point of the ray from P along d where it leaves the box of the capture, relative to the capture's own point. */
fn boxLeave(c:CubeCapture,P:vec3f,d:vec3f)->vec3f{return P+boxLeaveDistance(c,P,d)*d-(c.pos.xyz+c.offset.xyz);}
struct CaptureLookup{vector:vec3f,alpha:f32,}
fn boxCaptureVector(c:CubeCapture,P:vec3f,R:vec3f,adjust:f32)->CaptureLookup{
 let start=captureLocal(c,P-c.pos.xyz);
 let shrunk=c.scales.xyz-vec3f(0.5*(c.scales.w+adjust));
 let away=boxDistance(shrunk,start*c.scales.xyz);
 return CaptureLookup(boxLeave(c,P,R),1.0-smoothstep(0.0,max(0.7*c.scales.w,0.0001),away));
}
/** The diffuse lookup: the intersection held at ten metres at least, which biases the vector toward the normal near the box's faces. */
fn boxCaptureDiffuseVector(c:CubeCapture,P:vec3f,N:vec3f)->vec3f{
 let start=captureLocal(c,P-c.pos.xyz);
 let inv=1.0/captureAxisSafe(captureLocal(c,N));
 let far=max(inv*(vec3f(-1.0)-start),inv*(vec3f(1.0)-start));
 let reach=max(min(far.x,min(far.y,far.z)),CAPTURE_DIFFUSE_LEAST_REACH);
 return P+reach*N-(c.pos.xyz+c.offset.xyz);
}
/** The sphere lookup: the ray's far intersection with the sphere, relative to the capture's own point; the ray itself where it misses. */
fn sphereCaptureVector(c:CubeCapture,P:vec3f,R:vec3f,normalized:f32)->CaptureLookup{
 let local=P-c.pos.xyz;
 let b=dot(R,local);
 let determinant=b*b-(dot(local,local)-c.pos.w*c.pos.w);
 if(determinant<0.0){return CaptureLookup(R,0.0);}
 let x=saturate(2.5*normalized-1.5);
 return CaptureLookup(local+(sqrt(determinant)-b)*R-c.offset.xyz,1.0-x*x*(3.0-2.0*x));
}
/** The distance the capture c saw along v: the nearest of the four texels about v, each its own, none blended. */
fn captureSeen(c:CubeCapture,v:vec3f)->f32{
 let four=textureGather(0,captureDistance,captureDistanceSampler,sceneToCube(v),i32(c.props.y));
 return min(min(four.x,four.y),min(four.z,four.w));
}
/** The box capture the ray from P along R goes on in past the opening at distance opening: P outside its box, the ray inside it past the
 *  opening (an overlap of the two boxes under the opening included, a box nested before the opening not), entered by last at the latest;
 *  the nearest entered of them. Its index, its entry and its exit along R; the index -1 where none. */
fn captureEnteredNext(P:vec3f,R:vec3f,opening:f32,last:f32)->vec3f{
 var next=vec3f(-1.0,3.0e38,0.0);
 for(var i=0u;i<u32(captures.header.x);i++){
  let c=captures.items[i];
  if(c.props.z<=0.0){continue;}
  // The sphere that holds the box first: a box whose sphere the ray does not cross past the opening and before last is not looked at.
  let toCentre=P-c.pos.xyz;
  let along=dot(toCentre,R);
  let square=along*along-dot(toCentre,toCentre)+c.pos.w*c.pos.w;
  if(square<0.0||sqrt(square)-along<=opening||-along-sqrt(square)>last){continue;}
  let start=captureLocal(c,toCentre);
  // P on a face of the box (a floor point of a box whose floor is the room's) is inside it, whatever the rounding.
  if(all(abs(start)<=vec3f(1.0001))){continue;}
  let inv=1.0/captureAxisSafe(captureLocal(c,R));
  let a=inv*(vec3f(-1.0)-start);
  let b=inv*(vec3f(1.0)-start);
  let lo=min(a,b);
  let hi=max(a,b);
  let enter=max(lo.x,max(lo.y,lo.z));
  let leave=min(hi.x,min(hi.y,hi.z));
  if(enter>0.0&&enter<=last&&leave>opening&&enter<=leave&&enter<next.y){next=vec3f(f32(i),enter,leave);}
 }
 return next;
}
/** The next capture as found last: its index (-1 for none), entry and exit along R, and the opening and the farthest entry it was looked
 *  for with. */
struct CaptureNext{found:vec3f,opening:f32,last:f32,}
/** What a capture's specular share is read from: the vector, the layer and the brightness, and the next capture as it stands. */
struct CaptureTap{vector:vec3f,layer:i32,brightness:f32,next:CaptureNext,}
/** Whether the next capture found for an earlier opening holds for the opening and the farthest entry given: looked for with an opening
 *  as near or nearer (none past it was left out), a capture found still within them, none found where they lie within those looked for. */
fn captureNextHolds(next:CaptureNext,opening:f32,last:f32)->bool{
 if(opening<next.opening){return false;}
 if(next.found.x<0.0){return last<=next.last;}
 return next.found.y<=last&&next.found.z>opening;
}
/** Whether the point X a capture saw is seen by capture n as well: what n saw toward it no nearer than it, by the margin. Behind a wall, n
 *  sees the wall's other face first; through an opening, about X. */
fn captureSeesPoint(n:CubeCapture,X:vec3f)->bool{
 let toPoint=X-(n.pos.xyz+n.offset.xyz);
 return captureSeen(n,toPoint)>=length(toPoint)*(1.0-CAPTURE_BEYOND_MARGIN);
}
/** The specular tap of capture c at P along R, read along look at coverage alpha: its own texel, or, where a box capture saw past its box's
 *  exit a point the next capture sees as well, the next capture's along its own box. next is the next capture as found last. */
fn captureTapOf(c:CubeCapture,P:vec3f,R:vec3f,look:CaptureLookup,alpha:f32,next:CaptureNext)->CaptureTap{
 var tap=CaptureTap(look.vector,i32(c.props.y),c.props.x,next);
 if(c.props.z<=0.0||alpha<=0.0){return tap;}
 let reach=length(look.vector);
 let seen=captureSeen(c,look.vector);
 if(seen-reach<=reach*CAPTURE_BEYOND_MARGIN||seen>=CAPTURE_SKY_SEEN){return tap;}
 // Along R, from P: the box's exit, the opening; the farthest the next box may be entered, the point the capture saw (from its own point
 // along the vector read, at the distance it stored, then taken from P) a few percent further, held to a few of its box's sizes.
 let opening=boxLeaveDistance(c,P,R);
 let X=c.pos.xyz+c.offset.xyz+look.vector*(seen/reach);
 let last=min(length(X-P),opening+CAPTURE_NEXT_REACH*length(c.scales.xyz))*(1.0+CAPTURE_BEYOND_MARGIN);
 if(!captureNextHolds(next,opening,last)){tap.next=CaptureNext(captureEnteredNext(P,R,opening,last),opening,last);}
 if(tap.next.found.x<0.0){return tap;}
 let n=captures.items[u32(tap.next.found.x)];
 if(!captureSeesPoint(n,X)){return tap;}
 tap.vector=boxLeave(n,P,R);
 tap.layer=i32(n.props.y);
 tap.brightness=n.props.x;
 return tap;
}
/** The light under (its rgb, what is left in a) with a capture's texel over it, at coverage alpha and brightness. */
fn captureOver(under:vec4f,tapped:vec4f,alpha:f32,brightness:f32)->vec4f{
 return vec4f(under.rgb+tapped.rgb*(alpha*brightness)*under.a,under.a*(1.0-tapped.a*alpha));
}
/** The captures' light at P, normal N, reflection R and roughness: the specular light when wantSpecular, the diffuse light when wantDiffuse and the block holds it.
 *  A call that asks for one reads no texel for the other; R is the ray the share of each capture is taken along (the normal, for the diffuse light alone). */
fn cubeCapturesAt(P:vec3f,N:vec3f,R:vec3f,roughness:f32,wantSpecular:bool,wantDiffuse:bool)->CubeCaptureLight{
 var out=CubeCaptureLight(vec4f(0.0,0.0,0.0,1.0),vec4f(0.0,0.0,0.0,1.0));
 let normalAdjusted=captures.header.z>0.0;
 let diffuse=wantDiffuse&&normalAdjusted;
 let mip=roughnessMip(roughness,captures.header.y);
 // The capture the ray goes on in, as found last (captureTapOf): none looked for yet, so no opening it holds for.
 var next=CaptureNext(vec3f(-1.0,0.0,0.0),3.0e38,0.0);
 for(var i=0u;i<u32(captures.header.x);i++){
  if(select(out.specular.a,out.diffuse.a,diffuse&&!wantSpecular)<0.001){break;}
  let c=captures.items[i];
  let toPoint=P-c.pos.xyz;
  let reach=sqrt(dot(toPoint,toPoint));
  var adjust=0.0;
  if(normalAdjusted){adjust=dot(toPoint,N)/max(reach,0.00001)*CAPTURE_NORMAL_ADJUST;}
  let normalized=saturate((reach+adjust)/c.pos.w);
  if(reach>=c.pos.w){continue;}
  var look=CaptureLookup(R,0.0);
  var lookN=N;
  if(c.props.z>0.0){
   look=boxCaptureVector(c,P,R,adjust);
   if(diffuse){lookN=boxCaptureDiffuseVector(c,P,N);}
  }else{
   look=sphereCaptureVector(c,P,R,normalized);
   if(diffuse){lookN=sphereCaptureVector(c,P,N,normalized).vector;}
  }
  let layer=i32(c.props.y);
  let alpha=look.alpha*c.props.w;
  let weight=alpha*c.props.x;
  if(wantSpecular){
   let tap=captureTapOf(c,P,R,look,alpha,next);
   next=tap.next;
   let tapped=textureSampleLevel(captureCube,captureSampler,sceneToCube(tap.vector),tap.layer,mip);
   out.specular=captureOver(out.specular,tapped,alpha,tap.brightness);
  }
  if(diffuse){
   let near=textureSampleLevel(captureCube,captureSampler,sceneToCube(lookN),layer,captures.header.y-CAPTURE_DIFFUSE_MIPS_FROM_LAST).rgb;
   out.diffuse=vec4f(out.diffuse.rgb+near*(weight*out.diffuse.a),out.diffuse.a*(1.0-alpha));
  }
 }
 if(diffuse&&out.diffuse.a<0.001){out.diffuse.a=0.0;}
 return out;
}
`

/** The read over the bindings `b`. */
export const cubeCapturesWgsl = (b: CubeCaptureBindings): WgslDecl =>
  wgslBlock(
    `CUBE_CAPTURES_WGSL(${b.group}, ${b.cube}, ${b.distance}, ${b.distanceSampler}, ${b.sampler}, ${b.block})`,
    [SKY_CUBE_WGSL],
    `${STRUCTS}
@group(${b.group}) @binding(${b.cube}) var captureCube:texture_cube_array<f32>;
@group(${b.group}) @binding(${b.distance}) var captureDistance:texture_cube_array<f32>;
@group(${b.group}) @binding(${b.distanceSampler}) var captureDistanceSampler:sampler;
@group(${b.group}) @binding(${b.sampler}) var captureSampler:sampler;
@group(${b.group}) @binding(${b.block}) var<uniform> captures:CubeCaptureBlock;
${FUNCTIONS}`,
  )

/** The layout entries of a program that reads the captures as `b` binds them, seen by `visibility`. */
export const cubeCaptureLayoutEntries = (
  b: CubeCaptureBindings,
  visibility: GPUShaderStageFlags,
): GPUBindGroupLayoutEntry[] => [
  computeTextureEntry(b.cube, 'float', 'cube-array', visibility),
  computeTextureEntry(b.distance, 'float', 'cube-array', visibility),
  computeSamplerEntry(b.distanceSampler, 'non-filtering', visibility),
  computeSamplerEntry(b.sampler, 'filtering', visibility),
  computeBufferEntry(b.block, 'uniform', visibility),
]

/** What a program is given to read the captures with. */
export interface CubeCaptureReadSet {
  readonly cube: GPUTextureView
  /** The cube array of their distances, and its nearest sampler. */
  readonly distance: GPUTextureView
  readonly distanceSampler: GPUSampler
  readonly sampler: GPUSampler
  readonly block: GPUBuffer
}

/** The group entries of `set` for the read of `b`. */
export const cubeCaptureBindEntries = (
  b: CubeCaptureBindings,
  set: CubeCaptureReadSet,
): GPUBindGroupEntry[] => [
  { binding: b.cube, resource: set.cube },
  { binding: b.distance, resource: set.distance },
  { binding: b.distanceSampler, resource: set.distanceSampler },
  { binding: b.sampler, resource: set.sampler },
  { binding: b.block, resource: { buffer: set.block } },
]
