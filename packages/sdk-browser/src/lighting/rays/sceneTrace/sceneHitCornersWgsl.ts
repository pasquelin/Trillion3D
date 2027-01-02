import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { octDecode } from '../../../../../math/src/wgsl/octahedral.ts'
import { inverseTranspose3, unitOrZero } from '../../../../../math/src/wgsl/inverseTranspose.ts'
import { RAY_TRACING_CORNER_WORDS } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import {
  RAY_TRACING_CORNER_AT,
  RAY_TRACING_FLAG_ATTRIBUTES,
  RAY_TRACING_FLAG_NORMALS,
} from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import { sceneTraceWgsl, type SceneTraceVariant } from './sceneTraceWgsl.ts'

/** The surface a hit has between its triangle's corners, before it is taken to the world: see `stCornerSurface`. */
const CORNER_SURFACE_TEXT = `struct StCornerSurface{uv:vec2f,uvEdge1:vec2f,uvEdge2:vec2f,normal:vec3f,colour:vec4f,}
/** The attributes at the weights bary of the second and third corners of the triangle triangle (${RAY_TRACING_CORNER_WORDS} words a corner, three corners a triangle: the texture
 *  coordinate, the octahedral normal and the colour): the coordinate and the colour interpolated, the normal
 *  interpolated and made unit (zero unless normalled, the record's corners carrying one). */
fn stCornerSurface(triangle:u32,bary:vec2f,normalled:bool)->StCornerSurface{
 let w=vec3f(1.0-bary.x-bary.y,bary.x,bary.y);
 var out:StCornerSurface;
 var uvs:array<vec2f,3>;
 for(var k=0u;k<3u;k++){
  let at=(triangle*3u+k)*${RAY_TRACING_CORNER_WORDS}u;
  uvs[k]=vec2f(bitcast<f32>(stCornerWord(at+${RAY_TRACING_CORNER_AT.uvX}u)),bitcast<f32>(stCornerWord(at+${RAY_TRACING_CORNER_AT.uvY}u)));
  out.uv+=w[k]*uvs[k];
  if(normalled){out.normal+=w[k]*octDecode(unpack2x16snorm(stCornerWord(at+${RAY_TRACING_CORNER_AT.normal}u)));}
  out.colour+=w[k]*unpack4x8unorm(stCornerWord(at+${RAY_TRACING_CORNER_AT.colour}u));
 }
 let ta=uvs[1]-uvs[0];
 let tb=uvs[2]-uvs[0];
 out.uvEdge1=ta;
 out.uvEdge2=tb;
 out.normal=unitOrZero(out.normal);
 return out;
}`

/** `stCornerWord`: the word `at` of the corners' attributes. */
export const CORNER_WORD = wgslBlock(
  'CORNER_WORD',
  [],
  'fn stCornerWord(at:u32)->u32{return stTable[stParams.cornerWord+at];}',
)

/** `stCornerSurface`, the interpolation of the attributes of a triangle's corners. */
const CORNER_SURFACE = wgslBlock(
  'CORNER_SURFACE',
  [octDecode, unitOrZero, CORNER_WORD],
  CORNER_SURFACE_TEXT,
)

/** The edges of a hit's triangle in the world, where the file has its corners. */
const FILE_EDGES = ` let at=hit.triangle*ST_TRIANGLE_VECS;
 let v0=stGeometry[stParams.triangleBase+at];
 let v1=stGeometry[stParams.triangleBase+at+1u];
 let v2=stGeometry[stParams.triangleBase+at+2u];
 let a=bitcast<vec3f>(v0.xyz);
 let edges=worldsLinear(hit.placement)*mat2x3f(bitcast<vec3f>(vec3u(v0.w,v1.x,v1.y))-a,bitcast<vec3f>(vec3u(v1.z,v1.w,v2.x))-a);
`
/** The same where the placement's pose puts them, as the trace met it (`stTrianglePoints`). */
const POSED_EDGES = ` let first=stTable[hit.record*ST_RECORD_WORDS+ST_RECORD_FIRST_TRIANGLE];
 let corners=stTrianglePoints(hit.triangle,first,stDeformOf(hit.placement,hit.record));
 let edges=worldsLinear(hit.placement)*mat2x3f(corners.b-corners.a,corners.c-corners.a);
`

/** What a material needs of a hit, in the world: see `stHitSurface`. */
const hitSurfaceWgsl = (
  posed: boolean | undefined,
) => `struct StHitSurface{uv:vec2f,uvEdge1:vec2f,uvEdge2:vec2f,edge1:vec3f,edge2:vec3f,normal:vec3f,colour:vec4f,attributed:bool,}
/** The surface of the hit hit (ST_BARYCENTRIC must have been asked).
 *  attributed says the triangle's record carries corner attributes; without them the surface is the geometry's: no coordinate, the face normal, a white colour.
 *  The normal is turned into the world as the face normal is and on the side the face normal faces. The texture is read at its finest, as a path that has a
 *  derivative of none reads it: the many samples of a pixel filter it. */
fn stHitSurface(hit:StHit)->StHitSurface{
 var out:StHitSurface;
 out.normal=hit.normal;
 out.colour=vec4f(1.0);
 let flags=stTable[hit.record*ST_RECORD_WORDS+ST_RECORD_FLAGS];
 out.attributed=(flags&${RAY_TRACING_FLAG_ATTRIBUTES}u)!=0u;
${posed ? POSED_EDGES : FILE_EDGES} out.edge1=edges[0];
 out.edge2=edges[1];
 if(!out.attributed){return out;}
 let local=stCornerSurface(hit.triangle,hit.bary,(flags&${RAY_TRACING_FLAG_NORMALS}u)!=0u);
 out.uv=local.uv;
 out.colour=local.colour;
 out.uvEdge1=local.uvEdge1;
 out.uvEdge2=local.uvEdge2;
 if(any(local.normal!=vec3f(0.0))){
  let turned=unitOrZero(inverseTranspose3(worldsLinear(hit.placement),local.normal));
  out.normal=select(-turned,turned,dot(turned,hit.normal)>=0.0);
 }
 return out;
}`

/**
 * THE SURFACE A RAY'S HIT HAS between its triangle's corners (`stHitSurface`): the texture coordinate, the shading normal and the
 * vertex colour, from the attributes the ray tracing file carries for each corner (`RAY_TRACING_CORNER_BYTES`, in the scene trace's table from `stParams.cornerWord`), at the barycentrics the trace gives a ray that sets `ST_BARYCENTRIC`. It lists the scene trace (`sceneTraceWgsl`).
 */
export const sceneHitCornersWgsl = (
  scene: { group: number; first: number },
  variant: SceneTraceVariant,
) =>
  wgslBlock(
    `SCENE_HIT_CORNERS_WGSL(${scene.group},${scene.first}${variant.posed ? ',posed' : ''})`,
    [
      sceneTraceWgsl(scene.group, scene.first, variant),
      CORNER_SURFACE,
      unitOrZero,
      inverseTranspose3,
    ],
    hitSurfaceWgsl(variant.posed),
  )
