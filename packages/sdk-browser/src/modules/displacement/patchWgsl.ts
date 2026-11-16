import { wgslBlock, wgslFn, wgslStruct, type WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import {
  BARYCENTRIC_ONE,
  PATTERN_FLIP,
  TABLE_DATA_WORD,
  SEED_SPLIT_LIMIT,
  TABLE_STRIDE,
  TABLE_SIZE,
} from '../../visibility/tessellation/contract.ts'

/**
 * A triangle's patches, as the shaders read them: a patch is a sub-triangle of a source triangle,
 * the barycentrics of its three corners each a fraction of `BARYCENTRIC_ONE` in 15 bits, two to a
 * word — the third is what is left —, and the pattern that cuts it is read from the table
 * (`table/build.ts`) at the binding `tess`, an `array<u32>` the host declares.
 */

/** A barycentric triple as the two 16-bit halves of a word: each rounded to the grid, the largest
 *  recomputed from the other two so that the three sum to the whole. */
export const packCorner = wgslFn(
  'packCorner',
  [],
  `fn packCorner(b:vec3f)->u32{
 var r=round(b*${BARYCENTRIC_ONE}.0);
 if(r.x>max(r.y,r.z)){r.x=${BARYCENTRIC_ONE}.0-r.y-r.z;}
 else if(r.y>r.z){r.y=${BARYCENTRIC_ONE}.0-r.x-r.z;}
 else{r.z=${BARYCENTRIC_ONE}.0-r.x-r.y;}
 return u32(r.x)|(u32(r.y)<<16u);
}`,
)

/** The triple `packCorner` wrote. */
export const unpackCorner = wgslFn(
  'unpackCorner',
  [],
  `fn unpackCorner(e:u32)->vec3f{
 let x=f32(e&0xffffu)/${BARYCENTRIC_ONE}.0;let y=f32(e>>16u)/${BARYCENTRIC_ONE}.0;
 return vec3f(x,y,1.0-x-y);
}`,
)

/** A point of a patch (`local`, its barycentrics on the patch) on the source triangle: the corners
 *  `b0`, `b1`, `b2` of the patch weighed by it. */
export const patchBarycentrics = wgslFn(
  'patchBarycentrics',
  [],
  'fn patchBarycentrics(b0:vec3f,b1:vec3f,b2:vec3f,local:vec3f)->vec3f{return b0*local.x+b1*local.y+b2*local.z;}',
)

/**
 * How many pieces each edge of a patch is cut in, before they are rounded to a pattern: the edge's
 * length in the world over the depth of its nearer end — at least the near plane, one in an
 * orthographic view — times `edgesPerUnit`, the pixels a unit subtends at depth one per pixel an edge
 * is allowed (the cut's), times `piecesPerEdge`, the pixels an edge is allowed over the dicing rate;
 * a quarter of that where the edge lies farther than `lowDistance` (above 0), past which the
 * displacement has faded. `world` holds the three corners in the world, `depth` their depths.
 *
 * An edge in front of the near plane at both ends is counted whole over the depth of its nearer end, as above. One that crosses the near plane or lies
 * behind it (`nearer` short of `near`) is counted otherwise, in a perspective view: the reference counts its whole length over the near plane's depth, so that
 * a patch behind the plane, which nothing of is drawn, asks for as many pieces as its length over that depth and is cut again and again until the queue is
 * full and patches are lost; this is a deliberate departure from it. The edge counted is the part in front of the plane the dicing keeps (`diceNear`), the corners
 * being those of the undisplaced surface, which the displacement moves by `reach` at most along the depth: the plane is taken `reach` nearer the eye for
 * them, an edge wholly behind it is cut in nothing (0, which the pattern rounds to one piece), and the depth it is measured at is no less than `near +
 * reach` — a surface displaced through the near plane has points of every depth down to it, whose projection grows without bound.
 */
export const edgeFactors = wgslFn(
  'edgeFactors',
  [],
  `fn edgeFactors(world:mat3x3f,depth:vec3f,near:f32,perspective:bool,edgesPerUnit:f32,piecesPerEdge:f32,lowDistance:f32,reach:f32)->vec3f{
 var f=vec3f(0.0);var far=vec3f(1.0);
 for(var i=0u;i<3u;i++){
  let next=(i+1u)%3u;
  let nearer=min(depth[i],depth[next]);let farther=max(depth[i],depth[next]);
  let behind=perspective&&nearer<near;
  var scale=select(1.0,max(nearer,near),perspective);
  var shown=length(world[i]-world[next]);
  if(behind){
   let plane=near-reach;
   scale=max(nearer,near+reach);
   if(nearer<plane){shown*=select(0.0,(farther-plane)/(farther-nearer),farther>plane);}
  }
  f[i]=shown/scale;
  if(perspective&&lowDistance>0.0&&scale>lowDistance){far[i]=0.25;}
 }
 return f*edgesPerUnit*piecesPerEdge*far;
}`,
)

/** The depth beyond which an edge is cut a quarter as finely: where the largest displacement
 *  (`absMax`, at the object's `scale`) subtends `fadeOut` pixels; zero without a fade. */
export const quarterRateDepth = wgslFn(
  'quarterRateDepth',
  [],
  `fn quarterRateDepth(absMax:f32,scale:f32,edgesPerUnit:f32,fadeOut:f32)->f32{
 if(fadeOut==0.0){return 0.0;}
 return (absMax*scale*edgesPerUnit)/fadeOut;
}`,
)

/** Whether a triangle whose edge factors are `f` is seeded whole: none asks for more than
 *  `SEED_SPLIT_LIMIT` pieces (the cut's seeding and the shadow maps' share the rule). */
export const seededWhole = wgslFn(
  'seededWhole',
  [],
  `fn seededWhole(f:vec3f)->bool{return max(f.x,max(f.y,f.z))<=${SEED_SPLIT_LIMIT}.0;}`,
)

/** The factors a triangle that is too large is first cut by: a fourteenth, which one pattern of the
 *  table then holds. */
export const coarseFactors = wgslFn(
  'coarseFactors',
  [],
  `fn coarseFactors(f:vec3f)->vec3f{return f/${TABLE_SIZE}.0;}`,
)

/** A patch's edge factors turned for the table (`sortedFactors`): the factors, which corner of the
 *  patch each corner of the pattern is, whether the winding was reversed by the sort. */
const SORTED_FACTORS = wgslStruct(
  'SortedFactors',
  [],
  'struct SortedFactors{factors:vec3f,corners:vec3u,flip:bool,}',
)
/** A patch's edge factors rounded up into the table's range, turned so that the largest comes
 *  first and the other two follow in descending order. */
export const sortedFactors = wgslFn(
  'sortedFactors',
  [SORTED_FACTORS],
  `fn sortedFactors(requested:vec3f)->SortedFactors{
 var t=clamp(ceil(requested),vec3f(1.0),vec3f(${TABLE_SIZE}.0));
 let most=max(t.x,max(t.y,t.z));
 var c=vec3u(0u,1u,2u);
 if(t.y==most){c=c.yzx;t=t.yzx;}
 else if(t.z==most){c=c.zxy;t=t.zxy;}
 var flip=false;
 if(t.y<t.z){c=vec3u(c.y,c.x,c.z);t=vec3f(t.x,t.z,t.y);flip=true;}
 return SortedFactors(t,c,flip);
}`,
)

/** The pattern of sorted factors `f` (at least 1 each), as the table indexes it, and bit 12 when
 *  the sort flipped the winding. */
export const patternOf = wgslFn(
  'patternOf',
  [],
  `fn patternOf(f:vec3f,flip:bool)->u32{
 let index=u32(f.x+f.y*${TABLE_STRIDE}.0+f.z*${TABLE_STRIDE * TABLE_STRIDE}.0-${1 + TABLE_STRIDE + TABLE_STRIDE * TABLE_STRIDE}.0);
 return index|select(0u,${PATTERN_FLIP}u,flip);
}`,
)

/** A word of the `tess` buffer, the table's, the queue's, the lists': the program declares it as an
 *  `array<atomic<u32>>`, which a kernel that counts into it must, and every read goes by `atomicLoad`. */
export const tessWord = wgslFn('tw', [], 'fn tw(i:u32)->u32{return atomicLoad(&tess[i]);}')
/** The same read where the program declares `tess` as a plain read-only `array<u32>`: a vertex stage
 *  binds no writable buffer. */
export const tessWordPlain = wgslFn('tw', [], 'fn tw(i:u32)->u32{return tess[i];}')

/** A pattern as the table holds it: where its words start, and its pattern number with the counts
 *  of its vertices and triangles above it (`vertices << 13 | triangles << 22`); read by `word`, the
 *  `tw` the program's `tess` is read with. */
const patternWgsl = (name: string, word: WgslDecl) =>
  wgslBlock(
    name,
    [unpackCorner, word],
    `struct Pattern{offset:u32,packed:u32,}
/** The pattern \`bits\` (\`patternOf\`) of the table. */
fn patternAt(bits:u32)->Pattern{
 let at=2u*(bits&0xfffu);
 return Pattern(tw(at),bits|tw(at+1u));
}
fn patternBits(p:Pattern)->u32{return p.packed&0x1fffu;}
fn patternVertices(p:Pattern)->u32{return (p.packed>>13u)&0x1ffu;}
fn patternTriangles(p:Pattern)->u32{return p.packed>>22u;}
/** Vertex \`i\` of the pattern: its barycentrics on the patch. */
fn patternVertex(p:Pattern,i:u32)->vec3f{return unpackCorner(tw(${TABLE_DATA_WORD}u+p.offset+i));}
/** The three vertices of triangle \`t\` of the pattern, in the winding the patch has. */
fn patternCorners(p:Pattern,t:u32)->vec3u{
 let w=tw(${TABLE_DATA_WORD}u+p.offset+patternVertices(p)+t);
 let v=vec3u(w&1023u,(w>>10u)&1023u,(w>>20u)&1023u);
 return select(v,vec3u(v.x,v.z,v.y),(p.packed&${PATTERN_FLIP}u)!=0u);
}`,
  )
export const PATTERN_WGSL = patternWgsl('PATTERN_WGSL', tessWord)
/** The patterns of a program that reads `tess` plain (`tessWordPlain`). */
export const PATTERN_PLAIN_WGSL = patternWgsl('PATTERN_PLAIN_WGSL', tessWordPlain)

/** A box by its low and high corners. */
export const BOX3 = wgslStruct('Box3', [], 'struct Box3{lo:vec3f,hi:vec3f,}')
/**
 * The box a patch's corners span, grown by what a displacement of `[dMin, dMax]` along normals in
 * the cone of axis `center` and half-angle cosine `coneCos` can move them: per axis, the extremes
 * of the product of the cone's cap over that axis (the least and the greatest component of a unit
 * vector in the cone, one where the cone holds the axis, minus one where it holds its opposite) and
 * the displacement, over the four products of the two ends. A cone that straddles an axis has its
 * greatest push at the other cap's end of the range, which two of the four products would leave out.
 */
export const boxGrownByDisplacement = wgslFn(
  'boxGrownByDisplacement',
  [BOX3],
  `fn boxGrownByDisplacement(center:vec3f,coneCos:f32,dMin:f32,dMax:f32,box:Box3)->Box3{
 let a=coneCos*abs(center);
 let b=sqrt(saturate(1.0-coneCos*coneCos)*saturate(1.0-center*center));
 let capMin=select(a-b,vec3f(-1.0),-abs(center)>=vec3f(coneCos));
 let capMax=select(a+b,vec3f(1.0),abs(center)>=vec3f(coneCos));
 let p0=capMin*dMin;let p1=capMin*dMax;let p2=capMax*dMin;let p3=capMax*dMax;
 let low=min(min(p0,p1),min(p2,p3));
 let high=max(max(p0,p1),max(p2,p3));
 let up=center>=vec3f(0.0);
 return Box3(box.lo+select(-high,low,up),box.hi+select(-low,high,up));
}`,
)
