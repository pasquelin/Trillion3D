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
 * `disk.zw` turns the half lines and slides their steps, the pixel's noise where the image is averaged over time, still elsewhere.
 * Cost: half of `PAGED_SHADOW_DISK_LINES` × `PAGED_SHADOW_DISK_STEPS` texels of the pool where these leave the receiver wholly lit or
 * wholly hidden, all of them in the penumbra itself; and the page table where a step leaves its page.
 */
import { type WgslDecl, wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { PI } from '../../../../../../math/src/wgsl/constants.ts'
import { PAGED_SHADOW_TRACE_RESULT_WGSL } from './traceCommonWgsl.ts'
import { pagedShadowTraceFilteredWgsl } from './traceFilteredWgsl.ts'

/** The half lines the disk is cut in, and the texels read along each. */
const PAGED_SHADOW_DISK_LINES = 8
const PAGED_SHADOW_DISK_STEPS = 6
/** The half lines' turn and their steps' slide (`pagedShadowDisk`) where no image is averaged with the next. Turned a
 *  quarter of their angle, the eight ends lie at eight places across an axis of the map, five where they lie on it: a post along that
 *  axis is met by one of them at a time. */
export const PAGED_SHADOW_DISK_STILL = [0.25, 0.5] as const

/** The disk's pattern, and what a pass sets of it before a sun's trace. */
const DISK_PATTERN_WGSL = /* @__PURE__ */ wgslBlock(
  'DISK_PATTERN_WGSL',
  [],
  /* wgsl */ `
const PAGED_SHADOW_DISK_LINES:u32=${PAGED_SHADOW_DISK_LINES}u;
const PAGED_SHADOW_DISK_STEPS:u32=${PAGED_SHADOW_DISK_STEPS}u;
/** The disk the next sun's trace reads (\`pagedShadowSunDisk\`), which its pass writes before it: the distance of the farthest
 *  occluder looked for, the tangent of the sun's angular radius, the half lines' turn and their steps' slide, each in [0, 1). */
var<private> pagedShadowDisk:vec4f=vec4f(0.0);
/** The rings of the disk inside \`radius\` of it: a bit a ring of equal area, the innermost first. */
fn pagedShadowDiskRings(radius:f32)->u32{
 let rings=u32(round(32.0*radius*radius));
 return select((1u<<(rings&31u))-1u,0xffffffffu,rings>31u);
}
/** The place along a half line of the step \`i\`, a share of its length. */
fn pagedShadowDiskPlace(i:f32)->f32{
 let t=i/f32(PAGED_SHADOW_DISK_STEPS);
 return t*sqrt(t);
}
/** The rings an occluder met by the step \`i\`, at \`at\` along its half line, hides of a disk of \`radius\` at its height: those the step tells,
 *  \`wide\` of a step either way, from the centre for the first and to the end for the last. */
fn pagedShadowDiskHidden(i:u32,at:f32,wide:f32,radius:f32)->u32{
 let inner=select(pagedShadowDiskPlace(max(at-wide,0.0)),0.0,f32(i)<2.0*wide);
 let outer=select(1.0,pagedShadowDiskPlace(at+wide),f32(i)+2.0*wide<f32(PAGED_SHADOW_DISK_STEPS));
 return pagedShadowDiskRings(min(outer/radius,1.0))&~pagedShadowDiskRings(min(inner/radius,1.0));
}
`,
)

/** The disk's read of a sun's map, its pages read as the filtered read's (`traceFilteredWgsl.ts`). */
const DISK_READ_TEXT = /* wgsl */ `
/** The share of the disk \`disk\` (\`pagedShadowDisk\`) of the sun of map \`m\` that reaches \`startInMap\` on the plane of \`normal\`, and the
 *  mean distance of the occluders met; every texel is compared with the plane as the filtered read's (\`pagedShadowSunRead\`). */
fn pagedShadowSunDisk(m:PagedShadowLightMap,startInMap:vec3f,normal:vec3f,disk:vec4f)->PagedShadowTraceResult{
 let read=pagedShadowSunRead(m,startInMap,normal);
 let start=read.start;
 let size=f32(pagedShadowTexelsAtLevel(0u));
 let halfClimb=0.5*(abs(read.slope.x)+abs(read.slope.y))/size;
 let depthScale=pagedShadowMapDepthScale(m);
 let lengthUv=disk.x*disk.y*read.uvPerUnit;
 var ray=read.ray;
 var rings:array<u32,${PAGED_SHADOW_DISK_LINES}>;
 var distances=0.0;
 var met=0.0;
 var shut=false;
 // The odd steps first, the disk's rim with them: a receiver they all find lit, or all find hidden with no ring left between two of them,
 // is told by them alone; the even ones fill between.
 for(var filled=0u;filled<2u;filled++){
  var closed=0u;
  for(var j=0u;j<PAGED_SHADOW_DISK_LINES;j++){
   let angle=2.0*PI*(f32(j)+disk.z)/f32(PAGED_SHADOW_DISK_LINES);
   let along=vec2f(cos(angle),sin(angle))*lengthUv;
   // Each half line's steps slide by the golden ratio past the last one's: no ring of the disk is met by all at once.
   let slide=fract(disk.w+f32(j)*0.61803399);
   var alone=0u;
   for(var i=1u-filled;i<PAGED_SHADOW_DISK_STEPS;i+=2u){
    let at=f32(i)+slide;
    let centre=(floor((start.xy+along*pagedShadowDiskPlace(at))*size)+0.5)/size;
    let t=pagedShadowRayTexel(&ray,m.handle,centre);
    if(!t.valid){continue;}
    let stored=pagedShadowClipmapTexelDepth(t,pagedShadowPoolDepth(t.poolTexel));
    // Over the plane, and over the receiver itself: a texel below it down the plane's slope stands beside no disk.
    if(stored<=start.z+dot(read.slope,centre-start.xy)+halfClimb*t.span||stored<=start.z){continue;}
    let above=(stored-start.z)/depthScale;
    // The disk's radius at that height, a share of the half line; one past the farthest looked for is taken there.
    let radius=min(above/disk.x,1.0);
    rings[j]|=pagedShadowDiskHidden(i,at,0.5,radius);
    alone|=pagedShadowDiskHidden(i,at,1.0,radius);
    distances+=above;
    met+=1.0;
   }
   closed+=select(0u,1u,alone==0xffffffffu);
  }
  if(filled==0u){
   shut=closed==PAGED_SHADOW_DISK_LINES&&met==f32(PAGED_SHADOW_DISK_LINES*PAGED_SHADOW_DISK_STEPS/2u);
   if(met==0.0||shut){break;}
  }
 }
 var hidden=0u;
 for(var j=0u;j<PAGED_SHADOW_DISK_LINES;j++){hidden+=select(countOneBits(rings[j]),32u,shut);}
 var result=pagedShadowEmptyTrace();
 result.rayCount=1u;
 result.shadowFactor=1.0-f32(hidden)/f32(32u*PAGED_SHADOW_DISK_LINES);
 if(met>0.0){result.occluderDistance=distances/met;}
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
      PI,
      DISK_PATTERN_WGSL,
    ],
    DISK_READ_TEXT,
  )
