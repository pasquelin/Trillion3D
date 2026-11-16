import { PAGE_GEOMETRY_WGSL } from '../../visibility/shader/pageGeometryWgsl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { PAGE_INFO_STRUCT_WGSL, normalAtlasWgsl } from '../../visibility/shader/pageWgsl.ts'

/** The stage's bindings, named once: the text and the layout print them. `normals` is the float
 *  pool's normal atlas (`../../gpu/core/floatAtlas.ts`); `pages` the rows deformed, the decoded
 *  clusters of the frame's visible list or of the shadow casters', or the float-pool blocks'
 *  (`../deformation/pooledRows.ts`); `list` the work buffer of the decode that made them, whose
 *  list names the decoded clusters to deform (`../../visibility/decode/contract.ts`); `image` the
 *  dispatch's record. */
export const DEFORMATION_BINDING = {
  indices: 0,
  positions: 1,
  normals: 2,
  pages: 3,
  uvs: 4,
  list: 5,
  image: 6,
} as const
const B = DEFORMATION_BINDING
import {
  DEFORM_ADDRESS,
  FLAG_CLUSTER_PAGE,
  FLAG_DYNAMIC,
  FLAG_HAS_TANGENT,
  FLAG_VOXEL,
} from '../../visibility/types.ts'
import { DEFORM_WGSL } from './deformWgsl.ts'
import {
  DEFORM_TAG_WORDS,
  DEFORM_VERTEX_WORDS,
  DEFORMED_FIELD,
} from '../../visibility/shader/deformedVertexWords.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../gpu/dispatch/grid.ts'
import { VIS_WORK_WGSL } from '../../visibility/decode/contract.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'

/** One invocation per vertex, one group per row deformed; its results lie in the float pool. A row is
 *  a cluster a decode listed because its vertices move (`deformListed`): the camera's, or a shadow
 *  caster, which each shadow view picks at its own level of detail
 *  (`../../lighting/shadows/casters/casterFeed.ts`); or a block of the float pool (`deform`). A
 *  vertex whose results this image already wrote is left (`deformedNow`): a cluster the camera and
 *  a shadow view both keep is deformed once an image, and so is a bank track's block
 *  (`DEFORM_SHARED`), which the row of every placement playing the track deforms to the same
 *  values. */
export const DEFORMATION_COMPUTE_WGSL = wgslProgram(
  `@group(0) @binding(${B.indices}) var<storage,read_write> indices:array<u32>;
@group(0) @binding(${B.positions}) var<storage,read_write> positions:array<f32>;
@group(0) @binding(${B.pages}) var<storage,read> pages:array<PageInfo>;
@group(0) @binding(${B.uvs}) var<storage,read> uvs:array<f32>;
@group(0) @binding(${B.list}) var<storage,read> listed:array<u32>;
/** x the image's tag, its number plus one (\`compute.ts\`, \`tagOf\`): the zeros of results no image
 *  wrote yet are none's; y the rows this dispatch deforms: a padding group of its last row leaves. */
@group(0) @binding(${B.image}) var<uniform> image:vec4u;
fn storeDeformed(at:u32,v:vec3f){positions[at]=v.x;positions[at+1u]=v.y;positions[at+2u]=v.z;}
/** A tag as a vertex's results keep it: its low 24 bits, which a float carries exactly. */
fn deformTagOf(tag:u32)->u32{return tag&0xffffffu;}
fn deformTag(at:u32)->u32{return u32(positions[at]);}
fn storeTag(at:u32,tag:u32){positions[at]=f32(deformTagOf(tag));}
/** Whether the vertex whose tags lie at \`tags\` holds this image's results already: the results of a
 *  placement's cluster, or of a bank track's block, are the same whichever row writes them in an
 *  image — the camera's, a shadow view's, any placement's playing the track. */
fn deformedNow(tags:u32)->bool{return deformTag(tags+1u)==deformTagOf(image.x);}
fn deformRow(row:u32,lane:u32){
 let page=pages[row];
 if(page.deformOutput==0u||page.indexCount==0u){return;}
 let h=pageHeader(page);
 for(var v=lane;v<page.deformCount;v+=WORKGROUP_THREADS){
  let at=(page.deformOutput&${DEFORM_ADDRESS}u)-1u+v*${DEFORM_VERTEX_WORDS}u;
  let tags=at-${DEFORM_TAG_WORDS}u;
  if(deformedNow(tags)){continue;}
  let p=pageRestPosition(page,h,v);
  var n=vec3f(0.0);
  if((page.flags&${FLAG_CLUSTER_PAGE}u)!=0u){n=clusterNormal(h,page.pageOffset,v);}
  else if((page.flags&${FLAG_VOXEL}u)!=0u){n=voxelVertexNormal(page.pageOffset,v);}
  else{n=vertN(page.vertexBase,v);}
  // The tangent, of a row whose page stores them alone (\`FLAG_HAS_TANGENT\`): its readers read no other.
  let tangents=(page.flags&${FLAG_HAS_TANGENT}u)!=0u;
  var t=vec3f(0.0);
  if(tangents&&(page.flags&${FLAG_CLUSTER_PAGE}u)!=0u){t=clusterTangent(h,page.pageOffset,v).xyz;}
  else if(tangents){t=vertT(page.vertexBase,v).xyz;}
  var before=deformVertex(page,h,v,p,n,t,true).p;
  // A rewritten geometry moves from what the last image wrote of its cluster.
  if((page.flags&${FLAG_DYNAMIC}u)!=0u&&deformTag(tags)==deformTagOf(page.selectionIndex+1u)){
   if(deformTag(tags+1u)==deformTagOf(image.x-1u)){before=pageDeformed(page,v,${DEFORMED_FIELD.position}u);}
  }
  storeTag(tags,page.selectionIndex+1u);storeTag(tags+1u,image.x);
  let now=deformVertex(page,h,v,p,n,t,false);
  storeDeformed(at+${DEFORMED_FIELD.position}u,now.p);
  storeDeformed(at+${DEFORMED_FIELD.previous}u,before);
  storeDeformed(at+${DEFORMED_FIELD.normal}u,now.n);
  if(tangents){storeDeformed(at+${DEFORMED_FIELD.tangent}u,now.t);}
 }
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn deform(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32,@builtin(num_workgroups) groups:vec3u){
 let row=flatIndex(group,groups,1u);
 if(row>=min(image.y,arrayLength(&pages))){return;}
 deformRow(row,lane);
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn deformListed(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32,@builtin(num_workgroups) groups:vec3u){
 let at=flatIndex(group,groups,1u);
 if(at>=listed[DEFORM_COUNT]){return;}
 let row=listed[DEFORM_LIST+at];
 if(row>=arrayLength(&pages)){return;}
 deformRow(row,lane);
}`,
  [
    PAGE_INFO_STRUCT_WGSL,
    normalAtlasWgsl(B.normals),
    PAGE_GEOMETRY_WGSL,
    DEFORM_WGSL,
    FLAT_INDEX_WGSL,
    WORKGROUP_THREADS_WGSL,
    VIS_WORK_WGSL,
  ],
)

/** The stage's layout, each binding at its name's (`DEFORMATION_BINDING`), as the text declares it. */
export const deformationBindings = (): GPUBindGroupLayoutEntry[] => [
  computeBufferEntry(B.indices, 'storage'),
  computeBufferEntry(B.positions, 'storage'),
  computeTextureEntry(B.normals, 'unfilterable-float', '2d-array'),
  computeBufferEntry(B.pages, 'read-only-storage'),
  computeBufferEntry(B.uvs, 'read-only-storage'),
  computeBufferEntry(B.list, 'read-only-storage'),
  computeUniformEntry(B.image),
]
