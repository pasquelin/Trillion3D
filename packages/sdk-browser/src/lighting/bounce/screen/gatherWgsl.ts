import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { TWO_PI } from '../../../../../math/src/wgsl/constants.ts'
import { irradianceShader } from '../../../../../sdk-core/src/scene/core/irradianceBasis.ts'
import {
  IRRADIANCE_PROBE_SIDE,
  SCREEN_PROBE_CONSTANTS,
} from '../../../../../sdk-core/src/bounce/screenProbeLevels.ts'
import { ditherLight, packLight, unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { BLUE_NOISE_HALF_PERIOD, blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { SP_TARGET_DITHER, spCoefficientTexel, spCommon, spParams } from './commonWgsl.ts'
import { SP_HORIZON, SP_TEXEL_BASIS } from './horizonWgsl.ts'
import { spPdfLobes, spProbes } from './probesWgsl.ts'
import {
  SCREEN_PROBE_FORMATS as F,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from './screenProbeLayout.ts'

/** The composite's bindings: the probes' records and pixels, the ray words, what the trace wrote, the
 *  gathered texels written, the share of each probe's rays that move and the lobes of its pixels (their horizon, `SP_HORIZON`). */
export const COMPOSITE_BINDINGS = bindingTable({
  ...PROBE_PIXEL_BINDINGS,
  ray: [5, 'uint'],
  radiance: [6, 'uint'],
  hit: [7, 'uint'],
  gather: [8, { store: F.gather }],
  moving: [9, 'buffer'],
  blue: [10, 'float'],
  ao: [11, { store: F.extraAo }],
  brdf: [12, 'buffer-read'],
})

/** The conversion's bindings: the probes' records, the gathered radiance, the irradiance written, the lobes of the probes' pixels (their horizon,
 *  `SP_HORIZON`); with the extra ambient occlusion, the occlusion by direction it reads (the one by normal it writes in the irradiance's alpha). */
export const CONVERT_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  info: [1, 'float'],
  normal: [2, 'uint'],
  counts: [3, 'buffer-read'],
  gather: [4, 'float'],
  irradiance: [5, { store: F.irradiance }],
  ao: [6, 'float'],
  brdf: [7, 'buffer-read'],
})

const C = COMPOSITE_BINDINGS.at
const V = CONVERT_BINDINGS.at

/** The layout of the composite's group: the extra ambient occlusion it writes only where the probes keep one. */
export const compositeEntries = (extraAo: boolean) =>
  COMPOSITE_BINDINGS.entries.filter((entry) => extraAo || entry.binding !== C.ao)

/** The layout of the conversion's group: the extra ambient occlusion it reads only where the probes keep one. */
export const convertEntries = (extraAo: boolean) =>
  CONVERT_BINDINGS.entries.filter((entry) => extraAo || entry.binding !== V.ao)

/** The words of a texel's accumulator: three channels of fixed-point radiance, whether any ray fell in
 *  it, the nearest hit's distance (its bits: the order of positive floats is the order of their bits), and the weight of the rays that move
 *  that fell in it, in the same fixed point. */
const ACCUMULATED = 6
const HIT_WORD = 4
const MOVING_WORD = 5

/** What the composite adds to the code of a texel beside one a mover's ray met (`SP_BESIDE_MOVER`): past every hit's code (255 at
 *  most), a whole number the half float holds exactly with it. */
const BESIDE_MOVER = 256

/**
 * WHAT A TARGET OF 11-11-10 BITS HOLDS, and the 8-bit code of a hit distance. The gathered texels are kept in a half-float texture, which holds
 * what the 11-11-10 target holds exactly: `spQuantize` is a colour dithered by the number `e` of [0, 1) and rounded to that format's mantissas, or, with the light kept at more precision (`lightingDataFormat` other than `r11g11b10`, `SP_FLAG_EXACT_LIGHT`), the colour as it is. The
 * gathered texel's hit distance is kept as the whole number `spHitCode` makes of it, the square root of its share of the greatest
 * (`SCREEN_PROBE_CONSTANTS.radianceMaxHitDistance`) in the 254 steps above the first, rounded to the 255 an 8-bit unsigned normalised target has — the distance
 * `-1` of a texel no ray fell in is the code 0, the greatest distance the code 255 —, and `spHitFromCode` is the filter's reading of it. The
 * composite adds `SP_BESIDE_MOVER` to the code of a texel beside one a mover's ray met, which the probes' temporal filter alone reads and
 * takes off (`probeFilterWgsl.ts`).
 */
export const SP_QUANTIZE = wgslBlock(
  'SP_QUANTIZE',
  [unpackLight, packLight, ditherLight],
  `const SP_PROBE_MAX_HIT:f32=${wgslF32(SCREEN_PROBE_CONSTANTS.radianceMaxHitDistance)};
const SP_BESIDE_MOVER:f32=${BESIDE_MOVER}.0;
fn spQuantize(c:vec3f,e:f32)->vec3f{return select(unpackLight(packLight(ditherLight(c,e))),c,spFlag(SP_FLAG_EXACT_LIGHT));}
// A ratio of no weight is not a number, which the reference's eight-bit store writes as zero; WGSL leaves a clamp of it to the
// implementation, so its bits are read.
fn spExtraAoCode(ao:f32)->f32{return select(round(saturate(ao)*255.0),0.0,(bitcast<u32>(ao)&0x7fffffffu)>0x7f800000u);}
fn spExtraAoStored(ao:f32)->f32{return spExtraAoCode(ao)/255.0;}
// The occlusion the spatial filter writes is kept as the 11-11-10 target of the light holds its first channel (six bits of mantissa), not as the eight-bit code.
fn spExtraAoFiltered(ao:f32)->f32{
 return unpackLight(packLight(vec3f(select(ao,0.0,(bitcast<u32>(ao)&0x7fffffffu)>0x7f800000u)))).x;
}
fn spHitCode(distance:f32)->f32{
 if(!(distance>=0.0)){return 0.0;}
 return round(clamp(sqrt(distance/SP_PROBE_MAX_HIT)*(254.0/255.0)+1.0/255.0,0.0,1.0)*255.0);
}
fn spHitFromCode(code:f32)->f32{
 let encoded=code/255.0;
 return (encoded*encoded*SP_PROBE_MAX_HIT-1.0/255.0)*(255.0/254.0);
}`,
)

/**
 * One ray of a probe added to the texel of its octahedron it lands in (`spCompositeRay`): held to `maxRayIntensity`, weighed by the
 * share of the sphere it stands for ((`G / mip`)², `G` the gather's side: a refined ray, four times finer, a quarter), and added — in fixed
 * point, in workgroup memory: `0xFFFFFFFF` over the rays, so that no sum overflows — to one of the four texels round the point of
 * the octahedron it was traced through, the one the tile's blue noise picks by how near it is (`blueNoiseVec2` at the rays'
 * turn, offset by half the frames' period from the read that picked the ray's point): the octahedron's low resolution does not show, and a ray that moves a little moves
 * its light by a share of a texel. A ray lands in its own texel where that one or the one picked is not whole (`SP_HORIZON`): the light of
 * a direction above the horizon never lands where it is read as coming from below it (#1598: in a white furnace a flat probe read 0.94,
 * the light of its grazing directions spread into the texels the horizon cuts, read at their centres on it or under it). A texel keeps the
 * distance of the nearest hit it received, and the weights of the rays that move, in the same fixed point.
 */
const SP_COMPOSITE_RAY = wgslBlock(
  'SP_COMPOSITE_RAY',
  [unpackLight, SP_HORIZON],
  `const SP_ACCUMULATED_WORDS:u32=SP_TEXELS*${ACCUMULATED}u;
@group(0) @binding(${C.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${C.ray}) var rayWords:texture_2d<u32>;
@group(0) @binding(${C.radiance}) var radianceIn:texture_2d<u32>;
@group(0) @binding(${C.hit}) var hitIn:texture_2d<u32>;
var<workgroup> accumulated:array<atomic<u32>,SP_ACCUMULATED_WORDS>;
fn spCompositeRay(atlas:vec2u,index:u32,t:vec2u){
 let at=vec2i(atlas*SP_TRACE+t);
 let word=textureLoad(rayWords,at,0).r;
 let imported=spFlag(SP_FLAG_IMPORTANCE);
 // A ray cast nowhere (a direction no pixel asks, \`SP_RAY_NONE\`) adds nothing: neither light nor a landing.
 if(imported&&spRayNone(word)){return;}
 let hitWord=textureLoad(hitIn,at,0).r;
 let coord=select(t,spRayCoord(word),imported);
 let mip=f32(select(SP_TRACE,spRayMip(spRayLevel(word),SP_TRACE),imported));
 let weight=(f32(SP_GATHER)/mip)*(f32(SP_GATHER)/mip);
 var lighting=unpackLight(textureLoad(radianceIn,at,0).r)*weight;
 let strongest=max(lighting.x,max(lighting.y,lighting.z));
 if(strongest>spMaxRay()){lighting*=spMaxRay()/strongest;}
 let tile=spProbeTile(index,probePixels[index]);
 let texel=(vec2f(coord)+blueNoiseVec2(tile,sp.mode.w))*(f32(SP_GATHER)/mip)-vec2f(0.5);
 let floored=floor(texel);
 let shifted=select(vec2i(1),vec2i(0),texel-floored<blueNoiseVec2(tile,sp.mode.w+${BLUE_NOISE_HALF_PERIOD}u));
 let landed=spLanding(texel,octWrapBorder(vec2u(vec2i(floored)+shifted+vec2i(1)),SP_GATHER+2u,1u));
 let base=(landed.y*SP_GATHER+landed.x)*${ACCUMULATED}u;
 let share=4294967295.0/f32(SP_RAYS);
 let fixed=vec3u(max(lighting,vec3f(0.0))*(share/spMaxRay()));
 atomicAdd(&accumulated[base],fixed.x);
 atomicAdd(&accumulated[base+1u],fixed.y);
 atomicAdd(&accumulated[base+2u],fixed.z);
 atomicStore(&accumulated[base+3u],1u);
 atomicMin(&accumulated[base+${HIT_WORD}u],bitcast<u32>(spHitDistance(hitWord)));
 atomicAdd(&accumulated[base+${MOVING_WORD}u],select(0u,u32(weight*share),spHitMoves(hitWord)));
}`,
)

/**
 * THE COMPOSITE: a probe's traced rays gathered into its octahedron of `G × G` texels, the filter's (`G` the gather's side, the
 * tracing one's scaled by `screenProbeGatherScale`). A group a probe, a thread each ray (`spCompositeRay`) and each texel. A texel
 * keeps the distance of the nearest hit it received, as the 8-bit code `spHitCode` gives it (`0` where it received none), and the radiance
 * its rays gave, the sum of their weights, zero where none fell, as an 11-11-10 target holds it (`spQuantize`, dithered by a hash of the
 * texel and the frame); the code is written negative where a ray of the texel met what moves (`spHitMoves`), the mark the temporal filter of
 * the probes reads, which writes it whole for the passes after it. A texel's share of moving light is its rays' moving weights, held to an unsigned normalised byte; a probe keeps beside it
 * (`probeMoving`) the mean of its texels' bytes, as a byte too. A TEXEL BESIDE A MOVER'S — one of the eight round a texel a mover's ray fell in,
 * across the octahedron's folds (`spBesideMover`, the landing's wrap) — carries `SP_BESIDE_MOVER` on its code, whether a ray fell in it or not:
 * a ray lands in one of the four texels round its point, so a texel's history holds the light of the directions up to a texel from its
 * centre, a mover's among them, and the one ray that fell in it this image vouches for its own direction alone (#1598: where a box left, the
 * texels round the directions it filled kept its red at a tenth an image, 0.5 level over the floor's light at the first image). The
 * probe's bytes are summed first, so a probe no mover's ray met reads no neighbour. A probe on no lit surface holds zero light and the greatest distance. With the extra
 * ambient occlusion, a texel keeps beside them how near its nearest hit lies, as an eight-bit number (`spExtraAoStored`): the distance over the furthest that counts
 * (`sp.screen.z`) to the power `sp.screen.w`, one where no ray fell in it and on a probe on no surface.
 */
const spComposite = (extraAo: boolean) =>
  wgslBlock(
    `SP_COMPOSITE(${extraAo})`,
    [SP_COMPOSITE_RAY, SP_QUANTIZE, SP_TARGET_DITHER, spPdfLobes(C.brdf)],
    `@group(0) @binding(${C.gather}) var gatherOut:texture_storage_2d<${F.gather},write>;
${extraAo ? `@group(0) @binding(${C.ao}) var aoOut:texture_storage_2d<${F.extraAo},write>;\n` : ''}@group(0) @binding(${C.moving}) var<storage,read_write> probeMoving:array<f32>;
var<workgroup> movingBytes:atomic<u32>;
/** The byte of moving light of the probe's texel \`texelLane\`, its rays composited: above zero where one of them met what moves. */
fn spTexelMoving(texelLane:u32)->f32{
 return round(saturate(f32(atomicLoad(&accumulated[texelLane*${ACCUMULATED}u+${MOVING_WORD}u]))*(f32(SP_RAYS)/4294967295.0))*255.0);
}
/** Whether a ray that met what moves fell in one of the eight texels beside the texel \`t\`, across the octahedron's folds (\`octWrapBorder\`, the landing's wrap). */
fn spBesideMover(t:vec2u)->bool{
 for(var k=0u;k<9u;k++){
  if(k==4u){continue;}
  let beside=octWrapBorder(t+vec2u(k%3u,k/3u),SP_GATHER+2u,1u);
  if(spTexelMoving(beside.y*SP_GATHER+beside.x)>0.0){return true;}
 }
 return false;
}
/** The texel \`texelLane\` of the probe at \`atlas\` written from its rays composited, the probe \`valid\` (on a lit surface), \`moved\` where a
 *  ray of it met what moves. */
fn spCompositeTexel(atlas:vec2u,texelLane:u32,valid:bool,moved:bool){
 let own=vec2u(texelLane%SP_GATHER,texelLane/SP_GATHER);
 let texel=atlas*SP_GATHER+own;
 var out=vec4f(0.0,0.0,0.0,255.0);
${extraAo ? ' var ao=1.0;\n' : ''} if(valid){
  let base=texelLane*${ACCUMULATED}u;
  let unscale=spMaxRay()*(f32(SP_RAYS)/4294967295.0);
  let light=vec3f(f32(atomicLoad(&accumulated[base])),f32(atomicLoad(&accumulated[base+1u])),f32(atomicLoad(&accumulated[base+2u])))*unscale;
  let e=spTargetDither(texel,0);
  let nearest=select(-1.0,bitcast<f32>(atomicLoad(&accumulated[base+${HIT_WORD}u])),atomicLoad(&accumulated[base+3u])>0u);
  // A texel some ray of which met what moves carries its code negative: the mark the memory of its direction reads; one beside such a
  // texel carries \`SP_BESIDE_MOVER\` on its code.
  let beside=moved&&spBesideMover(own);
  out=vec4f(spQuantize(light,e),select(1.0,-1.0,spTexelMoving(texelLane)>0.0)*(spHitCode(nearest)+select(0.0,SP_BESIDE_MOVER,beside)));
${extraAo ? '  ao=select(1.0,pow(saturate(nearest/sp.screen.z),sp.screen.w),nearest>=0.0);\n' : ''} }
 textureStore(gatherOut,vec2i(texel),out);
${extraAo ? ' textureStore(aoOut,vec2i(texel),vec4f(spExtraAoStored(ao),0.0,0.0,0.0));\n' : ''}}
@compute @workgroup_size(SP_TRACE,SP_TRACE)
fn composite(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 let atlas=group.xy;
 let index=spIndexOf(atlas);
 let t=vec2u(lane%SP_TRACE,lane/SP_TRACE);
 for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){
  for(var word=0u;word<${ACCUMULATED}u;word++){atomicStore(&accumulated[texelLane*${ACCUMULATED}u+word],0u);}
  atomicStore(&accumulated[texelLane*${ACCUMULATED}u+${HIT_WORD}u],bitcast<u32>(SP_PROBE_MAX_HIT));
 }
 if(lane==0u){atomicStore(&movingBytes,0u);}
 let valid=spProbeOrDead(atlas).depth>0.0;
 spFillHorizon(index,valid,lane);
 workgroupBarrier();
 if(valid){spCompositeRay(atlas,index,t);}
 workgroupBarrier();
 // The probe's moving bytes before any texel is written: none, no texel stands beside a mover's.
 for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){atomicAdd(&movingBytes,u32(spTexelMoving(texelLane)));}
 workgroupBarrier();
 let moved=atomicLoad(&movingBytes)>0u;
 if(lane==0u){probeMoving[index]=select(0.0,select(round(f32(atomicLoad(&movingBytes))/f32(SP_TEXELS))/255.0,1.0,spFlag(SP_FLAG_FORCE_MOVING)),valid);}
 for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){spCompositeTexel(atlas,texelLane,valid,moved);}
}`,
  )

/** The composite's program over `side × side` rays a probe gathered into `gather × gather` texels, and `samples` of a tile; with the extra ambient occlusion where `extraAo`. */
export const compositeShader = (
  side: number,
  gather: number,
  samples: readonly [number, number],
  extraAo = false,
) =>
  wgslProgram(
    `${spParams(C.params)}
${wgslConsts({ SP_TRACE: side, SP_RAYS: side * side, SP_GATHER: gather, SP_TEXELS: gather * gather })}`,
    [
      spCommon(samples),
      spProbes(C.info, C.normal, C.counts),
      blueNoiseWgsl(0, C.blue),
      spComposite(extraAo),
    ],
  )

/** The projection of the texels' light (and occlusion) on the basis, one thread a coefficient summing the texels in turn: the sum without the subgroups. */
const serialProjection = (extraAo: boolean) => ` for(var s=lane;s<9u;s+=SP_RAYS){
  var sum=vec3f(0.0);
  for(var i=0u;i<SP_TEXELS;i++){sum+=basis[i*9u+s]*light[i];}
  coefficients[s]=sum*(2.0*TWO_PI/f32(SP_TEXELS));
${
  extraAo
    ? `  var sumAo=vec2f(0.0);
  for(var i=0u;i<SP_TEXELS;i++){sumAo+=basis[i*9u+s]*occlusion[i];}
  occlusionSum[s]=sumAo;`
    : ''
}
 }`

/** The same projection by the subgroups, the sum of a thread a texel over the lanes of its subgroup (`subgroupAdd`, the sums of the subgroups then added in the
 *  workgroup's memory, `SP_WAVES` of `SP_WAVE` lanes): the reference's wave sums, whose order of addition differs from the serial sum's. */
const waveProjection = (extraAo: boolean) => ` if(lane<SP_TEXELS){
  let wave=lane/SP_WAVE;
  for(var k=0u;k<9u;k++){
   let sum=subgroupAdd(basis[lane*9u+k]*light[lane]);
   if(subgroupElect()){waveLight[wave*9u+k]=sum;}
${
  extraAo
    ? `   let sumAo=subgroupAdd(basis[lane*9u+k]*occlusion[lane]);
   if(subgroupElect()){waveOcclusion[wave*9u+k]=sumAo;}`
    : ''
}
  }
 }
 workgroupBarrier();
 for(var s=lane;s<9u;s+=SP_RAYS){
  var sum=vec3f(0.0);
  for(var w=0u;w<SP_WAVES;w++){sum+=waveLight[w*9u+s];}
  coefficients[s]=sum*(2.0*TWO_PI/f32(SP_TEXELS));
${
  extraAo
    ? `  var sumAo=vec2f(0.0);
  for(var w=0u;w<SP_WAVES;w++){sumAo+=waveOcclusion[w*9u+s];}
  occlusionSum[s]=sumAo;`
    : ''
}
 }`

/** The declarations of the conversion: the gathered radiance in, the irradiance out, the workgroup's memory (the basis, the light, the coefficients, the waves' sums, the occlusion). */
const convertDeclarations = (
  extraAo: boolean,
  waves: number,
) => `@group(0) @binding(${V.gather}) var gatherIn:texture_2d<f32>;
@group(0) @binding(${V.irradiance}) var irradianceOut:texture_storage_2d<${F.irradiance},write>;
const SP_BASIS_WORDS:u32=SP_TEXELS*9u;
var<workgroup> basis:array<f32,SP_BASIS_WORDS>;
var<workgroup> light:array<vec3f,SP_TEXELS>;
var<workgroup> coefficients:array<vec3f,9>;
${
  waves > 0
    ? `enable subgroups;
diagnostic(off,subgroup_uniformity);
const SP_WAVE:u32=${waves}u;
const SP_WAVES:u32=(SP_TEXELS+SP_WAVE-1u)/SP_WAVE;
var<workgroup> waveLight:array<vec3f,SP_WAVES*9u>;
${extraAo ? 'var<workgroup> waveOcclusion:array<vec2f,SP_WAVES*9u>;' : ''}`
    : ''
}
${
  extraAo
    ? `@group(0) @binding(${V.ao}) var aoIn:texture_2d<f32>;
var<workgroup> occlusion:array<vec2f,SP_TEXELS>;
var<workgroup> occlusionSum:array<vec2f,9>;`
    : ''
}`

/** The irradiance of the coefficients along a normal. */
const SP_IRRADIANCE_AT_WGSL = `fn spIrradianceAt(n:vec3f)->vec3f{
 return ${irradianceShader((k) => `coefficients[${k}u]`, 'n')};
}`

/** The conversion's kernel up to its barrier: the basis and the light (and the occlusion) of every texel of the probe. */
const convertLoad = (extraAo: boolean) => `@compute @workgroup_size(SP_TRACE,SP_TRACE)
fn convert(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 let atlas=group.xy;
 let index=spIndexOf(atlas);
 let valid=spProbeOrDead(atlas).depth>0.0;
 spFillHorizon(index,valid,lane);
 workgroupBarrier();
 for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){
  let t=vec2u(texelLane%SP_GATHER,texelLane/SP_GATHER);
  let b=spTexelBasis(index,t);
  for(var k=0u;k<9u;k++){basis[texelLane*9u+k]=b[k];}
  let kept=textureLoad(gatherIn,vec2i(atlas*SP_GATHER+t),0);
  light[texelLane]=select(vec3f(0.0),kept.rgb,valid);
${
  extraAo
    ? `  // A texel holds an occlusion where its rays gave a hit distance (the code of none is zero).
  let hasRay=valid&&spHitFromCode(kept.w)>=0.0;
  occlusion[texelLane]=select(vec2f(0.0),vec2f(textureLoad(aoIn,vec2i(atlas*SP_GATHER+t),0).r,1.0),hasRay);`
    : ''
}
 }
 workgroupBarrier();`

/** The projection of the light on the basis, the coefficients kept as the format holds them and the block of the octahedron written. */
const convertProject = (
  extraAo: boolean,
  waves: number,
) => ` // 4π times the mean over the texels: the projection of a radiance sampled on the sphere in equal areas.
${waves > 0 ? waveProjection(extraAo) : serialProjection(extraAo)}
 workgroupBarrier();
${
  extraAo
    ? ''
    : ` if(!spFlag(SP_FLAG_OCTAHEDRAL)){
  for(var k=lane;k<9u;k+=SP_RAYS){
   // The constant coefficient is the 11-11-10 target of the ambient light, dithered by the probe; the others are halves as they are.
   let coefficient=select(coefficients[k],spQuantize(coefficients[k],spTargetDither(atlas,0)),k==0u);
   textureStore(irradianceOut,spCoefficientTexel(atlas,k),vec4f(coefficient,0.0));
  }
  return;
 }
`
} let border=SP_OCT_SIDE+2u;
 for(var i=lane;i<border*border;i+=SP_RAYS){
  let texel=vec2u(i%border,i/border);
  let n=equalAreaDecode((vec2f(octWrapBorder(texel,border,1u))+vec2f(0.5))/f32(SP_OCT_SIDE));
  let at=atlas*border+texel;
${
  extraAo
    ? `  // The block of the probe holds its irradiance, or, in the first nine texels, its harmonics (the constant coefficient an 11-11-10 target, dithered by the probe; the others halves as they are).
  var irradiance=vec3f(0.0);
  if(spFlag(SP_FLAG_OCTAHEDRAL)){irradiance=spQuantize(spIrradianceAt(n),spTargetDither(at,0));}
  else if(i<9u){irradiance=select(coefficients[i],spQuantize(coefficients[i],spTargetDither(atlas,0)),i==0u);}
  // The occlusion over the weight of the texels that hold one, both under the cosine lobe of the texel's direction, as an eight-bit code in the alpha.
  let lobe=spCosine(n);
  var total=vec2f(0.0);
  for(var k=0u;k<9u;k++){total+=occlusionSum[k]*lobe[k];}
  textureStore(irradianceOut,vec2i(at),vec4f(irradiance,spExtraAoCode(select(0.0,total.x/total.y,valid))));`
    : `  textureStore(irradianceOut,vec2i(at),vec4f(spQuantize(spIrradianceAt(n),spTargetDither(at,0)),0.0));`
}
 }
}`

/**
 * THE CONVERSION TO IRRADIANCE: the probe's filtered radiance projected on the order-2 basis (`spBasis`: the mean over the
 * `G × G` texels, each the same solid angle, times 4π — the projection of a radiance sampled on the sphere in equal areas — each texel
 * by its own basis, `spTexelBasis`: its centre's, or, where the probe's horizon cuts it, its part's above the horizon, none below it),
 * and kept as the pixels read it. A group a probe, a thread each texel (and more, where the gather is coarser than the rays). The nine coefficients of each channel are the
 * probe's: stored as they are (a texel a coefficient, nine to a probe) where the format is the harmonics', or evaluated at the
 * normals of an octahedral map of `IRRADIANCE_PROBE_SIDE` texels a side and a border of one (`irradianceShader`; the border the texel its wrap names, `octWrapBorder`) where it is the octahedral irradiance. The irradiance, and the constant
 * coefficient, are kept as an 11-11-10 target holds them (`spQuantize`), dithered by a hash of the texel and the frame. A probe that stands on
 * no lit surface holds zero. With the extra ambient occlusion, the texels' occlusion (`ao`, one where the texel received no ray: `aoWeight` zero) is projected on the same basis, with
 * the weight of the texels that hold one, and the alpha of the irradiance's block of the octahedron's side and border holds, at each normal, the first
 * evaluated with the cosine lobe (`spCosine`) over the second's, as its eight-bit code (`spExtraAoCode`): the occlusion the probe finds there; zero on a probe on no lit surface.
 * The block of a probe then holds its harmonics, where they are the format, in its first nine texels (`spCoefficientTexel`): the one texture carries both, a sampled texture of the integration spared.
 * The projection's sums are the reference's wave sums where `waves` is not zero, the lanes a subgroup holds (`subgroupAdd` of the thread a texel, the subgroups' sums added in the
 * workgroup's memory); else the same sums, one thread a coefficient adding the texels in turn.
 */
const spConvert = (extraAo: boolean, waves: number) =>
  wgslBlock(
    `SP_CONVERT(${extraAo}, ${waves})`,
    [
      TWO_PI,
      SP_QUANTIZE,
      SP_TARGET_DITHER,
      SP_TEXEL_BASIS,
      spPdfLobes(V.brdf),
      ...(extraAo ? [] : [spCoefficientTexel(false)]),
    ],
    [
      convertDeclarations(extraAo, waves),
      SP_IRRADIANCE_AT_WGSL,
      convertLoad(extraAo),
      convertProject(extraAo, waves),
    ].join('\n'),
  )

/** The conversion's program over the `gather × gather` texels of a probe, a group `side × side` threads wide, and `samples` of a tile; with the extra ambient occlusion where `extraAo`;
 *  with the sums of its projection by the subgroups of `waves` lanes where it is not zero. */
export const convertShader = (
  side: number,
  gather: number,
  samples: readonly [number, number],
  extraAo = false,
  waves = 0,
) =>
  wgslProgram(
    `${spParams(V.params)}
${wgslConsts({
  SP_TRACE: side,
  SP_RAYS: side * side,
  SP_GATHER: gather,
  SP_TEXELS: gather * gather,
  SP_OCT_SIDE: IRRADIANCE_PROBE_SIDE,
})}`,
    [spCommon(samples), spProbes(V.info, V.normal, V.counts), spConvert(extraAo, waves)],
  )
