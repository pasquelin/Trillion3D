import { SP_RAY_WEIGHT } from './guidedWgsl.ts'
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

/** Where a probe's ray lands and the light it adds: its texel the importance's or its lane's, its weight its share of the sphere. */
const OWN_RAY = ` let word=textureLoad(rayWords,at,0).r;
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
`

/** The same where a ray may be a reused probe's or a guided one (`KernelShape.amortized`, `KernelShape.guided`). */
const PLACED_RAY = ` let hitWord=textureLoad(hitIn,at,0).r;
 let place=spRayPlace(textureLoad(rayWords,at,0).r,hitWord,t);
 if(place.asked){spGatheredAsked(t);}
 if(!place.adds){return;}
 let coord=place.coord;
 let mip=place.mip;
 let weight=(f32(SP_GATHER)/mip)*(f32(SP_GATHER)/mip);
 let lighting=spRayLight(unpackLight(textureLoad(radianceIn,at,0).r),weight,place.guided);
`
const RAY_PLACE = `/** The light a ray of radiance \`radiance\` adds to its texel, weighing \`weight\` (its share of the sphere, by its guided weight), held to the most
 *  a ray adds (\`spMaxRay\`). */
fn spRayLight(radiance:vec3f,share:f32,guided:f32)->vec3f{
 var lighting=radiance*(share*guided);
 let strongest=max(lighting.x,max(lighting.y,lighting.z));
 if(strongest>spMaxRay()){lighting*=spMaxRay()/strongest;}
 return lighting;
}
/** Where the ray of lane \`t\` lands and what it weighs (\`SpRayPlace\`), from its ray word \`word\` and its end \`hitWord\`: the texel and the
 *  grid the importance names (\`spRayCoord\`, \`spRayMip\`), the lane's own at the probe's resolution with none, and a reused probe's ray
 *  (\`SP_HIT_REUSED\`) its lane's own whatever the word says; its guided weight (\`spRayWeight\`, one for any other); whether it adds light —
 *  not a ray cast nowhere (\`SP_RAY_NONE\`, a direction no pixel asks), nor a reused one the last image gathered none for —; and whether the
 *  lane's texel is a guided probe's asked one (\`SP_RAY_ASKED\`), gathered at zero where no ray fell in it. */
struct SpRayPlace{coord:vec2u,mip:f32,guided:f32,adds:bool,asked:bool,}
fn spRayPlace(word:u32,hitWord:u32,t:vec2u)->SpRayPlace{
 let reused=spHitReused(hitWord);
 let imported=spFlag(SP_FLAG_IMPORTANCE)&&!reused;
 let adds=select(!(imported&&spRayNone(word)),(hitWord&0x7ffffffeu)!=0u,reused);
 let mip=f32(select(SP_TRACE,spRayMip(spRayLevel(word),SP_TRACE),imported));
 return SpRayPlace(select(t,spRayCoord(word),imported),mip,select(1.0,spRayWeight(word),imported),adds,imported&&spRayAsked(word));
}
/** The gather texels of the trace texel \`t\`, counted as gathered (\`SP_RAY_ASKED\`): at zero light where no ray fell in them. */
fn spGatheredAsked(t:vec2u){
 let span=max(SP_GATHER/SP_TRACE,1u);
 let first=t*SP_GATHER/SP_TRACE;
 for(var y=0u;y<span;y++){
  for(var x=0u;x<span;x++){atomicStore(&accumulated[((first.y+y)*SP_GATHER+first.x+x)*${ACCUMULATED}u+3u],1u);}
 }
}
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
const spCompositeRay = (placed: boolean) =>
  wgslBlock(
    `SP_COMPOSITE_RAY${placed ? '(placed)' : ''}`,
    placed ? [unpackLight, SP_HORIZON, SP_REUSED_HIT, SP_RAY_WEIGHT] : [unpackLight, SP_HORIZON],
    `const SP_ACCUMULATED_WORDS:u32=SP_TEXELS*${ACCUMULATED}u;
${placed ? RAY_PLACE : ''}@group(0) @binding(${C.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${C.ray}) var rayWords:texture_2d<u32>;
@group(0) @binding(${C.radiance}) var radianceIn:texture_2d<u32>;
@group(0) @binding(${C.hit}) var hitIn:texture_2d<u32>;
var<workgroup> accumulated:array<atomic<u32>,SP_ACCUMULATED_WORDS>;
fn spCompositeRay(atlas:vec2u,index:u32,t:vec2u){
 let at=vec2i(atlas*SP_TRACE+t);
${placed ? PLACED_RAY : OWN_RAY} let tile=spProbeTile(index,probePixels[index]);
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
 * tracing one's scaled by `viewProbeGatherScale`). A group a probe, a thread each ray (`spCompositeRay`) and each texel. A texel
 * keeps the distance of the nearest hit it received, as the 8-bit code `spHitCode` gives it (`0` where it received none), and the radiance
 * its rays gave, the sum of their weights, zero where none fell, as an 11-11-10 target holds it (`spQuantize`, dithered by a hash of the
 * texel and the frame). A texel's share of moving light is its rays' moving weights (`spHitMoves`), held to an unsigned normalised byte; a
 * probe keeps (`probeMoving`) the mean of its texels' bytes, as a byte too: what the spatial filter and the pixels' share of moving light read.
 * A probe on no lit surface holds zero light and the greatest distance. With the extra
 * ambient occlusion, a texel keeps beside them how near its nearest hit lies, as an eight-bit number (`spExtraAoStored`): the distance over the furthest that counts
 * (`sp.screen.z`) to the power `sp.screen.w`, one where no ray fell in it and on a probe on no surface.
 */
const spComposite = (extraAo: boolean, placed: boolean) =>
  wgslBlock(
    `SP_COMPOSITE(${extraAo}${placed ? ', placed' : ''})`,
    [spCompositeRay(placed), SP_QUANTIZE, SP_TARGET_DITHER, spPdfLobes(C.brdf)],
    `@group(0) @binding(${C.gather}) var gatherOut:texture_storage_2d<${F.gather},write>;
${extraAo ? `@group(0) @binding(${C.ao}) var aoOut:texture_storage_2d<${F.extraAo},write>;\n` : ''}@group(0) @binding(${C.moving}) var<storage,read_write> probeMoving:array<f32>;
var<workgroup> movingBytes:atomic<u32>;
/** The byte of moving light of the probe's texel \`texelLane\`, its rays composited: above zero where one of them met what moves. */
fn spTexelMoving(texelLane:u32)->f32{
 return round(saturate(f32(atomicLoad(&accumulated[texelLane*${ACCUMULATED}u+${MOVING_WORD}u]))*(f32(SP_RAYS)/4294967295.0))*255.0);
}
/** The texel \`texelLane\` of the probe at \`atlas\` written from its rays composited, the probe \`valid\` (on a lit surface). */
fn spCompositeTexel(atlas:vec2u,texelLane:u32,valid:bool){
 let own=vec2u(texelLane%SP_GATHER,texelLane/SP_GATHER);
 let texel=atlas*SP_GATHER+own;
 var out=vec4f(0.0,0.0,0.0,255.0);
${extraAo ? ' var ao=1.0;\n' : ''} if(valid){
  let base=texelLane*${ACCUMULATED}u;
  let unscale=spMaxRay()*(f32(SP_RAYS)/4294967295.0);
  let light=vec3f(f32(atomicLoad(&accumulated[base])),f32(atomicLoad(&accumulated[base+1u])),f32(atomicLoad(&accumulated[base+2u])))*unscale;
  let e=spTargetDither(texel,0);
  let nearest=select(-1.0,bitcast<f32>(atomicLoad(&accumulated[base+${HIT_WORD}u])),atomicLoad(&accumulated[base+3u])>0u);
  out=vec4f(spQuantize(light,e),spHitCode(nearest));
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
 // The probe's moving bytes, summed over its texels: their mean is its share of moving light.
 for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){atomicAdd(&movingBytes,u32(spTexelMoving(texelLane)));}
 workgroupBarrier();
 if(lane==0u){probeMoving[index]=select(0.0,select(round(f32(atomicLoad(&movingBytes))/f32(SP_TEXELS))/255.0,1.0,spFlag(SP_FLAG_FORCE_MOVING)),valid);}
 for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){spCompositeTexel(atlas,texelLane,valid);}
}`,
  )

/** The composite's program over `side × side` rays a probe gathered into `gather × gather` texels, and `samples` of a tile; with the extra ambient occlusion where `extraAo`. */
export const compositeShader = (
  side: number,
  gather: number,
  samples: readonly [number, number],
  extraAo = false,
  placed = false,
) =>
  wgslProgram(
    `${spParams(C.params)}
${wgslConsts({ SP_TRACE: side, SP_RAYS: side * side, SP_GATHER: gather, SP_TEXELS: gather * gather })}`,
    [
      spCommon(samples),
      spProbes(C.info, C.normal, C.counts),
      blueNoiseWgsl(0, C.blue),
      spComposite(extraAo, placed),
    ],
  )
