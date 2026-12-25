import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import {
  ndcToPixel,
  perspectiveDivide,
  transformHomogeneousPoint,
  unprojectPoint,
} from '../../../../../math/src/wgsl/projection.ts'
import { FLAT_INDEX_WGSL } from '../../../gpu/dispatch/grid.ts'
import { TAA_VIEW_WGSL } from '../../../post/taa/bindingsWgsl.ts'
import { CAMERA_MOTION_WGSL } from '../../../post/taa/nearestSurfaceWgsl.ts'
import { LAYER_APART } from '../../../post/taa/reprojectHelpersWgsl.ts'
import {
  REPROJECTION_VECTOR_WGSL,
  VECTOR_CODEC_WGSL,
  VECTOR_FORMAT,
} from '../../../post/taa/velocityWgsl.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { WATER_TILE_PIXELS } from '../waterLayout.ts'
import { WATER_BEND_WGSL } from '../waterBendWgsl.ts'

/** The bindings of the bed's motion (`waterBedMotionWgsl`), all in group 0. */
export const WATER_BED_BINDINGS = {
  view: 0,
  since: 1,
  waterDepth: 2,
  opaqueDepth: 3,
  normals: 4,
  specular: 5,
  last: 6,
  now: 7,
  vectors: 8,
  tiles: 9,
  args: 10,
  ownVectors: 11,
  lastPoint: 12,
} as const

const B = WATER_BED_BINDINGS

/** The format the water's normal is kept in for the next image: `x` and `z`, 16 bits each. */
export const WATER_BED_FORMAT: GPUTextureFormat = 'r32uint'

const BINDINGS = `// What the last image's texels lie off this one's by the two jitters, in shares of the image (\`apart\`), whether that image kept its normals,
// and whether this one kept the own vectors of what moves by itself under the water (\`moves\`).
struct WaterBedSince{apart:vec2f,held:u32,moves:u32,}
@group(0) @binding(${B.view}) var<uniform> view:TaaView;
@group(0) @binding(${B.since}) var<uniform> since:WaterBedSince;
@group(0) @binding(${B.waterDepth}) var waterDepth:texture_depth_2d;
@group(0) @binding(${B.opaqueDepth}) var opaqueDepth:texture_depth_2d;
@group(0) @binding(${B.normals}) var waterNormals:texture_2d<f32>;
@group(0) @binding(${B.specular}) var waterSpecular:texture_2d<u32>;
@group(0) @binding(${B.last}) var lastNormals:texture_2d<u32>;
@group(0) @binding(${B.now}) var normalsOut:texture_storage_2d<${WATER_BED_FORMAT},write>;
@group(0) @binding(${B.vectors}) var vectorOut:texture_storage_2d<${VECTOR_FORMAT},write>;
@group(0) @binding(${B.tiles}) var<storage,read> waterTiles:array<u32>;
@group(0) @binding(${B.args}) var<storage,read> waterTileArgs:array<u32>;
@group(0) @binding(${B.ownVectors}) var ownVectors:texture_2d<u32>;
@group(0) @binding(${B.lastPoint}) var lastPoint:sampler;`

/** The normals kept from an image to the next, the way bent under the surface and the bed's depth. */
const BENT_WAY = `fn keptNormal(N:vec3f)->u32{return select(0u,max(pack2x16unorm(N.xz*0.5+0.5),1u),N.y>0.0);}
fn normalOf(word:u32)->vec3f{
 let xz=unpack2x16unorm(word)*2.0-1.0;
 return vec3f(xz.x,sqrt(max(0.0,1.0-dot(xz,xz))),xz.y);
}
// The last image's normal at \`at\`, in its texels; none where one of the four texels about it held no water.
fn lastNormalAt(at:vec2f)->vec4f{
 let low=floor(at-0.5);
 let f=at-0.5-low;
 let c=vec2i(low);
 if(any(c<vec2i(0))||any(c+1>=vec2i(view.prevRender.xy))){return vec4f(0.0);}
 // The corner the four share: below left, below right, above right, above left.
 let four=textureGather(0,lastNormals,lastPoint,(low+1.0)/vec2f(textureDimensions(lastNormals)));
 if(any(four==vec4u(0u))){return vec4f(0.0);}
 return vec4f(normalize(mix(mix(normalOf(four.w),normalOf(four.z),f.x),mix(normalOf(four.x),normalOf(four.y),f.x),f.y)),1.0);
}
// Where the last image, on its own grid, drew what this one's jitter shows at \`screen\`, in its texels.
fn lastPlace(screen:vec2f)->vec2f{return ndcToPixel(screen,view.prevRender.xy)+since.apart*view.prevRender.xy;}
// The way from the surface to the depth \`fall\` under it along the eye's ray bent by \`N\`; none (\`w\` 0) where it does not go down.
fn bentWay(toEye:vec3f,N:vec3f,ior:f32,fall:f32)->vec4f{
 let r=waterRefract(toEye,N,1.0/ior);
 if(r.w<0.5||r.y>-1e-3){return vec4f(0.0);}
 return vec4f(r.xyz*(fall/-r.y),1.0);
}
// The bed under the surface point \`P\`, metres down, at texel \`p\`, whose depth is \`z\` there; nothing over 0 where there is none.
fn fallTo(P:vec3f,p:vec2i,z:f32)->f32{
 if(z<=0.0){return 0.0;}
 return P.y-unprojectPoint(view.invViewProj,vec3f(screenOfTexel(p),z)).y;
}`

/** How many times the most the place the bed was drawn at is told, and the least it moves by to be told again, render pixels. */
const BED_STEPS = 3
const BED_STOOD = 1 / 256

/** The vector of the texel `p`, and its normal kept. */
const BED_AT = `// The least depth, a share of the texel's own and nearer the greater, of a neighbour it takes the motion of: a bed seen aslant falls away less.
const BESIDE=0.98;
// How far what lies at \`p\` under the water, at the depth \`bed\`, moved by itself, the camera's motion taken off; nothing where it stands.
// Beside something that moves it is that thing's, a texel around, as over the water: its edge lies between the two texels, and would leave a
// trail of its light in the history of a bed that stands. Not what floats or flies over the water, nor what passes behind what stands there.
fn ownMotionAt(p:vec2i,bed:f32)->vec2f{
 if(since.moves==0u){return vec2f(0.0);}
 let last=vec2i(view.render.xy)-1;
 // The texel itself, then the four beside it.
 for(var k=0;k<5;k++){
  let way=min(k,1)*((k&2)-1);
  let mover=clamp(p+select(vec2i(way,0),vec2i(0,way),(k&1)!=0),vec2i(0),last);
  let word=textureLoad(ownVectors,mover,0).r;
  if(!hasOwnMotion(word)){continue;}
  let z=textureLoad(opaqueDepth,mover,0);
  if(z>=bed*BESIDE&&z<textureLoad(waterDepth,mover,0)){return decodeVector(word)-cameraMotion(screenOfTexel(mover),z).xy;}
 }
 return vec2f(0.0);
}
fn waterBedAt(p:vec2i){
 if(any(p>=vec2i(view.render.xy))){return;}
 let flag=textureLoad(waterSpecular,p,0).a;
 // Its length says where the bed was read (withPlace); zero where no water is.
 let told=textureLoad(waterNormals,p,0).xyz;
 let N=told/max(length(told),1e-4);
 textureStore(normalsOut,p,vec4u(select(0u,keptNormal(N),flag>=128u),0u,0u,0u));
 let ior=waterBendOf(flag);
 if(ior==0.0||since.held==0u||view.params.x!=0.0){return;}
 let screen=screenOfTexel(p);
 let surface=textureLoad(waterDepth,p,0);
 let opaque=textureLoad(opaqueDepth,p,0);
 let z=max(surface,opaque);
 let motion=cameraMotion(screen,z);
 let P=unprojectPoint(view.invViewProj,vec3f(screen,z));
 let last=screen-motion.xy;
 var before=lastNormalAt(lastPlace(last));
 if(before.w==0.0){return;}
 let toEye=normalize(unprojectPoint(view.invViewProj,vec3f(screen,1.0))-P);
 var toEyeBefore=toEye;
 if(view.draws.y==0u){toEyeBefore=normalize(unprojectPoint(view.prevInvViewProj,vec3f(last,1.0))-P);}
 let base=transformHomogeneousPoint(view.prevViewProj,P);
 var fall=fallTo(P,p,min(surface,opaque));
 if(fall<=0.0||base.w<=0.0){return;}
 var way=bentWay(toEye,N,ior,fall);
 let met=base+view.prevViewProj*vec4f(way.xyz,0.0);
 if(way.w==0.0||met.w<=0.0){return;}
 // The bed is as deep as it is where the way ends, told by its depth under the texel first.
 let ends=p+vec2i(round(pixelVelocity(perspectiveDivide(met).xy-perspectiveDivide(base).xy)));
 let foot=clamp(ends,vec2i(0),vec2i(view.render.xy)-1);
 let bed=textureLoad(opaqueDepth,foot,0);
 let there=fallTo(P,foot,min(bed,textureLoad(waterDepth,foot,0)));
 if(there>0.0){way*=there/fall;fall=there;}
 let now=base+view.prevViewProj*vec4f(way.xyz,0.0);
 if(now.w<=0.0){return;}
 let own=ownMotionAt(foot,bed)*now.w;
 let shownAt=mix(base.w,now.w,1.0/ior);
 var slid=vec2f(0.0);
 var pixels=vec2f(0.0);
 // The surface that showed the point then lies as far off as the point slid, and leaned otherwise: its normal is read there, until the place
 // stands. One read alone falls short under each ripple the same way, image after image.
 for(var turn=0;turn<${BED_STEPS};turn++){
  let wayBefore=bentWay(toEyeBefore,before.xyz,ior,fall);
  let then=base+view.prevViewProj*vec4f(wayBefore.xyz,0.0);
  if(wayBefore.w==0.0||then.w<=0.0){return;}
  // The way apart of the two points of the bed, as large as the surface shows it: at the bed's apparent depth, the index's share of it.
  let apart=then-now;
  slid=(apart.xy-perspectiveDivide(now).xy*apart.w+own)/shownAt;
  let stood=pixels;
  pixels=pixelVelocity(slid);
  if(turn==${BED_STEPS - 1}||all(abs(pixels-stood)<vec2f(${wgslF32(BED_STOOD)}))){break;}
  let leant=lastNormalAt(lastPlace(last-slid));
  if(leant.w==0.0){break;}
  before=leant;
 }
 if(dot(pixels,pixels)<${wgslF32(LAYER_APART * LAYER_APART)}){return;}
 textureStore(vectorOut,p,vec4u(encodeOwnVector(motion.xy+slid,true),withDepthStep(0u,motion.z),0u,0u));
}`

/**
 * THE MOTION OF THE BED SEEN THROUGH THE WATER, over the texels where its light outweighs what the surface reflects and the water
 * scatters (`waterBendOf`): their history follows the bed's point they show, not the surface over it. The surface's normal bends the
 * way of the eye to that point, and a ripple bends it anew at each image: the bed slides across the image under a still camera, and a
 * history that follows the surface keeps the old place of its edges under some of the display's pixels and the new one under others —
 * dots, where the image is drawn smaller than the display.
 *
 * - The point: the way from the surface along the bent eye's ray (`waterRefract`, the index the shading bent it by) down to the
 *   scene's height under the texel, then to its height where that way ends.
 * - Its place in the last image: the surface's own (`cameraMotion`), moved by how far apart that view showed the point and
 *   the one the normal of then, from the eye of then, bent the ray to at the same depth. That normal is the last image's at the surface's
 *   place in it, read between four texels, the two jitters' difference taken off.
 * - What moves by itself there (`ownVectors`, `waterMovers.ts`) brings its own motion, read where the way ends and drawn as near as
 *   the bed shows; how much deeper it went is left out. The texels beside it bring it too, one around.
 * - The vector is written as the texel's own motion (`encodeOwnVector`): no pass works it out again from the depth. One nearer than
 *   `LAYER_APART` to the surface's leaves the surface's: still water under a still camera is as it was, to the bit.
 *
 * The normal of every texel of the water is kept (`now`) for the next image; a word of 0 holds no water.
 * `csWaterBedView` runs over the view, `csWaterBed` over the listed tiles, a workgroup each.
 */
export const waterBedMotionWgsl = () =>
  wgslProgram(
    `
${BINDINGS}
${BENT_WAY}
${BED_AT}
@compute @workgroup_size(${WATER_TILE_PIXELS},${WATER_TILE_PIXELS})
fn csWaterBedView(@builtin(global_invocation_id) id:vec3u){waterBedAt(vec2i(id.xy));}
@compute @workgroup_size(${WATER_TILE_PIXELS},${WATER_TILE_PIXELS})
fn csWaterBed(@builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) lane:vec3u){
 let rank=flatIndex(group,groups,1u);
 if(rank>=waterTileArgs[1]){return;}
 let packed=waterTiles[rank];
 waterBedAt(vec2i(vec2u(packed&0xffffu,packed>>16u)*${WATER_TILE_PIXELS}u+lane.xy));
}`,
    [
      TAA_VIEW_WGSL,
      VECTOR_CODEC_WGSL,
      REPROJECTION_VECTOR_WGSL,
      CAMERA_MOTION_WGSL,
      WATER_BEND_WGSL,
      FLAT_INDEX_WGSL,
      ndcToPixel,
      perspectiveDivide,
      transformHomogeneousPoint,
      unprojectPoint,
    ],
  )
