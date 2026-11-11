import { wgslBlock, wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { octDecode, octEncode } from '../../../../math/src/wgsl/octahedral.ts'

/** @internal The words of a hit's record (`PtHit`): six `vec4u`. */
export const PT_HIT_WORDS = 24

/** The bytes of a hit's record. */
const PT_HIT_BYTES = PT_HIT_WORDS * 4

/** The bytes a path takes of the hits' buffer: its record, and where the image's hits carry a copy's words (`copies`, a session that
 *  draws copies of models' instances whose graphs read them) a `vec4u` past every path's record (`PT_COPY_STORE_TEXT`). */
export const ptHitBytes = (copies: boolean) => PT_HIT_BYTES + (copies ? 16 : 0)

/** What a path's bounce found, in the first bits of the record's last words (`PtHit.kind`). */
export const PT_HIT_KIND = {
  /** The ray met nothing: it escaped. */
  escaped: 0,
  /** The ray met a surface, whose material the shade of the hits gives. */
  surface: 1,
  /** The bounce traced nothing: the path ends here (the last bounce, with emissive surfaces off). */
  ended: 2,
} as const

/** The bit of the record's last words that says the ray met the front of the surface, then the one that says the triangle carries corner attributes, the one that says
 *  the hit carries a copy's words (in the copies' variant alone, `PT_COPY_HIT_WGSL`), and the shift of the surface's class. */
const FRONT_BIT = 4
const ATTRIBUTED_BIT = 8
const COPY_BIT = 16
const CLASS_SHIFT = 8

/**
 * WHAT A BOUNCE FINDS OF A PATH'S RAY (`PtHit`, a record a path of the tile in `ptHits`, 96 bytes), written by the trace of the bounce and read by the shade of the hits and by the rest of the
 * bounce: the point (eye-relative, metres) and the distance, the geometric and the shading normals (octahedral, `snorm16`; the shading normal is the geometric one where the triangle
 * carries none), the texture coordinate, the triangle's two edges in the world and its two texture-coordinate edges (which the weights of the point
 * recover the corners from), the vertex colour, the weights of the second and third corners (whole floats: they rebuild the corners the material reads), the surface's record in the material table (`material`, the word a page row carries), its row flags, its
 * class key (`CLASS_KEY`, `materialClass.ts`) (`classKey`), whether the ray met the front and whether the triangle carries attributes (`attributed`).
 *
 * `ptPackHit` writes the six `vec4u`, `ptUnpackHit` reads them back; `ptHitKind` reads the kind alone, the one word the bounce's finish and the class passes test first.
 */
export const PT_HIT_WGSL = wgslBlock(
  'PT_HIT_WGSL',
  [octEncode, octDecode],
  `struct PtHit{kind:u32,position:vec3f,distance:f32,geoNormal:vec3f,normal:vec3f,uv:vec2f,edge1:vec3f,edge2:vec3f,colour:vec4f,uvEdge1:vec2f,uvEdge2:vec2f,bary:vec2f,material:u32,flags:u32,classKey:u32,front:bool,attributed:bool,}
fn ptPackHit(h:PtHit)->array<vec4u,6>{
 let word=h.kind|select(0u,${FRONT_BIT}u,h.front)|select(0u,${ATTRIBUTED_BIT}u,h.attributed)|(h.classKey<<${CLASS_SHIFT}u);
 return array<vec4u,6>(
  vec4u(bitcast<vec3u>(h.position),bitcast<u32>(h.distance)),
  vec4u(pack2x16snorm(octEncode(h.geoNormal)),pack2x16snorm(octEncode(h.normal)),bitcast<u32>(h.uv.x),bitcast<u32>(h.uv.y)),
  vec4u(bitcast<vec3u>(h.edge1),bitcast<u32>(h.bary.x)),
  vec4u(bitcast<vec3u>(h.edge2),pack4x8unorm(h.colour)),
  vec4u(bitcast<vec2u>(h.uvEdge1),bitcast<vec2u>(h.uvEdge2)),
  vec4u(h.material,h.flags,word,bitcast<u32>(h.bary.y)));
}
fn ptHitKind(a:vec4u)->u32{return a.z&3u;}
fn ptHitClass(a:vec4u)->u32{return a.z>>${CLASS_SHIFT}u;}
fn ptUnpackHit(a:array<vec4u,6>)->PtHit{
 var h:PtHit;
 h.kind=a[5].z&3u;
 h.front=(a[5].z&${FRONT_BIT}u)!=0u;
 h.attributed=(a[5].z&${ATTRIBUTED_BIT}u)!=0u;
 h.classKey=a[5].z>>${CLASS_SHIFT}u;
 h.position=bitcast<vec3f>(a[0].xyz);
 h.distance=bitcast<f32>(a[0].w);
 h.geoNormal=octDecode(unpack2x16snorm(a[1].x));
 h.normal=octDecode(unpack2x16snorm(a[1].y));
 h.uv=vec2f(bitcast<f32>(a[1].z),bitcast<f32>(a[1].w));
 h.edge1=bitcast<vec3f>(a[2].xyz);
 h.edge2=bitcast<vec3f>(a[3].xyz);
 h.colour=unpack4x8unorm(a[3].w);
 h.uvEdge1=bitcast<vec2f>(a[4].xy);
 h.uvEdge2=bitcast<vec2f>(a[4].zw);
 h.material=a[5].x;
 h.flags=a[5].y;
 h.bary=vec2f(bitcast<f32>(a[2].w),bitcast<f32>(a[5].w));
 return h;
}`,
)

/**
 * `PT_HIT_WGSL` where the image's hits carry what a copy of a model's instances gives its graph (a session that draws copies whose
 * graphs read them, `ptHitBytes`): its random number and the share its fade takes away from the eye (`random`, `fadeOut`,
 * `perInstanceRandom`, `perInstanceFadeAmount`), as the raster's resolve reads them. They are no word of the record: a bit of it says
 * the hit carries them (`ptHitCopies`), written past every path's record (`PT_COPY_STORE_TEXT`). The record's six `vec4u` are the
 * same words: a program that reads the record alone (the finish) reads it through `PT_HIT_WGSL`.
 */
export const PT_COPY_HIT_WGSL = wgslBlock(
  'PT_COPY_HIT_WGSL',
  [octEncode, octDecode],
  `struct PtHit{kind:u32,position:vec3f,distance:f32,geoNormal:vec3f,normal:vec3f,uv:vec2f,edge1:vec3f,edge2:vec3f,colour:vec4f,uvEdge1:vec2f,uvEdge2:vec2f,bary:vec2f,material:u32,flags:u32,classKey:u32,front:bool,attributed:bool,random:f32,fadeOut:f32,}
fn ptPackHit(h:PtHit)->array<vec4u,6>{
 let copy=h.random!=0.0||h.fadeOut!=0.0;
 let word=h.kind|select(0u,${FRONT_BIT}u,h.front)|select(0u,${ATTRIBUTED_BIT}u,h.attributed)|select(0u,${COPY_BIT}u,copy)|(h.classKey<<${CLASS_SHIFT}u);
 return array<vec4u,6>(
  vec4u(bitcast<vec3u>(h.position),bitcast<u32>(h.distance)),
  vec4u(pack2x16snorm(octEncode(h.geoNormal)),pack2x16snorm(octEncode(h.normal)),bitcast<u32>(h.uv.x),bitcast<u32>(h.uv.y)),
  vec4u(bitcast<vec3u>(h.edge1),bitcast<u32>(h.bary.x)),
  vec4u(bitcast<vec3u>(h.edge2),pack4x8unorm(h.colour)),
  vec4u(bitcast<vec2u>(h.uvEdge1),bitcast<vec2u>(h.uvEdge2)),
  vec4u(h.material,h.flags,word,bitcast<u32>(h.bary.y)));
}
fn ptHitKind(a:vec4u)->u32{return a.z&3u;}
fn ptHitClass(a:vec4u)->u32{return a.z>>${CLASS_SHIFT}u;}
fn ptHitCopies(a:vec4u)->bool{return (a.z&${COPY_BIT}u)!=0u;}
fn ptUnpackHit(a:array<vec4u,6>)->PtHit{
 var h:PtHit;
 h.kind=a[5].z&3u;
 h.front=(a[5].z&${FRONT_BIT}u)!=0u;
 h.attributed=(a[5].z&${ATTRIBUTED_BIT}u)!=0u;
 h.classKey=a[5].z>>${CLASS_SHIFT}u;
 h.position=bitcast<vec3f>(a[0].xyz);
 h.distance=bitcast<f32>(a[0].w);
 h.geoNormal=octDecode(unpack2x16snorm(a[1].x));
 h.normal=octDecode(unpack2x16snorm(a[1].y));
 h.uv=vec2f(bitcast<f32>(a[1].z),bitcast<f32>(a[1].w));
 h.edge1=bitcast<vec3f>(a[2].xyz);
 h.edge2=bitcast<vec3f>(a[3].xyz);
 h.colour=unpack4x8unorm(a[3].w);
 h.uvEdge1=bitcast<vec2f>(a[4].xy);
 h.uvEdge2=bitcast<vec2f>(a[4].zw);
 h.material=a[5].x;
 h.flags=a[5].y;
 h.bary=vec2f(bitcast<f32>(a[2].w),bitcast<f32>(a[5].w));
 return h;
}`,
)

/** `ptLoadHit`: the record of the hit of path `index` read from `ptHits`, which the program declares. */
export const PT_HIT_LOAD_WGSL = wgslBlock(
  'PT_HIT_LOAD_WGSL',
  [PT_HIT_WGSL],
  `fn ptLoadHit(index:u32)->PtHit{
 return ptUnpackHit(array<vec4u,6>(ptHits[index*6u],ptHits[index*6u+1u],ptHits[index*6u+2u],ptHits[index*6u+3u],ptHits[index*6u+4u],ptHits[index*6u+5u]));
}`,
)

/** `ptCopyVec`: the `vec4u` of the hits' buffer that holds the copy words of path `index`, past every path's record (the paths a
 *  list holds, `ptView.counts.y`, which the program declares). */
export const PT_COPY_VEC_WGSL = wgslFn(
  'ptCopyVec',
  [],
  `fn ptCopyVec(index:u32)->u32{return ptView.counts.y*6u+index;}`,
)

/** `ptLoadCopy`: the copy words the hit of path `index` carries, its record's last `vec4u` `head` saying whether it does — the random
 *  number and the share faded away, zeros for a hit that carries none —, which a shade whose graph reads them asks for alone. */
export const PT_HIT_COPY_LOAD_WGSL = wgslBlock(
  'PT_HIT_COPY_LOAD_WGSL',
  [PT_COPY_HIT_WGSL, PT_COPY_VEC_WGSL],
  `fn ptLoadCopy(index:u32,head:vec4u)->vec2f{
 if(!ptHitCopies(head)){return vec2f(0.0);}
 return bitcast<vec2f>(ptHits[ptCopyVec(index)].xy);
}`,
)

/** The line of `ptStoreHit` that writes, where hit `h` of path `index` carries a copy's random number or fade (its record's bit
 *  says so), its copy words past every path's record (`PT_COPY_VEC_WGSL`): the trace's in the copies' variant alone. */
export const PT_COPY_STORE_TEXT = `
 if(ptHitCopies(words[5])){ptHits[ptCopyVec(index)]=vec4u(bitcast<vec2u>(vec2f(h.random,h.fadeOut)),0u,0u);}`
