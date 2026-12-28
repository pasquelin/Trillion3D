/**
 * The projection's kernels (`projectionWgsl.ts`), two: the suns', a pass for the suns in which every lane traces every sun, its ray count alone; and the local
 * lights', one pass in which every pixel traces the lights of its own cell of the light grid and packs their shares in its mask. Each is a function of the input
 * type (`../../../../lighting/shadows/pagedShadow/inputType.ts`): the pixel of a group of the view's tiles (the surfaces'), of a tile of the list of all the tiles
 * with strands (the strands', `PAGED_SHADOW_STRANDS_PIXEL_OF_WGSL`) or of a tile of the list of the tiles that hold water (the water's,
 * `PAGED_SHADOW_WATER_PIXEL_OF_WGSL`); it reads the projection's shapes, which its module declares.
 */
import { PAGED_SHADOW_DISK_STILL } from '../../../../lighting/shadows/pagedShadow/trace/traceDiskWgsl.ts'
import { PAGED_SHADOW_PROJECTION_GROUP_SIZE } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { zOrderDecode } from '../../../../../../math/src/wgsl/integer.ts'
import { hairTilePixel } from '../../../hair/view/engine.ts'
import { HAIR_TILE_ALL } from '../../../hair/visibility/engine.ts'
import {
  PENUMBRA_LEAST_COSINE,
  PENUMBRA_MOST_SINE,
  PENUMBRA_REACH,
  PENUMBRA_REACH_STEPS,
  PENUMBRA_SIZE_BITS,
  PENUMBRA_SIZE_OCTAVES,
  PENUMBRA_SIZE_STEPS,
  PENUMBRA_SUNS,
} from '../denoise/denoiseWgsl.ts'
import type { PagedShadowInputType } from '../../../../lighting/shadows/pagedShadow/inputType.ts'

/** The binding of the words of the view's tiles in the suns' pass over the surfaces (`SUN_TILE_WGSL`; `PAGED_SHADOW_PROJECTION_BINDING.sunTiles`). */
export const PAGED_SHADOW_SUN_TILES_BINDING = 24
/** The bindings of the tile list and of its flags in the suns' disks' pass (`SUN_DISK_WGSL`; `PAGED_SHADOW_PROJECTION_BINDING`). */
export const PAGED_SHADOW_DISK_LIST_BINDING = 25
export const PAGED_SHADOW_DISK_FLAGS_BINDING = 26

/** The tail of every kernel's pixel, valid at the depth `deviceZ`: its view depth, its point, its screen
 *  ray's length and its noise. */
const PIXEL_TAIL = /* wgsl */ ` p.sceneDepth=pagedShadowViewDepthOfDeviceZ(deviceZ,pagedShadowView.depthFromDeviceZ);
 let svPosition=vec4f(vec2f(p.pos)+0.5,deviceZ,1.0);
 p.shifted=pagedShadowPixelToShifted(svPosition);
 p.screenRayWorld=(pagedShadowView.screenRayScale.xy*(pagedShadow.screenRayLength*p.sceneDepth)+pagedShadowView.screenRayScale.zw).y;
 p.noise=blueNoiseScalar(vec2u(svPosition.xy),pagedShadowView.frameIndex);
 return p;
}`

/** The pixel `groupIndex` (Z-order) of the group over `tile` and what its lights read of it
 *  (`PagedShadowPixel`) inside `rect`, an expression of the module (its x, y the first pixel, its z, w one past
 *  the last): every kernel's first step, named `name`. */
export const pagedShadowPixelOfWgsl = (name: string, rect: string) =>
  wgslBlock(
    name,
    [],
    /* wgsl */ `
fn pagedShadowPixelOf(tile:vec2u,groupIndex:u32)->PagedShadowPixel{
 let rect=${rect};
 var p:PagedShadowPixel;
 p.pos=${PAGED_SHADOW_PROJECTION_GROUP_SIZE}u*tile+zOrderDecode(groupIndex)+vec2u(rect.xy);
 p.inRect=all(p.pos<vec2u(rect.zw));
 let coord=min(p.pos,vec2u(rect.zw)-1u);
 // The surface's texels are read at once; what they feed waits for \`info.valid\`. The depth is the
 // attachment's \`pagedShadowSceneDepth\`, not level 0 of \`hizDepth\` (a colour target the visibility pass writes
 // beside it, which the screen ray alone marches): two resources, not proved to hold the same bits.
 let deviceZ=textureLoad(pagedShadowSceneDepth,coord,0);
 p.deviceZ=deviceZ;
 p.info=pagedShadowSurfaceOf(coord,p.inRect,textureLoad(pagedShadowNormalRough,coord,0).xyz);
 if(!p.info.valid){return p;}
${PIXEL_TAIL}`,
  )

/** The pixel of a group of the whole view's rect: the suns' and the one-pass local lights' kernels'. */
export const PAGED_SHADOW_PROJECTION_PIXEL_OF_WGSL = pagedShadowPixelOfWgsl(
  'PAGED_SHADOW_PROJECTION_PIXEL_OF_WGSL',
  'pagedShadowView.projectionRect',
)

/** The pixel `groupIndex` (Z-order) of the tile of rank `rank` of the list of all the tiles with strands,
 *  inside the view's rect: the kernels' first step for the input `strands`. The pixel is a strand's at
 *  the depth of the nearest strand, valid where one is (a pixel with no strand shades nothing); it reads no surface: no thin transmission (`opacity` −1), no
 *  subsurface, no coat, not a first-person one, its receiver plane facing the light (`hair`, which the slope of the trace reads). Its tail is the
 *  surfaces' pixel's (`PIXEL_TAIL`). */
export const PAGED_SHADOW_STRANDS_PIXEL_OF_WGSL = wgslBlock(
  'PAGED_SHADOW_STRANDS_PIXEL_OF_WGSL',
  [zOrderDecode, hairTilePixel],
  /* wgsl */ `
fn pagedShadowPixelOf(rank:u32,groupIndex:u32)->PagedShadowPixel{
 let rect=pagedShadowView.projectionRect;
 var p:PagedShadowPixel;
 let listed=rank<pagedShadowHairCounts[${HAIR_TILE_ALL}];
 p.pos=hairTilePixel(pagedShadowHairTiles[select(0u,rank,listed)],zOrderDecode(groupIndex))+vec2u(rect.xy);
 p.inRect=listed&&all(p.pos<vec2u(rect.zw));
 let coord=min(p.pos,vec2u(rect.zw)-1u);
 let deviceZ=textureLoad(pagedShadowHairDepth,coord,0).x;
 p.deviceZ=deviceZ;
 p.info.valid=p.inRect&&deviceZ>0.0;
 p.info.hair=true;
 p.info.opacity=-1.0;
 if(!p.info.valid){return p;}
${PIXEL_TAIL}
/** A strand's receiver for the light \`light\`: the pixel's point moved toward the light by the normal
 *  bias, the light's direction standing for the normal a strand has none of, light by light; no screen
 *  segment. */
fn pagedShadowStrandReceiverOf(pixel:PagedShadowPixel,light:PagedShadowProjectionLight,participating:bool)->PagedShadowReceiver{
 var r:PagedShadowReceiver;
 r.P=pixel.shifted;
 if(participating){
  let toLight=light.shiftedPosition-pixel.shifted;
  let axis=select(normalize(toLight),light.direction,light.kind==LIGHT_KIND_DIRECTIONAL);
  r.P+=axis*pagedShadowNormalOffset(r.P-pagedShadowView.shiftedEye);
 }
 return r;
}`,
)

/** The pixel `groupIndex` (Z-order) of the tile of rank `rank` of the list of the tiles that hold water, inside
 *  the view's rect: the kernels' first step for the input `water`. The pixel is the water's surface where its
 *  normal was written (the shading writes none elsewhere), at the water's depth; it reads no thin transmission
 *  nor coat, and is no first-person one. Its tail is the surfaces' pixel's (`PIXEL_TAIL`). */
export const PAGED_SHADOW_WATER_PIXEL_OF_WGSL = wgslBlock(
  'PAGED_SHADOW_WATER_PIXEL_OF_WGSL',
  [zOrderDecode],
  /* wgsl */ `
fn pagedShadowPixelOf(rank:u32,groupIndex:u32)->PagedShadowPixel{
 let rect=pagedShadowView.projectionRect;
 var p:PagedShadowPixel;
 let listed=rank<pagedShadowWaterCount.x;
 let packed=pagedShadowWaterTiles[select(0u,rank,listed)];
 p.pos=vec2u(packed&0xffffu,packed>>16u)*${PAGED_SHADOW_PROJECTION_GROUP_SIZE}u+zOrderDecode(groupIndex)+vec2u(rect.xy);
 p.inRect=listed&&all(p.pos<vec2u(rect.zw));
 let coord=min(p.pos,vec2u(rect.zw)-1u);
 let deviceZ=textureLoad(pagedShadowSceneDepth,coord,0);
 p.deviceZ=deviceZ;
 let normal=textureLoad(pagedShadowNormalRough,coord,0).xyz;
 p.info.valid=p.inRect&&deviceZ>0.0&&dot(normal,normal)>0.25;
 p.info.opacity=-1.0;
 if(!p.info.valid){return p;}
 p.info.worldNormal=normalize(normal);
${PIXEL_TAIL}`,
)

/** What the kernels' text takes of their input (`../../../../lighting/shadows/pagedShadow/inputType.ts`): the builtin a strands' kernel reads
 *  its rank by, its pixel, and its receiver, once a pixel for a surface (its normal), light by light for a
 *  strand (the light's direction). */
const KERNEL_INPUT = {
  gbuffer: {
    groups: '',
    pixel: 'pagedShadowPixelOf(groupId.xy,groupIndex)',
    once: '\n let receiver=pagedShadowReceiverOf(pixel,pixel.info.valid);',
    each: '',
  },
  water: {
    groups: '@builtin(num_workgroups) groups:vec3u,',
    pixel: 'pagedShadowPixelOf(flatIndex(groupId,groups,1u),groupIndex)',
    once: '\n let receiver=pagedShadowReceiverOf(pixel,pixel.info.valid);',
    each: '',
  },
  strands: {
    groups: '@builtin(num_workgroups) groups:vec3u,',
    pixel: 'pagedShadowPixelOf(flatIndex(groupId,groups,1u),groupIndex)',
    once: '',
    each: '\n  let receiver=pagedShadowStrandReceiverOf(pixel,pagedShadowView.lights[k],inLight);',
  },
} as const satisfies Record<
  PagedShadowInputType,
  Record<'groups' | 'pixel' | 'once' | 'each', string>
>

/** A sun's trace with the shadow its first-person clipmap casts (`PagedShadowProjectionLight.firstPersonMapId`)
 *  merged in: the clipmap holds the objects that stand for a first-person one alone, so it shades the
 *  receivers that are not first-person ones and are not fully shadowed already, the most shadowed of the
 *  two taken with its occluder distance. The trace is made by every lane of the group (`participating`
 *  says which take part), as a light's own. An image whose suns hold no such clipmap runs it compiled out
 *  (`PAGED_SHADOW_FIRST_PERSON`), its shares the same to the bit. */
export const FIRST_PERSON_TRACE = wgslBlock(
  'FIRST_PERSON_TRACE',
  [],
  /* wgsl */ `
override PAGED_SHADOW_FIRST_PERSON:bool=true;
fn pagedShadowFirstPersonTrace(r:PagedShadowTraceResult,k:u32,pixel:PagedShadowPixel,receiver:PagedShadowReceiver,participating:bool)->PagedShadowTraceResult{
 let light=pagedShadowView.lights[k];
 if(!PAGED_SHADOW_FIRST_PERSON||light.firstPersonMapId<0){return r;}
 var own=light;
 own.mapId=light.firstPersonMapId;
 let shadowedWhole=r.rayCount>0u&&r.shadowFactor==0.0;
 let fp=pagedShadowTraceLight(own,pixel,receiver,participating&&!pixel.info.firstPerson&&!shadowedWhole);
 if(fp.rayCount==0u){return r;}
 if(r.rayCount==0u){return fp;}
 // The most shadowed of the two, and the occluder distance that goes with it.
 if(fp.shadowFactor<=r.shadowFactor){return fp;}
 return r;
}
`,
)

/** A sun's trace under its prefiltered distant shadow (`projectionPrefilteredWgsl.ts`), where its
 *  clipmap holds one: the sample first, at the receiver's biased point; a receiver it shadows whole
 *  is not traced (the lane is not `participating`), any other is traced and the two shares multiply. */
const PREFILTERED_TRACE = /* wgsl */ `  let prefiltered=pagedShadowPrefilteredSample(pagedShadowView.lights[k],receiver.P,inLight);
  let own=pagedShadowPrefilteredCombine(prefiltered,pagedShadowTraceLight(pagedShadowView.lights[k],pixel,receiver,inLight&&!pagedShadowPrefilteredWhole(prefiltered)));`

/** The suns' store under the shadow the strands cast on the surfaces (the `hair` cut): the least of the light's share and the layer of the light (`pagedShadowHairShadow`, a layer a light of the frame). */
const HAIR_SUN_STORE = `  var held=select(1.0,r.shadowFactor,r.rayCount>0u);
  if(i32(k)<i32(textureNumLayers(pagedShadowHairShadow))){held=min(held,textureLoad(pagedShadowHairShadow,pixel.pos,i32(k),0).x);}
  textureStore(pagedShadowSunMask,pixel.pos,k,vec4f(held));`

/** The suns' store of the light's own share, 1 where nothing shades it. */
const SUN_STORE = `  let held=select(1.0,r.shadowFactor,r.rayCount>0u);
  textureStore(pagedShadowSunMask,pixel.pos,k,vec4f(held));`

/** How far the penumbra of a sun reaches in the screen, which the suns' pass tells of its tiles and their disks' pass reads back. */
export const PENUMBRA_REACH_WGSL = wgslBlock(
  'PENUMBRA_REACH_WGSL',
  [],
  /* wgsl */ `
/** The penumbra an occluder a unit away spreads over the receiver, in pixels of the screen: the half widths of the ellipse the
 *  disk's cone cuts there, along its major axis (\`axis\`, a direction across the light) and across it, and that of the disk
 *  itself were it to face the eye there, whatever the receiver's lean. */
struct PagedShadowPenumbra{major:f32,minor:f32,facing:f32,axis:vec3f,}
/** The penumbra of the sun \`k\`: from the gradients of
 *  the screen's two axes at the point \`at\`, taken along the light onto the plane of normal \`n\`. */
fn pagedShadowPenumbraOf(k:u32,at:vec3f,n:vec3f)->PagedShadowPenumbra{
 let sine=min(bitcast<f32>(pagedShadowView.lights[k].sourceWord),${PENUMBRA_MOST_SINE});
 if(!(sine>0.0)){return PagedShadowPenumbra(0.0,0.0,0.0,vec3f(0.0));}
 let tangent=sine/sqrt(1.0-sine*sine);
 let l=normalize(pagedShadowView.lights[k].direction);
 let facing=dot(n,l);
 let lean=select(-1.0,1.0,facing>=0.0)*max(abs(facing),${PENUMBRA_LEAST_COSINE});
 let m=pagedShadowView.shiftedToClip;
 let clip=m*vec4f(at,1.0);
 let half=0.5*pagedShadowView.viewPixels.xy/clip.w;
 var x=(vec4f(1.0,0.0,0.0,-clip.x/clip.w)*m).xyz*half.x;
 var y=(vec4f(0.0,1.0,0.0,-clip.y/clip.w)*m).xyz*half.y;
 let facingEye=length((vec4f(0.0,1.0,0.0,0.0)*m).xyz)*abs(half.y);
 x-=n*(dot(l,x)/lean);
 y-=n*(dot(l,y)/lean);
 x-=l*dot(l,x);
 y-=l*dot(l,y);
 let xx=dot(x,x);
 let yy=dot(y,y);
 let apart=vec2f(0.5*(xx-yy),dot(x,y));
 let spread=length(apart);
 let major=sqrt(0.5*(xx+yy)+spread);
 // The major axis' turn is half that of \`apart\`: its cosine and sine, without the angle.
 let lies=0.5*apart.x/max(spread,1e-20);
 let axis=sqrt(max(0.5+lies,0.0))*x+select(-1.0,1.0,apart.y>=0.0)*sqrt(max(0.5-lies,0.0))*y;
 return PagedShadowPenumbra(tangent*major,tangent*sqrt(max(0.5*(xx+yy)-spread,0.0)),tangent*facingEye,axis/max(length(axis),1e-20));
}
`,
)

/** What the suns' pass over the surfaces tells of its tile, a group's 8×8 pixels, for the penumbra's tile list
 *  (`../denoise/denoiseTilesWgsl.ts`): a bit a sun in the first word where a pixel keeps some of its light, then the size of its widest
 *  penumbra (`PENUMBRA_SIZE_STEPS`), which its disk is read by; in the second a byte a
 *  sun, the most pixels the penumbra of a pixel that stopped at an occluder reaches (`PENUMBRA_REACH_WGSL`), in steps of
 *  `PENUMBRA_REACH_STEPS` a pixel: the tiles a penumbra reaches are listed, and their disks read, no farther. The shares are in the lanes'
 *  registers here: a pass of its own read the whole mask back for them. */
export const SUN_TILE_WGSL = wgslBlock(
  'SUN_TILE_WGSL',
  [],
  /* wgsl */ `
@group(1) @binding(${PAGED_SHADOW_SUN_TILES_BINDING}) var<storage,read_write> pagedShadowSunTiles:array<vec2u>;
var<workgroup> pagedShadowTileSize:array<atomic<u32>,${PENUMBRA_SUNS}>;
var<workgroup> pagedShadowTileLit:atomic<u32>;
var<workgroup> pagedShadowTileReach:array<atomic<u32>,${PENUMBRA_SUNS}>;
/** Notes a pixel of the tile under the sun \`k\`: the share it keeps, and the pixels its penumbra reaches (0 where it stopped at no
 *  occluder) with those of the disk facing the eye there (\`PagedShadowPenumbra.facing\`); one of under half a pixel is left hard, and
 *  lists nothing. */
fn pagedShadowTileNote(k:u32,share:f32,reach:f32,facing:f32){
 if(k>=${PENUMBRA_SUNS}u){return;}
 if(share>0.0){atomicOr(&pagedShadowTileLit,1u<<k);}
 if(reach>=0.5){
  atomicMax(&pagedShadowTileReach[k],u32(ceil(min(reach,${PENUMBRA_REACH}.0)*${PENUMBRA_REACH_STEPS}.0)));
  let size=ceil((log2(max(facing,1e-9))+${PENUMBRA_SIZE_OCTAVES}.0)*${PENUMBRA_SIZE_STEPS}.0);
  atomicMax(&pagedShadowTileSize[k],u32(clamp(size,1.0,${2 ** PENUMBRA_SIZE_BITS - 1}.0)));
 }
}
/** Whether the frame draws a penumbra: one of none binds a stand-in of one tile, where a view's buffer holds many
 *  (\`tileCapacity\`). Its lanes then note nothing and wait for none. */
fn pagedShadowTilesAsked()->bool{return arrayLength(&pagedShadowSunTiles)>1u;}
/** Writes the words of the tile \`tile\`, once its lanes noted their pixels. */
fn pagedShadowTileStore(tile:vec2u,lane:u32){
 workgroupBarrier();
 let rect=pagedShadowView.projectionRect;
 let across=(u32(rect.z-rect.x)+${PAGED_SHADOW_PROJECTION_GROUP_SIZE - 1}u)/${PAGED_SHADOW_PROJECTION_GROUP_SIZE}u;
 let at=tile.y*across+tile.x;
 if(lane==0u&&at<arrayLength(&pagedShadowSunTiles)){
  var reach=0u;
  var first=atomicLoad(&pagedShadowTileLit);
  for(var k=0u;k<${PENUMBRA_SUNS}u;k++){
   reach|=atomicLoad(&pagedShadowTileReach[k])<<(8u*k);
   first|=atomicLoad(&pagedShadowTileSize[k])<<(${PENUMBRA_SUNS}u+${PENUMBRA_SIZE_BITS}u*k);
  }
  pagedShadowSunTiles[at]=vec2u(first,reach);
 }
}
`,
)

/** THE SUNS' DISKS OVER THE TILES A PENUMBRA REACHES: the suns' projection run once more over the penumbra's tile list
 *  (`../denoise/denoiseTilesWgsl.ts`, an indirect dispatch), each listed sun of a tile read over its disk (`pagedShadowSunDisk`,
 *  `../../../../lighting/shadows/pagedShadow/trace/traceDiskWgsl.ts`) in the place of the filtered read, by the size the tile's flag keeps: the
 *  same receiver, bias, first-person and distant shadows, its share written over the filtered one. Every other pixel, and a
 *  sun the flag does not name, keeps the share the projection wrote. */
export const SUN_DISK_WGSL = wgslBlock(
  'SUN_DISK_WGSL',
  [PENUMBRA_REACH_WGSL],
  /* wgsl */ `
@group(1) @binding(${PAGED_SHADOW_DISK_LIST_BINDING}) var<storage,read> pagedShadowDiskList:array<u32>;
@group(1) @binding(${PAGED_SHADOW_DISK_FLAGS_BINDING}) var<storage,read> pagedShadowDiskFlags:array<u32>;
/** The tile of rank \`rank\` of the list (xy) and its flag, a byte a sun (z): 0 past the list. */
fn pagedShadowDiskTile(rank:u32)->vec3u{
 if(rank>=pagedShadowDiskList[0]){return vec3u(0u);}
 let rect=pagedShadowView.projectionRect;
 let across=(u32(rect.z-rect.x)+${PAGED_SHADOW_PROJECTION_GROUP_SIZE - 1}u)/${PAGED_SHADOW_PROJECTION_GROUP_SIZE}u;
 let tile=pagedShadowDiskList[1u+rank];
 return vec3u(tile%across,tile/across,pagedShadowDiskFlags[tile]);
}
/** The disk of the sun \`k\` at a pixel a penumbra of the size \`size\` (the tile's flag) comes to, on the plane of normal \`n\` at
 *  \`at\`, its half lines turned and slid by \`noise\` (\`pagedShadowDisk\`). Its penumbra is held to ${PENUMBRA_REACH} pixels along the axes that pass
 *  them, those the tiles are listed to: a sun low over the ground keeps its width across the light. It is read by the steps the view
 *  asks of a sun's trace (\`pagedShadowDiskCounts\`). */
fn pagedShadowDiskOf(k:u32,size:u32,at:vec3f,n:vec3f,noise:vec2f)->PagedShadowDisk{
 let sine=min(bitcast<f32>(pagedShadowView.lights[k].sourceWord),${PENUMBRA_MOST_SINE});
 let unit=pagedShadowPenumbraOf(k,at,n);
 let farthest=exp2(f32(size)/${PENUMBRA_SIZE_STEPS}.0-${PENUMBRA_SIZE_OCTAVES}.0)/max(unit.facing,1e-9);
 let held=min(vec2f(${PENUMBRA_REACH}.0)/max(vec2f(unit.major,unit.minor)*farthest,vec2f(1e-9)),vec2f(1.0));
 let counts=pagedShadowDiskCounts(pagedShadowView.traceRays.z);
 return PagedShadowDisk(farthest,sine/sqrt(1.0-sine*sine),noise,select(vec3f(0.0),unit.axis,held.x<held.y),held,counts.x,counts.y);
}
`,
)

/** The local lights' share under the strands' shadow (the `hair` cut), as the capsules' is. */
const HAIR_LOCAL_SHARE = `
   if(i32(k)<i32(textureNumLayers(pagedShadowHairShadow))){
    share=min(share,textureLoad(pagedShadowHairShadow,pixel.pos,i32(k),0).x);
   }`

/** A sun's share at the pixel: its trace under the prefiltered distant shadow and the first-person one, let through a thin receiver. */
const sunTraceText = (prefiltered: boolean) => `${
  prefiltered
    ? PREFILTERED_TRACE
    : '  let own=pagedShadowTraceLight(pagedShadowView.lights[k],pixel,receiver,inLight);'
}
  let r=pagedShadowSubsurfaceShadow(pagedShadowFirstPersonTrace(own,k,pixel,receiver,inLight),pixel.info);
`

/** The suns' kernel: every sun of the frame (the first `sunCount` records), a layer of the suns' mask a
 *  sun, each pixel of the rect written (a pixel no sun shades, 1). A thread out of the rect writes no pixel; one out of a sun's
 *  region traces as a no-op. Over the surfaces, each group writes the words of its tile (`SUN_TILE_WGSL`). With `prefiltered`, each sun is first sampled in its prefiltered distant
 *  shadow (`PREFILTERED_TRACE`). */
export const pagedShadowSunsEntryWgsl = (
  prefiltered = false,
  input: PagedShadowInputType = 'gbuffer',
  hair = false,
) => {
  const t = KERNEL_INPUT[input]
  // The surfaces' groups are the view's own tiles; the strands' and the water's are those of a list, whose masks spread no penumbra.
  const tiles = input === 'gbuffer'
  return /* wgsl */ `@compute @workgroup_size(${PAGED_SHADOW_PROJECTION_GROUP_SIZE * PAGED_SHADOW_PROJECTION_GROUP_SIZE})
fn pagedShadowProjectSuns(@builtin(workgroup_id) groupId:vec3u,${t.groups}@builtin(local_invocation_index) groupIndex:u32){
${tiles ? ' let tiled=pagedShadowTilesAsked();\n' : ''} let pixel=${t.pixel};
 ${tiles ? 'if(pixel.inRect){' : 'if(!pixel.inRect){return;}'}${t.once}
 for(var k=0u;k<pagedShadowView.sunCount;k++){
  let inLight=pagedShadowLightParticipates(k,pixel.info,pixel.shifted);${t.each}
${sunTraceText(prefiltered)}${hair ? HAIR_SUN_STORE : SUN_STORE}${tiles ? '\n  if(tiled){\n   var reach=vec2f(0.0);\n   if(r.rayCount>0u&&r.shadowFactor<1.0){\n    let unit=pagedShadowPenumbraOf(k,pixel.shifted,pixel.info.worldNormal);\n    reach=max(r.occluderDistance,0.0)*vec2f(unit.major,unit.facing);\n   }\n   pagedShadowTileNote(k,held,reach.x,reach.y);\n  }' : ''}
 }${tiles ? '\n }\n if(tiled){pagedShadowTileStore(groupId.xy,groupIndex);}' : ''}
}
`
}

/** The kernel of the suns' disks (`SUN_DISK_WGSL`), over the tiles listed; the still half lines where the frame averages no image over
 *  time (`integrates`): its noise would stay in the image as a grain. */
export const pagedShadowSunDisksEntryWgsl = (
  prefiltered = false,
) => /* wgsl */ `@compute @workgroup_size(${PAGED_SHADOW_PROJECTION_GROUP_SIZE * PAGED_SHADOW_PROJECTION_GROUP_SIZE})
fn pagedShadowProjectSunDisks(@builtin(workgroup_id) groupId:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_index) groupIndex:u32){
 let tile=pagedShadowDiskTile(flatIndex(groupId,groups,1u));
 if(tile.z==0u){return;}
 let pixel=pagedShadowPixelOf(tile.xy,groupIndex);
 if(!pixel.info.valid){return;}
 let receiver=pagedShadowReceiverOf(pixel,true);
 let noise=select(vec2f(${PAGED_SHADOW_DISK_STILL.join(',')}),blueNoiseVec2(pixel.pos,pagedShadowView.frameIndex),pagedShadowView.integrates!=0u);
 for(var k=0u;k<min(pagedShadowView.sunCount,${PENUMBRA_SUNS}u);k++){
  let size=(tile.z>>(8u*k))&255u;
  if(size==0u){continue;}
  let inLight=pagedShadowLightParticipates(k,pixel.info,pixel.shifted);
  pagedShadowDisk=pagedShadowDiskOf(k,size,pixel.shifted,pixel.info.worldNormal,noise);
${sunTraceText(prefiltered)}${SUN_STORE}
 }
}
`

/** The pixel's own count of local lights to trace (`own`: its list's, held to the mask's lanes), from its list `list`; each lane walks its own list, no lane waits for another's. */
export const LOCALS_OWN = ` let own=min(list.y,pagedShadow.onePassMaxLights);`

/** The light of lane `lane` of the pixel's list: its record `k`, and whether the pixel takes part in its trace (`inLight`). */
export const LOCALS_LANE_LIGHT = `  let listed=lane<own;
  var k=0u;
  if(listed){k=shadowSliceRecord(i32(directLights.items[pagedMapShadowedRank(list,lane)].params.y));}
  let inLight=listed&&pagedShadowLightParticipates(k,pixel.info,pixel.shifted);`

/** The local lights' kernel: each pixel traces the shadowed lights of its cell of the light grid (the
 *  one the lighting walks, `pixelCell`), in the order of the pruned grid (`lightGridWgsl.ts`) — the
 *  single-page lights last —, up to `pagedShadow.onePassMaxLights` of them, and packs each share, dithered
 *  (`pagedShadowFilterShadow`: by the pixel's blue noise where the lights trace rays, by its still noise where
 *  they take the filtered read), in sixteenths, in four bits of its mask; the others are the lighting's to read from their own map. A light that
 *  does not shade the pixel packs a lit share. Each pixel's loop runs to its own list (`own`): the
 *  lanes share nothing, no vote and no barrier, so none waits for the group's longest list. */
export const pagedShadowLocalsEntryWgsl = (
  input: PagedShadowInputType = 'gbuffer',
  capsule = false,
  hair = false,
) => {
  const t = KERNEL_INPUT[input]
  return /* wgsl */ `
/** \`share\` in lane \`lane\` of \`mask\`: its sixteenths in four bits (\`ONE_PASS_MASK_BITS\`). */
fn pagedShadowMaskPack(mask:ptr<function,vec4u>,lane:u32,share:f32){
 (*mask)[lane/ONE_PASS_MASK_LANES]|=(u32(round(share*f32(ONE_PASS_MASK_MAX)))&ONE_PASS_MASK_MAX)<<((lane%ONE_PASS_MASK_LANES)*ONE_PASS_MASK_BITS);
}
@compute @workgroup_size(${PAGED_SHADOW_PROJECTION_GROUP_SIZE * PAGED_SHADOW_PROJECTION_GROUP_SIZE})
fn pagedShadowProjectLocals(@builtin(workgroup_id) groupId:vec3u,${t.groups}@builtin(local_invocation_index) groupIndex:u32){
 let pixel=${t.pixel};
 var mask=vec4u(0u);
 var list=vec2u(0u);
 if(pixel.info.valid){
  list=pagedMapShadowedList(pixelCell(vec2f(pixel.pos)-vec2f(pagedShadowView.projectionRect.xy)+0.5,pixel.deviceZ));
  // A light past the mask is the overflow, recorded and not traced.
  if(list.y>pagedShadow.onePassMaxLights){pagedShadowStatsOr(PAGED_SHADOW_OVERFLOW_FLAGS,PAGED_SHADOW_OVERFLOW_ONE_PASS_MAX_LIGHTS);}
 }
${LOCALS_OWN}
 if(own==0u){
  if(pixel.inRect){textureStore(pagedShadowLocalMask,pixel.pos,mask);}
  return;
 }${t.once}
 for(var lane=0u;lane<own;lane++){
${LOCALS_LANE_LIGHT}${t.each}
  let r=pagedShadowSubsurfaceShadow(pagedShadowTraceLight(pagedShadowView.lights[k],pixel,receiver,inLight),pixel.info);
  if(listed){
   // A light of no ray reads its map through the filter: its share is dithered by the pixel's still noise, the same every image.
   var share=select(1.0,pagedShadowFilterShadow(r.shadowFactor,select(pagedShadowStillNoise(pixel.pos),pixel.noise,pagedShadowView.traceRays.y>0u)),r.rayCount>0u);${
     capsule
       ? '\n   if(i32(k)<i32(textureNumLayers(pagedShadowCapsule))){\n    let held=textureLoad(pagedShadowCapsule,pixel.pos,i32(k),0).x;\n    share=min(share,held*held);\n   }'
       : ''
   }${hair ? HAIR_LOCAL_SHARE : ''}
   pagedShadowMaskPack(&mask,lane,share);
  }
 }
 if(pixel.inRect){textureStore(pagedShadowLocalMask,pixel.pos,mask);}
}
`
}
