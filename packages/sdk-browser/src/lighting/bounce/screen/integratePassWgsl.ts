import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'
import { makeFinite3 } from '../../../../../math/src/wgsl/integer.ts'
import { fourRooksJitter } from '../../../../../math/src/wgsl/sampling.ts'
import { DIFFUSE_INTEGRAL_METHOD } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import { computeTextureEntry } from '../../../gpu/core/computeBindings.ts'
import { packLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { overflowTilesBlock } from '../../../visibility/closureTiles/closureTilesWgsl.ts'
import { spCommon, spParams } from './commonWgsl.ts'
import { SP_DIFFUSE_METHOD, SP_ROUGH_LERP, spIntegrate } from './integrateWgsl.ts'
import { spOcclusionRead } from './occlusionReadWgsl.ts'
import { spProbes, spSurface, spWeights } from './probesWgsl.ts'
import {
  INTEGRATE_BEHIND,
  INTEGRATE_TILE_ARGS_WORDS,
  INTEGRATE_TILE_COUNTS_AT,
  INTEGRATE_TILE_MODE_COUNT,
  INTEGRATE_TILE_ROW,
  INTEGRATE_TILE_SIDE,
  SCREEN_PROBE_FORMATS as F,
  bindingTable,
  integrateBehindSide,
  integrateBehindUnits,
} from './screenProbeLayout.ts'

/** The tile classification's bindings: the image's normals and flags, the integrated light it clears for the tiles of no lit pixel, the
 *  list of the tiles each mode integrates and the workgroups of each mode's integration. */
const TILE_TABLE = {
  params: [0, 'uniform'],
  normals: [1, 'float'],
  flags: [2, 'uint'],
  integrated: [4, { store: F.integrated }],
  tiles: [7, 'buffer'],
  args: [8, 'buffer'],
} as const
export const TILE_BINDINGS = bindingTable(TILE_TABLE)

/** The classification of the overflow tiles' bindings (`tileShader` with `overflow`): the tile classification's, and the closure's region of the closure tiles' list (`closureRegionOf`), the tiles it classifies. */
export const TILE_OVERFLOW_BINDINGS = bindingTable({ ...TILE_TABLE, overflow: [9, 'buffer-read'] })

/** The integration's bindings: the image's normals and flags, the occlusion, the light with the rough specular and the back it writes, the probes' pixels, each tile's
 *  adaptive probes (their count, their list), their irradiance (with their extra ambient occlusion in its alpha, where they keep one), the share of their rays that move, their records and their filtered radiance, the blue noise, the
 *  lobes of the pixels, the tiles to integrate with the counts of each mode's (`args`), the surfaces' base colour with metalness and emission with occlusion, and the list
 *  of the cells the way's walk takes (`behind`, `INTEGRATE_BEHIND`): the eighth storage buffer of the stage, WebGPU's guarantee. */
export const INTEGRATE_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  normals: [1, 'float'],
  flags: [2, 'uint'],
  occlusion: [3, 'float'],
  integrated: [4, { store: F.integrated }],
  pixels: [7, 'buffer-read'],
  header: [8, 'buffer-read'],
  indices: [9, 'buffer-read'],
  irradiance: [10, 'float'],
  moving: [11, 'buffer-read'],
  info: [12, 'float'],
  normal: [13, 'uint'],
  counts: [14, 'buffer-read'],
  blue: [15, 'float'],
  lobes: [16, 'uint'],
  tiles: [17, 'buffer-read'],
  gather: [18, 'float'],
  base: [19, 'float'],
  emissiveAo: [20, 'float'],
  args: [21, 'buffer-read'],
  behind: [22, 'buffer'],
})

const T = TILE_OVERFLOW_BINDINGS.at
const I = INTEGRATE_BINDINGS.at

/** The layout of the integration's group: the occlusion is read as a float, or, with the bent normal, as the word that holds it; the tiles' list and counts only where the tiles
 *  are classified (`classified`). */
export const integrateEntries = (bentNormal: boolean, classified: boolean) =>
  INTEGRATE_BINDINGS.entries
    .filter((entry) => classified || (entry.binding !== I.tiles && entry.binding !== I.args))
    .map((entry) =>
      entry.binding === I.occlusion && bentNormal
        ? computeTextureEntry(I.occlusion, 'uint')
        : entry,
    )

const SIDE = INTEGRATE_TILE_SIDE

/**
 * THE INTEGRATION'S CELLS: where the integration runs at a reduction (`SP_INTEGRATE_DOWNSAMPLE`, 1 or 2; the program names it) it lights a texel for each pixel in this
 * many along each side of the image (`spIntegrateSize` texels), a cell of the integration standing for the pixel of its block that the four-rooks pattern names
 * (`spIntegratePixel`: the cell's block of pixels, the pixel of it the probes' gather state frame turns, held in the image); at 1 a cell is its own pixel. The
 * stochastic pick of the cells reads the same pixels (`stochasticWgsl.ts`).
 */
export const SP_INTEGRATE_CELLS = wgslBlock(
  'SP_INTEGRATE_CELLS',
  [fourRooksJitter],
  `fn spIntegrateSize()->vec2u{return (sp.size.xy+vec2u(SP_INTEGRATE_DOWNSAMPLE-1u))/vec2u(SP_INTEGRATE_DOWNSAMPLE);}
fn spIntegratePixel(cell:vec2u)->vec2u{
 if(SP_INTEGRATE_DOWNSAMPLE==1u){return cell;}
 return min(cell*SP_INTEGRATE_DOWNSAMPLE+fourRooksJitter(cell,sp.frames.x),sp.size.xy-vec2u(1u));
}`,
)

/** The tiles a mode's list holds at most: the integration's (`spTileCount`). */
const SP_TILE_COUNT = wgslBlock(
  'SP_TILE_COUNT',
  [SP_INTEGRATE_CELLS],
  `const SP_TILE_ROW:u32=${INTEGRATE_TILE_ROW}u;
fn spTileCount()->u32{
 let size=spIntegrateSize();
 return ((size.x+${SIDE - 1}u)/${SIDE}u)*((size.y+${SIDE - 1}u)/${SIDE}u);
}`,
)

/** The tiles a mode's list holds at most for the overflow tiles (`spTileCount`): one for each tile of the closure tiles' side (`CLOSURE_TILE_SIZE`, `INTEGRATE_TILE_SIDE` pixels) of the image, whatever the integration's reduction. */
const SP_TILE_COUNT_OVERFLOW = wgslBlock(
  'SP_TILE_COUNT_OVERFLOW',
  [SP_INTEGRATE_CELLS],
  `const SP_TILE_ROW:u32=${INTEGRATE_TILE_ROW}u;
fn spTileCount()->u32{return ((sp.size.x+${SIDE - 1}u)/${SIDE}u)*((sp.size.y+${SIDE - 1}u)/${SIDE}u);}`,
)

/**
 * THE CLASSIFICATION OF THE TILES of cells the integration is dispatched over, in three entries. `tileInit` empties the workgroups of the integration of each of its three modes
 * (`INTEGRATE_TILE_MODE`) to (0, 1, 1) and their counts to zero (`args`). `tileClassify`, a workgroup a tile of `INTEGRATE_TILE_SIDE` cells on a side, marks each lit pixel of the tile's block of pixels (the cells' pixels,
 * all of them where the integration is downsampled, not only the ones it lights) with the bit of the mode it needs (`spTileBitOf`: the complete mode for hair; the sampled one for a pixel that samples its
 * BRDF or has a rough specular to sample, `spRoughLerp`; the simple one else), and lists the tile in the most complete mode its pixels need (`tiles`, a list of the tile count's size for each mode, the entry the tile's coordinates in
 * `x | y << 16`), counting the mode's tiles as it lists, which the integration reads to go no further than the tiles listed; a tile with no lit pixel is listed nowhere, the integration not reaching it, and its texels' light,
 * rough specular and back are cleared where a reader reaches them (the light held after what moved, a downsampled integration). `tileFinish` turns each count into the workgroups of its dispatch, in rows of `INTEGRATE_TILE_ROW`
 * where a mode holds more tiles than a dispatch's axis.
 */
const tileClassification = (overflow: boolean) =>
  wgslBlock(
    overflow ? 'TILE_CLASSIFICATION(overflow)' : 'TILE_CLASSIFICATION',
    [
      SP_ROUGH_LERP,
      SP_DIFFUSE_METHOD,
      overflow ? SP_TILE_COUNT_OVERFLOW : SP_TILE_COUNT,
      ...(overflow ? [overflowTilesBlock(T.overflow)] : []),
    ],
    `const SP_ARGS_WORDS:u32=${INTEGRATE_TILE_ARGS_WORDS}u;
const SP_COUNTS_AT:u32=${INTEGRATE_TILE_COUNTS_AT}u;
@group(0) @binding(${T.integrated}) var integratedOut:texture_storage_2d<${F.integrated},write>;
@group(0) @binding(${T.tiles}) var<storage,read_write> tileList:array<u32>;
@group(0) @binding(${T.args}) var<storage,read_write> tileArgs:array<atomic<u32>,${INTEGRATE_TILE_ARGS_WORDS}>;
var<workgroup> tileModes:atomic<u32>;
@compute @workgroup_size(1)
fn tileInit(){
 for(var word=0u;word<SP_ARGS_WORDS;word++){atomicStore(&tileArgs[word],select(0u,1u,word<SP_COUNTS_AT&&word%3u!=0u));}
}
@compute @workgroup_size(${SIDE},${SIDE})
fn tileClassify(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_id) local:vec3u,@builtin(local_invocation_index) lane:u32){
${overflow ? ' let entry=overflowTileAt(group);\n' : ''} if(lane==0u){atomicStore(&tileModes,0u);}
 workgroupBarrier();
${
  overflow
    ? ` let cell=entry.xy*(${SIDE}u/SP_INTEGRATE_DOWNSAMPLE)+local.xy;
 let inside=entry.z!=0u&&all(local.xy<vec2u(${SIDE}u/SP_INTEGRATE_DOWNSAMPLE))&&all(cell<spIntegrateSize());`
    : ` let cell=group.xy*${SIDE}u+local.xy;
 let inside=all(cell<spIntegrateSize());`
}
 if(inside){
  for(var block=0u;block<SP_INTEGRATE_DOWNSAMPLE*SP_INTEGRATE_DOWNSAMPLE;block++){
   let pixel=cell*SP_INTEGRATE_DOWNSAMPLE+vec2u(block%SP_INTEGRATE_DOWNSAMPLE,block/SP_INTEGRATE_DOWNSAMPLE);
   if(any(pixel>=sp.size.xy)){continue;}
   let s=spSurfaceAt(pixel);
   if(s.lit){
    let at=vec2i(pixel);
    let rough=spRoughLerp(textureLoad(sceneNormals,at,0).w,s.foliage,spLobed(textureLoad(sceneFlags,at,0).r));
    atomicOr(&tileModes,spTileBitOf(s.hair,rough));
   }
  }
 }
 workgroupBarrier();
 let modes=atomicLoad(&tileModes);
 if(modes==0u){
  // The temporal pass reads the cells round a lit pixel in the images after its light moved (the
  // light held to its fresh range), and where the integration is downsampled: the cells of an empty
  // tile may be read, and are cleared.
  if(inside){
   textureStore(integratedOut,vec2i(cell),vec4u(0u));
  }
  return;
 }
 if(lane==0u){
  let mode=select(select(SP_TILE_SIMPLE,SP_TILE_SAMPLED,(modes&SP_TILE_BIT_SAMPLED)!=0u),SP_TILE_COMPLETE,(modes&SP_TILE_BIT_COMPLETE)!=0u);
  let place=atomicAdd(&tileArgs[SP_COUNTS_AT+mode],1u);
  tileList[mode*spTileCount()+place]=${overflow ? 'entry.x|(entry.y<<16u)' : 'group.x|(group.y<<16u)'};
 }
}
@compute @workgroup_size(1)
fn tileFinish(){
 for(var mode=0u;mode<${INTEGRATE_TILE_MODE_COUNT}u;mode++){
  let tiles=atomicLoad(&tileArgs[SP_COUNTS_AT+mode]);
  atomicStore(&tileArgs[mode*3u],min(tiles,SP_TILE_ROW));
  atomicStore(&tileArgs[mode*3u+1u],max((tiles+SP_TILE_ROW-1u)/SP_TILE_ROW,1u));
 }
}`,
  )

const TILE_CLASSIFICATION = tileClassification(false)
const TILE_CLASSIFICATION_OVERFLOW = tileClassification(true)

/** The tile classification's program over the integration's reduction `integrate`, the integral method `integral` and the `samples` of a tile; with `overflow`, over the tiles of one closure past
 *  the first (`TILE_OVERFLOW_BINDINGS`), the reference's classification of the overflow tiles (`ScreenProbeTileClassificationBuildListsCS`, `PERMUTATION_OVERFLOW_TILE`). */
export const tileShader = (
  integrate: number,
  integral: number,
  samples: readonly [number, number],
  overflow = false,
) =>
  wgslProgram(
    `${spParams(T.params)}
${wgslConsts({ SP_INTEGRATE_DOWNSAMPLE: integrate, SP_INTEGRAL_METHOD: integral })}`,
    [
      spCommon(samples),
      spSurface(T.normals, T.flags),
      overflow ? TILE_CLASSIFICATION_OVERFLOW : TILE_CLASSIFICATION,
    ],
  )

/** The entry point of the walk's pass (#1598): a workgroup a unit of the cells the integration listed (`INTEGRATE_BEHIND`), which integrates
 *  again those whose probes the way's walk leaves one of (`spIntegrateWalkCell`). */
export const BEHIND_POINT = 'integrateBehind'

/**
 * THE WALK'S LIST (#1598, `INTEGRATE_BEHIND`): the integration marks a cell whose probes may lie behind a step of its pixel's surface
 * (`SpIntegrated.behind`) in the word of its unit — 32 cells of a tile of `INTEGRATE_TILE_SIDE` pixels — and the cell that marks a unit
 * first lists it, with its tile's mode (`spListBehind`). The walk's pass takes a unit a workgroup (`spBehindTake`: its word cleared as
 * it is read, the marks left empty for the next list) and each lane its cell, where marked (`spBehindCell`). The walk itself (`spWalkBehind`)
 * is reached from the walk's pass alone: the integration's kernels hold none of it.
 */
const integrateBehindWgsl = (integrate: number) => `@group(0) @binding(${I.behind}) var<storage,read_write> behind:array<atomic<u32>>;
const SP_BEHIND_SIDE:u32=${integrateBehindSide(integrate)}u;
const SP_BEHIND_UNITS:u32=${integrateBehindUnits(integrate)}u;
/** The tiles of the walk's list along and across the integration's cells. */
fn spBehindTiles()->vec2u{return (spIntegrateSize()+vec2u(SP_BEHIND_SIDE-1u))/SP_BEHIND_SIDE;}
/** The first word of the list of the units. */
fn spBehindList()->u32{
 let tiles=spBehindTiles();
 return ${INTEGRATE_BEHIND.marks}u+tiles.x*tiles.y*SP_BEHIND_UNITS;
}
/** The cell \`cell\`, of a tile integrated in the mode \`mode\`, marked for the walk's pass; its unit listed where it marks it first. */
fn spListBehind(cell:vec2u,mode:u32){
 let tile=cell/SP_BEHIND_SIDE;
 let local=cell%SP_BEHIND_SIDE;
 let lane=local.y*SP_BEHIND_SIDE+local.x;
 let unit=(tile.y*spBehindTiles().x+tile.x)*SP_BEHIND_UNITS+lane/32u;
 if(atomicOr(&behind[${INTEGRATE_BEHIND.marks}u+unit],1u<<(lane%32u))==0u){
  let place=atomicAdd(&behind[${INTEGRATE_BEHIND.filling}u],1u);
  atomicStore(&behind[spBehindList()+place],unit|(mode<<30u));
 }
}
/** The unit the walk's pass takes, its mode and its marks: a workgroup's (\`spBehindTake\`, its first lane), read by every lane (\`spBehindCell\`). */
var<workgroup> spBehindTaken:array<u32,3>;
/** The unit of index \`index\` in the list, taken: its marks read and cleared; none past the units listed. */
fn spBehindTake(index:u32){
 spBehindTaken[0]=NO_INDEX;
 if(index>=atomicLoad(&behind[${INTEGRATE_BEHIND.taken}u])){return;}
 let entry=atomicLoad(&behind[spBehindList()+index]);
 let unit=entry&0x3fffffffu;
 spBehindTaken[0]=unit;
 spBehindTaken[1]=entry>>30u;
 spBehindTaken[2]=atomicExchange(&behind[${INTEGRATE_BEHIND.marks}u+unit],0u);
}
/** The cell of the lane \`lane\` of the unit taken, integrated again where marked (\`spIntegrateWalkCell\`). */
fn spBehindCell(lane:u32){
 let unit=spBehindTaken[0];
 if(unit==NO_INDEX||((spBehindTaken[2]>>lane)&1u)==0u){return;}
 let tiles=spBehindTiles();
 let tile=unit/SP_BEHIND_UNITS;
 let at=(unit%SP_BEHIND_UNITS)*32u+lane;
 spIntegrateWalkCell(vec2u(tile%tiles.x,tile/tiles.x)*SP_BEHIND_SIDE+vec2u(at%SP_BEHIND_SIDE,at/SP_BEHIND_SIDE),spBehindTaken[1]);
}`

/** The entry points of the integration of the tiles each mode lists, in the order of `INTEGRATE_TILE_MODE`. */
export const CLASSIFIED_POINTS = [
  'integrateSimple',
  'integrateSampled',
  'integrateComplete',
] as const
/** The entry point of the integration of every cell, where the tiles are not classified. */
export const EVERY_POINT = 'integrateEvery'

/**
 * THE INTEGRATION OF A CELL (`spIntegrateCell`), in the mode its tile is integrated in (`SP_DIFFUSE_METHOD`), and the entries that dispatch it: where the tiles are classified, `integrateSimple`, `integrateSampled` and
 * `integrateComplete` over the tiles each mode lists (`spIntegrateTile`), where the pixels of a simple tile take their diffuse light over pi for their rough specular and sample nothing, those of a sampled
 * tile sample the lobe of their rough specular and, where the setting asks it, their BRDF, and those of a complete tile (hair) sample the whole sphere; else `integrateEvery`, over every cell, whose
 * mode has every branch. A workgroup a tile (`INTEGRATE_TILE_SIDE` cells on a side), a thread a cell, which lights the pixel it stands for
 * (`spIntegratePixel`: the cell itself where the integration is not downsampled): the
 * probes it reads give its light with the share of it that moves, its rough specular and its back (`spIntegrate`, under the open sky of its occlusion where the
 * setting applies the occlusion during the integration), written for the temporal pass to blend in one texel of four words at the cell's
 * (`SCREEN_PROBE_FORMATS.integrated`): the light, under the probes' extra ambient occlusion and the material's, as its 11-11-10 word, the
 * share of it that moves and the relative deviation of its four probes as half floats, the rough specular and the back, each an 11-11-10 word. A cell whose pixel is no lit surface is cleared.
 * A cell whose probes may lie behind a step of its surface is listed for the walk's pass (`BEHIND_POINT`, `integrateBehindWgsl`), which writes its
 * texel again where the way leaves one of them out (`spIntegrateWalkCell`).
 */
const integrateKernel = (classified: boolean, overflow: boolean, integrate: number) =>
  wgslBlock(
    `INTEGRATE_KERNEL(${classified}${overflow ? ', overflow' : ''}, ${integrate})`,
    [overflow ? SP_TILE_COUNT_OVERFLOW : SP_TILE_COUNT, makeFinite3, packLight, NO_INDEX],
    `@group(0) @binding(${I.integrated}) var integratedOut:texture_storage_2d<${F.integrated},write>;
${integrateBehindWgsl(integrate)}
/** The words of the integration's texel of a cell: the light, under the probes' extra ambient occlusion and the material's, as its 11-11-10 word — the
 *  word's already (\`spStored\`): kept as that word, bit for bit —, the share of it that moves and the relative deviation of its four probes as half floats,
 *  the rough specular and the back, each an 11-11-10 word. */
fn spIntegratedWords(light:vec4f,noise:f32,rough:u32,back:u32)->vec4u{
 return vec4u(packLight(max(makeFinite3(light.rgb),vec3f(0.0))),pack2x16float(vec2f(light.a,noise)),rough,back);
}
fn spIntegrateCell(cell:vec2u,mode:u32){
 if(any(cell>=spIntegrateSize())){return;}
 let at=vec2i(cell);
 let pixel=spIntegratePixel(cell);
 let s=spSurfaceAt(pixel);
 // @cut surface keep: if(s.z+s.P.x+s.N.y+select(0.0,1.0,s.lit||s.backface)<-1e30){textureStore(integratedOut,at,vec4u(1u));}
 var light=vec4f(0.0);
 var rough=0u;
 var back=0u;
 var noise=0.0;
 if(s.lit){
  // Applied during the integration the occlusion is searched at the integration's own reduction (\`ScreenProbeSettings.occlusionDownsample\`): its texel is the cell's.
  let read=spIntegrate(pixel,cell,s,mode,s.backface,spSkyAt(at,s.N,spStrengthOf(s.foliage)));
  light=read.light;
  rough=read.rough;
  back=read.back;
  noise=read.noise;
  if(read.behind){spListBehind(cell,mode);}
 }
 // @cut integrated keep: if(light.x+light.w+f32(rough^back)<-1e30){textureStore(integratedOut,at,vec4u(1u));}
 textureStore(integratedOut,at,spIntegratedWords(light,noise,rough,back));
}
/** The cell \`cell\` the integration listed (\`spListBehind\`), integrated in the mode \`mode\` again with the probes behind a step of its pixel's
 *  surface left out (\`spWalkBehind\`): written where the walk leaves one out, else the integration's texel stands, bit for bit. */
fn spIntegrateWalkCell(cell:vec2u,mode:u32){
 let pixel=spIntegratePixel(cell);
 let s=spSurfaceAt(pixel);
 let walked=spWalkBehind(pixel,s);
 if(!walked.left){return;}
 let at=vec2i(cell);
 let read=spIntegratePicked(walked.read,pixel,cell,s,mode,s.backface,spSkyAt(at,s.N,spStrengthOf(s.foliage)));
 textureStore(integratedOut,at,spIntegratedWords(read.light,read.noise,read.rough,read.back));
}
@compute @workgroup_size(${Math.min(32, integrateBehindSide(integrate) ** 2)})
fn ${BEHIND_POINT}(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 if(lane==0u){spBehindTake(group.y*SP_TILE_ROW+group.x);}
 workgroupBarrier();
 spBehindCell(lane);
}
${
  classified
    ? `@group(0) @binding(${I.tiles}) var<storage,read> tileList:array<u32>;
@group(0) @binding(${I.args}) var<storage,read> tileCounts:array<u32>;
fn spIntegrateTile(group:vec3u,local:vec2u,mode:u32){
 let index=group.y*SP_TILE_ROW+group.x;
 if(index>=tileCounts[${INTEGRATE_TILE_COUNTS_AT}u+mode]){return;}
 let tile=tileList[mode*spTileCount()+index];
${
  overflow
    ? ` // The tile is a closure tile of the side of a workgroup in pixels: the cells of its pixels are the first threads of the workgroup, the side over the reduction along each way.
 if(any(local>=vec2u(${SIDE}u/SP_INTEGRATE_DOWNSAMPLE))){return;}
 spIntegrateCell(vec2u(tile&0xffffu,tile>>16u)*(${SIDE}u/SP_INTEGRATE_DOWNSAMPLE)+local,mode);`
    : ` spIntegrateCell(vec2u(tile&0xffffu,tile>>16u)*${SIDE}u+local,mode);`
}
}
${CLASSIFIED_POINTS.map(
  (point, mode) => `@compute @workgroup_size(${SIDE},${SIDE})
fn ${point}(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_id) local:vec3u){
 spIntegrateTile(group,local.xy,${mode}u);
}`,
).join('\n')}`
    : `@compute @workgroup_size(${SIDE},${SIDE})
fn ${EVERY_POINT}(@builtin(global_invocation_id) id:vec3u){
 spIntegrateCell(id.xy,SP_TILE_EVERY);
}`
}`,
  )

/** The integration's program over the occlusion's `downsample` (kept with the bent normal where `bentNormal`), its own reduction `integrate`, the integral method `integral` and the `samples` of a tile, with the
 *  walk's pass (`BEHIND_POINT`); with the
 *  probes' extra ambient occlusion where `extraAo`, the levels of detail of their filtered radiance the gather holds (`mips`, one where it holds one), and its tiles dispatched
 *  in lists of their modes where `classified`, else over every cell; with `overflow`, the lists' tiles are those of the overflow tiles (`tileShader`): closure tiles, the cells of their pixels. */
export const integrateShader = (
  downsample: number,
  integrate: number,
  integral: number,
  samples: readonly [number, number],
  bentNormal: boolean,
  extraAo: boolean,
  mips: number,
  classified: boolean,
  overflow = false,
) =>
  wgslProgram(
    `${spParams(I.params)}
${wgslConsts({ SP_OCCLUSION_DOWNSAMPLE: downsample, SP_INTEGRATE_DOWNSAMPLE: integrate, SP_INTEGRAL_METHOD: integral })}`,
    [
      spCommon(samples),
      spWeights,
      spSurface(I.normals, I.flags),
      spProbes(I.info, I.normal, I.counts),
      blueNoiseWgsl(0, I.blue),
      spOcclusionRead(I.occlusion, bentNormal),
      spIntegrate({
        ...I,
        extraAo,
        bentNormal,
        mips,
        numerical: integral === DIFFUSE_INTEGRAL_METHOD.numerical,
      }),
      integrateKernel(classified, overflow, integrate),
    ],
  )

/** The walk list's finish (`BEHIND_FINISH_POINT`): its group holds the list and the walk's arguments, which the integration's group cannot hold
 *  writable, the walk's pass dispatched over them. */
export const BEHIND_BINDINGS = bindingTable({
  behind: [0, 'buffer'],
  args: [1, 'buffer'],
})

/** The entry that finishes the walk's list: the units the integration listed become those the walk's pass takes, the count of the next list
 *  none, and the workgroups of the walk's pass a unit each, in rows of `INTEGRATE_TILE_ROW`. */
export const BEHIND_FINISH_POINT = 'behindFinish'

/** The program of the walk list's finish (`BEHIND_FINISH_POINT`, `INTEGRATE_BEHIND`). */
export const behindShader = () =>
  wgslProgram(
    `@group(0) @binding(${BEHIND_BINDINGS.at.behind}) var<storage,read_write> behind:array<atomic<u32>>;
@group(0) @binding(${BEHIND_BINDINGS.at.args}) var<storage,read_write> behindArgs:array<u32,4>;
const SP_TILE_ROW:u32=${INTEGRATE_TILE_ROW}u;
@compute @workgroup_size(1)
fn ${BEHIND_FINISH_POINT}(){
 let listed=atomicExchange(&behind[${INTEGRATE_BEHIND.filling}u],0u);
 atomicStore(&behind[${INTEGRATE_BEHIND.taken}u],listed);
 behindArgs[0]=min(listed,SP_TILE_ROW);
 behindArgs[1]=max((listed+SP_TILE_ROW-1u)/SP_TILE_ROW,1u);
 behindArgs[2]=1u;
}`,
    [],
  )
