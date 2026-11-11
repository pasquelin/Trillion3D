import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { rand3dPcg16 } from '../../../../math/src/wgsl/sampling.ts'

/** The component of a direction a byte of 136 over 255 stands for in a map held between -1 and 1: the
 *  map's directions have it where the volume's have exactly 0. */
const MAP_MIDDLE = Math.fround(Math.fround(136 / 255) * 2 - 1)

/** The bits of the stream position of a texel's direction: the map's last texel is the 16384th value
 *  of the stream, the volume's the 3375th — whose draw reads its position's low twelve bits alone. */
const MAP_STREAM_BITS = 15,
  VOLUME_STREAM_BITS = 12

/** The step of the linear congruential stream `s' = 196314165·s + 907633515` taken 2^i times at once,
 *  `s'' = mul·s + add` in 32 bits, for each `i` below `MAP_STREAM_BITS`: the n-th value of the stream
 *  is the seed stepped by the step of each set bit of n, in any order (`mgNoiseDraw`). */
const STREAM_STEPS = (() => {
  const steps: { mul: number; add: number }[] = []
  let mul = 196314165,
    add = 907633515
  for (let i = 0; i < MAP_STREAM_BITS; i++) {
    steps.push({ mul, add })
    add = (Math.imul(mul, add) + add) >>> 0
    mul = Math.imul(mul, mul) >>> 0
  }
  return steps
})()

/** The draw's steps as lines of literals, one a bit of the position: the state stepped where the bit
 *  is set, one multiply-add a bit — no loop, no table, no load. */
const DRAW_STEPS = STREAM_STEPS.map(
  ({ mul, add }, i) => ` s=select(s,${mul}u*s+${add}u,(n&${1 << i}u)!=0u);`,
).join('\n')

/**
 * THE LATTICE a noise's cells are laid on, which the noise (`NOISE_WGSL`) and the vector noise
 * (`VECTOR_NOISE_WGSL`) share: a position wrapped to the tile it repeats in (`mgNoiseWrap`), and the
 * point of a cell, jittered by the cell's hash (`mgNoiseJitter`, `VoronoiCornerSample`): on a
 * sphere of 0.2588 a cell at quality 1 or 2, of 0.3090 at 3 — so that the cells searched hold the
 * nearest point —, anywhere in the cell at 4.
 */
const NOISE_LATTICE_WGSL = wgslBlock(
  'MG_NOISE_LATTICE_WGSL',
  [rand3dPcg16],
  `fn mgNoiseWrap(v:vec3f,tiling:bool,repeat:f32)->vec3f{return select(v,fract(v/repeat)*repeat,tiling);}
fn mgNoiseJitter(cell:vec3f,quality:i32)->vec3f{
 let r=vec3f(rand3dPcg16(vec3i(cell)))/65535.0-0.5;
 if(quality<=2){return normalize(r)*0.2588;}
 if(quality==3){return normalize(r)*0.3090;}
 return r;
}`,
)

/** The cells a Voronoi noise searches for the point nearest to `v` (`Random.ush`'s
 *  `VoronoiNoise3D_ALU`), in the reference's order — the x offset outermost, the z innermost —, so
 *  that of two points at one distance the later is kept as it keeps it: the 27 cells about the
 *  lattice half a cell over at quality 3, else the 8 corners of its cell — and the 8 of the half-cell
 *  lattice, their hash 467 over, at quality 2 —, and 24 more along the axes at quality 4, each cell's
 *  point jittered by its hash (`mgNoiseJitter`). `near(cell, o, at, base)` keeps the nearest of `best`
 *  and the point of `cell` at `o` from the lattice point `base`, `at` the position in that lattice: one
 *  search, which the distance alone (`mgNoiseVoronoi`) and the point with it (`mgVectorVoronoi`)
 *  read. */
const voronoiSearch = (
  near: (cell: string, o: string, at: string, base: string) => string,
  start: string,
) => ` let fv=fract(v);let fv2=fract(v+0.5);let iv=floor(v);let iv2=floor(v+0.5);
 var best=${start};
 if(quality==3){
  for(var x=-1;x<=1;x++){for(var y=-1;y<=1;y++){for(var z=-1;z<=1;z++){
   let o=vec3f(f32(x),f32(y),f32(z));
   best=${near('mgNoiseWrap(iv2+o,tiling,repeat)', 'o', 'fv2', 'iv2')};
  }}}
 }else{
  for(var x=0;x<=1;x++){for(var y=0;y<=1;y++){for(var z=0;z<=1;z++){
   let o=vec3f(f32(x),f32(y),f32(z));
   best=${near('mgNoiseWrap(iv+o,tiling,repeat)', 'o', 'fv', 'iv')};
   if(quality==2){best=${near('mgNoiseWrap(iv2+o,tiling,repeat)+467.0', 'o', 'fv2', 'iv2')};}
  }}}
 }
 if(quality>=4){
  for(var x=-1;x<=2;x+=3){for(var y=0;y<=1;y++){for(var z=0;z<=1;z++){
   let o=vec3f(f32(x),f32(y),f32(z));
   best=${near('mgNoiseWrap(iv+o,tiling,repeat)', 'o', 'fv', 'iv')};
   best=${near('mgNoiseWrap(iv+o.yzx,tiling,repeat)', 'o.yzx', 'fv', 'iv')};
   best=${near('mgNoiseWrap(iv+o.zxy,tiling,repeat)', 'o.zxy', 'fv', 'iv')};
  }}}
 }`

/** The nearest squared distance of `best` and a cell's point: the distance alone. */
const nearestDistance = (cell: string, o: string, at: string) =>
  `mgNoiseNearest(best,${cell},${o},${at},quality)`

/**
 * THE NOISE FUNCTIONS of a `noise` node, six of them, each from -1 to 1, and the sum of their levels
 * (`mgNoise`). Four are made of a lattice of points whose values are hashed (`rand3dPcg16`, a
 * multiply-add step and six rounds of multiplications of the three coordinates, the top sixteen bits
 * kept): a gradient noise (`mgNoiseGradientAlu`, the three bits of the hash choosing the signs of a
 * direction) and a value noise (`mgNoiseValueAlu`, a residue of a square) over a cubic lattice, a
 * distance to the nearest jittered point (`mgNoiseVoronoi`, 8, 16, 27 or 32 cells searched), and a
 * gradient noise over the tetrahedra of a skewed lattice (`mgNoiseSimplex`). The other two read a
 * lattice's directions from a picture the engine does not hold: a map of 128 by 128 directions, the
 * lattice laid on it with a shear of 17 and 89 for each step of the third coordinate
 * (`mgNoiseGradientTex`, `mgNoiseSimplex`), and a volume of 15 cubed directions that repeats
 * (`mgNoiseFast`). Each direction is one of the twelve midpoints of a cube's edges (`mgNoiseEdge`:
 * edge `k` has its 0 — the map's a byte of 136 — on axis `k % 3`, its two other components, in axis
 * order, -1 where bits 1 and 0 of `k / 3` are set, +1 where clear), chosen by a value of a linear
 * congruential stream (`mgNoiseDraw`: the seed stepped by the step of each set bit of n, one
 * multiply-add of literals a bit, reaches the stream's n-th value) that fills the picture in reading
 * order, so a texel is found without the picture. Both are arithmetic alone, as the reference reads a
 * texel: a table of `var<private>` is filled by every thread, and one indexed by a hash is held in the
 * thread's memory and read back from it — what made a noise of three levels cost a terrain's pixels
 * more than the rest of their shading.
 */
export const NOISE_WGSL = wgslBlock(
  'MG_NOISE_WGSL',
  [rand3dPcg16, NOISE_LATTICE_WGSL],
  `const MG_NOISE_PRIMES=vec3f(19.0,47.0,101.0);
const MG_NOISE_SHEAR=vec2f(17.0,89.0);
fn mgNoiseRamp(t:vec3f)->vec3f{return t*t*t*(t*(t*6.0-15.0)+10.0);}
fn mgNoiseCorner(k:i32)->vec3f{return vec3f(f32(k&1),f32((k>>1)&1),f32(k>>2));}
fn mgNoiseBlend(c:array<f32,8>,w:vec3f)->f32{
 let i=mix(mix(c[0],c[1],w.x),mix(c[2],c[3],w.x),w.y);
 let j=mix(mix(c[4],c[5],w.x),mix(c[6],c[7],w.x),w.y);
 return mix(i,j,w.z);
}
fn mgNoiseSeed(iv:vec3f,o:vec3f,tiling:bool,repeat:f32)->f32{
 let wrapped=dot(MG_NOISE_PRIMES,mgNoiseWrap(iv+o,true,repeat));
 let plain=dot(iv,MG_NOISE_PRIMES)+o.x*19.0+o.y*47.0+o.z*101.0;
 return select(plain,wrapped,tiling);
}
fn mgNoiseGradientAlu(v:vec3f,tiling:bool,repeat:f32)->f32{
 let fv=fract(v);let iv=floor(v);
 var c:array<f32,8>;
 for(var k=0;k<8;k++){
  let o=mgNoiseCorner(k);
  let bits=rand3dPcg16(vec3i(i32(mgNoiseSeed(iv,o,tiling,repeat)),0,0)).x;
  let dir=vec3f(f32(bits&0x8000u),f32(bits&0x4000u),f32(bits&0x2000u))*vec3f(1.0/16384.0,1.0/8192.0,1.0/4096.0)-1.0;
  c[k]=dot(dir,fv-o);
 }
 return mgNoiseBlend(c,mgNoiseRamp(fv));
}
fn mgNoiseResidue(seed:f32)->f32{
 var s=fract(seed/4093.0);
 s=fract(s*s*4093.0);
 return fract(s*s*4093.0);
}
fn mgNoiseValueAlu(v:vec3f,tiling:bool,repeat:f32)->f32{
 let fv=fract(v);let iv=floor(v);
 var c:array<f32,8>;
 for(var k=0;k<8;k++){c[k]=mgNoiseResidue(mgNoiseSeed(iv,mgNoiseCorner(k),tiling,repeat))*2.0-1.0;}
 return mgNoiseBlend(c,mgNoiseRamp(fv));
}
fn mgNoiseEdge(k:u32,middle:f32)->vec3f{
 let g=k/3u;let axis=k-3u*g;
 let first=select(1.0,-1.0,g>=2u);let second=select(1.0,-1.0,(g&1u)!=0u);
 return vec3f(select(first,middle,axis==0u),select(select(second,middle,axis==1u),first,axis==0u),select(second,middle,axis==2u));
}
fn mgNoiseDraw(n:u32,seed:u32)->u32{
 var s=seed;
${DRAW_STEPS}
 return u32(f32(s>>9u)*(1.0/8388608.0)*12.0);
}
fn mgNoiseMap(at:vec2f)->vec3f{
 let t=vec2i(floor(at+0.5))&vec2i(127);
 return mgNoiseEdge(mgNoiseDraw(u32((t.y<<7u)|t.x)+1u,12345u),${wgslF32(MAP_MIDDLE)});
}
fn mgNoiseGradientTex(v:vec3f,repeat:f32)->f32{
 let fv=fract(v);
 let i0=mgNoiseWrap(floor(v),true,repeat);
 let i1=mgNoiseWrap(i0+1.0,true,repeat);
 var c:array<f32,8>;
 for(var k=0;k<8;k++){
  let o=mgNoiseCorner(k);
  let lattice=select(i0.xy,i1.xy,o.xy>vec2f(0.5));
  let layer=select(i0.z,i1.z,o.z>0.5);
  c[k]=dot(mgNoiseMap(lattice+layer*MG_NOISE_SHEAR),fv-o);
 }
 return mgNoiseBlend(c,mgNoiseRamp(fract(fv)));
}
fn mgNoiseSimplex(p:vec3f)->f32{
 let skewed=p+vec3f(dot(p,vec3f(1.0/3.0)));
 let base=floor(skewed);let local=skewed-base;
 let high=max(local.x,max(local.y,local.z));let low=min(local.x,min(local.y,local.z));
 let corners=array<vec3f,4>(
  base,base+vec3f(1.0),
  base+select(vec3f(0.0),vec3f(1.0),local==vec3f(high)),
  base+select(vec3f(0.0),vec3f(1.0),local!=vec3f(low)));
 var sum=0.0;
 for(var k=0;k<4;k++){
  let q=corners[k];
  let d=p-(q-vec3f(dot(q,vec3f(1.0/6.0))));
  var w=saturate(0.6-dot(d,d));
  w=w*w;w=w*w;
  sum+=dot(mgNoiseMap(q.xy+q.z*MG_NOISE_SHEAR),d)*w;
 }
 return 32.0*sum;
}
fn mgNoiseVolume(c:vec3i)->vec4f{
 let s=c%vec3i(15);
 let g=mgNoiseEdge(mgNoiseDraw((u32(s.x+s.y*15+s.z*225)+1u)&${(1 << VOLUME_STREAM_BITS) - 1}u,4660u),0.0);
 return vec4f(g,dot(g,vec3f(c)));
}
fn mgNoiseFast(p:vec3f)->f32{
 let at=fract(p/15.0)*15.0;
 let u=fract(at);let whole=at-u;let f=mgNoiseRamp(u);
 var sum=vec4f(0.0);
 for(var k=0;k<8;k++){
  let o=mgNoiseCorner(k);
  let w=select(1.0-f,f,o>vec3f(0.5));
  sum+=mgNoiseVolume(vec3i(whole)+vec3i(o))*(w.x*w.y*w.z);
 }
 return dot(at,sum.xyz)-sum.w;
}
fn mgNoiseNearest(best:f32,cell:vec3f,o:vec3f,at:vec3f,quality:i32)->f32{
 let d=at-(o+mgNoiseJitter(cell,quality));
 return min(best,dot(d,d));
}
fn mgNoiseVoronoi(v:vec3f,quality:i32,tiling:bool,repeat:f32)->f32{
${voronoiSearch(nearestDistance, '100.0')}
 return sqrt(best)*2.0-1.0;
}
fn mgNoiseOne(kind:i32,p:vec3f,quality:i32,tiling:bool,repeat:f32)->f32{
 if(kind==0){return mgNoiseSimplex(p);}
 if(kind==1){return mgNoiseGradientTex(p,repeat);}
 if(kind==2){return mgNoiseFast(p);}
 if(kind==3){return mgNoiseGradientAlu(p,tiling,repeat);}
 if(kind==4){return mgNoiseValueAlu(p,tiling,repeat);}
 return mgNoiseVoronoi(p,quality,tiling,repeat);
}
fn mgNoise(position:vec3f,scale:f32,quality:i32,kind:i32,turbulence:bool,levels:i32,low:f32,high:f32,levelScale:f32,filterWidth:f32,tiling:bool,repeatSize:f32)->f32{
 var p=position*scale;var width=filterWidth*scale;
 var sum=0.0;var weight=1.0;var repeat=repeatSize;
 for(var i=0;i<levels;i++){
  weight*=saturate(1.0-width);
  let n=mgNoiseOne(kind,p,quality,tiling,repeat);
  sum+=select(n,abs(n),turbulence)*weight;
  p*=levelScale;repeat*=levelScale;weight*=1.0/levelScale;width*=levelScale;
 }
 if(!turbulence){sum=sum*0.5+0.5;}
 return low+(high-low)*sum;
}`,
)

/** The nearest of `best` and a cell's point, the point kept with its squared distance: the later of
 *  two at the same distance, as the reference keeps it. */
const nearestPoint = (cell: string, o: string, at: string, base: string) =>
  `mgVectorNearest(best,${cell},${o},${at},quality,${base})`

/**
 * THE FUNCTIONS of a `vectorNoise` node (Unreal's `VectorNoise`), beside the noise's: a random colour
 * for each unit cell of the lattice, each channel 0 to 1 (`mgVectorCellnoise`, `VNF_CellnoiseALU`:
 * the hash of the cell, `rand3dPcg16`), and the point nearest to the position among the points
 * jittered in the cells, with its distance (`mgVectorVoronoi`, `VNF_VoronoiALU`: the search of the
 * noise's Voronoi, `voronoiSearch`, its candidate kept): every position of one Voronoi cell finds
 * the same point, the cell's identifier — at quality 3, and for the half-cell points at 2, in the
 * lattice half a cell over, its position plus 0.5 on each axis, as the reference returns it.
 */
export const VECTOR_NOISE_WGSL = wgslBlock(
  'MG_VECTOR_NOISE_WGSL',
  [rand3dPcg16, NOISE_LATTICE_WGSL],
  `fn mgVectorCellnoise(v:vec3f,tiling:bool,repeat:f32)->vec3f{
 return vec3f(rand3dPcg16(vec3i(floor(mgNoiseWrap(v,tiling,repeat)))))/65535.0;
}
fn mgVectorNearest(best:vec4f,cell:vec3f,o:vec3f,at:vec3f,quality:i32,base:vec3f)->vec4f{
 let p=o+mgNoiseJitter(cell,quality);
 let d=at-p;
 let dist=dot(d,d);
 return select(vec4f(base+p,dist),best,dist>best.w);
}
fn mgVectorVoronoi(v:vec3f,quality:i32,tiling:bool,repeat:f32)->vec4f{
${voronoiSearch(nearestPoint, 'vec4f(0.0,0.0,0.0,100.0)')}
 return vec4f(best.xyz,sqrt(best.w));
}`,
)
