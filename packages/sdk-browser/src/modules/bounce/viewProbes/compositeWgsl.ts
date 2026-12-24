import { SP_ASKED_HIT, SP_RAY_WEIGHT } from './guidedWgsl.ts'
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

/** The same where a ray may be a guided one, or its probe reuse the last image's light (`KernelShape.amortized`, `KernelShape.guided`): a
 *  reused ray lands nowhere, its texels copy it (`spTexelLight`). */
const PLACED_RAY = ` let hitWord=textureLoad(hitIn,at,0).r;
 if(spHitReused(hitWord)){return;}
 let place=spRayPlace(textureLoad(rayWords,at,0).r,t);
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
/** Where the ray of lane \`t\` lands and what it weighs (\`SpRayPlace\`), from its ray word \`word\`: the texel and the grid the importance names
 *  (\`spRayCoord\`, \`spRayMip\`), the lane's own at the probe's resolution with none; its guided weight (\`spRayWeight\`, one for any other);
 *  whether it adds light, not a ray cast nowhere (\`SP_RAY_NONE\`, a direction no pixel asks); and whether the lane's texel is a guided
 *  probe's asked one (\`SP_RAY_ASKED\`), gathered at zero where no ray fell in it. */
struct SpRayPlace{coord:vec2u,mip:f32,guided:f32,adds:bool,asked:bool,}
fn spRayPlace(word:u32,t:vec2u)->SpRayPlace{
 let imported=spFlag(SP_FLAG_IMPORTANCE);
 let mip=f32(select(SP_TRACE,spRayMip(spRayLevel(word),SP_TRACE),imported));
 return SpRayPlace(select(t,spRayCoord(word),imported),mip,select(1.0,spRayWeight(word),imported),!(imported&&spRayNone(word)),imported&&spRayAsked(word));
}
/** What a texel's gathered word says where rays are placed: asked (\`SP_RAY_ASKED\`), at zero light where no ray fell in it, and a ray fell in it. */
const SP_ASKED:u32=1u;
const SP_LANDED:u32=2u;
/** The gather texels of the trace texel \`t\`, asked. */
fn spGatheredAsked(t:vec2u){
 let span=max(SP_GATHER/SP_TRACE,1u);
 let first=t*SP_GATHER/SP_TRACE;
 for(var y=0u;y<span;y++){
  for(var x=0u;x<span;x++){atomicOr(&accumulated[((first.y+y)*SP_GATHER+first.x+x)*${ACCUMULATED}u+3u],SP_ASKED);}
 }
}
/** The units a ray's moving weight is summed in over the probe (\`movingBytes\`), in texels: 256 rays of 1024 texels each at most, under 2³². */
const SP_MOVING_UNITS:f32=4096.0;
`

/** What a ray that moves adds to the share of moving light: to its texel's, or, placed, to its probe's, by its guided weight too — a guided
 *  ray stands for the texels no ray fell in, which its own texel, held to one, could not tell. */
const OWN_MOVING = ` atomicAdd(&accumulated[base+${MOVING_WORD}u],select(0u,u32(weight*share),spHitMoves(hitWord)));`
const PLACED_MOVING = ` if(spHitMoves(hitWord)){atomicAdd(&movingBytes,u32(min(weight*place.guided,f32(SP_TEXELS))*SP_MOVING_UNITS));}`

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
    placed
      ? [unpackLight, SP_HORIZON, SP_REUSED_HIT, SP_RAY_WEIGHT, SP_ASKED_HIT]
      : [unpackLight, SP_HORIZON],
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
 ${placed ? 'atomicOr(&accumulated[base+3u],SP_LANDED);' : 'atomicStore(&accumulated[base+3u],1u);'}
 atomicMin(&accumulated[base+${HIT_WORD}u],bitcast<u32>(spHitDistance(hitWord)));
${placed ? PLACED_MOVING : OWN_MOVING}
}`,
  )

/** How near a texel's nearest hit lies, as the extra ambient occlusion keeps it, of its distance. */
const NEAR = 'pow(saturate(nearest/sp.screen.z),sp.screen.w)'

/** A texel's light and nearest hit from its rays composited (`light`, `nearest`: under zero, none fell), its code and its occlusion. */
const OWN_TEXEL = (extraAo: boolean) => `  let base=texelLane*${ACCUMULATED}u;
  let unscale=spMaxRay()*(f32(SP_RAYS)/4294967295.0);
  let light=vec3f(f32(atomicLoad(&accumulated[base])),f32(atomicLoad(&accumulated[base+1u])),f32(atomicLoad(&accumulated[base+2u])))*unscale;
  let e=spTargetDither(texel,0);
  let nearest=select(-1.0,bitcast<f32>(atomicLoad(&accumulated[base+${HIT_WORD}u])),atomicLoad(&accumulated[base+3u])>0u);
  out=vec4f(spQuantize(light,e),spHitCode(nearest));
${extraAo ? `  ao=select(1.0,${NEAR},nearest>=0.0);\n` : ''}`

/** The same where rays are placed (`spTexelEnd`, `spTexelLight`): a texel asked that no ray fell in names no hit (`SP_ASKED_CODE`), and takes
 *  the mean occlusion of its probe's texels that do. */
const PLACED_TEXEL = (extraAo: boolean) => `  let end=spTexelEnd(atlas,texelLane);
  out=vec4f(spQuantize(spTexelLight(atlas,texelLane),spTargetDither(texel,0)),end.code);
${
  extraAo
    ? `  if(end.nearest>=0.0){ao=spTexelNear(end.nearest);}
  else if(end.code>0.0&&atomicLoad(&nearCount)>0u){ao=f32(atomicLoad(&nearSum))/(f32(atomicLoad(&nearCount))*SP_NEAR_UNITS);}\n`
    : ''
}`

/** What the placed texels read (`PLACED_TEXEL`). */
const placedTexels = (
  extraAo: boolean,
) => `/** A texel's code of its nearest hit and that hit's distance, under zero where it has none. */
struct SpTexelEnd{code:f32,nearest:f32,}
/** The place in the trace of the lane whose texel holds the centre of the gather's texel \`texelLane\` of the probe at \`atlas\`. */
fn spTexelTrace(atlas:vec2u,texelLane:u32)->vec2i{
 let own=vec2u(texelLane%SP_GATHER,texelLane/SP_GATHER);
 return vec2i(atlas*SP_TRACE+(2u*own+vec2u(1u))*SP_TRACE/(2u*SP_GATHER));
}
/** The end of the texel \`texelLane\`: the last image's code as it stood where its probe reuses (\`spReusedCode\`), else its rays' nearest
 *  hit's, two at least, \`SP_ASKED_CODE\` where it is asked and none fell in it. */
fn spTexelEnd(atlas:vec2u,texelLane:u32)->SpTexelEnd{
 let word=textureLoad(hitIn,spTexelTrace(atlas,texelLane),0).r;
 if(spHitReused(word)){
  let code=spReusedCode(word);
  return SpTexelEnd(code,select(-1.0,spHitFromCode(code),code>SP_ASKED_CODE));
 }
 let base=texelLane*${ACCUMULATED}u;
 let held=atomicLoad(&accumulated[base+3u]);
 if((held&SP_LANDED)==0u){return SpTexelEnd(select(0.0,SP_ASKED_CODE,held!=0u),-1.0);}
 let nearest=bitcast<f32>(atomicLoad(&accumulated[base+${HIT_WORD}u]));
 return SpTexelEnd(max(spHitCode(nearest),SP_ASKED_CODE+1.0),nearest);
}
/** The light of the texel \`texelLane\`: its rays' sum, or, its probe reusing, the copy its lane read, never landed again. Landed by the tile's
 *  noise, two copies fell in one texel and none in the next, a hole the filter filled: a still view brightened at each image. */
fn spTexelLight(atlas:vec2u,texelLane:u32)->vec3f{
 let at=spTexelTrace(atlas,texelLane);
 if(spHitReused(textureLoad(hitIn,at,0).r)){return unpackLight(textureLoad(radianceIn,at,0).r);}
 let base=texelLane*${ACCUMULATED}u;
 return vec3f(f32(atomicLoad(&accumulated[base])),f32(atomicLoad(&accumulated[base+1u])),f32(atomicLoad(&accumulated[base+2u])))*(spMaxRay()*(f32(SP_RAYS)/4294967295.0));
}
/** The share of moving light of the probe at \`atlas\`: its rays' weights over its texels, or, reusing, the last image's. */
fn spPlacedMoving(atlas:vec2u)->f32{
 let word=textureLoad(hitIn,vec2i(atlas*SP_TRACE),0).r;
 if(spHitReused(word)){return spReusedMoving(word);}
 return round(saturate(f32(atomicLoad(&movingBytes))/(SP_MOVING_UNITS*f32(SP_TEXELS)))*255.0)/255.0;
}
${
  extraAo
    ? `/** The occlusion of the probe's texels that name a hit, summed, and their count. */
var<workgroup> nearSum:atomic<u32>;
var<workgroup> nearCount:atomic<u32>;
const SP_NEAR_UNITS:f32=65535.0;
fn spTexelNear(nearest:f32)->f32{return ${NEAR};}
/** The texel \`texelLane\` of the probe at \`atlas\` added to them. */
fn spCountNear(atlas:vec2u,texelLane:u32){
 let end=spTexelEnd(atlas,texelLane);
 if(end.nearest<0.0){return;}
 atomicAdd(&nearSum,u32(spTexelNear(end.nearest)*SP_NEAR_UNITS));
 atomicAdd(&nearCount,1u);
}
`
    : ''
}`

const TEXEL_MOVING = `/** The byte of moving light of the probe's texel \`texelLane\`, its rays composited: above zero where one of them met what moves. */
fn spTexelMoving(texelLane:u32)->f32{
 return round(saturate(f32(atomicLoad(&accumulated[texelLane*${ACCUMULATED}u+${MOVING_WORD}u]))*(f32(SP_RAYS)/4294967295.0))*255.0);
}
`

/** The probe's share of moving light between its rays and its texels: the bytes of its texels summed, their mean; or, placed, its own
 *  (`spPlacedMoving`), with its near hits summed where it keeps the extra occlusion. */
const OWN_SHARE = ` // The probe's moving bytes, summed over its texels: their mean is its share of moving light.
 for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){atomicAdd(&movingBytes,u32(spTexelMoving(texelLane)));}
 workgroupBarrier();
 if(lane==0u){probeMoving[index]=select(0.0,select(round(f32(atomicLoad(&movingBytes))/f32(SP_TEXELS))/255.0,1.0,spFlag(SP_FLAG_FORCE_MOVING)),valid);}
`
const PLACED_SHARE = (extraAo: boolean) => `${
  extraAo
    ? ` if(valid){for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){spCountNear(atlas,texelLane);}}
 workgroupBarrier();
`
    : ''
} if(lane==0u){probeMoving[index]=select(0.0,select(spPlacedMoving(atlas),1.0,spFlag(SP_FLAG_FORCE_MOVING)),valid);}
`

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
${placed ? placedTexels(extraAo) : TEXEL_MOVING}/** The texel \`texelLane\` of the probe at \`atlas\` written from its rays composited, the probe \`valid\` (on a lit surface). */
fn spCompositeTexel(atlas:vec2u,texelLane:u32,valid:bool){
 let own=vec2u(texelLane%SP_GATHER,texelLane/SP_GATHER);
 let texel=atlas*SP_GATHER+own;
 var out=vec4f(0.0,0.0,0.0,255.0);
${extraAo ? ' var ao=1.0;\n' : ''} if(valid){
${placed ? PLACED_TEXEL(extraAo) : OWN_TEXEL(extraAo)} }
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
 if(lane==0u){atomicStore(&movingBytes,0u);${placed && extraAo ? 'atomicStore(&nearSum,0u);atomicStore(&nearCount,0u);' : ''}}
 let valid=spProbeOrDead(atlas).depth>0.0;
 spFillHorizon(index,valid,lane);
 workgroupBarrier();
 if(valid){spCompositeRay(atlas,index,t);}
 workgroupBarrier();
${placed ? PLACED_SHARE(extraAo) : OWN_SHARE} for(var texelLane=lane;texelLane<SP_TEXELS;texelLane+=SP_RAYS){spCompositeTexel(atlas,texelLane,valid);}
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
