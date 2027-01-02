import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import {
  faceNormal,
  raySegmentDistance,
  rayTriangleHit,
  TriangleRay,
  triangleRay,
} from '../../../../math/src/wgsl/geometry.ts'
import { FLAG_CLUSTER_PAGE } from '../../visibility/types.ts'
import { PAGE_INFO_STRUCT_WGSL } from '../../visibility/shader/pageWgsl.ts'
import { PAGE_POINTS_WGSL } from '../../visibility/shader/pageGeometryWgsl.ts'
import { DEFORMED_OF_PAGE_WGSL } from './deformIndexWgsl.ts'
import {
  RECORD_DEPTH_SHIFT,
  RECORD_DRAWABLE,
  RECORD_LINE,
  RECORD_ROTATION,
  RECORD_SPRITE,
  RECORD_SPRITE_FIXED,
} from './rayRecords.ts'
import { RECORD_WORDS } from './recordWords.ts'
import { SPRITE_WGSL } from '../../visibility/shader/spriteWgsl.ts'
import { UNSEATED } from '../../geometry/selection/placements.ts'

/**
 * WHAT A RAY MEETS OF ONE PAGE: the triangles the rasters draw of it, the line segments its quads
 * stand for, or nothing.
 *
 * The page's record (`rayRecords.ts`: the page plus its placement's cluster record shift, one a surface it wears) says
 * whether a ray tests it — the finest representation the pool holds, each surface once, drawn by a
 * view or not, opaque or blended — and where its geometry lies. Its triangles are decoded as every
 * raster decodes them (`PAGE_POINTS_WGSL`), from a page-table row the record and the deformation
 * index make (`deformedOf`): a quantized page in place, a float one from the pool, and a page this
 * frame deformed at the positions its row or its span named — a skinned, morphed or waved copy is
 * met where it is drawn. A point is met on its dot, the octahedron the page draws. A sprite is met on
 * its quad turned to the view the ray is cast through, by the rasters' own turn (`spriteAt`, its
 * rotation and size rule its record's), in the world at the ray's origin (`rqSprite`); a ray cast
 * through no view meets none. A line has no width in the world — the rasters widen it on screen —: each of its
 * quads, whose corners all sit on its segment, is met where the ray passes within `lineReach` of
 * that segment — and `lineSlope` more per unit of its way, a pointer's pixels —
 * (`raySegmentDistance`), its normal facing the ray.
 *
 * The test is the engine's watertight one (`rayTriangleHit`), two-sided — a ray through an
 * edge two triangles share, a sprite's diagonal among them, meets them —, in the placement's own space: the
 * ray's origin and direction are taken there by the inverse of its world, so a parameter along it
 * is the world distance; `lineReach` is in that space too. The hit keeps the placement, the page,
 * the triangle's rank in it and its face normal in that space, as its winding turns it, and its
 * distance in the walks' measure — taken down by the cluster's own coplanar layer and its
 * placement's as the rasters lift its depth, over the lowest lift of the batch (`rqLift`) — and that
 * factor: the nearer of two hits is the nearer of those, so of two surfaces of one plane — a line
 * drawn over a face among them — the one the image shows.
 */
export const RAY_PAGE_WGSL = wgslBlock(
  'RAY_PAGE_WGSL',
  [
    PAGE_INFO_STRUCT_WGSL,
    PAGE_POINTS_WGSL,
    DEFORMED_OF_PAGE_WGSL,
    TriangleRay,
    triangleRay,
    rayTriangleHit,
    raySegmentDistance,
    faceNormal,
    SPRITE_WGSL,
  ],
  `struct RqHit{distance:f32,lift:f32,placement:u32,page:u32,triangle:u32,normal:vec3f,found:bool,}
/** The view the sprites of the ray traced face (\`RqRay.facing\`, zeros for none), the ray from
 *  the world's origin along its unit direction in the world, made ready for the triangle test
 *  (\`triangleRay\`), and the world of the placement entered at the ray's origin
 *  (\`placementEnter\`): what a sprite's quad is turned and met by (\`rqSprite\`). */
var<private> rqFacing:mat4x4f;
var<private> rqSighted:TriangleRay;
var<private> rqPlace:mat4x4f;
/** Whether the ray is cast through a view: a sprite faces none else, and none is met. */
fn rqFaces()->bool{let r=vec3f(rqFacing[0].x,rqFacing[1].x,rqFacing[2].x);return dot(r,r)>0.0;}
/** The nearer of \`best\` and triangle \`tri\` of a sprite's quad, its corners \`p\` turned to
 *  the ray's view as the rasters turn them (\`spriteAt\`, its rule \`sprite\`), met from the ray's
 *  origin along its world direction: a world distance, the normal taken back to the placement's
 *  space, which \`rqAnswer\` brings to the world as it brings every other. */
fn rqSprite(p:mat3x3f,sprite:vec2f,lift:f32,w:u32,page:u32,tri:u32,best:RqHit)->RqHit{
 let a=spriteAt(rqFacing,rqPlace,p[0].xy,sprite).xyz;
 let b=spriteAt(rqFacing,rqPlace,p[1].xy,sprite).xyz;
 let e=spriteAt(rqFacing,rqPlace,p[2].xy,sprite).xyz;
 let reach=best.distance/lift;
 let distance=rayTriangleHit(rqSighted,a,b,e,reach).x;
 if(distance>=reach){return best;}
 // The world's transpose: its inverse transpose (\`rqAnswer\`) gives the world normal back.
 let n=faceNormal(a,b,e);
 let placed=vec3f(dot(rqPlace[0].xyz,n),dot(rqPlace[1].xyz,n),dot(rqPlace[2].xyz,n));
 return RqHit(distance*lift,lift,w,page,tri,placed,true);
}
/** The nearest of \`best\` and the triangles of \`page\`, placement \`w\`'s, whose record is
 *  \`record\`, met by \`ray\` (\`triangleRay\`, made ready once for the walk): its segments within
 *  \`lineReach\` — and \`lineSlope\` more a unit of the way — where it draws a line. */
fn rqPage(ray:TriangleRay,lineReach:f32,lineSlope:f32,page:u32,record:u32,w:u32,best:RqHit)->RqHit{
 // An actor in no slot has no record: nothing of it is met.
 if((record&${UNSEATED}u)!=0u){return best;}
 let at=params.recordWord+record*${RECORD_WORDS}u;
 let flags=query[at+1u];
 let sprite=(flags&${RECORD_SPRITE}u)!=0u;
 if((flags&${RECORD_DRAWABLE}u)==0u||(sprite&&!rqFaces())){return best;}
 // A sprite's rule as the rasters read it (\`writeSpriteWords\`): its rotation, and −1 kept on screen.
 let rule=vec2f(bitcast<f32>(query[at+${RECORD_ROTATION}u]),select(1.0,-1.0,(flags&${RECORD_SPRITE_FIXED}u)!=0u));
 var info:PageInfo;
 info.flags=flags&${FLAG_CLUSTER_PAGE}u;
 info.pageOffset=query[at]-1u;
 info.vertexBase=query[at+2u];
 let deformed=deformedOf(page);
 info.deformOutput=deformed.x;
 info.packedBase=deformed.y;
 let h=pageHeaderFor(info,false);
 var out=best;
 let lift=rqLift(w,flags>>${RECORD_DEPTH_SHIFT}u);
 let line=(flags&${RECORD_LINE}u)!=0u;
 let triangles=query[at+3u]/3u;
 for(var tri=0u;tri<triangles;tri++){
  let c=pageTriangle(info,h,tri);
  let p=pageTrianglePositions(info,h,c);
  let a=p[0];
  let b=p[1];
  let e=p[2];
  if(sprite){out=rqSprite(p,rule,lift,w,page,tri,out);continue;}
  if(line){
   // The quad's segment: from one corner to the farther of the two others.
   let end=select(e,b,dot(b-a,b-a)>dot(e-a,e-a));
   let reach=out.distance/lift;
   let distance=raySegmentDistance(ray.origin,ray.direction,a,end,lineReach,lineSlope,reach);
   if(distance<reach){out=RqHit(distance*lift,lift,w,page,tri,-ray.direction,true);}
   continue;
  }
  let reach=out.distance/lift;
  let distance=rayTriangleHit(ray,a,b,e,reach).x;
  if(distance<reach){out=RqHit(distance*lift,lift,w,page,tri,faceNormal(a,b,e),true);}
 }
 return out;
}`,
)
