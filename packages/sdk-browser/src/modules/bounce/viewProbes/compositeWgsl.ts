import { SP_REUSED_HIT } from './reuseWgsl.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { BLUE_NOISE_HALF_PERIOD, blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { SP_TARGET_DITHER, spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { SP_QUANTIZE } from './gatherWgsl.ts'
import { SP_HORIZON } from './horizonWgsl.ts'
import { spPdfLobes, spProbes } from './probesWgsl.ts'
import {
  VIEW_PROBE_FORMATS as F,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'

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
 *  it, the nearest hit's distance (its bits: the order of positive floats is the order of their bits), and the weight of the rays that
 *  move that fell in it, in the same fixed point. */
const ACCUMULATED = 6
const HIT_WORD = 4
const MOVING_WORD = 5

/** Where a probe's ray lands and the light it adds: its texel the importance's or its lane's, its weight its share of
 *  the sphere; none where the probe reuses the last image's light (`amortized`): its texels copy it (`spTexelOf`). */
const landedRay = (amortized: boolean) => ` let word=textureLoad(rayWords,at,0).r;
 let imported=spFlag(SP_FLAG_IMPORTANCE);
 // A ray cast nowhere (a direction no pixel asks, \`SP_RAY_NONE\`) adds nothing: neither light nor a landing.
 if(imported&&spRayNone(word)){return;}
 let hitWord=textureLoad(hitIn,at,0).r;
${amortized ? ' if(spHitReused(hitWord)){return;}\n' : ''} let coord=select(t,spRayCoord(word),imported);
 let mip=f32(select(SP_TRACE,spRayMip(spRayLevel(word),SP_TRACE),imported));
 let weight=(f32(SP_GATHER)/mip)*(f32(SP_GATHER)/mip);
 var lighting=unpackLight(textureLoad(radianceIn,at,0).r)*weight;
 let strongest=max(lighting.x,max(lighting.y,lighting.z));
 if(strongest>spMaxRay()){lighting*=spMaxRay()/strongest;}
`

/**
 * One ray of a probe added to the texel of its octahedron it lands in (`spCompositeRay`): held to `maxRayIntensity`, weighed by the
 * share of the sphere it stands for ((`G / mip`)², `G` the gather's side: a refined ray, four times finer, a quarter), and added — in fixed
 * point, in workgroup memory: `0xFFFFFFFF` over the rays, so that no sum overflows — to one of the four texels round the point of
 * the octahedron it was traced through, the one the tile's blue noise picks by how near it is (`blueNoiseVec2` at the rays'
 * turn, offset by half the frames' period from the read that picked the ray's point): the octahedron's low resolution does not show, and a ray that moves a little moves
 * its light by a share of a texel. A ray lands in its own texel where that one or the one picked is not whole (`SP_HORIZON`): the light of
 * a direction above the horizon never lands where it is read as coming from below it (#1598: in a white furnace a flat probe read 0.94,
 * the light of its grazing directions spread into the texels the horizon cuts, read at their centres on it or under it). A texel keeps the
 * distance of the nearest hit it received and the weights of the rays that move, in the same fixed point.
 */
const spCompositeRay = (amortized: boolean) =>
  wgslBlock(
    `SP_COMPOSITE_RAY${amortized ? '(amortized)' : ''}`,
    [unpackLight, SP_HORIZON, ...(amortized ? [SP_REUSED_HIT] : [])],
    `const SP_ACCUMULATED_WORDS:u32=SP_TEXELS*${ACCUMULATED}u;
@group(0) @binding(${C.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${C.ray}) var rayWords:texture_2d<u32>;
@group(0) @binding(${C.radiance}) var radianceIn:texture_2d<u32>;
@group(0) @binding(${C.hit}) var hitIn:texture_2d<u32>;
var<workgroup> accumulated:array<atomic<u32>,SP_ACCUMULATED_WORDS>;
fn spCompositeRay(atlas:vec2u,index:u32,t:vec2u){
 let at=vec2i(atlas*SP_TRACE+t);
${landedRay(amortized)} let tile=spProbeTile(index,probePixels[index]);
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

/** How near a texel's nearest hit lies, as the extra ambient occlusion keeps it, of its distance. */
const NEAR = 'pow(saturate(nearest/sp.screen.z),sp.screen.w)'

/** A texel's light and nearest hit from its rays composited (`light`, `nearest`: under zero, none fell), its code and its occlusion. */
const ownTexel = (extraAo: boolean) => `  let base=texelLane*${ACCUMULATED}u;
  let unscale=spMaxRay()*(f32(SP_RAYS)/4294967295.0);
  let light=vec3f(f32(atomicLoad(&accumulated[base])),f32(atomicLoad(&accumulated[base+1u])),f32(atomicLoad(&accumulated[base+2u])))*unscale;
  let e=spTargetDither(texel,0);
  let nearest=select(-1.0,bitcast<f32>(atomicLoad(&accumulated[base+${HIT_WORD}u])),atomicLoad(&accumulated[base+3u])>0u);
  out=vec4f(spQuantize(light,e),spHitCode(nearest));
${extraAo ? `  ao=select(1.0,${NEAR},nearest>=0.0);\n` : ''}`

/** The same where a probe may reuse the last image's light: its code as it stood, and its light copied (`spTexelOf`). */
const reusingTexel = (extraAo: boolean) => `  let kept=spTexelOf(atlas,texelLane);
  out=vec4f(spQuantize(kept.light,spTargetDither(texel,0)),kept.code);
${extraAo ? '  ao=kept.open;\n' : ''}`

/** What those texels read (`reusingTexel`). */
const reusedTexels = (
  extraAo: boolean,
) => `/** A texel's light, the code of its nearest hit (zero, none)${extraAo ? ' and how near it lies, its extra occlusion' : ''}. */
struct SpTexel{light:vec3f,code:f32,${extraAo ? 'open:f32,' : ''}}
/** The texel \`texelLane\` of the probe at \`atlas\`: its rays' sum and nearest hit, or, its probe reusing, the copy that the lane holding its centre
 *  read — its light, never landed again, and the last image's code${extraAo ? ' and occlusion' : ''} as ${extraAo ? 'they' : 'it'} stood (\`spReusedCode\`). Landed by the tile's noise, two copies fell
 *  in one texel and none in the next, a hole the filter filled: a still view brightened at each image. */
fn spTexelOf(atlas:vec2u,texelLane:u32)->SpTexel{
 let own=vec2u(texelLane%SP_GATHER,texelLane/SP_GATHER);
 let at=vec2i(atlas*SP_TRACE+(2u*own+vec2u(1u))*SP_TRACE/(2u*SP_GATHER));
 let word=textureLoad(hitIn,at,0).r;
 if(spHitReused(word)){
  return SpTexel(unpackLight(textureLoad(radianceIn,at,0).r),spReusedCode(word)${extraAo ? ',spReusedOpen(word)' : ''});
 }
 let base=texelLane*${ACCUMULATED}u;
 let unscale=spMaxRay()*(f32(SP_RAYS)/4294967295.0);
 let light=vec3f(f32(atomicLoad(&accumulated[base])),f32(atomicLoad(&accumulated[base+1u])),f32(atomicLoad(&accumulated[base+2u])))*unscale;
 let nearest=select(-1.0,bitcast<f32>(atomicLoad(&accumulated[base+${HIT_WORD}u])),atomicLoad(&accumulated[base+3u])>0u);
 return SpTexel(light,spHitCode(nearest)${extraAo ? `,select(1.0,${NEAR},nearest>=0.0)` : ''});
}
/** The share of moving light of the probe at \`atlas\`: \`own\`, its rays', or, reusing, the last image's. */
fn spMovingOr(atlas:vec2u,own:f32)->f32{
 let word=textureLoad(hitIn,vec2i(atlas*SP_TRACE),0).r;
 return select(own,spReusedMoving(word),spHitReused(word));
}
`

const TEXEL_MOVING = `/** The byte of moving light of the probe's texel \`texelLane\`, its rays composited: above zero where one of them met what moves. */
fn spTexelMoving(texelLane:u32)->f32{
 return round(saturate(f32(atomicLoad(&accumulated[texelLane*${ACCUMULATED}u+${MOVING_WORD}u]))*(f32(SP_RAYS)/4294967295.0))*255.0);
}
`

/** The mean of the moving bytes of a probe's texels, from 0 to 1. */
const MEAN_MOVING = 'round(f32(atomicLoad(&movingBytes))/f32(SP_TEXELS))/255.0'

/** The probe's share of moving light between its rays and its texels: the bytes of its texels summed, their mean; the last image's where it reuses
 *  its light (`amortized`, `spMovingOr`). */
const movingShare = (
  amortized: boolean,
) => ` // The probe's moving bytes, summed over its texels: their mean is its share of moving light.
 for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){atomicAdd(&movingBytes,u32(spTexelMoving(texelLane)));}
 workgroupBarrier();
 if(lane==0u){probeMoving[index]=select(0.0,select(${amortized ? `spMovingOr(atlas,${MEAN_MOVING})` : MEAN_MOVING},1.0,spFlag(SP_FLAG_FORCE_MOVING)),valid);}
`

/**
 * THE COMPOSITE: a probe's traced rays gathered into its octahedron of `G × G` texels, the filter's (`G` the gather's side, the
 * tracing one's scaled by `viewProbeGatherScale`). A group a probe, a thread each ray (`spCompositeRay`) and each texel. A texel
 * keeps the distance of the nearest hit it received, as the 8-bit code `spHitCode` gives it (`0` where it received none), and the radiance
 * its rays gave, the sum of their weights, zero where none fell, as an 11-11-10 target holds it (`spQuantize`, dithered by a hash of the
 * texel and the frame). A texel's share of moving light is its rays' moving weights (`spHitMoves`), held to an unsigned normalised byte; a
 * probe keeps (`probeMoving`) the mean of its texels' bytes, as a byte too: what the spatial filter and the pixels' share of moving light read.
 * A group a probe of the list of those on a lit surface (`spListedAtlas`): a probe on no lit surface is not written, and no neighbour or
 * pixel reads it (`spFilterPosition`, `spInterpolation`). With the extra
 * ambient occlusion, a texel keeps beside them how near its nearest hit lies, as an eight-bit number (`spExtraAoStored`): the distance over the furthest that counts
 * (`sp.screen.z`) to the power `sp.screen.w`, one where no ray fell in it.
 */
const spComposite = (extraAo: boolean, amortized: boolean) =>
  wgslBlock(
    `SP_COMPOSITE(${extraAo}${amortized ? ', amortized' : ''})`,
    [spCompositeRay(amortized), SP_QUANTIZE, SP_TARGET_DITHER, spPdfLobes(C.brdf)],
    `@group(0) @binding(${C.gather}) var gatherOut:texture_storage_2d<${F.gather},write>;
${extraAo ? `@group(0) @binding(${C.ao}) var aoOut:texture_storage_2d<${F.extraAo},write>;\n` : ''}@group(0) @binding(${C.moving}) var<storage,read_write> probeMoving:array<f32>;
var<workgroup> movingBytes:atomic<u32>;
${TEXEL_MOVING}${amortized ? reusedTexels(extraAo) : ''}/** The texel \`texelLane\` of the probe at \`atlas\` written from its rays composited, the probe \`valid\` (on a lit surface). */
fn spCompositeTexel(atlas:vec2u,texelLane:u32,valid:bool){
 let own=vec2u(texelLane%SP_GATHER,texelLane/SP_GATHER);
 let texel=atlas*SP_GATHER+own;
 var out=vec4f(0.0,0.0,0.0,255.0);
${extraAo ? ' var ao=1.0;\n' : ''} if(valid){
${amortized ? reusingTexel(extraAo) : ownTexel(extraAo)} }
 textureStore(gatherOut,vec2i(texel),out);
${extraAo ? ' textureStore(aoOut,vec2i(texel),vec4f(spExtraAoStored(ao),0.0,0.0,0.0));\n' : ''}}
@compute @workgroup_size(SP_TRACE,SP_TRACE)
fn composite(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 // A group a probe of the list of those on a lit surface (\`spListedAtlas\`), past its end none: the same for every lane of the group.
 if(!spListed(group.xy)){return;}
 let atlas=spListedAtlas(group.xy);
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
${movingShare(amortized)} for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){spCompositeTexel(atlas,texelLane,valid);}
}`,
  )

/** The composite's program over `side × side` rays a probe gathered into `gather × gather` texels, and `samples` of a tile; with the extra ambient occlusion where `extraAo`. */
export const compositeShader = (
  side: number,
  gather: number,
  samples: readonly [number, number],
  extraAo = false,
  amortized = false,
) =>
  wgslProgram(
    `${spParams(C.params)}
${wgslConsts({ SP_TRACE: side, SP_RAYS: side * side, SP_GATHER: gather, SP_TEXELS: gather * gather })}`,
    [
      spCommon(samples),
      spProbes(C.info, C.normal, C.counts),
      blueNoiseWgsl(0, C.blue),
      spComposite(extraAo, amortized),
    ],
  )
