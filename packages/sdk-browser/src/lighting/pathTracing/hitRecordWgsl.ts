import { wgslBlock, wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { octDecode, octEncode } from '../../../../math/src/wgsl/octahedral.ts'

/** @internal The words of a hit's record (`PtHit`): six `vec4u`. */
export const PT_HIT_WORDS = 24

/** The `vec4u` of a hit's record. */
const PT_HIT_VECS = PT_HIT_WORDS / 4

/** The bytes a path takes of the hits' buffer: its record, and past every path's record a `vec4u`
 *  of its copy's words (`ptStoreHit`), written and read for a hit of a copy alone. */
export const PT_HIT_BYTES = PT_HIT_WORDS * 4 + 16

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
 *  the hit carries a copy's words (`ptStoreHit`), and the shift of the surface's class. */
const FRONT_BIT = 4
const ATTRIBUTED_BIT = 8
const COPY_BIT = 16
const CLASS_SHIFT = 8

/**
 * WHAT A BOUNCE FINDS OF A PATH'S RAY (`PtHit`, a record a path of the tile in `ptHits`, 96 bytes), written by the trace of the bounce and read by the shade of the hits and by the rest of the
 * bounce: the point (eye-relative, metres) and the distance, the geometric and the shading normals (octahedral, `snorm16`; the shading normal is the geometric one where the triangle
 * carries none), the texture coordinate, the triangle's two edges in the world and its two texture-coordinate edges (which the weights of the point
 * recover the corners from), the vertex colour, the weights of the second and third corners (whole floats: they rebuild the corners the material reads), the surface's record in the material table (`material`, the word a page row carries), its row flags, its
 * class key (`CLASS_KEY`, `materialClass.ts`) (`classKey`), whether the ray met the front and whether the triangle carries attributes (`attributed`). What a copy
 * of a model's instances carries to its graph — its random number and the share its fade takes away from the eye (`random`, `fadeOut`, `perInstanceRandom`,
 * `perInstanceFadeAmount`), as the raster's resolve reads them — is no word of the record: a bit of it says the hit carries them (`ptStoreHit`).
 *
 * `ptPackHit` writes the six `vec4u`, `ptUnpackHit` reads them back; `ptHitKind` reads the kind alone, the one word the bounce's finish and the class passes test first.
 */
export const PT_HIT_WGSL = wgslBlock(
  'PT_HIT_WGSL',
  [octEncode, octDecode],
  `struct PtHit{kind:u32,position:vec3f,distance:f32,geoNormal:vec3f,normal:vec3f,uv:vec2f,edge1:vec3f,edge2:vec3f,colour:vec4f,uvEdge1:vec2f,uvEdge2:vec2f,bary:vec2f,material:u32,flags:u32,classKey:u32,front:bool,attributed:bool,random:f32,fadeOut:f32,}
fn ptPackHit(h:PtHit)->array<vec4u,${PT_HIT_VECS}>{
 let copy=h.random!=0.0||h.fadeOut!=0.0;
 let word=h.kind|select(0u,${FRONT_BIT}u,h.front)|select(0u,${ATTRIBUTED_BIT}u,h.attributed)|select(0u,${COPY_BIT}u,copy)|(h.classKey<<${CLASS_SHIFT}u);
 return array<vec4u,${PT_HIT_VECS}>(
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
fn ptUnpackHit(a:array<vec4u,${PT_HIT_VECS}>)->PtHit{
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

/** `ptCopyVec`: the `vec4u` of the hits' buffer that holds the copy words of path `index`, past every path's record (the paths a
 *  list holds, `ptView.counts.y`, which the program declares). */
const PT_COPY_VEC_WGSL = wgslFn(
  'ptCopyVec',
  [],
  `fn ptCopyVec(index:u32)->u32{return ptView.counts.y*${PT_HIT_VECS}u+index;}`,
)

/** The record of the hit of path `index` read from `ptHits`, which the program declares (`ptLoadHit`; `ptLoadHead`, its last
 *  `vec4u`, which holds the kind and the class), and the copy words a hit carries (`ptLoadCopy`: the random number and the share
 *  faded away, zeros for a hit that carries none), which a shade whose graph reads them asks for alone. */
export const PT_HIT_LOAD_WGSL = wgslBlock(
  'PT_HIT_LOAD_WGSL',
  [PT_HIT_WGSL, PT_COPY_VEC_WGSL],
  `fn ptLoadHead(index:u32)->vec4u{return ptHits[index*${PT_HIT_VECS}u+5u];}
fn ptLoadHit(index:u32)->PtHit{
 let at=index*${PT_HIT_VECS}u;
 return ptUnpackHit(array<vec4u,${PT_HIT_VECS}>(${Array.from({ length: PT_HIT_VECS }, (_, k) => `ptHits[at+${k}u]`).join(',')}));
}
fn ptLoadCopy(index:u32,head:vec4u)->vec2f{
 if(!ptHitCopies(head)){return vec2f(0.0);}
 return bitcast<vec2f>(ptHits[ptCopyVec(index)].xy);
}`,
)

/** `ptStoreHit`: the record of hit `h` of path `index` written into `ptHits`, which the program declares writable, and where it
 *  carries a copy's random number or fade (the record's bit says so) its copy words, past every path's record. */
export const PT_HIT_STORE_WGSL = wgslBlock(
  'PT_HIT_STORE_WGSL',
  [PT_HIT_WGSL, PT_COPY_VEC_WGSL],
  `fn ptStoreHit(index:u32,h:PtHit){
 let words=ptPackHit(h);
 for(var k=0u;k<${PT_HIT_VECS}u;k++){ptHits[index*${PT_HIT_VECS}u+k]=words[k];}
 if(ptHitCopies(words[5])){ptHits[ptCopyVec(index)]=vec4u(bitcast<vec2u>(vec2f(h.random,h.fadeOut)),0u,0u);}
}`,
)
