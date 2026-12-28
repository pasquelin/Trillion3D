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
 * keeps the texel nearest the sun alone, so a leaf that goes on under a higher one seems to end at its edge, and light to pass between
 * their two heights. So a texel next to one a little higher (up to 2.4 times as high, fading out at 3), out along the half line, hides the rings between
 * the two as well, never past a texel that met the light: one crown's shade holds no such streak. An occluder wholly under another, or low under a far one, is not seen past it.
 *
 * `noise` turns the half lines and slides their steps, the pixel's noise where the image is averaged over time, still elsewhere.
 * The first step is the half line's core, a texel of the map long whatever the tile's farthest occluder: a small occluder low over the
 * receiver, and an edge at its contact, are read at their own scale beside a wide penumbra as alone. A texel of no page is left out.
 * An occluder narrower than the texels' gap, low under a wide penumbra, keeps a part of its shadow.
 *
 * The half lines and their texels follow the steps a sun's trace is asked (`shadowSamplesPerRayDirectional`, `pagedShadowDiskCounts`).
 * Cost: at the default, 4 half lines of 4 texels, 16 texels of the pool; at 8 (the cinematic level) and in between, a first round of the
 * core and every other step, 32 of the 56, which alone tells a receiver wholly lit or wholly hidden, and the rest in the penumbra itself;
 * and the page table where a step leaves its page.
 */
import { type WgslDecl, wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { PI } from '../../../../../../math/src/wgsl/constants.ts'
import { PAGED_SHADOW_TRACE_RESULT_WGSL } from './traceCommonWgsl.ts'
import { pagedShadowTraceFilteredWgsl } from './traceFilteredWgsl.ts'

/** The half lines the disk is cut in and the texels read along each, by the steps a sun's trace is asked (`shadowSamplesPerRayDirectional`):
 *  as many of both, from `PAGED_SHADOW_DISK_LEAST` to `PAGED_SHADOW_DISK_LINES` half lines, of `PAGED_SHADOW_DISK_STEPS` texels at most. */
const PAGED_SHADOW_DISK_LEAST = 4
const PAGED_SHADOW_DISK_LINES = 8
const PAGED_SHADOW_DISK_STEPS = 7
/** The most of a half line its core takes: the first step's texels, the rest of the steps lying past them. */
const PAGED_SHADOW_DISK_CORE = 0.2
/** A lower occluder goes on whole under one up to the first of these many times as high, less and less up to the second, then not:
 *  no line where a height crosses a bound. */
const PAGED_SHADOW_DISK_UNDER = [2.4, 3] as const
/** The half lines' turn and their steps' slide (`pagedShadowDisk`) where no image is averaged with the next. Turned a
 *  quarter of their angle, the eight ends lie at eight places across an axis of the map, five where they lie on it: a post along that
 *  axis is met by one of them at a time. */
export const PAGED_SHADOW_DISK_STILL = [0.25, 0.5] as const

/** The disk's pattern, and what a pass sets of it before a sun's trace. */
const DISK_PATTERN_WGSL = /* @__PURE__ */ wgslBlock(
  'DISK_PATTERN_WGSL',
  [PI],
  /* wgsl */ `
const PAGED_SHADOW_DISK_LEAST:u32=${PAGED_SHADOW_DISK_LEAST}u;
const PAGED_SHADOW_DISK_LINES:u32=${PAGED_SHADOW_DISK_LINES}u;
const PAGED_SHADOW_DISK_STEPS:u32=${PAGED_SHADOW_DISK_STEPS}u;
const PAGED_SHADOW_DISK_CORE:f32=${PAGED_SHADOW_DISK_CORE};
const PAGED_SHADOW_DISK_UNDER:vec2f=vec2f(${PAGED_SHADOW_DISK_UNDER.join()});
/** A sun's disk as a trace reads it: the distance of the farthest occluder looked for, the tangent of the sun's angular radius, the
 *  half lines' turn and their steps' slide (\`noise\`, each in [0, 1)); and the ellipse the disk of any occluder is held to, its
 *  half axes shares of the farthest's radius (\`held\`), the first along \`axis\` in the world (none: the map's own); the half lines
 *  it is read along (\`lines\`) and the texels along each (\`steps\`, \`pagedShadowDiskCounts\`). */
struct PagedShadowDisk{farthest:f32,tangent:f32,noise:vec2f,axis:vec3f,held:vec2f,lines:u32,steps:u32,}
/** The disk the next sun's trace reads (\`pagedShadowSunDisk\`), which its pass writes before it. */
var<private> pagedShadowDisk:PagedShadowDisk;
/** The half lines and the texels along each a trace of \`asked\` steps reads the disk by. */
fn pagedShadowDiskCounts(asked:u32)->vec2u{
 let lines=clamp(asked,PAGED_SHADOW_DISK_LEAST,PAGED_SHADOW_DISK_LINES);
 return vec2u(lines,min(lines,PAGED_SHADOW_DISK_STEPS));
}
/** The rings of the disk inside a circle of it, \`area\` its share of the disk's (one past the rim is the whole disk): a bit a ring of
 *  equal area, the innermost first. */
fn pagedShadowDiskRings(area:f32)->u32{
 let rings=u32(round(32.0*min(area,1.0)));
 return select((1u<<(rings&31u))-1u,0xffffffffu,rings>31u);
}
/** The place at \`at\` steps past the core along a half line, a share of its length, \`perStep\` the inverse of its steps past the core:
 *  the core's end, \`core\`, before the first. */
fn pagedShadowDiskPlace(at:f32,core:f32,perStep:f32)->f32{
 let t=max(at,0.0)*perStep;
 return core+(1.0-core)*t*sqrt(t);
}
/** The rings the step \`i\` of \`steps\`, slid by \`slide\`, tells of a disk at its texel's height, \`inverseArea\` the half line's area over
 *  that disk's: those \`wide\` of a step either way, from the centre for the core's and to the end for the last. The shares of the disk's
 *  area where they start (x) and end (y). */
fn pagedShadowDiskTold(i:u32,steps:u32,slide:f32,wide:f32,core:f32,perStep:f32,inverseArea:f32)->vec2f{
 let at=f32(i)-1.0+slide;
 let inner=select(pagedShadowDiskPlace(at-wide,core,perStep),0.0,i==0u);
 let outer=select(1.0,pagedShadowDiskPlace(at+wide,core,perStep),f32(i)+2.0*wide<f32(steps));
 return vec2f(inner*inner,outer*outer)*inverseArea;
}
/** The rings of the disk between two shares of its area. */
fn pagedShadowDiskBetween(area:vec2f)->u32{return pagedShadowDiskRings(area.y)&~pagedShadowDiskRings(area.x);}
/** A half line of the disk as its texels are read: its end in the map's UV from the receiver (\`along\`), that end in the disk's own axes
 *  (\`end\`), its core's share of it and its steps' slide. */
struct PagedShadowDiskLine{along:vec2f,end:vec2f,core:f32,slide:f32,}
`,
)

/** The disk's read of a sun's map, its pages read as the filtered read's (`traceFilteredWgsl.ts`). */
const DISK_READ_TEXT = /* wgsl */ `
/** The half line \`j\` of \`disk\`, turned to \`way\`: its end on the ellipse the disk is held to, its core a texel of the map long, however
 *  far the line is read, so what stands low over the receiver is met at its own scale; the slide of its steps the golden ratio past the
 *  last line's: no ring of the disk is met by all at once. */
fn pagedShadowDiskLineOf(way:vec2f,j:u32,spread:vec2f,across:vec2f,lengthUv:f32,size:f32,disk:PagedShadowDisk)->PagedShadowDiskLine{
 let end=way*spread/length(way*spread/disk.held);
 let along=(across*end.x+vec2f(-across.y,across.x)*end.y)*lengthUv;
 let core=min(1.0/(length(end)*lengthUv*size),PAGED_SHADOW_DISK_CORE);
 return PagedShadowDiskLine(along,end,core,fract(disk.noise.y+f32(j)*0.61803399));
}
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
 let lines=disk.lines;
 let steps=disk.steps;
 let perStep=1.0/f32(steps-1u);
 let heightShare=1.0/(depthScale*disk.farthest);
 let apart=2.0*PI/f32(lines);
 let first=vec2f(cos(apart*disk.noise.x),sin(apart*disk.noise.x));
 let turn=vec2f(cos(apart),sin(apart));
 var ray=read.ray;
 var rings:array<u32,PAGED_SHADOW_DISK_LINES>;
 // The texels of no page, a bit each: a byte a half line.
 var absent=vec2u(0u);
 // The heights the first of two rounds met, none where it met the light: the second goes over them in their place along the half line.
 var stood:array<f32,PAGED_SHADOW_DISK_LINES*PAGED_SHADOW_DISK_STEPS>;
 var heights=0.0;
 var met=0u;
 var seen=0u;
 var shut=false;
 // Past the fewest lines, the core and every other step first, the odd lines' between the even ones': a receiver they all find lit, or all
 // find hidden with no ring left between two of them, is told by them alone; the others fill between. The fewest are read at once: half
 // of them would tell a penumbra's rim from the light, or from the shadow, by too few texels.
 let parted=lines>PAGED_SHADOW_DISK_LEAST;
 for(var filled=0u;filled<2u;filled++){
  var closed=true;
  var way=first;
  for(var j=0u;j<lines;j++){
   let line=pagedShadowDiskLineOf(way,j,spread,across,lengthUv,size,disk);
   way=vec2f(way.x*turn.x-way.y*turn.y,way.x*turn.y+way.y*turn.x);
   var own=rings[j];
   var alone=0u;
   var last=1.0;
   var over=0.0;
   for(var i=0u;i<steps;i++){
    let kept=j*PAGED_SHADOW_DISK_STEPS+i;
    let again=parted&&(i==0u||((i+j)&1u)==0u)!=(filled==0u);
    var above=0.0;
    if(again){above=stood[kept];}
    else{
     let place=select(pagedShadowDiskPlace(f32(i)-1.0+line.slide,line.core,perStep),line.core*sqrt(line.slide),i==0u);
     let centre=(floor((start.xy+line.along*place)*size)+0.5)/size;
     seen+=1u;
     let t=pagedShadowRayTexel(&ray,m.handle,centre);
     if(!t.valid){absent[j>>2u]|=1u<<(8u*(j&3u)+i);last=1.0;continue;}
     let stored=pagedShadowClipmapTexelDepth(t,pagedShadowPoolDepth(t.poolTexel));
     // Over the plane, and over the receiver itself: a texel below it down the plane's slope stands beside no disk.
     if(stored>start.z+max(dot(read.slope,centre-start.xy)+halfClimb*t.span,0.0)){
      above=(stored-start.z)*heightShare;
      heights+=above;
      met+=1u;
      if(parted){stood[kept]=above;}
     }
    }
    if(above<=0.0){last=1.0;continue;}
    // The disk's radius at that height is a share of the half line's; one past the farthest looked for is taken there.
    let past=line.end/min(vec2f(above),disk.held);
    let inverseArea=max(dot(past,past),1.0);
    // From where the last texel's rings end, under an occluder a little higher: this one goes on under it.
    let told=pagedShadowDiskTold(i,steps,line.slide,0.5,line.core,perStep,inverseArea);
    let fade=saturate((over/above-PAGED_SHADOW_DISK_UNDER.x)/(PAGED_SHADOW_DISK_UNDER.y-PAGED_SHADOW_DISK_UNDER.x));
    own|=pagedShadowDiskBetween(vec2f(min(told.x,mix(last,told.x,fade)),told.y));
    last=told.y;
    over=above;
    if(parted&&filled==0u&&met==seen){alone|=pagedShadowDiskBetween(pagedShadowDiskTold(i,steps,line.slide,1.0,line.core,perStep,inverseArea));}
   }
   rings[j]=own;
   closed=closed&&alone==0xffffffffu;
  }
  shut=parted&&filled==0u&&closed&&met==seen;
  if(!parted||shut||met==0u){break;}
 }
 var result=pagedShadowEmptyTrace();
 result.rayCount=1u;
 if(met==0u){return result;}
 let height=heights/f32(met);
 result.occluderDistance=height*disk.farthest;
 result.shadowFactor=0.0;
 if(shut){return result;}
 // The disk at the height of what was met: each half line counts for its sector of it, and a texel of no page, which tells nothing,
 // for the rings it stands over there; under a quarter of the disk told, the rest of the quarter
 // counts as light: a few texels at its rim decide no pixel.
 let mean=min(vec2f(height),disk.held);
 var hidden=0.0;
 var told=0.0;
 var whole=0.0;
 var way=first;
 for(var j=0u;j<lines;j++){
  let line=way*spread;
  let sector=1.0/dot(line/mean,line/mean);
  var lost=0u;
  let none=(absent[j>>2u]>>(8u*(j&3u)))&255u;
  if(none!=0u){
   let gap=pagedShadowDiskLineOf(way,j,spread,across,lengthUv,size,disk);
   let over=gap.end/mean;
   for(var i=0u;i<steps;i++){
    if((none&(1u<<i))!=0u){lost|=pagedShadowDiskBetween(pagedShadowDiskTold(i,steps,gap.slide,0.5,gap.core,perStep,max(dot(over,over),1.0)));}
   }
  }
  hidden+=sector*f32(countOneBits(rings[j]));
  told+=sector*f32(countOneBits(rings[j]|~lost));
  whole+=sector*32.0;
  way=vec2f(way.x*turn.x-way.y*turn.y,way.x*turn.y+way.y*turn.x);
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
