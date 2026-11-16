import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { BLUE_NOISE_HALF_PERIOD, blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { SP_TARGET_DITHER, spCommon, spParams } from './commonWgsl.ts'
import { SP_QUANTIZE } from './gatherWgsl.ts'
import { SP_HORIZON } from './horizonWgsl.ts'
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

const C = COMPOSITE_BINDINGS.at

/** The layout of the composite's group: the extra ambient occlusion it writes only where the probes keep one. */
export const compositeEntries = (extraAo: boolean) =>
  COMPOSITE_BINDINGS.entries.filter((entry) => extraAo || entry.binding !== C.ao)

/** The words of a texel's accumulator: three channels of fixed-point radiance, whether any ray fell in
 *  it, the nearest hit's distance (its bits: the order of positive floats is the order of their bits), the weight of the rays that move
 *  that fell in it, in the same fixed point, and the least images those rays' light may be kept over (`spHitImages`). */
const ACCUMULATED = 7
const HIT_WORD = 4
const MOVING_WORD = 5
const IMAGES_WORD = 6

/**
 * One ray of a probe added to the texel of its octahedron it lands in (`spCompositeRay`): held to `maxRayIntensity`, weighed by the
 * share of the sphere it stands for ((`G / mip`)², `G` the gather's side: a refined ray, four times finer, a quarter), and added — in fixed
 * point, in workgroup memory: `0xFFFFFFFF` over the rays, so that no sum overflows — to one of the four texels round the point of
 * the octahedron it was traced through, the one the tile's blue noise picks by how near it is (`blueNoiseVec2` at the rays'
 * turn, offset by half the frames' period from the read that picked the ray's point): the octahedron's low resolution does not show, and a ray that moves a little moves
 * its light by a share of a texel. A ray lands in its own texel where that one or the one picked is not whole (`SP_HORIZON`): the light of
 * a direction above the horizon never lands where it is read as coming from below it (#1598: in a white furnace a flat probe read 0.94,
 * the light of its grazing directions spread into the texels the horizon cuts, read at their centres on it or under it). A texel keeps the
 * distance of the nearest hit it received, the weights of the rays that move, in the same fixed point, and the least images they allow.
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
 if(spHitMoves(hitWord)){atomicMin(&accumulated[base+${IMAGES_WORD}u],spHitImages(hitWord));}
}`,
)

/**
 * THE COMPOSITE: a probe's traced rays gathered into its octahedron of `G × G` texels, the filter's (`G` the gather's side, the
 * tracing one's scaled by `screenProbeGatherScale`). A group a probe, a thread each ray (`spCompositeRay`) and each texel. A texel
 * keeps the distance of the nearest hit it received, as the 8-bit code `spHitCode` gives it (`0` where it received none), and the radiance
 * its rays gave, the sum of their weights, zero where none fell, as an 11-11-10 target holds it (`spQuantize`, dithered by a hash of the
 * texel and the frame); the code is written negative where a ray of the texel met what moves (`spHitMoves`), the mark the temporal filter of
 * the probes reads, which writes it whole for the passes after it, and above it, in `SP_CODE_SPAN`, the least images its moving rays allow its
 * light to be kept over (`spHitImages`). A texel's share of moving light is its rays' moving weights, held to an unsigned normalised byte; a probe keeps beside it
 * (`probeMoving`) the mean of its texels' bytes, as a byte too. A TEXEL BESIDE A MOVER'S — one of the eight round a texel a mover's ray fell in,
 * across the octahedron's folds (`spBesideImages`, the landing's wrap) — carries above its code, whether a ray fell in it or not, the least images
 * its moving neighbours allow (six at most) and one: a ray lands in one of the four texels round its point, so a texel's history holds the light
 * of the directions up to a texel from its centre, a mover's among them, kept no longer than the mover's own (#1598: where a box left, the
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
/** The least images the rays that met what moves allow the light of the eight texels beside the texel \`t\` to be kept over, across the
 *  octahedron's folds (\`octWrapBorder\`, the landing's wrap): past \`SP_MOST_IMAGES\` where none of those rays fell beside it. */
fn spBesideImages(t:vec2u)->u32{
 var least=SP_MOST_IMAGES+1u;
 for(var k=0u;k<9u;k++){
  if(k==4u){continue;}
  let beside=octWrapBorder(t+vec2u(k%3u,k/3u),SP_GATHER+2u,1u);
  let lane=beside.y*SP_GATHER+beside.x;
  if(spTexelMoving(lane)>0.0){least=min(least,atomicLoad(&accumulated[lane*${ACCUMULATED}u+${IMAGES_WORD}u]));}
 }
 return least;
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
  // A texel some ray of which met what moves carries its code negative, the mark the memory of its direction reads, and above it the images
  // its light may be kept over; one beside such a texel those its moving neighbours allow, six at most, and one.
  let moving=spTexelMoving(texelLane)>0.0;
  var above=0u;
  if(moving){above=atomicLoad(&accumulated[base+${IMAGES_WORD}u]);}
  else if(moved){
   let least=spBesideImages(own);
   if(least<=SP_MOST_IMAGES){above=min(least,SP_MOST_IMAGES-1u)+1u;}
  }
  out=vec4f(spQuantize(light,e),select(1.0,-1.0,moving)*(spHitCode(nearest)+f32(above)*SP_CODE_SPAN));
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
  atomicStore(&accumulated[texelLane*${ACCUMULATED}u+${IMAGES_WORD}u],SP_MOST_IMAGES);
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
