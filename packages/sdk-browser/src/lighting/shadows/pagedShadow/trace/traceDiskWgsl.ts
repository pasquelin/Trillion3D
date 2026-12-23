/**
 * THE PART OF A SUN'S DISK ITS MAP HIDES (`pagedShadowSunDisk`): the soft shadow of a sun of no ray (`shadowRayCountDirectional`
 * 0) in the tiles a penumbra reaches, in the place of the filtered read (`traceFilteredWgsl.ts`), whose window of 4×4 texels
 * draws an edge as wide at every distance from the occluder.
 *
 * Seen from the receiver, a texel of the map `r` across the light from it, whose occluder stands `h` above it along the light,
 * hides the disk at `r / (h · tan a)` of its radius, `a` the sun's angular radius. The disk is cut in `PAGED_SHADOW_DISK_LINES`
 * half lines from its centre; along each, `PAGED_SHADOW_DISK_STEPS` texels are read out to where the farthest occluder the tile
 * knows would leave the disk, denser near the receiver, and each hides the span of the half line its step covers, seen from its
 * own height. The share is the part of the disk no texel hides: a UNION, kept as the bits of 32 rings of equal area.
 *
 * So two occluders of different heights over one receiver each hide what they hide: a pixel is never given one distance for both,
 * the mean of which is the height of neither — a hard edge where the two meet, a dark line in the light between them. The map
 * keeps the texel nearest the sun alone: an occluder wholly under another is not seen past it, as by a ray marched in the map.
 *
 * `noise` turns the half lines and slides their steps, the pixel's noise where the image is averaged over time, still elsewhere.
 * The first step is the half line's core, a texel of the map long whatever the tile's farthest occluder: a small occluder low over the
 * receiver, and an edge at its contact, are read at their own scale beside a wide penumbra as alone. A texel of no page is left out.
 * The first round reads half the steps of each half line, the even lines' between the odd ones'; what stands between them all is not
 * seen: an occluder narrower than their gap, low under a wide penumbra, keeps a part of its shadow.
 * Cost: the core and every other step, 32 texels of the pool, where these leave the receiver wholly lit or wholly hidden, all 56 of
 * them in the penumbra itself; and the page table where a step leaves its page.
 */
import { type WgslDecl, wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { PI } from '../../../../../../math/src/wgsl/constants.ts'
import { PAGED_SHADOW_TRACE_RESULT_WGSL } from './traceCommonWgsl.ts'
import { pagedShadowTraceFilteredWgsl } from './traceFilteredWgsl.ts'

/** The half lines the disk is cut in, and the texels read along each. */
const PAGED_SHADOW_DISK_LINES = 8
const PAGED_SHADOW_DISK_STEPS = 7
/** The most of a half line its core takes: the first step's texels, the rest of the steps lying past them. */
const PAGED_SHADOW_DISK_CORE = 0.2
/** The half lines' turn and their steps' slide (`pagedShadowDisk`) where no image is averaged with the next. Turned a
 *  quarter of their angle, the eight ends lie at eight places across an axis of the map, five where they lie on it: a post along that
 *  axis is met by one of them at a time. */
export const PAGED_SHADOW_DISK_STILL = [0.25, 0.5] as const

/** The disk's pattern, and what a pass sets of it before a sun's trace. */
const DISK_PATTERN_WGSL = /* @__PURE__ */ wgslBlock(
  'DISK_PATTERN_WGSL',
  [PI],
  /* wgsl */ `
const PAGED_SHADOW_DISK_LINES:u32=${PAGED_SHADOW_DISK_LINES}u;
const PAGED_SHADOW_DISK_STEPS:u32=${PAGED_SHADOW_DISK_STEPS}u;
const PAGED_SHADOW_DISK_CORE:f32=${PAGED_SHADOW_DISK_CORE};
/** A sun's disk as a trace reads it: the distance of the farthest occluder looked for, the tangent of the sun's angular radius, the
 *  half lines' turn and their steps' slide (\`noise\`, each in [0, 1)); and the ellipse the disk of any occluder is held to, its
 *  half axes shares of the farthest's radius (\`held\`), the first along \`axis\` in the world (none: the map's own). */
struct PagedShadowDisk{farthest:f32,tangent:f32,noise:vec2f,axis:vec3f,held:vec2f,}
/** The disk the next sun's trace reads (\`pagedShadowSunDisk\`), which its pass writes before it. */
var<private> pagedShadowDisk:PagedShadowDisk;
/** The rings of the disk inside \`radius\` of it: a bit a ring of equal area, the innermost first. */
fn pagedShadowDiskRings(radius:f32)->u32{
 let rings=u32(round(32.0*radius*radius));
 return select((1u<<(rings&31u))-1u,0xffffffffu,rings>31u);
}
/** The half line \`j\` turned by \`turn\`, its two axes stretched by \`spread\`. */
fn pagedShadowDiskLine(j:u32,turn:f32,spread:vec2f)->vec2f{
 let angle=2.0*PI*(f32(j)+turn)/f32(PAGED_SHADOW_DISK_LINES);
 return vec2f(cos(angle),sin(angle))*spread;
}
/** The slide of the steps of the half line \`j\`, the golden ratio past the last one's: no ring of the disk is met by all at once. */
fn pagedShadowDiskSlide(j:u32,slide:f32)->f32{return fract(slide+f32(j)*0.61803399);}
/** The place at \`at\` steps past the core along a half line, a share of its length: the core's end, \`core\`, before the first. */
fn pagedShadowDiskPlace(at:f32,core:f32)->f32{
 let t=max(at,0.0)/f32(PAGED_SHADOW_DISK_STEPS-1u);
 return core+(1.0-core)*t*sqrt(t);
}
/** The rings the step \`i\`, slid by \`slide\`, tells of a disk of \`radius\` at its texel's height: those \`wide\` of a step either way, from
 *  the centre for the core's and to the end for the last. */
fn pagedShadowDiskTold(i:u32,slide:f32,wide:f32,core:f32,radius:f32)->u32{
 let at=f32(i)-1.0+slide;
 let inner=select(pagedShadowDiskPlace(at-wide,core),0.0,i==0u);
 let outer=select(1.0,pagedShadowDiskPlace(at+wide,core),f32(i)+2.0*wide<f32(PAGED_SHADOW_DISK_STEPS));
 return pagedShadowDiskRings(min(outer/radius,1.0))&~pagedShadowDiskRings(min(inner/radius,1.0));
}
`,
)

/** The disk's read of a sun's map, its pages read as the filtered read's (`traceFilteredWgsl.ts`). */
const DISK_READ_TEXT = /* wgsl */ `
/** The share of the disk \`disk\` (\`pagedShadowDisk\`) of the sun of map \`m\` that reaches \`startInMap\` on the plane of \`normal\`, and the
 *  mean distance of the occluders met; every texel is compared with the plane as the filtered read's (\`pagedShadowSunRead\`). */
fn pagedShadowSunDisk(m:PagedShadowLightMap,startInMap:vec3f,normal:vec3f,disk:PagedShadowDisk)->PagedShadowTraceResult{
 let read=pagedShadowSunRead(m,startInMap,normal);
 let start=read.start;
 let size=f32(pagedShadowTexelsAtLevel(0u));
 let halfClimb=0.5*(abs(read.slope.x)+abs(read.slope.y))/size;
 let depthScale=pagedShadowMapDepthScale(m);
 let lengthUv=disk.farthest*disk.tangent*read.uvPerUnit;
 let axis=(pagedShadowProjectionOf(m.handle).shiftedToMapUv*vec4f(disk.axis,0.0)).xy;
 let across=select(vec2f(1.0,0.0),axis/max(length(axis),1e-20),dot(disk.axis,disk.axis)>0.0);
 // Between the farthest occluder's ellipse and a near one's circle: neither's lines all lean one way.
 let spread=sqrt(disk.held);
 var ray=read.ray;
 var rings:array<u32,PAGED_SHADOW_DISK_LINES>;
 var absent:array<u32,PAGED_SHADOW_DISK_LINES>;
 var distances=0.0;
 var met=0.0;
 var shut=false;
 // The core and every other step first, the odd lines' between the even ones': a receiver they all find lit, or all find hidden with
 // no ring left between two of them, is told by them alone; the others fill between.
 for(var filled=0u;filled<2u;filled++){
  var closed=0u;
  for(var j=0u;j<PAGED_SHADOW_DISK_LINES;j++){
   let line=pagedShadowDiskLine(j,disk.noise.x,spread);
   let end=line/length(line/disk.held);
   let along=(across*end.x+vec2f(-across.y,across.x)*end.y)*lengthUv;
   // The core is a texel long, however far the line is read: what stands low over the receiver is met at its own scale.
   let core=min(1.0/(length(end)*lengthUv*size),PAGED_SHADOW_DISK_CORE);
   let slide=pagedShadowDiskSlide(j,disk.noise.y);
   var alone=0u;
   for(var i=0u;i<PAGED_SHADOW_DISK_STEPS;i++){
    if((i==0u||((i+j)&1u)==0u)!=(filled==0u)){continue;}
    let place=select(pagedShadowDiskPlace(f32(i)-1.0+slide,core),core*sqrt(slide),i==0u);
    let centre=(floor((start.xy+along*place)*size)+0.5)/size;
    let t=pagedShadowRayTexel(&ray,m.handle,centre);
    if(!t.valid){absent[j]|=1u<<i;continue;}
    let stored=pagedShadowClipmapTexelDepth(t,pagedShadowPoolDepth(t.poolTexel));
    // Over the plane, and over the receiver itself: a texel below it down the plane's slope stands beside no disk.
    if(stored<=start.z+dot(read.slope,centre-start.xy)+halfClimb*t.span||stored<=start.z){continue;}
    let above=(stored-start.z)/depthScale;
    // The disk's radius at that height, a share of the half line; one past the farthest looked for is taken there.
    let radius=min(1.0/length(end/min(vec2f(above/disk.farthest),disk.held)),1.0);
    rings[j]|=pagedShadowDiskTold(i,slide,0.5,core,radius);
    alone|=pagedShadowDiskTold(i,slide,1.0,core,radius);
    distances+=above;
    met+=1.0;
   }
   closed+=select(0u,1u,alone==0xffffffffu);
  }
  if(filled==0u){
   shut=closed==PAGED_SHADOW_DISK_LINES&&met==f32(PAGED_SHADOW_DISK_LINES*(PAGED_SHADOW_DISK_STEPS+1u)/2u);
   if(met==0.0||shut){break;}
  }
 }
 var result=pagedShadowEmptyTrace();
 result.rayCount=1u;
 if(met==0.0){return result;}
 result.occluderDistance=distances/met;
 result.shadowFactor=0.0;
 if(shut){return result;}
 // The disk at the height of what was met: each half line counts for its sector of it, and a texel of no page, which tells nothing,
 // for the rings it stands over there; under a quarter of the disk told, the rest of the quarter
 // counts as light: a few texels at its rim decide no pixel.
 let mean=min(vec2f(distances/met/disk.farthest),disk.held);
 var hidden=0.0;
 var told=0.0;
 var whole=0.0;
 for(var j=0u;j<PAGED_SHADOW_DISK_LINES;j++){
  let line=pagedShadowDiskLine(j,disk.noise.x,spread);
  let sector=1.0/dot(line/mean,line/mean);
  var lost=0u;
  if(absent[j]!=0u){
   let end=line/length(line/disk.held);
   let core=min(1.0/(length(end)*lengthUv*size),PAGED_SHADOW_DISK_CORE);
   let radius=min(1.0/length(end/mean),1.0);
   for(var i=0u;i<PAGED_SHADOW_DISK_STEPS;i++){
    if((absent[j]&(1u<<i))!=0u){lost|=pagedShadowDiskTold(i,pagedShadowDiskSlide(j,disk.noise.y),0.5,core,radius);}
   }
  }
  hidden+=sector*f32(countOneBits(rings[j]));
  told+=sector*f32(countOneBits(rings[j]|~lost));
  whole+=sector*32.0;
 }
 result.shadowFactor=1.0-hidden/max(told,0.25*whole);
 return result;
}
`

/** The disk's read, over the pages of `pool`; `visualize` and `edge` as the filtered read's, whose module it shares. */
export const pagedShadowTraceDiskWgsl = (pool: WgslDecl, visualize = false, edge = false) =>
  wgslBlock(
    `pagedShadowTraceDiskWgsl(${visualize ? 'visualize, ' : ''}${edge ? 'edge' : 'taps'})`,
    [
      PAGED_SHADOW_TRACE_RESULT_WGSL,
      pagedShadowTraceFilteredWgsl(pool, visualize, edge),
      DISK_PATTERN_WGSL,
    ],
    DISK_READ_TEXT,
  )
