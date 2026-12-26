import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import {
  perspectiveDivide,
  transformHomogeneousPoint,
} from '../../../../math/src/wgsl/projection.ts'
import { toF32 } from '../../../../math/src/wgsl/f32.ts'
import { PAGE_INFO_STRUCT_WGSL, normalAtlasWgsl } from '../../visibility/shader/pageWgsl.ts'
import { visPageIndex } from '../../visibility/visWords.ts'
import { WPO_ROW_VELOCITY } from '../../visibility/types.ts'
import { TAA_VIEW_WGSL } from './bindingsWgsl.ts'
import { worldTableWgsl } from '../../geometry/dag/worlds/worldTable.ts'
import { PLACEMENT_MOTION_AT_EYE_WGSL } from '../../geometry/dag/shader/worldPoseWgsl.ts'
import { TAA_REPROJECT_WGSL } from './deformWgsl.ts'
import { DEPTH_WGSL } from './depthWgsl.ts'
import { TILE_CLAMP_WGSL } from './tileWgsl.ts'
import { REPROJECTION_VECTOR_WGSL } from './velocityWgsl.ts'

/** The bindings of what the velocity passes read of the frame, whichever their outputs. */
export const VELOCITY_INPUT_BINDINGS = {
  view: 0,
  depth: 1,
  ids: 2,
  pages: 3,
  /** The placements' poses now (`../../geometry/dag/worlds/worldTable.ts`) and as the last drawn
   *  frame drew them (`../../geometry/dag/previousPoses.ts`). */
  worlds: 4,
  previous: 24,
  indices: 5,
  positions: 6,
  uvs: 7,
  normals: 9,
  /** The surfaces' records, which hold the values of the offsets that move vertices. */
  material: 13,
  /** The graph frame (`../../visibility/shader/graphFrameWgsl.ts`) those offsets are evaluated at. */
  frame: 14,
  /** The colour atlas an offset reads a texture from, the sampler it reads it through
   *  (`wpoAtlasWgsl`). */
  colorPool0: 15,
  colorPool1: 16,
  colorPool2: 17,
  colorPages: 18,
  sampler: 19,
} as const

/**
 * A placement's motion since the last drawn frame, from its two poses: `placementMoved`, whether
 * any word of its matrix or of its exact translation differs from the one the last drawn frame drew
 * (`../../geometry/dag/previousPoses.ts`); `placementMotion`, `previous · current⁻¹` of its worlds
 * taken at this image's eye (`worldAtEyeWgsl`, the eye in doubles `view.exactEye`), the inverse of
 * the affine world by its cofactors, so a point relative to the eye where the placement is now goes
 * where it was, relative to the same eye.
 */
const PLACEMENT_MOTION_WGSL = wgslBlock(
  'PLACEMENT_MOTION_WGSL',
  [
    TAA_VIEW_WGSL,
    worldTableWgsl('worlds', { group: 0, binding: VELOCITY_INPUT_BINDINGS.worlds, access: 'read' }),
    worldTableWgsl('previous', {
      group: 0,
      binding: VELOCITY_INPUT_BINDINGS.previous,
      access: 'read',
    }),
    PLACEMENT_MOTION_AT_EYE_WGSL,
  ],
  `
fn placementMoved(w:u32)->bool{
 for(var k=0u;k<4u;k++){if(any(worldsMatrix(w,k)!=previousMatrix(w,k))){return true;}}
 return any(worldsOrigin(w,0u)!=previousOrigin(w,0u))||any(worldsOrigin(w,1u)!=previousOrigin(w,1u));
}
fn placementMotion(w:u32)->mat4x4f{return placementMotionAtEye(w,view.exactEye[0],view.exactEye[1]);}`,
)

/**
 * What the velocity passes read, declared once for every pass that measures it: the pass uniform,
 * the depth, the visibility identifiers, the page records, the placements' poses now and as the last
 * drawn frame drew them (`PLACEMENT_MOTION_WGSL`), the pools a deformed or displaced pixel's triangle
 * is read from — the normal atlas beside them, which a displaced one's prism is solved with.
 */
const VELOCITY_INPUTS_WGSL = wgslBlock(
  'VELOCITY_INPUTS_WGSL',
  [
    PAGE_INFO_STRUCT_WGSL,
    TAA_VIEW_WGSL,
    PLACEMENT_MOTION_WGSL,
    normalAtlasWgsl(VELOCITY_INPUT_BINDINGS.normals),
  ],
  `
@group(0) @binding(${VELOCITY_INPUT_BINDINGS.view}) var<uniform> view:TaaView;
@group(0) @binding(${VELOCITY_INPUT_BINDINGS.depth}) var depth:texture_depth_2d;
@group(0) @binding(${VELOCITY_INPUT_BINDINGS.ids}) var ids:texture_2d<u32>;
@group(0) @binding(${VELOCITY_INPUT_BINDINGS.pages}) var<storage,read> pages:array<PageInfo>;
@group(0) @binding(${VELOCITY_INPUT_BINDINGS.indices}) var<storage,read> indices:array<u32>;
@group(0) @binding(${VELOCITY_INPUT_BINDINGS.positions}) var<storage,read> positions:array<f32>;
@group(0) @binding(${VELOCITY_INPUT_BINDINGS.uvs}) var<storage,read> uvs:array<f32>;
`,
)

/**
 * The motion of a surface point, in the pass uniform's view (`view`): `lastScreenMotion` takes the
 * point `before` — where the last image had a point that is at `screen` and depth `z` in this one,
 * relative to this eye — to the last view: its device position less the last one and its depth
 * step; a point behind the last view left no trace in the last image and is put off its screen.
 * `cameraMotion` is the same for a point that did not move by itself: the motion the camera's
 * alone gives, `cameraOnlyMotion` its device vector — none, exactly, under a camera that stood
 * since the last image (`draws.y`, `cameraStood`), where the reprojection through the two matrices
 * would leave the residue of their rounding, noise every pass that reads the motion then carries.
 */
export const CAMERA_MOTION_WGSL = wgslBlock(
  'CAMERA_MOTION_WGSL',
  [perspectiveDivide, transformHomogeneousPoint],
  `
fn lastScreenMotion(screen:vec2f,z:f32,before:vec4f)->vec3f{
 let prev=view.prevViewProj*before;
 if(prev.w<=0.0){return vec3f(screen+vec2f(4.0),0.0);}
 let p=perspectiveDivide(prev);
 return vec3f(screen-p.xy,z-p.z);
}
fn cameraMotion(screen:vec2f,z:f32)->vec3f{
 if(view.draws.y!=0u){return vec3f(0.0);}
 let here=transformHomogeneousPoint(view.invViewProj,vec3f(screen,z));
 return lastScreenMotion(screen,z,here);
}
fn cameraOnlyMotion(screen:vec2f,z:f32)->vec2f{return cameraMotion(screen,z).xy;}`,
)

/**
 * What the velocity stage measures a surface point by (`VELOCITY_INPUT_BINDINGS`):
 * - `drawsMotion`: whether the surface at identifier `id` moves by itself — a placement whose pose
 *   moved since the last drawn frame (`placementMoved`), a deformed geometry, a surface whose offset
 *   is a motion —, whatever its size on the screen, as the visibility buffer's surfaces are measured;
 * - `surfaceMotion`: the motion of the surface point a texel shows, `moves` saying whether its own
 *   motion carries it back (`pointBefore`) before the camera's does; where it does not, the
 *   camera's alone (`cameraMotion`).
 */
export const SURFACE_MOTION_WGSL = wgslBlock(
  'SURFACE_MOTION_WGSL',
  [
    VELOCITY_INPUTS_WGSL,
    CAMERA_MOTION_WGSL,
    TAA_REPROJECT_WGSL,
    REPROJECTION_VECTOR_WGSL,
    visPageIndex,
    perspectiveDivide,
    transformHomogeneousPoint,
    toF32,
  ],
  `fn drawsMotion(id:u32)->bool{
 if(id==0u){return false;}
 let page=pages[visPageIndex(id)];
 var moves=view.eye.w!=0.0&&(page.deformOutput!=0u||(page.wpo&${WPO_ROW_VELOCITY}u)!=0u);
 if(!moves&&view.params.z!=0.0){
  moves=placementMoved(page.placement);
 }
 return moves;
}
fn surfaceMotion(screen:vec2f,z:f32,id:u32,moves:bool)->vec3f{
 if(!moves){return cameraMotion(screen,z);}
 let before=pointBefore(transformHomogeneousPoint(view.invViewProj,vec3f(screen,z)),id);
 return lastScreenMotion(screen,z,before);
}`,
)

/**
 * What the nearest velocity reads of the frame: the pass uniform and the depth. The velocity is the
 * stage's, read as a texel (`vectors`).
 */
const NEAREST_INPUTS_WGSL = wgslBlock(
  'NEAREST_INPUTS_WGSL',
  [TAA_VIEW_WGSL],
  `
@group(0) @binding(${VELOCITY_INPUT_BINDINGS.view}) var<uniform> view:TaaView;
@group(0) @binding(${VELOCITY_INPUT_BINDINGS.depth}) var depth:texture_depth_2d;
`,
)

/** The pixel depth errors (`pixelDeviceZError`, a pixel's diameter each) a ridge stands out of both
 *  its neighbours across by (`thinRidge`): three, the parallax test's six pixel radii. */
const RIDGE_DEPTH_ERRORS = 3

/** The texels each side of a workgroup's tile its 3×3s reach past it (`velocityTileWgsl`). */
const TILE_RING = 1

/** The places of a workgroup's tile of `tile × tile` texels and of its ring (`velocityTileWgsl`),
 *  each loaded once by the workgroup's `tile²` lanes. */
export const velocityTileSlots = (tile: number) => (tile + 2 * TILE_RING) ** 2

/**
 * THE NEAREST VELOCITY'S TILE, in workgroup memory: each texel of the workgroup's `tile × tile`
 * square and of the ring of one around it loaded once (`loadTile`, the first step of every lane,
 * then a barrier), where each texel loaded its 3×3 of them — its depth, the velocity stage's two
 * words and, where the level reprojects by the field (`view.fraction.w`, a uniform branch), the
 * motion the jacobian reads of it, in render pixels: its own where its word says it moves by itself,
 * the camera's alone at its depth else. A place past the image holds the texel the clamp gives it
 * (`clampTexel`), as every read of it held it. `tileDepthAt`, `tileWordAt` and `tileMotionAt` read
 * texel `c` of the tile or its ring, a texel within one of a lane's own — the one the lane runs,
 * the image's last where the fused program's lane lies past it —, or the clamp of one. Two loads a
 * place (`velocityTileSlots` of them over the tile's texels), where a texel loaded nine depths and,
 * with the field, eleven words, and one camera motion a place, where a texel made nine.
 */
export const velocityTileWgsl = (tile: number) => {
  const side = tile + 2 * TILE_RING,
    slots = velocityTileSlots(tile)
  return wgslBlock(
    `VELOCITY_TILE_${tile}_WGSL`,
    [NEAREST_INPUTS_WGSL, CAMERA_MOTION_WGSL, REPROJECTION_VECTOR_WGSL, TILE_CLAMP_WGSL],
    `
var<workgroup> tileDepth:array<f32,${slots}>;
var<workgroup> tileWord:array<vec2u,${slots}>;
var<workgroup> tileMotion:array<vec2f,${slots}>;
var<private> tileOrigin:vec2i;
fn loadTile(wg:vec2u,lane:u32){
 tileOrigin=vec2i(wg)*${tile}-vec2i(${TILE_RING});
 for(var slot=lane;slot<${slots}u;slot+=${tile * tile}u){
  let n=clampTexel(tileOrigin+vec2i(i32(slot%${side}u),i32(slot/${side}u)));
  let z=textureLoad(depth,n,0);
  let word=textureLoad(vectors,n,0).rg;
  tileDepth[slot]=z;tileWord[slot]=word;
  if(view.fraction.w!=0.0){tileMotion[slot]=pixelVelocity(select(cameraOnlyMotion(screenOfTexel(n),z),decodeVector(word.r),hasOwnMotion(word.r)));}
 }
 workgroupBarrier();
}
fn tileSlot(c:vec2i)->u32{let t=c-tileOrigin;return u32(t.y*${side}+t.x);}
fn tileDepthAt(c:vec2i)->f32{return tileDepth[tileSlot(c)];}
fn tileWordAt(c:vec2i)->vec2u{return tileWord[tileSlot(c)];}
fn tileMotionAt(c:vec2i)->vec2f{return tileMotion[tileSlot(c)];}`,
  )
}

/** @internal Of the depths about a texel, the word whose greatest is the nearest: the depth but its last two bits, then the offset. */
export const PACK_DEPTH_OFFSET =
  'fn packDepthOffset(o:vec2i,z:f32)->u32{return ((bitcast<u32>(z)<<2u)&~0xfu)|u32(1+o.x)|(u32(1+o.y)<<2u);}'

/**
 * The nearest surface of a render texel (`nearestSurface`), what the temporal pass's analysis starts
 * from, read from the workgroup's tile (`velocityTileWgsl`, which the program lists beside):
 * - the 3×3's depths, and the closest of the two horizontal and the two vertical neighbours that
 *   stand out of the texel — their mean nearer than the texel by more than a quarter of their own
 *   difference and than the texel's pixel depth error (`pixelDeviceZError`) —: on a flat surface the
 *   texel keeps its own velocity, on a depth edge it takes the foreground's. The depth and its
 *   offset are packed in one word, the offset in the low four bits, so one maximum picks both;
 * - the velocity of the texel `at` (`velocityAt`), as the velocity stage wrote it: the vector and
 *   depth step of its own motion, with `w` 1, where its word says it moves by itself, else the camera's alone at
 *   the depth `z` and the centre of texel `p`, which a neighbour's static surface is dilated to;
 * - whether the texel is a ridge (`thinRidge`): nearer than both its neighbours across an axis by
 *   more than `RIDGE_DEPTH_ERRORS` pixel depth errors — three pixel diameters at its depth, to the
 *   first order the six pixel radii within which the parallax test takes two depths for one surface
 *   (`parallaxTest`) —, so each neighbour across is another surface behind it: geometry under two
 *   texels wide, a wire, a mullion's edge-on face, a cable. A plane's depth is affine on the screen
 *   and never stands out of both sides; a body's silhouette stands out of one side alone; a convex
 *   edge's crest only where both its faces recede by more than three pixels a pixel, at a grazing
 *   view. Here it is the still witness's sighting (`stillWitness`, `reprojectWgsl.ts`).
 * No load: one reprojection where the surface is static.
 */
export const NEAREST_SURFACE_WGSL = wgslBlock(
  'NEAREST_SURFACE_WGSL',
  [NEAREST_INPUTS_WGSL, CAMERA_MOTION_WGSL, REPROJECTION_VECTOR_WGSL, DEPTH_WGSL, TILE_CLAMP_WGSL],
  `${PACK_DEPTH_OFFSET}
fn thinRidge(z:array<f32,9>,zError:f32)->bool{
 let least=zError*${RIDGE_DEPTH_ERRORS}.0;
 return z[4]-max(z[3],z[5])>least||z[4]-max(z[1],z[7])>least;
}
fn velocityAt(p:vec2i,at:vec2i,z:f32)->vec4f{
 let word=tileWordAt(at);
 if(hasOwnMotion(word.r)){return vec4f(decodeVector(word.r),depthStepOf(word.g),1.0);}
 return vec4f(cameraMotion(screenOfTexel(p),z),0.0);
}
struct NearestSurface{depths:array<f32,9>,closestZ:f32,offset:vec2i,motion:vec4f,ridge:bool}
fn nearestSurface(p:vec2i)->NearestSurface{
 var z:array<f32,9>;
 for(var k=0;k<9;k++){z[k]=tileDepthAt(p+vec2i(k%3-1,k/3-1));}
 let zc=z[4];
 let zError=pixelDeviceZError(zc);
 var packed=packDepthOffset(vec2i(0),zc);
 for(var axis=0;axis<2;axis++){
  let pair=select(vec2i(0,1),vec2i(1,0),axis==0);
  let z0=z[4+pair.x+3*pair.y];let z1=z[4-pair.x-3*pair.y];
  if((z0+z1)*0.5-zc>max(abs(z1-z0)*0.25,zError)){
   packed=max(packed,packDepthOffset(pair,z0));
   packed=max(packed,packDepthOffset(-pair,z1));
  }
 }
 let closestZ=bitcast<f32>((packed&~0xfu)>>2u);
 let offset=vec2i(i32(packed&3u),i32((packed>>2u)&3u))-vec2i(1);
 return NearestSurface(z,closestZ,offset,velocityAt(p,clampTexel(p+offset),closestZ),thinRidge(z,zError));
}`,
)
