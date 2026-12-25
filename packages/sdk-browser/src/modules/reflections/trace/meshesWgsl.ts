import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { slabPerspective, viewDepthCmOfDevice } from '../../../../../math/src/wgsl/projection.ts'
import { segmentBoxSpan } from '../../../../../math/src/wgsl/geometry.ts'
import { CELL_WORDS, MESH_GRID_LISTS_AT } from '../../../lighting/rays/meshTrace/layout.ts'
import { interleavedGradientNoise } from '../../../../../math/src/wgsl/sampling.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'
import { FLAT_INDEX_WGSL } from '../../../gpu/dispatch/grid.ts'
import {
  MESH_TRACE_BINDING,
  MESH_TRACE_STEPS,
  meshTraceWgsl,
} from '../../../lighting/rays/meshTrace/traceWgsl.ts'
import { meshGridCommonWgsl } from '../../../lighting/rays/meshTrace/commonWgsl.ts'
import { TRACE_MESH_GROUP, TRACE_MESH_LIST } from '../../../lighting/rays/meshTrace/stageLayout.ts'
import { spCompact, type SceneCompaction } from '../../../lighting/rays/compactWgsl.ts'
import { REFLECTION_SIDE } from '../../../lighting/reflections/constants.ts'
import { REFLECTION_CONSTANTS_WGSL } from '../../../lighting/reflections/constantsWgsl.ts'
import { REFLECTION_TRACE_BINDINGS as B } from '../../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTION_MOVERS_WGSL } from '../../../lighting/reflections/moversWgsl.ts'
import { REFLECTION_STAGE_VIEW_WGSL } from '../../../lighting/reflections/stageViewWgsl.ts'

/** The word a ray's entry in the list of the rays the screen missed takes once the meshes' fields stage answered it whole: the scene stage leaves it. It is a
 *  pattern no distance has (a NaN). */
export const REFLECTION_MESH_ANSWERED = '0xffffffffu'

/** The mark an entry's distance takes in its lowest bit where the screen met a surface at that distance (`reflectionScreenMet`): a mark, not the
 *  distance, which loses a unit of its last place. */
export const REFLECTION_SCREEN_MET = '1u'

/** The least step of the march that tells whether a pane's ray came near a mesh (`reflectionPaneTrace`): a share of the distance it is told
 *  within, and centimetres. */
const NEARED_STEP = 0.25
const NEARED_LEAST = 0.25
/** The steps the whole way is cut in where that is a longer least step, so that a long way is told to its end. */
const NEARED_STRIDES = '48.0'
/** When that march reads a ray to go away from a mesh no more: the bytes of its field it reads nearer by, past the half byte either side two
 *  reads differ by; or the slope under which it goes no farther, over the bytes of way a ray a degree off its surface tells by two bytes. */
const ALONG_FELL = 2
const ALONG_SLOPE = 0.002
const ALONG_BYTES = 130

/** The threads of a workgroup of the meshes' fields stage. */
const THREADS = REFLECTION_SIDE * REFLECTION_SIDE

/** The imprint interpolation radius a hit of the meshes' fields reads the surface atlas over, in centimetres (10). */
const IMPRINT_INTERPOLATION_RADIUS = 10

/** The list of the rays the screen missed as the first compaction reads it: it is the indirect arguments of that dispatch, so read alone. */
const PENDING_READ = listWgsl({
  name: 'pendingSeen',
  group: 0,
  binding: B.pendingMesh,
  entry: 'vec2u',
  append: false,
})

/** The same list as the trace binds it, to write: it rewrites the entry of a ray it answers or lets go on. */
const PENDING_WRITTEN = listWgsl({
  name: 'pendingMesh',
  group: 0,
  binding: B.pendingMesh,
  entry: 'vec2u',
  append: true,
})

/** The first compaction's entry point for the opaque surface's rays, or the panes' (`pane`). */
export const meshCompactionEntry = (pane: boolean) =>
  pane ? 'compactPaneMeshes' : 'compactReflectionMeshes'

/** The first compaction (`compactBlock`) for the opaque surface's rays or, `pane`, the panes', of which it lists those alone that may come near
 *  a mesh (`reflectionPaneWanted`): it reads the meshes' boxes, so it binds what the trace does. */
const compactKernel = (pane: boolean) => `@compute @workgroup_size(${THREADS})
fn ${meshCompactionEntry(pane)}(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_index) lane:u32){
 let at=flatIndex(id,groups,${THREADS}u);
 if(lane==0u){spCompactBegin();}
 workgroupBarrier();
 var wants=false;
 if(at<pendingSeen.count){
  let entry=pendingSeen.entries[at];
  let depth=bitcast<f32>(textureLoad(surfaceRays,vec2i(vec2u(entry.x&0xffffu,entry.x>>16u)),REFLECTION_RAY_DEPTH).r);
  wants=viewDepthCmOfDevice(msdf.depth,depth)<msdf.distances.x&&bitcast<f32>(entry.y)*100.0<=msdf.distances.y;${pane ? '\n  wants=wants&&reflectionPaneWanted(entry);' : ''}
 }
 let slot=spCompactRank(wants,lane);
 workgroupBarrier();
 let count=spCompactTotal();
 if(lane==0u&&count>0u){meshBase=meshRaysOutAppend(count,${THREADS}u);}
 workgroupBarrier();
 if(wants){meshRaysOut.entries[meshBase+slot]=at;}
}`

/**
 * THE FIRST COMPACTION OF THE MESHES' FIELDS STAGE (`compactReflectionMeshes`), a thread a ray the screen missed: the rays whose pixel stands nearer the camera than the farthest a
 * mesh is traced at (`msdf.distances.x`) and whose screen miss reached no farther than the farthest a ray traces the meshes (`msdf.distances.y`) are listed, as their rank in the list of the
 * rays missed, in the order of their threads (`spCompact`), a workgroup taking its place in the list once (`meshRaysOutAppend`). The trace is dispatched over this list. The pixel's depth
 * its texel keeps is a device depth (`generateTexel`, `surfaceDepthAt`): it is turned back into centimetres along the view by the grid's own terms (`viewDepthCmOfDevice`, `msdf.depth`) —
 * read as centimetres, it was under one metre for every pixel of a perspective, and no pixel was ever too far. The
 * panes' (`compactPaneMeshes`) lists of these the rays alone that may come near a mesh of their cell, by the meshes' boxes (`reflectionPaneWanted`).
 */
const compactBlock = (compaction: SceneCompaction) =>
  wgslBlock(
    `REFLECTION_COMPACT_MESHES(${compaction})`,
    [
      meshGridCommonWgsl(TRACE_MESH_GROUP, MESH_TRACE_BINDING.params),
      viewDepthCmOfDevice,
      PENDING_READ,
      listWgsl({
        name: 'meshRaysOut',
        group: TRACE_MESH_LIST,
        binding: 0,
        entry: 'u32',
        append: true,
      }),
      FLAT_INDEX_WGSL,
      spCompact(compaction, `${THREADS}u`),
    ],
    `var<workgroup> meshBase:u32;
${compactKernel(false)}
${compactKernel(true)}`,
  )

/** How far a ray traces the meshes: the imprints' interpolation radius, the field's band over a surface
 *  (`reflectionFieldBand`) and the reach it gives the trace (`reflectionMeshReach`). */
const MESH_REACH_TEXT = `const MESH_IMPRINT_RADIUS:f32=${IMPRINT_INTERPOLATION_RADIUS}.0;
/** The metres a ray along \`R\` from a surface of normal \`N\`, \`eye\` metres from the eye, goes before it stands \`REFLECTION_PULLBACK\` half voxels
 *  of the global field over the surface's plane: the band in which the field, whose voxels are coarser than the gap under what stands on the
 *  surface — a car's floor over a road —, holds the two as one, so that a march begun in it slides through the gap. A half voxel of the finest
 *  clipmap at least, of the clipmap that holds a point as far from the eye at most (\`ReflectionView.fieldVoxel\`, \`fieldSlope\`); none without
 *  a field. */
fn reflectionFieldBand(N:vec3f,R:vec3f,eye:f32)->f32{
 let voxel=max(reflectionView.fieldVoxel,reflectionView.fieldSlope*eye);
 return REFLECTION_PULLBACK*voxel/max(dot(R,N),REFLECTION_EPSILON);
}
/** The metres along a ray the meshes are traced for a hit, \`handover\` the metres from which the field takes the ray up: farther while the ray
 *  stands in the field's band over its surface (\`band\`, \`reflectionFieldBand\`), no farther than \`REFLECTION_MESH_BAND_MOST\` trace
 *  distances nor \`most\`, the longest ray. */
fn reflectionMeshReach(handover:f32,band:f32,most:f32)->f32{
 return max(handover,min(band,min(REFLECTION_MESH_BAND_MOST*msdf.distances.y*0.01,most)));
}
/** How far from a pane's point \`P\` (the front layer's, at pixel \`coord\`) the cell of the opaque surface behind it, of device depth \`z\`, lists every
 *  mesh, centimetres: the grid's slices are cut on the opaque depth, so the pane stands in none of its own, and a cell lists the meshes within a trace
 *  distance of its surface — of the pane, those within what the way between the two leaves of it. Negative where no surface stands near enough behind. */
fn reflectionPaneReach(P:vec3f,coord:vec2i,z:f32)->f32{
 if(z<=0.0){return -1.0;}
 return msdf.distances.y-100.0*distance(P,worldAt(vec2f(coord)+vec2f(0.5),z));
}
/** Whether the box of a mesh the cell \`cell\` lists, grown by \`grow\` centimetres, holds a point of the segment from \`head\` to \`tail\`
 *  (centimetres of the world; a point where they are one): the box a mesh's march clips a ray to (\`msdfTraceMesh\`). */
fn reflectionMeshBoxMet(cell:u32,head:vec3f,tail:vec3f,grow:f32)->bool{
 if(cell>=msdf.limits.y){return false;}
 let count=msdfGrid[cell*${CELL_WORDS}u];
 let first=msdfGrid[cell*${CELL_WORDS}u+1u];
 for(var k=0u;k<count&&first+k<msdf.limits.x;k++){
  let data=loadFieldObjectData(msdfGrid[${MESH_GRID_LISTS_AT}+first+k]);
  let a=dfWorldToVolume(data,DfVec3(head,vec3f(0.0)));
  let b=dfWorldToVolume(data,DfVec3(tail,vec3f(0.0)));
  let box=data.extent+vec3f(grow/data.volumeScale);
  if(any(max(a,b)<-box)||any(min(a,b)>box)){continue;}
  if(all(a==b)){return true;}
  let span=segmentBoxSpan(a,b,-box,box);
  if(span.x<span.y){return true;}
 }
 return false;
}
/** The stretch of a pane's ray, centimetres along it, in which it may come near a mesh, and whether it may (\`reflectionPaneMayNear\`). */
struct ReflectionPaneSpan{begin:f32,end:f32,may:bool}
/** Whether a pane's ray may come near the mesh of \`data\` (\`reflectionPaneTrace\`) from \`minTrace\` to \`reach\` centimetres along itself, told by the
 *  mesh's box alone, no field read. It may not where its stretch misses the box grown by what it is told within; nor where it starts off the box
 *  and goes away from it, never within the way it went, \`near\` at most, nor within \`bias\`: a wall a pane stands off, left by every ray of that pane.
 *  The mesh lies in its box, and the way to a box along a ray that leaves it grows no slower than it does at its start. */
fn reflectionPaneMayNear(data:DfObjectData,ray:MsdfRay,reach:f32,near:f32,bias:f32)->ReflectionPaneSpan{
 let a=dfWorldToVolume(data,DfVec3(ray.start,vec3f(0.0)));
 let b=dfWorldToVolume(data,DfVec3(ray.start+ray.dir*reach,vec3f(0.0)));
 let box=data.extent+vec3f(near+bias)/data.toWorldScale;
 let span=segmentBoxSpan(a,b,-box,box)*reach;
 let begin=max(span.x,ray.minTrace);
 if(!(begin<span.y)){return ReflectionPaneSpan(begin,span.y,false);}
 let way=(b-a)*data.toWorldScale/reach;
 let at=a*data.toWorldScale+way*begin;
 let out=max(abs(at)-data.extent*data.toWorldScale,vec3f(0.0));
 let off=length(out);
 let leaves=dot(out,sign(at)*way);
 let there=off+leaves/max(off,1.0e-6)*max(near-begin,0.0);
 return ReflectionPaneSpan(begin,span.y,leaves<0.0||off<max(bias,min(begin,near))||there<near);
}
/** What a pane's ray met among the meshes of its cell, and whether it came near one (\`reflectionPaneTrace\`). */
struct ReflectionPaneHit{hit:MsdfHit,neared:bool}
/** How far a world point stands from a mesh, centimetres: no more than that distance (\`least\`), no less (\`most\`), what a byte of its field
 *  holds, and the mip it was read in (0 the coarsest). */
struct ReflectionMeshAway{least:f32,most:f32,byte:f32,mip:u32}
/** How far the world point \`p\` stands from the mesh of \`data\`, by its field: of the mip \`begun\` — the one the ray's last
 *  sample read —, of a coarser one where the point stands past its band, of a finer one near the surface. Past its volume's
 *  box, the way to the box, along each axis at its own scale, and the field on the box's face are the sides of a triangle whose angle there is
 *  square or wider: the third side is no less than the square one's, and no more than their sum. */
fn reflectionMeshAway(data:DfObjectData,p:vec3f,begun:u32)->ReflectionMeshAway{
 let volume=dfWorldToVolume(data,DfVec3(p,vec3f(0.0)));
 let outside=length(max(abs(volume)-data.extent,vec3f(0.0))*data.toWorldScale);
 let inside=clamp(volume,-data.extent,data.extent);
 var mip=begun;
 var asset=dfAssetMip(data.asset,mip);
 var field=sampleSparseMeshSdf(inside,asset);
 while(mip>0u&&field>=0.98*(asset.scaleBias.x+asset.scaleBias.y)){
  mip--;
  asset=dfAssetMip(data.asset,mip);
  field=sampleSparseMeshSdf(inside,asset);
 }
 let mips=dfAssetMip(data.asset,0u).numMips;
 while(mip+1u<mips&&abs(field)<=0.25*(asset.scaleBias.x+asset.scaleBias.y)){
  mip++;
  asset=dfAssetMip(data.asset,mip);
  field=sampleSparseMeshSdf(inside,asset);
 }
 field*=data.volumeScale;
 return ReflectionMeshAway(length(vec2f(outside,max(field,0.0))),field+outside,asset.scaleBias.x*data.volumeScale/255.0,mip);
}
/** A pane's ray through the meshes the cell \`cell\` lists: \`msdfTraceCell\`'s hit, and whether the ray came near one of them: within \`near\`
 *  centimetres of it (a voxel, what the global field holds it thicker by; less than the way the ray went, with which that field's march widens
 *  a surface), while the ray does not go away from it. It goes away from a mesh as long as it reads farther from it than it ever had: so it
 *  leaves the wall its pane stands on, at any angle, and any noise of the field. It does not where it reads two bytes nearer than it had — it comes
 *  back to the mesh, or on another part of it —, nor where it reads no farther over a way that would have told, by two bytes, a ray a degree off
 *  its surface (\`ALONG_BYTES\`): it runs along a floor. A way too short to tell, or a march whose steps are spent, leaves the ray to the field.
 *  The surface of a mesh is marched only once the ray came near it — or so near that the march would widen it (\`surfaceBias\`) —, from the
 *  last point it had not: each stretch of the ray is marched once. */
fn reflectionPaneTrace(ray:MsdfRay,cell:u32,near:f32)->ReflectionPaneHit{
 var out=ReflectionPaneHit(MsdfHit(ray.maxTrace,0u),false);
 if(cell>=msdf.limits.y){return out;}
 let count=msdfGrid[cell*${CELL_WORDS}u];
 let first=msdfGrid[cell*${CELL_WORDS}u+1u];
 for(var k=0u;k<count&&first+k<msdf.limits.x;k++){
  let object=msdfGrid[${MESH_GRID_LISTS_AT}+first+k];
  let data=loadFieldObjectData(object);
  let bias=data.surfaceBias*data.volumeScale;
  let reach=min(ray.maxTrace,out.hit.distance+bias);
  let span=reflectionPaneMayNear(data,ray,reach,near,bias);
  if(!span.may){continue;}
  var time=span.begin;
  let stride=(span.end-time)/${NEARED_STRIDES};
  var part=ray;
  part.minTrace=time;
  var farthest=0.0;
  var held=-1.0e30;
  var since=time;
  var neared=false;
  var mip=0u;
  for(var taken=0u;taken<${MESH_TRACE_STEPS}u&&time<span.end;taken++){
   let away=reflectionMeshAway(data,ray.start+ray.dir*time,mip);
   mip=away.mip;
   let within=max(min(time,near),min(bias,0.5*farthest));
   if(away.most>held+${ALONG_SLOPE}*(time-since)){
    held=away.most;
    since=time;
   }else if(away.most<within&&(away.most<held-${ALONG_FELL}*away.byte||time-since>=${ALONG_BYTES}*away.byte)){
    neared=true;
    break;
   }
   farthest=max(farthest,away.most);
   part.minTrace=time;
   time+=max(max(away.least-0.5*near,min(away.least,0.5*within)),max(clamp(stride,${NEARED_STEP}*within,within),${NEARED_LEAST}));
  }
  if(!neared){continue;}
  out.neared=true;
  part.initialMax=max(ray.initialMax,farthest/data.volumeScale);
  out.hit=msdfTraceMesh(part,object,out.hit);
 }
 return out;
}
/** The metres from its start at which the trace of the ray \`R\` from \`P\` begins, its entry's word \`word\` being where the screen left it.
 *  A ray the screen handed over having met a surface (the distance's lowest bit, reflectionScreenMet) is told at the point it met, up to the
 *  screen's thickness behind that surface's depth along the eye's line: traced from twice that short of it, so that a surface thinner than the
 *  thickness is met. The thickness is a share of the distance from the eye under a perspective; an orthographic view's is not, and keeps none. */
fn reflectionMeshBegin(P:vec3f,R:vec3f,word:u32)->f32{
 let told=bitcast<f32>(word);
 return max(told-reflectionView.reach.x-reflectionMetBack(P,R,word),0.0);
}
/** The metres short of the point the screen met that the trace of its ray begins (\`reflectionMeshBegin\`): none where it met nothing. */
fn reflectionMetBack(P:vec3f,R:vec3f,word:u32)->f32{
 return select(0.0,2.0*reflectionView.thickness*viewEyeDistance(P+R*bitcast<f32>(word)),(word&1u)!=0u&&slabPerspective(reflectionView.slab));
}
/** The voxel of the global field, centimetres, as far from the eye as \`P\`: what a pane's ray is told near a mesh within (\`reflectionPaneTrace\`). */
fn reflectionPaneVoxel(P:vec3f)->f32{
 return 200.0*max(reflectionView.fieldVoxel,reflectionView.fieldSlope*viewEyeDistance(P));
}
/** The grid's cell whose meshes a pane's ray is traced through — the opaque surface's behind the pane — and how far along it that cell lists what
 *  stands about the pane, centimetres (\`reflectionPaneReach\`): negative where that is no farther than \`told\`, the metres the screen told it at. */
struct ReflectionPaneCell{cell:u32,listed:f32}
fn reflectionPaneCell(P:vec3f,coord:vec2i,told:f32)->ReflectionPaneCell{
 let z=surfaceDepthAt(0u,coord);
 let behind=viewDepthCmOfDevice(msdf.depth,z);
 let listed=reflectionPaneReach(P,coord,z);
 if(behind>=msdf.distances.x||told*100.0>listed){return ReflectionPaneCell(0u,-1.0);}
 return ReflectionPaneCell(msdfCellIndex(vec2u(coord),behind),listed);
}
/** The ray \`R\` from \`P\` the meshes are traced along, centimetres, from \`begin\` to \`farthest\` metres. */
fn reflectionMeshRay(P:vec3f,R:vec3f,begin:f32,farthest:f32,g:vec2u)->MsdfRay{
 return MsdfRay((P+R*reflectionView.reach.x)*100.0,R,begin*100.0,farthest*100.0,false,0.0,false,vec2f(g));
}
/** Where the field takes up, metres, a ray whose cell lists the meshes over \`listed\` centimetres: no farther than the longest ray. */
fn reflectionMeshHandover(listed:f32)->f32{return min(listed*0.01,reflectionFar()-reflectionView.reach.x);}
/** Whether the ray of a pane's list entry \`entry\` may come near a mesh its cell lists (\`reflectionPaneMayNear\`): the trace leaves the others as
 *  the screen told them, so the first compaction lists none of them. */
fn reflectionPaneWanted(entry:vec2u)->bool{
 let g=vec2u(entry.x&0xffffu,entry.x>>16u);
 let coord=vec2i(reflectionPickedPixel(g));
 let P=reflectingPointAt(REFLECTION_LAYER,coord).P;
 let pane=reflectionPaneCell(P,coord,bitcast<f32>(entry.y));
 if(pane.listed<0.0||pane.cell>=msdf.limits.y){return false;}
 let R=reflectionStoredRay(vec2i(g)).ray.R;
 let ray=reflectionMeshRay(P,R,reflectionMeshBegin(P,R,entry.y),reflectionMeshHandover(pane.listed),g);
 let near=reflectionPaneVoxel(P);
 let count=msdfGrid[pane.cell*${CELL_WORDS}u];
 let first=msdfGrid[pane.cell*${CELL_WORDS}u+1u];
 for(var k=0u;k<count&&first+k<msdf.limits.x;k++){
  let data=loadFieldObjectData(msdfGrid[${MESH_GRID_LISTS_AT}+first+k]);
  if(reflectionPaneMayNear(data,ray,ray.maxTrace,near,data.surfaceBias*data.volumeScale).may){return true;}
 }
 return false;
}
`

/** The meshes' trace kernel (`traceReflectionMeshes`): each ray listed traced from where the
 *  screen stopped knowing it, its hit lit by its mesh's imprints and answered, or handed to the scene
 *  stage. */
const TRACE_MESHES_TEXT = `@compute @workgroup_size(${THREADS})
fn traceReflectionMeshes(@builtin(global_invocation_id) thread:vec3u,@builtin(num_workgroups) groups:vec3u){
 let rank=flatIndex(thread,groups,${THREADS}u);
 if(rank>=meshRaysIn.count){return;}
 let slot=meshRaysIn.entries[rank];
 let entry=pendingMesh.entries[slot];
 let g=vec2u(entry.x&0xffffu,entry.x>>16u);
 let coord=vec2i(reflectionPickedPixel(g));
 let own=reflectingPixelAt(REFLECTION_LAYER,coord,surfaceFlagsAt(coord));
 let stored=reflectionStoredRay(vec2i(g));
 let R=stored.ray.R;
 let bias=reflectionView.reach.x;
 let told=bitcast<f32>(entry.y);
 let met=(entry.y&1u)!=0u;
 let begin=reflectionMeshBegin(own.P,R,entry.y);
 // Where the field takes the ray up: the trace distance, not past the longest ray. A hit is looked for farther while the ray stands in the
 // field's band over its surface, where the field would not tell what stands on it from it.
 // The cell of the pixel at its depth along the view, centimetres, turned back from its device depth by the grid's terms, as the grid's
 // scatter cut its slices (\`msdfSliceSpan\`); a pane's is the opaque surface's behind it (\`reflectionPaneCell\`).
 var cell=0u;
 var listed=msdf.distances.y;
 if(REFLECTION_LAYER==1u){
  let pane=reflectionPaneCell(own.P,coord,told);
  if(pane.listed<0.0){return;}
  cell=pane.cell;
  listed=pane.listed;
 }else{
  cell=msdfCellIndex(vec2u(coord),viewDepthCmOfDevice(msdf.depth,own.z));
 }
 let handover=reflectionMeshHandover(listed);
 // The pixel's distance from the eye (centimetres), the view's own (its depth under an orthographic view).
 let eye=100.0*viewEyeDistance(own.P);
 var farthest=handover;
 if(REFLECTION_LAYER==0u){farthest=reflectionMeshReach(handover,reflectionFieldBand(own.N,R,eye*0.01),reflectionFar()-bias);}
 let traced=reflectionMeshRay(own.P,R,begin,farthest,g);
 var hit=MsdfHit(traced.maxTrace,0u);
 // A pane's ray that neared no mesh the cell lists (\`reflectionPaneTrace\`) is the field's from where the screen left it: what the meshes do
 // not hold, a landscape before the pane, is met. One that neared a mesh and missed it is taken up by the field past them, which holds that mesh thicker.
 var neared=true;
 if(REFLECTION_LAYER==1u){
  let pane=reflectionPaneTrace(traced,cell,reflectionPaneVoxel(own.P));
  hit=pane.hit;
  neared=pane.neared;
 }else{
  hit=msdfTraceCell(traced,cell);
 }
 var left=max(handover,begin);
 if(hit.distance<traced.maxTrace){
  left=hit.distance*0.01;
  let derived=msdfTraceDerived(traced,hit);
  var face=derived.normal;
  if(dot(face,R)>0.0){face=-face;}
  // Faded out over the last third of the reach it was looked for in (centimetres).
  let reach=select(listed,farthest*100.0,farthest>handover);
  var fade=saturate(4.0*eye/msdf.distances.x-3.0);
  fade=max(fade,saturate((hit.distance-reach*0.7)/(reach*0.3)));
  if(fade<interleavedGradientNoise(vec2f(g)+vec2f(0.5),0.0)){
   let surface=scMeshHit(traced.start+R*hit.distance,face,derived.instance,reflectionHitSpread(stored.cone)*hit.distance,MESH_IMPRINT_RADIUS,reflectionDone(REFLECTION_HI_RES_SURFACE),g);
   // A surface no imprint lights takes the light such a surface is taken to give (\`reflectionUncardedLight\`), never black.
   var lit=surface.radiance;
   if(!surface.valid){lit=reflectionUncardedLight(face);}
   let radiance=reflectionClampRay(reflectionFogged(lit,own.P,R*(bias+left))+reflectionSkylightLeak(vec3f(0.0)));
   textureStore(traceOut,vec2i(g),freshPack(reflectionShownBy(radiance,REFLECTION_STAGE_MESHES),bias+left,reflectionMoverHolds(own.P+R*(bias+left),derived.reach*0.01)));
   pendingMesh.entries[slot]=vec2u(entry.x,${REFLECTION_MESH_ANSWERED});
   return;
  }
 }
 if(!neared){return;}
 // A ray the screen met a surface with that the box of no mesh of the cell holds, grown by the screen's thickness there — a landscape, a
 // stand-in: what the meshes' fields do not hold — goes on as the screen told it: the scene stage meets that surface or keeps the screen's
 // light (\`reflectionMetAnswers\`). One that met a mesh's box and that mesh's field left skimmed past it: the miss stands.
 let at=(own.P+R*told)*100.0;
 if(met&&!reflectionMeshBoxMet(cell,at,at,reflectionMetBack(own.P,R,entry.y)*100.0)){return;}
 // The distance's lowest bit stays what the screen stage said of it (\`reflectionScreenMet\`), while the distance is the one it said it of.
 pendingMesh.entries[slot]=vec2u(entry.x,select(bitcast<u32>(left)&~${REFLECTION_SCREEN_MET},entry.y,left==told));
}`

/**
 * THE MESHES' FIELDS STAGE (`traceReflectionMeshes`), a thread a ray of the list the first compaction made, before the scene stage: the ray is marched through the meshes the cell of its pixel in
 * the view's grid lists (`msdfTraceCell`, the cell of the pixel and the depth of its surface along the view — its device depth turned back by the grid's terms, `viewDepthCmOfDevice`, as the
 * grid's scatter turns the depth pyramid's to bound the slices a mesh is listed in: read as centimetres, the device depth put every pixel of a perspective in the slice at the near plane,
 * which no scatter fills, and the stage met no mesh, the scene stage taking every ray up past the trace distance and never looking nearer — the back wall's foot a mirror shows within
 * it came back as the room's background), from where the screen stopped knowing it (the bias back) to the farthest a ray traces the meshes,
 * not past the longest ray, the surface expanded by the largest distance read (`expandByTime` false). Past that a ray goes on for a hit while it stands in the global field's band over its
 * surface (`reflectionFieldBand`, `reflectionMeshReach`): there the field, its voxels coarser than the gap under what stands on the surface, holds the two as one, and its march slides through
 * the gap and leaves the ray open — a mirror under a car showed the sky. A hit takes the light of its mesh's imprints at the point (`scMeshHit`, over the radius of the imprint
 * interpolation and the footprint of the ray's cone), fogged along the ray, with the sky light that leaks onto it, held to the ceiling of a ray; that light is a mover's where the hit
 * lies in the box a placement that moved stands in, grown by how far off its mesh the hit may stand (`reflectionMoverHolds`, `../../../lighting/reflections/moversWgsl.ts`; `msdfTraceDerived`'s `reach`): no lit image tells this stage the surface's motion. The hit fades out with the pixel's distance from the
 * camera (`viewEyeDistance`; a quarter of the farthest a mesh is traced at, to the whole of it) and with its own distance (the last third of the reach it was looked for in); it answers where the fade is under the pixel's noise: the fresh
 * grid is written whole and the ray's entry in the list of the rays missed is marked answered (`REFLECTION_MESH_ANSWERED`), which the scene stage leaves. A ray it does not answer goes on to the
 * scene stage from where this one left it: its entry holds the distance of the hit it faded out of, or the farthest a ray traces the meshes — never past it for a ray that met none in the band,
 * whose meshes it listed are the near ones alone. A pane's ray that came near no mesh (`reflectionPaneTrace`) keeps the distance the screen left it at.
 */
const traceBlock = () =>
  wgslBlock(
    'REFLECTION_TRACE_MESHES',
    [
      meshTraceWgsl(TRACE_MESH_GROUP, 0),
      PENDING_WRITTEN,
      listWgsl({
        name: 'meshRaysIn',
        group: TRACE_MESH_LIST,
        binding: 0,
        entry: 'u32',
        append: false,
      }),
      FLAT_INDEX_WGSL,
      interleavedGradientNoise,
      viewDepthCmOfDevice,
      slabPerspective,
      segmentBoxSpan,
      REFLECTION_CONSTANTS_WGSL,
      REFLECTION_MOVERS_WGSL,
      REFLECTION_STAGE_VIEW_WGSL,
    ],
    MESH_REACH_TEXT + TRACE_MESHES_TEXT,
  )

/** The kernels of the meshes' fields stage — the first compaction and the trace — as the reflection's program lists them (`reflectionTraceShader`). */
export const reflectionMeshesWgsl = (compaction: SceneCompaction) =>
  [compactBlock(compaction), traceBlock()] as const
