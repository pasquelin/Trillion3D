import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { segmentBoxSpan } from '../../../../math/src/wgsl/geometry.ts'
import { interleavedGradientNoise } from '../../../../math/src/wgsl/sampling.ts'
import { worldFieldReadWgsl } from './globalReadWgsl.ts'

/**
 * A RAY MARCHED THROUGH THE WORLD FIELD (`gdfTrace`), over the reads of `globalReadWgsl.ts`: the
 * distance to the nearest surface stepped along the ray, the field's clipmaps in turn from the finest that
 * holds the ray's start, until a surface is met. Lengths are the field's unit, the centimetre, the positions
 * TRANSLATED (`gdfTranslated`).
 *
 * THE MARCH. The ray starts at `start + minTrace · dir` in the clipmap that holds that point (`gdfClipmapAt`: the
 * finest whose box holds it by more than a voxel's half). Each clipmap is traversed between where the ray enters its
 * box, drawn in by a voxel's half, and where it leaves it (`segmentBoxSpan`), no earlier than the
 * time the clipmap before left off; the next resumes there. In a clipmap, at most `traceSteps` steps: at
 * each, the coarse mip is read at the sample, its distance in the range of the mip; where the sample lies
 * in an allocated page and the mip is under the distance at which the pages take over, the page is read
 * instead, filtered, in the clipmap's range (four voxels either side of a surface), and a page flagged as
 * reached by two-sided meshes alone (its coverage bit) has the coverage the coverage atlas gives there,
 * filtered, a voxel's 0 or 1 (`gdfCoverageSample`) — a coverage of 0 whole with the view's
 * `simpleCoverage` flag, the atlas unread —, else 1. The largest distance read so far
 * is kept (`maxDistance`).
 *
 * THE SURFACE. A sample is on the surface where its distance is under the amount the surface is
 * expanded by: a voxel's half times the share of the time (the ray's time from the clipmap's bias, or the
 * largest distance read so far, by `expandByTime`) over a voxel, held to 1, times the scale of the
 * coverage (`expandNotCovered` to `expandCovered`). The hit time is the sample's time plus its distance, less the
 * expansion, from 0 on. A dithered ray (`dithered`) is stopped at a sample that is not covered only where
 * the noise of its step and of its whole trace, at the pixel `ditherCoord` and the turn `turn` of the images, are under the thresholds
 * (`ditherStep`, `ditherTrace`) once weighed by the share not covered; a covered one always.
 * Else the step is the distance times `stepFactor`, at least a voxel's half times `minStepFactor`, times
 * `minStepNotCovered` to 1 by the coverage. A ray that spends its steps in the last clipmap, the last distance it read under a voxel
 * (`GDF_SKIM_VOXELS` half voxels), skims a surface it has no coarser clipmap to go on past: a ray that reads the light of what it meets (`skims`, `gdfTraceRay`) meets it at its
 * last sample, one that asks whether something stands in its way (`gdfTraceInput`) meets nothing there. The result (`GdfTraceResult`): the hit time, -1 where the ray met nothing,
 * the clipmap it was in, the steps taken in all and the amount the surface was expanded by. A ray also names the
 * largest distance it starts from (`initialMax`, for a surface expanded by it), a start and an end bias in voxels
 * of each clipmap (`rayBias`, `rayEndBias`) and, by `gdfTraceInput`, nothing else: no dither, expanded by the time. `gdfTraceRay` is the ray the callers share, from a world point.
 *
 * `gdfNormal`: the direction the distance grows in at a point of a clipmap, the central difference of the pages a half voxel
 * either side along each axis, normalised, the `fallback` where it is under 0.001. `gdfClipRayOutside`: the ray
 * from `origin` along `dir`, `length` long, drawn out of the outermost clipmap's box — where it leaves it, pulled back
 * by the share of the length that `steps` jittered steps of a trace starting there span —, as the distance it
 * starts at and the length left; unchanged where it never meets the box. Both need a field of one clipmap at least.
 */
/** The half voxels of its clipmap (`voxelExtent`) from a surface within which a ray counts as having come near it (`GdfTraceResult.nearTime`), once it stood further than that from the one it left: a thin thing the field holds no surface of still reads about one voxel away. */
const GDF_NEAR_VOXELS = 2
/** The half voxels of its clipmap past which a ray has left the surface it started from, whatever the field reads there: a grazing ray never stands further than `GDF_NEAR_VOXELS` from it. */
const GDF_LEFT_VOXELS = 4
/** The half voxels of the last clipmap within which a ray that spent its steps there skims a surface: one that reads light (`skims`) meets it at its last sample. */
const GDF_SKIM_VOXELS = 2
/** The half voxels of a clipmap by which the box of every placement is grown for a march to end past it, over the most the settings expand a surface by: twice the reach of a page's distances (four
 *  voxels), so that neither a page nor the coarse mip, off by its own voxel, reads near a surface there. */
const GDF_HELD_VOXELS = 16
/** The march's types, the rays given to it, and the clipmap a point begins in. */
const gdfRayText = (near: boolean) => `
struct GdfTraceInput{start:vec3f,dir:vec3f,minTrace:f32,maxTrace:f32,stepFactor:f32,minStepFactor:f32,expandByTime:bool,initialMax:f32,rayBias:f32,rayEndBias:f32,dithered:bool,ditherCoord:vec2f,turn:f32,skims:bool,}
struct GdfTraceResult{hitTime:f32,clipmap:u32,steps:u32,expand:f32,${near ? 'nearTime:f32,' : ''}}
struct GdfClipped{start:f32,length:f32,}
/** A ray from \`start\` along \`dir\` between \`minTrace\` and \`maxTrace\`: expanded by the time, not dithered, no bias. It asks whether
 *  something stands in its way: one that runs out of steps along a surface (\`skims\`) is stopped by nothing. */
fn gdfTraceInput(start:vec3f,dir:vec3f,minTrace:f32,maxTrace:f32,stepFactor:f32,minStepFactor:f32)->GdfTraceInput{
 return GdfTraceInput(start,dir,minTrace,maxTrace,stepFactor,minStepFactor,true,0.0,0.0,0.0,false,vec2f(0.0),0.0,false);
}
/** The ray from the world point \`start\` (centimetres) along \`dir\` between \`begin\` and \`end\`, marched by \`stepFactor\`: its surface expanded by the ray's
 *  time where \`expandByTime\`, else by the largest distance read; where \`dithered\`, stopped on an uncovered sample by the noise of the texel \`coord\` and of \`turn\`.
 *  Its caller reads the light of what it meets: out of steps along a surface, it meets that surface (\`skims\`). */
fn gdfTraceRay(start:vec3f,dir:vec3f,begin:f32,end:f32,stepFactor:f32,expandByTime:bool,dithered:bool,coord:vec2u,turn:f32)->GdfTraceResult{
 var input=gdfTraceInput(gdfTranslated(start),dir,begin,end,stepFactor,1.0);
 input.expandByTime=expandByTime;
 input.dithered=dithered;
 input.ditherCoord=vec2f(coord);
 input.turn=turn;
 input.skims=true;
 return gdfTrace(input);
}
fn gdfClipmapAt(p:vec3f)->u32{
 for(var clipmap=0u;clipmap<gdfView.clipmaps;clipmap++){
  let box=gdfView.centerExtent[clipmap];
  if(gdfBoxDistanceInside(box.xyz,box.w,p)>box.w*gdfView.texel){return clipmap;}
 }
 return 0u;
}
`

/** What the march reads where it stands: the distance to the surface, and whether the meshes cover that page. The page is looked up only where the
 *  coarse mip says a surface is near enough for a page to hold it: over half the steps of a ray across an open place read none. */
const GDF_SAMPLE_TEXT = `    let at=input.start+input.dir*time;
    let mipValue=gdfMipSample(gdfMipUv(at,clipmap));
    var toSurface=gdfDecode(mipValue,gdfView.mipFactor*range);
    var coverage=1.0;
    if(mipValue<gdfView.mipTransition){
     let page=gdfPageAt(gdfVolumeUv(at,clipmap),clipmap);
     if(page.valid){
      if(page.coverage){
       coverage=0.0;
       if((gdfView.flags&GDF_FLAG_SIMPLE_COVERAGE)==0u){coverage=gdfCoverageSample(page.page,page.local);}
      }
      toSurface=gdfDecode(gdfAtlasSample(page.page,page.local),range);
     }
    }
`

/** Where the march ends in a clipmap (`end`): where the ray leaves it, or the box of every placement. */
const GDF_END_TEXT = `   // Past the box of every placement, grown by what a clipmap says of a surface it is off, there is nothing to meet: a ray for the sky ends there.
   var end=times.y;
   if(gdfView.heldLow.w>0.0){
    let grown=vec3f((${GDF_HELD_VOXELS}.0+max(gdfView.expandCovered,gdfView.expandNotCovered))*voxelExtent);
    end=min(end,segmentBoxSpan(input.start,input.start+input.dir*span,gdfView.heldLow.xyz-grown,gdfView.heldHigh.xyz+grown).y*span);
   }
`

/** The march itself, clipmap after clipmap. */
const gdfMarchText = (near: boolean) => `fn gdfTrace(input:GdfTraceInput)->GdfTraceResult{
 var out=GdfTraceResult(-1.0,0u,0u,0.0${near ? ',-1.0' : ''});
 let traceNoise=interleavedGradientNoise(input.ditherCoord,input.turn);
${near ? ' var leftOrigin=false;\n' : ''} var maxDistance=input.initialMax;
 var minTime=input.minTrace;
 let first=gdfClipmapAt(input.start+input.minTrace*input.dir);
 for(var clipmap=first;clipmap<gdfView.clipmaps&&out.hitTime<0.0;clipmap++){
  let box=gdfView.centerExtent[clipmap];
  let voxelExtent=box.w*gdfView.texel;
  let minStep=input.minStepFactor*voxelExtent;
  let bias=voxelExtent*input.rayBias;
  let span=input.maxTrace-voxelExtent*input.rayEndBias;
  let inner=box.w-voxelExtent;
  let times=segmentBoxSpan(input.start,input.start+input.dir*span,box.xyz-vec3f(inner),box.xyz+vec3f(inner))*span;
  let begin=max(max(times.x,minTime),bias);
  if(begin<times.y){
   minTime=times.y;
${GDF_END_TEXT}   var time=begin;
   let range=gdfInfluenceRange(clipmap);
   var taken=0u;
   var nearest=0.0;
   var sampled=begin;
   while(taken<gdfView.traceSteps&&time<=end){
${GDF_SAMPLE_TEXT}    maxDistance=max(maxDistance,toSurface);
    nearest=toSurface;
    sampled=time;
${near ? `    let nearNow=toSurface<${GDF_NEAR_VOXELS}.0*voxelExtent;\n    if(leftOrigin&&nearNow&&out.nearTime<0.0){out.nearTime=min(time,time+toSurface);}\n    if(!nearNow||time>=${GDF_LEFT_VOXELS}.0*voxelExtent){leftOrigin=true;}\n` : ''}    let expandTime=select(maxDistance,time-bias,input.expandByTime);
    let expandScale=mix(gdfView.expandNotCovered,gdfView.expandCovered,coverage);
    let expand=voxelExtent*saturate(expandTime/(2.0*voxelExtent))*expandScale;
    var stops=toSurface<expand;
    if(stops&&input.dithered){
     let stepNoise=interleavedGradientNoise(input.ditherCoord,input.turn*f32(gdfView.traceSteps)+f32(taken));
     stops=stepNoise*(1.0-coverage)<=gdfView.ditherStep&&traceNoise*(1.0-coverage)<=gdfView.ditherTrace;
    }
    if(stops){
     out.hitTime=max(time+toSurface-expand,0.0);
     out.clipmap=clipmap;
     out.expand=expand;
     break;
    }
    time+=max(toSurface*input.stepFactor,minStep*mix(gdfView.minStepNotCovered,1.0,coverage));
    if(time<=end){taken++;}
   }
   out.steps+=taken;
   // A RAY THAT SPENT ITS STEPS IN THE LAST CLIPMAP within a voxel of a surface (two half voxels): there is no coarser clipmap to go on in,
   // and a ray that crawls that close to a surface is skimming it (a floor seen at a slant out of a door), not leaving the scene:
   // it meets the surface at its last sample, rather than the sky the caller would read for a ray that met nothing. Only a ray that reads
   // light asks it (\`skims\`): a shadow's ray along a lit floor would be blocked by the floor.
   if(input.skims&&out.hitTime<0.0&&taken==gdfView.traceSteps&&clipmap+1u==gdfView.clipmaps&&nearest<${GDF_SKIM_VOXELS}.0*voxelExtent){
    out.hitTime=sampled;
    out.clipmap=clipmap;
   }
  }
 }
 return out;
}
`

/** The surface's normal, and the part of a ray that lies outside the outermost clipmap. */
const GDF_AFTER_TEXT = `fn gdfNormal(p:vec3f,clipmap:u32,fallback:vec3f)->vec3f{
 let uv=gdfVolumeUv(p,clipmap);
 let offset=0.5*gdfView.texel;
 let gradient=vec3f(
  gdfPageValue(fract(uv+vec3f(offset,0.0,0.0)),clipmap)-gdfPageValue(fract(uv-vec3f(offset,0.0,0.0)),clipmap),
  gdfPageValue(fract(uv+vec3f(0.0,offset,0.0)),clipmap)-gdfPageValue(fract(uv-vec3f(0.0,offset,0.0)),clipmap),
  gdfPageValue(fract(uv+vec3f(0.0,0.0,offset)),clipmap)-gdfPageValue(fract(uv-vec3f(0.0,0.0,offset)),clipmap));
 let size=sqrt(dot(gradient,gradient));
 return select(fallback,gradient/size,size>0.001);
}
fn gdfClipRayOutside(origin:vec3f,dir:vec3f,span:f32,steps:u32)->GdfClipped{
 var out=GdfClipped(0.0,span);
 let box=gdfView.centerExtent[gdfView.clipmaps-1u];
 let inner=box.w-box.w*gdfView.texel;
 let times=segmentBoxSpan(origin,origin+dir*span,box.xyz-vec3f(inner),box.xyz+vec3f(inner));
 if(times.x<times.y){
  let leaves=max(times.y+(times.y-1.0)/f32(2u*steps-1u),0.0);
  out.start=leaves*span;
  out.length=max(span*(1.0-leaves),0.0);
 }
 return out;
}`

const gdfTraceText = (near: boolean) => gdfRayText(near) + gdfMarchText(near) + GDF_AFTER_TEXT
/** The march through the field and the helpers around it, over the reads at the bindings `first` on of the
 *  group `group` (`worldFieldReadWgsl`, which says what `filterableMip` is). */
export function worldFieldTraceWgsl(
  group: number,
  first: number,
  filterableMip: boolean,
  near = false,
) {
  return wgslBlock(
    `WORLD_FIELD_TRACE_WGSL ${group}, ${first}, ${filterableMip}${near ? ', near' : ''}`,
    [worldFieldReadWgsl(group, first, filterableMip), interleavedGradientNoise, segmentBoxSpan],
    gdfTraceText(near),
  )
}
