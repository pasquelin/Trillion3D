import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, type WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { blueNoiseWgsl } from '../../gpu/noise/blueNoiseWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../lighting/direct/lightWgsl.ts'
import { GI_SAMPLE_WGSL } from '../../lighting/translucentBounce/frameWgsl.ts'
import { fogBlockOf } from '../../lighting/fog/readWgsl.ts'
import { fogReadLayoutEntries } from '../../lighting/fog/read.ts'
import { lightStrengthWgsl } from '../../lighting/direct/lightStrengthWgsl.ts'
import { lightChannelsOf } from '../../lighting/direct/lightReachWgsl.ts'
import { tileDeclarations } from '../../materials/virtual/wgsl.ts'
import { VOLUME_LAMP_WGSL } from '../../lighting/direct/lampSeenWgsl.ts'
import { volumeShadowWgsl } from '../../lighting/direct/shadowWgsl.ts'
import { outputCall } from '../../materials/graph/programText.ts'
import type { CompiledGraph } from '../../materials/graph/compile.ts'
import { VOLUME_OUTPUT_LIMIT } from '../../../../sdk-core/src/contracts/volumeMaterial.ts'
import { BEER_BUILD_WGSL } from './beerShadowMapWgsl.ts'
import { DENSITY_VOLUME_AMBIENT_OCCLUSION_WGSL } from './ambientOcclusionWgsl.ts'
import { DENSITY_VOLUME_BAKE_WGSL } from './preshadingBakeWgsl.ts'
import { DENSITY_VOLUME_GRID_SAMPLE_WGSL } from './gridSampleWgsl.ts'
import { ADAPTIVE_VOLUME_SHADOW_BUILD_WGSL } from './liveShadingAdaptiveVolumeShadowWgsl.ts'
import { DENSITY_VOLUME_BOX_WALK_WGSL } from './sparseVoxels/boxHierarchyWgsl.ts'
import { DENSITY_VOLUME_VELOCITY_WGSL } from './liveShadingVelocityWgsl.ts'
import { VECTOR_FORMAT } from '../../post/taa/velocityWgsl.ts'
import { VOLUME_HOLDOUT_FORMAT, holdoutAddWgsl } from '../../post/volumeHoldout.ts'
import {
  DENSITY_VOLUME_COMPOSITE_WGSL,
  DENSITY_VOLUME_KERNELS_WGSL,
} from './liveShadingKernelsWgsl.ts'
import { DENSITY_VOLUME_PIXEL_RAY } from './liveShadingWgsl.ts'
import { BEER_DATA_WGSL } from './beerShadowMapWgsl.ts'
import {
  SVT_ADDRESS,
  SVT_MIP,
  SVT_PAGE_TABLE,
  SVT_UNIFORMS,
  SVT_UNPACK,
  SVT_VOXEL,
} from './sparseVolumeWgsl.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'

/**
 * THE PROGRAMS OF THE LIVE SHADING, assembled: the lighting cache and the march over the volume's
 * material (the graph, compiled by `compileGraph`), the lights of the scene and their paged
 * shadow maps, the sparse volume's textures; and the composition. Group 0, one table of bindings
 * (`DENSITY_VOLUME_BINDING`) so that the shaders, the layouts and the bind groups agree.
 */
export const DENSITY_VOLUME_BINDING = {
  lights: 0,
  pageTable: 1,
  projectionData: 2,
  shadowUniforms: 3,
  shadowPool: 4,
  shadowView: 5,
  volume: 6,
  view: 7,
  depth: 8,
  cacheOut: 9,
  cacheIn: 10,
  sampler: 11,
  imageIn: 12,
  imageOut: 13,
  svtSlots: 14,
  values: 17,
  atlasPool0: 40,
  atlasPool1: 41,
  atlasPool2: 42,
  atlasPages: 43,
  atlasSampler: 44,
  blueNoise: 24,
  giVolume: 45,
  shadow: 46,
  beerPrevious: 47,
  beerOut: 48,
  velocity: 49,
  taaView: 50,
  ambient: 51,
  holdout: 52,
  existence: 53,
  bakedExtinction: 54,
  bakedAlbedo: 55,
  bakedEmission: 56,
  boxes: 57,
  adaptiveVolumeShadowList: 58,
  adaptiveVolumeShadowParams: 30,
  fogCubemap: 20,
  fogVolume: 21,
  fogSampler: 22,
  fogTiles: 23,
  composeIn: 12,
  holdoutIn: 13,
} as const

/** The program a volume's passes run: the plain one; the one whose march visits only the voxels of a hierarchy of boxes (one more storage buffer, the
 *  boxes); the one that builds the adaptive volumetric shadow map (one more storage buffer, the lists, and a uniform). */
export type DensityVolumeVariant = 'plain' | 'boxes' | 'adaptiveVolumeShadow'

/** The most sparse volume textures one volume graph reads. */
export const DENSITY_VOLUME_MAX_SPARSE = 4

/** Where the page table and the two tile atlases of the sparse volume slot `k` bind: past every other binding of the program. */
export const svtBindings = (k: number) => ({
  pageTable: 60 + 3 * k,
  tilesA: 61 + 3 * k,
  tilesB: 62 + 3 * k,
})

/** The sampled textures every program binds whatever the graph: the depth, the lighting cache, the image, the beer map, the blue noise,
 *  the translucent light volume, the occlusion, the existence mask, the three baked textures, the fog's cubemap and volume. */
const DENSITY_VOLUME_SAMPLED_FIXED = 13

/** The sparse volumes a graph may read on a device that lets a stage sample `limit` textures: three sampled textures each, and three more
 *  for the colour atlas where the graph reads 2D textures. */
export const sparseAllowed = (limit: number, textured: boolean) =>
  clamp(
    Math.floor((limit - DENSITY_VOLUME_SAMPLED_FIXED - (textured ? 3 : 0)) / 3),
    0,
    DENSITY_VOLUME_MAX_SPARSE,
  )

/** Where the colour atlas a volume graph's 2D textures are read from binds (`tileDeclarations`). */
const DENSITY_VOLUME_ATLAS = { lanes: [40, 41, 42], pages: 43 }

/** The format of the lighting cache and of the image of the volumes. */
export const DENSITY_VOLUME_FORMAT: GPUTextureFormat = 'rgba16float'

const b = DENSITY_VOLUME_BINDING

/** Where the fog's read binds what it reads (`fogBlockOf`): the cubemap, the volume, the sampler, the lists of the local volumes. */
export const DENSITY_VOLUME_FOG_BINDINGS = {
  group: 0,
  cubemap: b.fogCubemap,
  volume: b.fogVolume,
  sampler: b.fogSampler,
  tiles: b.fogTiles,
} as const

/** The volume's view of the frame: the camera's matrix and numbers, the view's rectangle, the clocks
 *  and the switches (`packView`, `liveShadingFrame.ts`). */
export const DENSITY_VOLUME_VIEW = wgslBlock(
  'DENSITY_VOLUME_VIEW',
  [],
  `
struct DvView{
 inverseViewProj:mat4x4f,
 eye:vec4f,
 forward:vec4f,
 depthMap:vec4f,
 rect:vec4u,
 exposure:vec4f,
 clocks:vec4f,
 flags:vec4u,
 svt0:vec4u,
 svt1:vec4u,
 viewProj:mat4x4f,
 giGrid:vec4f,
 giZ:vec4f,
}`,
)

/** The program declares dvView and dvDepth (the opaque depth). */
export const DENSITY_VOLUME_PIXEL_RAY_READ = wgslBlock(
  'DENSITY_VOLUME_PIXEL_RAY_READ',
  [DENSITY_VOLUME_PIXEL_RAY],
  `
/** The camera's ray of a view pixel and the opaque depth under it: the view depth of the depth buffer
 *  (its far value converts to a huge depth), the ray's length per unit of it. */
fn dvPixelRay(viewPixel:vec2f)->DvPixelRay{
 let extent=dvView.rect.xy+dvView.rect.zw;
 let at=vec2i(clamp(viewPixel,vec2f(0.0),vec2f(extent)-vec2f(1.0)));
 let z=textureLoad(dvDepth,at,0);
 let ndc=vec2f(2.0*(viewPixel.x+0.5)/f32(extent.x)-1.0,1.0-2.0*(viewPixel.y+0.5)/f32(extent.y));
 let clip=dvView.inverseViewProj*vec4f(ndc,1.0,1.0);
 let near=clip.xyz/clip.w-dvView.eye.xyz;
 let forward=dvView.forward.xyz;
 var ray:DvPixelRay;
 if(dvView.depthMap.z>0.5){
  ray.origin=dvView.eye.xyz+near-dot(near,forward)*forward;
  ray.direction=forward;
  ray.depth=(z-dvView.depthMap.y)/dvView.depthMap.x;
  ray.perDepth=1.0;
 }else{
  let along=near/dot(near,forward);
  ray.origin=dvView.eye.xyz;
  ray.direction=normalize(along);
  ray.depth=dvView.depthMap.y/(z-dvView.depthMap.x+1e-11*dvView.depthMap.y);
  ray.perDepth=length(along);
 }
 return ray;
}
`,
)

const variantDeclarations = (variant: DensityVolumeVariant) =>
  variant === 'boxes'
    ? `@group(0) @binding(${b.boxes}) var<storage,read> dvBoxes:array<u32>;`
    : variant === 'adaptiveVolumeShadow'
      ? `@group(0) @binding(${b.adaptiveVolumeShadowList}) var<storage,read_write> adaptiveVolumeShadowList:array<vec2u>;
@group(0) @binding(${b.adaptiveVolumeShadowParams}) var<uniform> adaptiveVolumeShadowParams:AdaptiveVolumeShadowBuildParams;`
      : ''

const declarations = (
  sparse: number,
  textured: boolean,
  beer: GPUTextureFormat,
  variant: DensityVolumeVariant,
) => `
@group(0) @binding(${b.lights}) var<storage,read> directLights:DirectLights;
@group(0) @binding(${b.volume}) var<uniform> dv:DvVolume;
@group(0) @binding(${b.view}) var<uniform> dvView:DvView;
@group(0) @binding(${b.svtSlots}) var<uniform> svtSlots:SvtSlots;
@group(0) @binding(${b.depth}) var dvDepth:texture_depth_2d;
@group(0) @binding(${b.cacheOut}) var dvCacheOut:texture_storage_3d<${DENSITY_VOLUME_FORMAT},write>;
@group(0) @binding(${b.cacheIn}) var dvCacheIn:texture_3d<f32>;
@group(0) @binding(${b.sampler}) var dvSampler:sampler;
@group(0) @binding(${b.imageIn}) var dvImageIn:texture_2d<f32>;
@group(0) @binding(${b.imageOut}) var dvImageOut:texture_storage_2d<${DENSITY_VOLUME_FORMAT},write>;
@group(0) @binding(${b.values}) var<storage,read> dvValues:array<vec4u>;
@group(0) @binding(${b.giVolume}) var dvGiVolume:texture_3d<f32>;
@group(0) @binding(${b.shadow}) var<uniform> dvShadow:DvShadow;
@group(0) @binding(${b.beerPrevious}) var dvBeerPrevious:texture_2d<f32>;
@group(0) @binding(${b.beerOut}) var dvBeerOut:texture_storage_2d<${beer},write>;
@group(0) @binding(${b.velocity}) var dvVelocity:texture_storage_2d<${VECTOR_FORMAT},write>;
@group(0) @binding(${b.taaView}) var<uniform> dvTaaView:TaaView;
@group(0) @binding(${b.ambient}) var dvAmbient:texture_3d<f32>;
@group(0) @binding(${b.existence}) var dvExistence:texture_3d<f32>;
@group(0) @binding(${b.bakedExtinction}) var dvBakedExtinction:texture_3d<f32>;
@group(0) @binding(${b.bakedAlbedo}) var dvBakedAlbedo:texture_3d<f32>;
@group(0) @binding(${b.bakedEmission}) var dvBakedEmission:texture_3d<f32>;
${Array.from({ length: sparse }, (_, k) => {
  const t = svtBindings(k)
  return `@group(0) @binding(${t.pageTable}) var svtPageTable${k}:texture_3d<u32>;
@group(0) @binding(${t.tilesA}) var svtTilesA${k}:texture_3d<f32>;
@group(0) @binding(${t.tilesB}) var svtTilesB${k}:texture_3d<f32>;`
}).join('\n')}
${textured ? `${tileDeclarations(DENSITY_VOLUME_ATLAS, 'color')}\n@group(0) @binding(${b.atlasSampler}) var mapsSampler:sampler;` : ''}
${variantDeclarations(variant)}
`

/** The slots of the sparse volumes a graph reads, in the uniform: the scene node each holds and its two packed words of uniforms. */
const SVT_SLOTS = wgslBlock(
  'DENSITY_VOLUME_SVT_SLOTS',
  [],
  `struct SvtSlots{nodes:vec4u,words:array<vec4u,${2 * DENSITY_VOLUME_MAX_SPARSE}>,}`,
)

/** The shadow read of a light at a point: one sample of the light's paged shadow map, as the fog reads it. */
const SHADOW = volumeShadowWgsl(b)

/** The volume's graph, and its three outputs at a point (`dvSampleExtinction`, `dvSampleAlbedo`, `dvSampleEmission`). */
const graphHostText = (c: CompiledGraph) => `
var<private> dvGraph:${c.values};
/** Loads the volume's graph values, once an invocation. */
fn dvInit(){
 for(var i=0u;i<${Math.max(c.slots.vectors.length, 1)}u;i++){dvGraph.v[i]=bitcast<vec4f>(dvValues[i]);}
 for(var i=0u;i<${c.slots.textureRows}u;i++){dvGraph.t[i]=dvValues[${Math.max(c.slots.vectors.length, 1)}u+i];}
}
fn dvContext(world:vec3f)->MgContext{
 var ctx:MgContext;
 ctx.world=world;
 ctx.eye=dvView.eye.xyz;
 ctx.origin=(dv.localToWorld*vec4f(0.0,0.0,0.0,1.0)).xyz;
 ctx.time=dvView.clocks.x;
 ctx.realTime=dvView.clocks.y;
 mgNeighbour[0]=ctx;
 mgNeighbour[1]=ctx;
 return ctx;
}
/** The baked texture read at a point of the volume, at the level the setting names (bits 8 to 15 of dv.light.w): trilinear, clamped
 *  (the preshading's SampleExtinction, SampleAlbedo and SampleEmission, DensityVolumesPreshadingUniformBufferUtils.ush:28-56). */
fn dvBakedAt(local:vec3f)->vec3f{return (local-(dv.boundsOrigin.xyz-dv.boundsExtent.xyz))/(2.0*dv.boundsExtent.xyz);}
fn dvBakedLevel()->f32{return f32((dv.light.w>>8u)&255u);}
fn dvSampleExtinction(local:vec3f,world:vec3f)->vec3f{
 if(dvIsBaked()){return textureSampleLevel(dvBakedExtinction,dvSampler,dvBakedAt(local),dvBakedLevel()).rgb;}
 let ctx=dvContext(world);
 return clamp(${outputCall(c, 'subsurfaceColor', 'dvGraph')}.xyz,vec3f(0.0),vec3f(${VOLUME_OUTPUT_LIMIT}.0));
}
fn dvSampleAlbedo(local:vec3f,world:vec3f)->vec3f{
 if(dvIsBaked()){return textureSampleLevel(dvBakedAlbedo,dvSampler,dvBakedAt(local),dvBakedLevel()).rgb;}
 let ctx=dvContext(world);
 return saturate(${outputCall(c, 'baseColor', 'dvGraph')}.xyz);
}
fn dvSampleEmission(local:vec3f,world:vec3f)->vec3f{
 if(dvIsBaked()){return textureSampleLevel(dvBakedEmission,dvSampler,dvBakedAt(local),dvBakedLevel()).rgb;}
 let ctx=dvContext(world);
 return clamp(${outputCall(c, 'emissive', 'dvGraph')}.xyz,vec3f(0.0),vec3f(${VOLUME_OUTPUT_LIMIT}.0));
}
`

/** The three reads of the sparse volumes the graph's nodes call (`svtVolumeUvw`, `svtCalculateMip`, `svtSample`), over `sparse` binding sets. */
const sparseHostText = (sparse: number) => `
/** The coordinate of a sample that wires none: the point's place in the volume's local bounds. */
fn svtVolumeUvw(ctx:MgContext)->vec3f{
 let local=(dv.worldToLocal*vec4f(ctx.world,1.0)).xyz;
 return (local-(dv.boundsOrigin.xyz-dv.boundsExtent.xyz))/(2.0*dv.boundsExtent.xyz);
}
fn svtCalculateMip(volume:u32,ddx:vec3f,ddy:vec3f,bias:f32)->f32{
${Array.from({ length: sparse }, (_, k) => ` if(volume==svtSlots.nodes[${k}]){return svtCalculateMipLevel(svtUnpack(svtSlots.words[${2 * k}],svtSlots.words[${2 * k + 1}]),ddx,ddy,bias);}`).join('\n')}
 return 0.0;
}
/** One level of the sparse volume the scene node volume cites, among those the graph reads; any other reads nothing. */
fn svtSample(volume:u32,uvw:vec3f,address:vec3u,level:i32,attributes:u32)->vec4f{
${Array.from(
  { length: sparse },
  (_, k) => ` if(volume==svtSlots.nodes[${k}]){
  let at=svtSamplePageTable(svtPageTable${k},svtUnpack(svtSlots.words[${2 * k}],svtSlots.words[${2 * k + 1}]),uvw,address,level);
  if(attributes==0u){return textureSampleLevel(svtTilesA${k},dvSampler,at,0.0);}
  return textureSampleLevel(svtTilesB${k},dvSampler,at,0.0);
 }`,
).join('\n')}
 return vec4f(0.0);
}
`

/** The switches of the volume's pass and the view's numbers; the holdout is added to only where the program binds one. */
const switchesHostText = (holdout: boolean, variant: DensityVolumeVariant) => `
/** The switches the volume's pass carries in the last word of its uniform (\`packVolume\`): bit 0 an occlusion texture to read, bit 1 a volume that
 *  holds out, bit 2 the existence mask to read, bit 3 the beer map of the camera to write, bit 4 the baked textures to read. */
fn dvHoldsOut()->bool{return (dv.light.w&2u)!=0u;}
fn dvUsesExistence()->bool{return (dv.light.w&4u)!=0u;}
/** Whether the march writes the beer map of the camera (bit 3), which the composition and the translucent layers read. */
fn dvCameraBeer()->bool{return (dv.light.w&8u)!=0u;}
/** Whether the volume's three outputs are read from the baked textures (bit 4) in place of its material. */
fn dvIsBaked()->bool{return (dv.light.w&16u)!=0u;}
/** Whether the march visits only the voxels of the hierarchy of boxes (bit 5). */
fn dvUsesBoxes()->bool{return (dv.light.w&32u)!=0u;}
${variant === 'boxes' ? '' : 'fn dvNextVoxelSpan(origin:vec3f,direction:vec3f,tMin:f32,tMax:f32)->vec2f{return vec2f(0.0,-1.0);}'}
/** Adds the opacity a step of a volume that holds out gained to its pixel of the holdout, where the image carries one; nothing where it does not. */
fn dvHoldoutAdd(pixel:vec2u,delta:f32){
${holdout ? ' holdoutAdd(vec2i(pixel),delta);' : ' return;'}
}
fn dvPreExposure()->f32{return dvView.exposure.x;}
fn dvDownsample()->u32{return dvView.flags.y;}
fn dvViewMin()->vec2u{return dvView.rect.xy;}
fn dvViewSize()->vec2u{return dvView.rect.zw;}
`

/** The fog, the lighting cache, the image and the noise, and the reads of the indirect light, the occlusion and the transmittance toward a light. */
const sceneHostText = `
/** The height fog and the volumetric fog at a point of the ray, as the engine's fog lays them over a point: the analytic fog
 *  along the ray (no haze), then the fog's volume, each where the volume's switch asks (dv.boundsOrigin.w, dv.boundsExtent.w). */
fn dvFog(cameraRelative:vec3f,rayT:f32)->vec4f{
 let eye=dvView.eye.xyz;
 let P=eye+cameraRelative;
 var over=vec4f(0.0,0.0,0.0,1.0);
 if(dv.boundsOrigin.w>0.5){over=fogLaidFar(P,eye,false);}
 if(dv.boundsExtent.w>0.5){over=fogVolumeOver(over,P,eye);}
 return over;
}
fn dvSampleLightingCache(uvw:vec3f)->vec3f{return textureSampleLevel(dvCacheIn,dvSampler,uvw,0.0).rgb;}
fn dvStoreCache(voxel:vec3u,value:vec3f){textureStore(dvCacheOut,vec3i(voxel),vec4f(value,1.0));}
/** The engine's blue noise at the pixel and the frame modulo 8 (\`BlueNoiseScalar(ViewPixelCoord, View.StateFrameIndexMod8)\`). */
fn dvBlueNoise(pixel:vec2u)->f32{return blueNoiseScalar(pixel,dvView.flags.z%8u);}
fn dvLoadLighting(pixel:vec2u)->vec4f{
 if(dvView.flags.x!=0u){return vec4f(0.0,0.0,0.0,1.0);}
 return textureLoad(dvImageIn,vec2i(pixel),0);
}
fn dvStoreLighting(pixel:vec2u,value:vec4f){textureStore(dvImageOut,vec2i(pixel),value);}
/** The light the translucent light volume gives a point, its ambient term: the indirect in-scattering a volume takes
 *  (the harmonics dotted with the zonal harmonic of an isotropic phase, which leaves the constant band), times the factor of the setting; none where the image made no volume or the volume asks for none. */
fn dvIndirectInscattering(P:vec3f)->vec3f{
 if(dvView.giGrid.w<0.5||dv.light.y==0u){return vec3f(0.0);}
 let slices=dvView.giGrid.z;
 let light=giSampleVolume(dvGiVolume,dvSampler,giVolumeCoord(dvView.viewProj*vec4f(P,1.0),dvView.giZ,slices),slices);
 return max(light[0],vec3f(0.0))*bitcast<f32>(dv.light.z)*dvAmbientOcclusion(P);
}
/** The occlusion of the volume at P, trilinear over its voxels; one where the volume has none (dv.light.w). */
fn dvAmbientOcclusion(P:vec3f)->f32{
 if((dv.light.w&1u)==0u){return 1.0;}
 let local=(dv.worldToLocal*vec4f(P,1.0)).xyz;
 let uvw=saturate((local-(dv.boundsOrigin.xyz-dv.boundsExtent.xyz))/(2.0*dv.boundsExtent.xyz));
 return textureSampleLevel(dvAmbient,dvSampler,uvw,0.0).r;
}
/** The transmittance of the volume from P toward the one light of the pass (the lighting cache of mode 1): one where the light
 *  does not reach it. */
fn dvTransmittanceToLight(P:vec3f)->vec3f{
 let rank=dv.light.x;
 if(rank>=directLights.count||!lightReaches(rank,P)){return vec3f(1.0);}
 let light=directLights.items[rank];
 var toLight:vec3f;
 if(isSun(light)){toLight=-light.directionCone.xyz*dv.limits.y;}
 else{toLight=light.positionRange.xyz-P;}
 return dvComputeTransmittance(P,toLight,u32(dv.limits.z));
}
/** The light every light gives the point \`P\`: colour, attenuation, the scene's shadow, the volume's own
 *  shadow toward the light. */
`

/** The light every light of the scene gives a point. */
const lightHostText = `
fn dvInscatteringAt(P:vec3f,bias:f32)->vec3f{
 var sum=vec3f(0.0);
 let kinds=u32(dv.resolution.w);
 for(var rank=0u;rank<directLights.count;rank++){
  if(dv.light.x!=4294967295u&&rank!=dv.light.x){continue;}
  if(!lightReaches(rank,P)){continue;}
  let light=directLights.items[rank];
  if(light.params.z<=0.0){continue;}
  // The kinds of light the volume takes, and the lights in the view's light group (the first).
  let kind=select(select(select(2u,4u,isSpot(light)),8u,isRect(light)),1u,isSun(light));
  if((kinds&kind)==0u||(lightChannelsOf(light)&1u)==0u){continue;}
  var radiance=light.colorIntensity.rgb*(lightStrength(light)*light.params.z);
  var toLight:vec3f;
  if(isSun(light)){
   toLight=-light.directionCone.xyz*10000.0;
  }else{
   let seen=volumeLamp(light,P,0.0);
   if(seen.w<=0.0){continue;}
   radiance*=seen.w;
   toLight=light.positionRange.xyz-P;
  }
  if(castsShadow(light)&&light.params.y>=0.0){
   radiance*=shadowFactor(i32(light.params.y),light,P,vec3f(0.0),true);
  }
  sum+=dvShadowedInscattering(P,radiance,toLight,bias,shadowsFog(light));
 }
 if(dv.light.y==1u&&(dv.light.x==4294967295u||dv.light.x==0u)){sum+=dvIndirectInscattering(P)*12.566370614359172;}
 return sum;
}
`

/**
 * What the march and the cache pass ask of the host, here (`liveShadingWgsl.ts` lists them): the
 * volume's three outputs at a point (the extinction and the emission held to `VOLUME_OUTPUT_LIMIT`, the
 * albedo to [0, 1]), the lights' in-scattering at a point, the cache and the image, the camera's ray
 * of a pixel, and the three reads of the sparse volume the graph's nodes call. The fog is not
 * applied through the engine's fog (`dvFog`), and the indirect light is none.
 */
const hostWgsl = (
  c: CompiledGraph,
  sparse: number,
  holdout: boolean,
  variant: DensityVolumeVariant,
) =>
  wgslBlock(
    'DENSITY_VOLUME_HOST_WGSL',
    [
      SVT_UNIFORMS,
      SVT_SLOTS,
      DENSITY_VOLUME_PIXEL_RAY_READ,
      SVT_UNPACK,
      SVT_ADDRESS,
      SVT_MIP,
      SVT_VOXEL,
      SVT_PAGE_TABLE,
      VOLUME_LAMP_WGSL,
      lightStrengthWgsl('dvView.exposure.w'),
      lightChannelsOf,
      GI_SAMPLE_WGSL,
      ...(variant === 'boxes' ? [DENSITY_VOLUME_BOX_WALK_WGSL] : []),
    ],
    [
      graphHostText(c),
      sparseHostText(sparse),
      switchesHostText(holdout, variant),
      sceneHostText,
      lightHostText,
    ].join(''),
  )

/** The sparse volume slots of a graph, in the order of its texture words. */
export const sparseSlotsOf = (c: CompiledGraph) =>
  c.slots.textures.filter((slot) => slot.source !== undefined)

/** The program of the lighting cache and the march over the graph compiled c: a binding set for each sparse volume it reads
 *  (at most DENSITY_VOLUME_MAX_SPARSE), the colour atlas where it reads a 2D texture. */
export const liveShadingProgram = (
  c: CompiledGraph,
  beer: GPUTextureFormat = 'rgba16float',
  holdout = false,
  variant: DensityVolumeVariant = 'plain',
) => {
  const sparse = sparseSlotsOf(c).length
  if (sparse > DENSITY_VOLUME_MAX_SPARSE)
    throw new Error(
      `a density volume graph reads at most ${DENSITY_VOLUME_MAX_SPARSE} sparse volumes`,
    )
  return wgslProgram(`${declarations(sparse, c.uses.textures, beer, variant)}\n`, [
    DIRECT_LIGHT_WGSL,
    SHADOW,
    c.wgsl,
    fogBlockOf(DENSITY_VOLUME_FOG_BINDINGS),
    blueNoiseWgsl(0, b.blueNoise),
    DENSITY_VOLUME_VIEW,
    ...(holdout ? [holdoutAddWgsl(0, b.holdout)] : []),
    hostWgsl(c, sparse, holdout, variant),
    DENSITY_VOLUME_VELOCITY_WGSL,
    DENSITY_VOLUME_AMBIENT_OCCLUSION_WGSL,
    DENSITY_VOLUME_BAKE_WGSL,
    DENSITY_VOLUME_GRID_SAMPLE_WGSL,
    DENSITY_VOLUME_KERNELS_WGSL,
    BEER_BUILD_WGSL,
    ...(variant === 'adaptiveVolumeShadow' ? [ADAPTIVE_VOLUME_SHADOW_BUILD_WGSL] : []),
  ] satisfies WgslDecl[])
}

/** The composition: a full-screen triangle whose fragment is the volumes' image upsampled and filtered; the pass
 *  blends it over the lit image (`one`, `src-alpha`: its radiance plus the image times its transmittance). */
export const compositeProgram = () =>
  wgslProgram(
    `@group(0) @binding(${b.view}) var<uniform> dvView:DvView;
@group(0) @binding(${b.sampler}) var dvSampler:sampler;
@group(0) @binding(${b.composeIn}) var dvComposeIn:texture_2d<f32>;
@group(0) @binding(${b.holdoutIn}) var dvHoldoutIn:texture_storage_2d<${VOLUME_HOLDOUT_FORMAT},read>;
@group(0) @binding(${b.depth}) var dvDepth:texture_depth_2d;
@group(0) @binding(${b.beerPrevious}) var dvBeerMap:texture_2d<f32>;
fn dvMapFactor()->u32{return dvView.svt1.z;}
fn dvDownsample()->u32{return dvView.flags.y;}
fn dvViewMin()->vec2u{return dvView.rect.xy;}
fn dvViewSize()->vec2u{return dvView.rect.zw;}
fn dvResolution()->vec2f{return vec2f(f32(dvView.svt1.x),f32(dvView.svt1.y));}
fn dvUpsampleMode()->u32{return dvView.svt0.x;}
fn dvFilterMode()->u32{return dvView.svt0.y;}
fn dvFilterWidth()->u32{return dvView.svt0.z;}
fn dvDownsampled(pixel:vec2u)->vec4f{return textureLoad(dvComposeIn,vec2i(pixel),0);}
fn dvDownsampledAt(uv:vec2f)->vec4f{return textureSampleLevel(dvComposeIn,dvSampler,uv,0.0);}
@vertex fn dvComposeVertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f{
 let corner=vec2f(f32((i<<1u)&2u),f32(i&2u));
 return vec4f(corner*2.0-1.0,0.0,1.0);
}
@fragment fn dvComposeFragment(@builtin(position) at:vec4f)->@location(0) vec4f{
 return dvFiltered(vec2i(at.xy));
}
/** The composition with the translucency (DensityVolumesComposite.usf:26-35, :209): the transmittance the volumes leave is the beer map of the
 *  camera's at the distance of the opaque surface under the pixel, each of the four texels round it read by the exponential fitted to its two ends
 *  (BeerShadowMap_SampleTransmittance), blended bilinearly. */
@fragment fn dvComposeBeerFragment(@builtin(position) at:vec4f)->@location(0) vec4f{
 let image=dvFiltered(vec2i(at.xy));
 let ray=dvPixelRay(floor(at.xy));
 let z=ray.depth*ray.perDepth;
 let size=vec2i(textureDimensions(dvBeerMap));
 let coord=at.xy/f32(dvMapFactor())-vec2f(0.5);
 let base=vec2i(floor(coord));
 let w=fract(coord);
 let t00=beerInterpolate(textureLoad(dvBeerMap,clamp(base,vec2i(0),size-vec2i(1)),0),z);
 let t10=beerInterpolate(textureLoad(dvBeerMap,clamp(base+vec2i(1,0),vec2i(0),size-vec2i(1)),0),z);
 let t01=beerInterpolate(textureLoad(dvBeerMap,clamp(base+vec2i(0,1),vec2i(0),size-vec2i(1)),0),z);
 let t11=beerInterpolate(textureLoad(dvBeerMap,clamp(base+vec2i(1,1),vec2i(0),size-vec2i(1)),0),z);
 return vec4f(image.rgb,mix(mix(t00,t10,w.x),mix(t01,t11,w.x),w.y));
}
/** The opacity the volumes that hold out left at a pixel, in the alpha: read at the pixel over the whole factor of the downsampling, the
 *  holdout being laid at the volumes' own resolution. */
@fragment fn dvHoldoutFragment(@builtin(position) at:vec4f)->@location(0) vec4f{
 return vec4f(0.0,0.0,0.0,textureLoad(dvHoldoutIn,vec2i(at.xy)/vec2i(i32(dvDownsample()))).x);
}
`,
    [
      DENSITY_VOLUME_VIEW,
      DENSITY_VOLUME_PIXEL_RAY_READ,
      BEER_DATA_WGSL,
      DENSITY_VOLUME_COMPOSITE_WGSL,
    ],
  )

/** The layout entries of the composition. */
export const compositeLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(b.view, {}, GPUShaderStage.FRAGMENT),
  computeSamplerEntry(b.sampler, 'filtering', GPUShaderStage.FRAGMENT),
  computeTextureEntry(b.composeIn, 'float', '2d', GPUShaderStage.FRAGMENT),
]

/** The layout of the composition with the translucency: the volumes' image, the opaque depth and the beer map of the camera. */
export const compositeBeerLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  ...compositeLayoutEntries(),
  computeTextureEntry(b.depth, 'depth', '2d', GPUShaderStage.FRAGMENT),
  computeTextureEntry(b.beerPrevious, 'unfilterable-float', '2d', GPUShaderStage.FRAGMENT),
]

/** The layout of the pass that adds the holdout to the image's alpha: the view's words and the holdout, read by load. */
export const holdoutLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(b.view, {}, GPUShaderStage.FRAGMENT),
  computeStorageTextureEntry(
    b.holdoutIn,
    VOLUME_HOLDOUT_FORMAT,
    'read-only',
    '2d',
    GPUShaderStage.FRAGMENT,
  ),
]

/** The layout entries of the lighting cache and march programs over sparse sparse volumes, textured where they read the colour atlas. */
export const liveShadingLayoutEntries = (
  sparse: number,
  textured: boolean,
  beer: GPUTextureFormat,
  holdout = false,
  variant: DensityVolumeVariant = 'plain',
): GPUBindGroupLayoutEntry[] => [
  computeBufferEntry(b.lights, 'read-only-storage'),
  computeBufferEntry(b.pageTable, 'read-only-storage'),
  computeBufferEntry(b.projectionData, 'read-only-storage'),
  computeUniformEntry(b.shadowUniforms),
  computeBufferEntry(b.shadowPool, 'read-only-storage'),
  computeUniformEntry(b.shadowView),
  computeUniformEntry(b.volume),
  computeUniformEntry(b.view),
  computeUniformEntry(b.svtSlots),
  computeTextureEntry(b.depth, 'depth'),
  computeStorageTextureEntry(b.cacheOut, DENSITY_VOLUME_FORMAT, 'write-only', '3d'),
  computeTextureEntry(b.cacheIn, 'float', '3d'),
  computeSamplerEntry(b.sampler),
  computeTextureEntry(b.imageIn, 'float'),
  computeStorageTextureEntry(b.imageOut, DENSITY_VOLUME_FORMAT, 'write-only'),
  ...Array.from({ length: sparse }, (_, k) => {
    const t = svtBindings(k)
    return [
      computeTextureEntry(t.pageTable, 'uint', '3d'),
      computeTextureEntry(t.tilesA, 'float', '3d'),
      computeTextureEntry(t.tilesB, 'float', '3d'),
    ]
  }).flat(),
  computeBufferEntry(b.values, 'read-only-storage'),
  computeTextureEntry(b.blueNoise, 'float'),
  computeTextureEntry(b.giVolume, 'float', '3d'),
  computeUniformEntry(b.shadow),
  computeTextureEntry(b.beerPrevious, 'unfilterable-float'),
  computeStorageTextureEntry(b.beerOut, beer, 'write-only'),
  computeStorageTextureEntry(b.velocity, VECTOR_FORMAT, 'write-only'),
  computeUniformEntry(b.taaView),
  computeTextureEntry(b.ambient, 'float', '3d'),
  computeTextureEntry(b.existence, 'float', '3d'),
  computeTextureEntry(b.bakedExtinction, 'float', '3d'),
  computeTextureEntry(b.bakedAlbedo, 'float', '3d'),
  computeTextureEntry(b.bakedEmission, 'float', '3d'),
  ...(holdout ? [computeStorageTextureEntry(b.holdout, VOLUME_HOLDOUT_FORMAT, 'read-write')] : []),
  ...(textured
    ? [
        computeTextureEntry(b.atlasPool0, 'float', '2d-array'),
        computeTextureEntry(b.atlasPool1, 'float', '2d-array'),
        computeTextureEntry(b.atlasPool2, 'float', '2d-array'),
        computeBufferEntry(b.atlasPages, 'read-only-storage'),
        computeSamplerEntry(b.atlasSampler),
      ]
    : []),
  ...fogReadLayoutEntries(DENSITY_VOLUME_FOG_BINDINGS, GPUShaderStage.COMPUTE),
  ...(variant === 'boxes' ? [computeBufferEntry(b.boxes, 'read-only-storage')] : []),
  ...(variant === 'adaptiveVolumeShadow'
    ? [
        computeBufferEntry(b.adaptiveVolumeShadowList, 'storage'),
        computeUniformEntry(b.adaptiveVolumeShadowParams),
      ]
    : []),
]
