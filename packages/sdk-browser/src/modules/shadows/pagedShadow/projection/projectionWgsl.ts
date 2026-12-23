/**
 * The paged shadow map projection compute passes, two: each opaque pixel's shadow of each light, the receiver's trace
 * (`../../../../lighting/shadows/pagedShadow/trace/receiverTraceWgsl.ts`) evaluated 64 pixels a workgroup.
 *
 * THE SUNS' PASS (`pagedShadowSunsEntryWgsl`). 8×8 groups, pixels in Z-order inside a group (group index →
 * Z-order decode). Every lane traces exactly its ray count (`../../../../lighting/shadows/pagedShadow/trace/traceWgsl.ts`): no vote stops a
 * half of the group early, and no barrier ties the lanes between two lights: the one there is lies past them, where the group
 * writes its tile's words for the penumbra (`SUN_TILE_WGSL`, `projectionEntryWgsl.ts`). A thread out of the rect or out of the light
 * traces as a no-op. Every sun of the frame is a layer of the suns' mask (`r32float`): its shadow
 * factor at each pixel.
 *
 * THE LOCAL LIGHTS' PASS (`pagedShadowLocalsEntryWgsl`), one pass over the pruned light grid, which the
 * marking made (`lightGridWgsl.ts`): the shadowed lights of each cell, the lights whose map is a single page last.
 * Each pixel traces, of the shadowed lights of its own cell — the cell the lighting walks
 * (`pixelCell`) —, up to `shadowOnePassProjectionMaxLightsPerPixel` of them, in that order, which the
 * lighting reads its lane by (`pagedShadowMaskLaneOf`). The pass is as the suns' is: 8×8 groups, pixels in
 * Z-order, each pixel's light loop running to its own list, no lane waiting for the group's longest.
 * The shares are packed in the pixel's mask, four bits a light (`maskFormat.ts`).
 *
 * The lights are those of the frame's plan: a record each in the view uniform (`pagedShadowView.lights`), the
 * suns' first. A thin-subsurface pixel gets no normal bias, no screen ray, no back-face cull, and lets
 * light through its shadow (`pagedShadowSubsurfaceShadow`).
 *
 * THE INPUT TYPE (`../../../../lighting/shadows/pagedShadow/inputType.ts`). Both passes are one program each of the pixels they read: the
 * opaque surfaces of the view's tiles, or the hair strands over the list of all the tiles with strands (an indirect dispatch,
 * `PAGED_SHADOW_STRANDS_PIXEL_OF_WGSL`), the strands' own masks written, or the thin water's surface over the list of the tiles that hold water
 * (the suns' pass alone, `PAGED_SHADOW_WATER_PIXEL_OF_WGSL`). A strand is spared the back-face cull (`pagedShadowProjectionRegionWgsl`) and the
 * screen ray (`PagedShadowTraceHost.input`), reads no thin transmission, and is moved toward each light by the normal bias, the light's
 * direction its normal (`pagedShadowStrandReceiverOf`).
 */
import { SUBSURFACE_FORMAT } from '../../../../materials/surface/subsurface.ts'
import {
  pagedShadowSubsurfaceModel,
  pagedShadowTransmitsShadow,
} from '../../../../lighting/shadows/pagedShadow/subsurfaceModelWgsl.ts'
import { PHYSICAL_LOBES_FORMAT } from '../../../../materials/surface/physicalLobes.ts'
import { LOBE_AXIS_WGSL } from '../../../../lighting/lobeAxisWgsl.ts'
import { subsurfaceDensity } from '../../../../lighting/subsurfaceDensity.ts'
import { isFirstPerson } from '../../../../materials/surface/surfaceModel.ts'
import {
  PAGED_SHADOW_PROJECTION_OPAQUE_WGSL,
  PAGED_SHADOW_PROJECTION_PIXEL_WGSL,
} from './projectionPixelWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_SUBSURFACE_WGSL,
  pagedShadowProjectionRegionWgsl,
} from './projectionRegionWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_PIXEL_OF_WGSL,
  PAGED_SHADOW_DISK_FLAGS_BINDING,
  PAGED_SHADOW_DISK_LIST_BINDING,
  PAGED_SHADOW_SUN_TILES_BINDING,
  PAGED_SHADOW_STRANDS_PIXEL_OF_WGSL,
  PAGED_SHADOW_WATER_PIXEL_OF_WGSL,
  pagedShadowLocalsEntryWgsl,
  pagedShadowSunDisksEntryWgsl,
  pagedShadowSunsEntryWgsl,
  FIRST_PERSON_TRACE,
  PENUMBRA_REACH_WGSL,
  SUN_DISK_WGSL,
  SUN_TILE_WGSL,
} from './projectionEntryWgsl.ts'
import type { PagedShadowInputType } from '../../../../lighting/shadows/pagedShadow/inputType.ts'
import { FLAT_INDEX_WGSL } from '../../../../gpu/dispatch/grid.ts'
import { HAIR_TILE_ALL, HAIR_TILE_LISTS } from '../../../hair/visibility/engine.ts'
import { PAGED_SHADOW_LIGHT_GRID_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/lightGridWgsl.ts'
import { pagedShadowProjectionPrefilteredWgsl } from './projectionPrefilteredWgsl.ts'
import { PAGED_SHADOW_MAP_FILTER_WGSL } from '../../../../lighting/shadows/pagedShadow/trace/shadowFilterWgsl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import type { WgslDecl } from '../../../../../../math/src/wgsl/decl.ts'
import { ceilDivWgsl, zOrderDecode } from '../../../../../../math/src/wgsl/integer.ts'
import { unprojectPoint, uvToNdc } from '../../../../../../math/src/wgsl/projection.ts'
import { blueNoiseWgsl } from '../../../../gpu/noise/blueNoiseWgsl.ts'
import {
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_PROJECTION_GROUP_SIZE,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_PROJECTION_VIEW_STRUCT } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import {
  pagedShadowBindingsWgsl,
  type PagedShadowBindingSpec,
  pagedShadowPoolLoadOf,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import {
  PAGED_SHADOW_TRACE_KINDS_LOCAL,
  PAGED_SHADOW_TRACE_KINDS_SUN,
  pagedShadowTraceLightWgsl,
} from '../../../../lighting/shadows/pagedShadow/trace/traceWgsl.ts'
import { PAGED_SHADOW_TRACE_COMMON_WGSL } from '../../../../lighting/shadows/pagedShadow/trace/traceCommonWgsl.ts'
import { pagedShadowReceiverTraceWgsl } from '../../../../lighting/shadows/pagedShadow/trace/receiverTraceWgsl.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { localLightReaches } from '../../../../lighting/direct/lightReachWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../../../lighting/direct/lightWgsl.ts'
import {
  TILE_SLICE_WGSL,
  pixelCellWgsl,
  tileSliceWgsl,
} from '../../../../lighting/direct/lightingWgsl.ts'
import { SHADOW_SLICE_WGSL } from '../../../../lighting/direct/shadowSlice.ts'
import { VIEW_WGSL } from '../../../../lighting/deferred/worldAtWgsl.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { PAGED_SHADOW_OVERFLOW_WGSL } from '../overflowWgsl.ts'
import {
  ONE_PASS_MASK_WGSL,
  type onePassMaskFormat,
  PAGED_SHADOW_SUN_MASK_FORMAT,
} from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'

/** The projection's groups along `pixels`. */
export const pagedShadowProjectionGroups = (pixels: number) =>
  ceilDiv(pixels, PAGED_SHADOW_PROJECTION_GROUP_SIZE)

/** Group 0: the paged shadow map tables the projection reads, the overflow flags the local lights' pass sets
 *  (`PAGED_SHADOW_OVERFLOW_ONE_PASS_MAX_LIGHTS`), the pool's slice 0, which every trace reads, and its edge
 *  bounds, which the suns' filtered read answers from where it can (`../../../../lighting/shadows/pagedShadow/edgeBoundsWgsl.ts`). */
export const PAGED_SHADOW_PROJECTION_PAGED_SHADOW_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'pageTable', binding: 1 },
  { resource: 'projectionData', binding: 2 },
  { resource: 'stats', binding: 3, access: 'atomic' },
  { resource: 'pagePool', binding: 4, slices: 1 },
  { resource: 'edgeBounds', binding: 5 },
]

/** Group 1 bindings. */
export const PAGED_SHADOW_PROJECTION_BINDING = {
  view: 0,
  sceneDepth: 1,
  normalRough: 2,
  flags: 3,
  blueNoise: 4,
  /** The pass's output: the suns' mask array, or the local lights' mask. */
  mask: 5,
  /** The depth pyramid: three bindings from here (`hizDepthEntries`). */
  hizDepth: 7,
  /** The thin transmission's target, whose alpha is the opacity of a receiver that lets light through
   *  its shadow (`pagedShadowTransmitsShadow`): read by load, a placeholder where no surface is thin. */
  subsurface: 10,
  /** The lobes target, whose coat factor marks a clear-coated receiver (`pagedShadowCoatedAt`): read by load, a
   *  placeholder where no surface carries a lobe. */
  lobes: 15,
  /** The local lights' pass alone: the engine's deferred view (the light grid's cells), the lights and
   *  the grid's lists. */
  deferredView: 11,
  directLights: 12,
  tileLights: 13,
  /** The shadowed lights' grid (`lightGridWgsl.ts`), which the marking's pruning wrote: the pass reads it. */
  lightGrid: 14,
  /** The suns' pass alone, where the set holds the prefiltered distant shadow: its merged pool
   *  (`filterableWgsl.ts`), bytes read by word. */
  filterableMerged: 6,
  /** The per-light pass alone (`perLightProjectionWgsl.ts`): the light's record (`perLightRecord.ts`), a
   *  uniform read at a dynamic offset. */
  perLight: 16,
  /** The inputs `strands` and `water` (`../../../../lighting/shadows/pagedShadow/inputType.ts`): the tiles' counts, a uniform, and the list of all the
   *  tiles with strands or of the tiles that hold water; the depth of the nearest strand or of the water's surface
   *  takes the opaque depth's binding (`sceneDepth`), the water's normals the normals' (`normalRough`). */
  strandsCounts: 17,
  strandsTiles: 18,
  /** The local lights' pass alone, where a body shadow casts (`capsule`): a layer a light of the frame, the share of the light the capsules let through
   *  at each pixel (`bodyShadows/host.ts`), read where the pass packs a light's share. */
  capsule: 19,
  /** The suns', local lights' and per-light passes, where the strands cast their shadow on the surfaces by their own deep shadows or voxels (the `hair` cut): a layer a light of the frame,
   *  the share of the light the strands let through at each pixel (`modules/hair/surfaceShadowPass.ts`), read where the pass writes a light's share. */
  hairShadow: 20,
  /** The passes of the paged shadow map views alone (`visualizeWgsl.ts`): their uniform (the view, the light, the kept pages), the suns' colour the local lights' pass adds to, and the colour written. */
  visualize: 21,
  visualizeIn: 22,
  visualizeOut: 23,
  /** The suns' pass over the surfaces alone: the words of the view's tiles (`SUN_TILE_WGSL`), which the penumbra's tile list reads. */
  sunTiles: PAGED_SHADOW_SUN_TILES_BINDING,
  /** The suns' disks' pass alone (`SUN_DISK_WGSL`): the penumbra's tile list and its flags. */
  diskList: PAGED_SHADOW_DISK_LIST_BINDING,
  diskFlags: PAGED_SHADOW_DISK_FLAGS_BINDING,
} as const

/** The declaration of the strands' shadow layers, which a pass of the `hair` cut reads. */
export const HAIR_SHADOW_BINDING_WGSL = `
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.hairShadow}) var pagedShadowHairShadow:texture_2d_array<f32>;`

/** The view uniform and the light kind the lights' records carry (`projectionView.ts`). */
export const PROJECTION_VIEW = /* wgsl */ `
${PAGED_SHADOW_PROJECTION_VIEW_STRUCT}
`

/** The pass group's bindings both passes share: the view, the opaque resolve's depth, normals and
 *  surface flags, the thin transmission. */
export const BINDINGS_WGSL = /* wgsl */ `
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.view}) var<uniform> pagedShadowView:PagedShadowProjectionView;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.sceneDepth}) var pagedShadowSceneDepth:texture_depth_2d;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.normalRough}) var pagedShadowNormalRough:texture_2d<f32>;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.flags}) var pagedShadowFlags:texture_2d<u32>;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.subsurface}) var subsurfaceColor:texture_storage_2d<${SUBSURFACE_FORMAT},read>;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.lobes}) var pagedShadowLobes:texture_storage_2d<${PHYSICAL_LOBES_FORMAT},read>;`

/** The pass group's bindings the passes of the input `strands` share: the view, the depth of the nearest
 *  strand, the tiles' counts and their list. */
const STRANDS_BINDINGS_WGSL = /* wgsl */ `
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.view}) var<uniform> pagedShadowView:PagedShadowProjectionView;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.sceneDepth}) var pagedShadowHairDepth:texture_2d<f32>;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.strandsCounts}) var<uniform> pagedShadowHairCounts:vec4u;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.strandsTiles}) var<storage,read> pagedShadowHairTiles:array<u32>;`
if (HAIR_TILE_LISTS > 4 || HAIR_TILE_ALL !== 0)
  throw new Error(
    'the strands’ projection reads the tiles’ counts as one vec4u, the list of all of them from 0',
  )

/** The pass group's bindings the suns' pass of the input `water` shares: the view, the water's depth and
 *  normals, the tiles' count and their list. */
const WATER_BINDINGS_WGSL = /* wgsl */ `
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.view}) var<uniform> pagedShadowView:PagedShadowProjectionView;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.sceneDepth}) var pagedShadowSceneDepth:texture_depth_2d;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.normalRough}) var pagedShadowNormalRough:texture_2d<f32>;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.strandsCounts}) var<uniform> pagedShadowWaterCount:vec4u;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.strandsTiles}) var<storage,read> pagedShadowWaterTiles:array<u32>;`

/** The local lights' pass of the input `strands` reads the cells of the shadowed lights' grid alone, the
 *  view grid's head with them (`lightGridWgsl.ts`): with the tables of group 0, the lights and the tiles'
 *  list, it holds the eight storage buffers a stage is given at least. */
export const STRANDS_TILE_SLICE_WGSL = tileSliceWgsl('pagedShadowLightGrid')

/** What the traces of a pass of `kinds` over the pixels of `input` take; a pass of the views of the paged shadow maps (`visualize`,
 *  `visualizeWgsl.ts`) keeps the page its last ray read, binds the tables `specs` name and reads every tap (it shows the
 *  occluder's distance). The suns' passes answer a window from the pool's edge bounds where they decide it; a pass of local
 *  lights compiles no test and reads every tap (`pagedShadowTraceWgsl`, `../../../../lighting/shadows/pagedShadow/trace/traceFilteredWgsl.ts`). */
export const traceDeps = (
  layout: PagedShadowLayout,
  kinds: number,
  input: PagedShadowInputType = 'gbuffer',
  visualize = false,
  specs: readonly PagedShadowBindingSpec[] = PAGED_SHADOW_PROJECTION_PAGED_SHADOW_SPECS,
  disk = false,
) => [
  pagedShadowTraceLightWgsl(kinds),
  blueNoiseWgsl(1, PAGED_SHADOW_PROJECTION_BINDING.blueNoise),
  PAGED_SHADOW_TRACE_COMMON_WGSL,
  localLightReaches,
  // The traces sample this pass's pool and take the blue noise's pair.
  pagedShadowReceiverTraceWgsl({
    visualize,
    pool: pagedShadowPoolLoadOf(0, specs, layout),
    noise: blueNoiseWgsl(1, PAGED_SHADOW_PROJECTION_BINDING.blueNoise),
    hiz: [1, PAGED_SHADOW_PROJECTION_BINDING.hizDepth],
    lone: false,
    kinds,
    input,
    classic: layout.classic,
    edge: !visualize,
    disk,
  }),
]

/** The first step of a pass's kernels over the pixels of `input`. */
const PIXEL_OF_INPUT = {
  gbuffer: PAGED_SHADOW_PROJECTION_PIXEL_OF_WGSL,
  strands: PAGED_SHADOW_STRANDS_PIXEL_OF_WGSL,
  water: PAGED_SHADOW_WATER_PIXEL_OF_WGSL,
} as const satisfies Record<PagedShadowInputType, WgslDecl>
const pixelOfInput = (input: PagedShadowInputType) => PIXEL_OF_INPUT[input]

/** The bindings of the suns' pass over the pixels of `input`. */
const BINDINGS_OF_INPUT = {
  gbuffer: BINDINGS_WGSL,
  strands: STRANDS_BINDINGS_WGSL,
  water: WATER_BINDINGS_WGSL,
} as const satisfies Record<PagedShadowInputType, string>

export const projectionCommon = (
  layout: PagedShadowLayout,
  pixelOf: WgslDecl = PAGED_SHADOW_PROJECTION_PIXEL_OF_WGSL,
  specs: readonly PagedShadowBindingSpec[] = PAGED_SHADOW_PROJECTION_PAGED_SHADOW_SPECS,
) => [
  PAGED_SHADOW_CONSTANTS_WGSL,
  pixelOf,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
  pagedShadowBindingsWgsl(0, specs, layout),
  pagedShadowSubsurfaceModel,
  pagedShadowTransmitsShadow,
  LOBE_AXIS_WGSL,
  isFirstPerson,
  uvToNdc,
  unprojectPoint,
  zOrderDecode,
  subsurfaceDensity,
]

/** The suns' pass for the pool `layout` over the pixels of `input` (`../../../../lighting/shadows/pagedShadow/inputType.ts`); With the prefiltered distant shadow
 *  (`layout.prefilteredDistant`), it binds the merged pool and samples each sun's clipmap in it before the
 *  trace. With `disk`, the pass of their disks over the tiles a penumbra reaches (`pagedShadowSunDisksEntryWgsl`), the surfaces' alone. */
export function pagedShadowSunsProjectionWgsl(
  layout: PagedShadowLayout,
  input: PagedShadowInputType = 'gbuffer',
  hair = false,
  disk = false,
) {
  const prefiltered = layout.prefilteredDistant
  const surfaces = input === 'gbuffer'
  return wgslProgram(
    [
      PROJECTION_VIEW,
      BINDINGS_OF_INPUT[input],
      `@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.mask}) var pagedShadowSunMask:texture_storage_2d_array<${PAGED_SHADOW_SUN_MASK_FORMAT},write>;${hair ? HAIR_SHADOW_BINDING_WGSL : ''}`,
      ...(prefiltered
        ? [
            `@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.filterableMerged}) var<storage,read> pagedShadowFilterableMerged:array<u32>;
fn pagedShadowFilterableMergedLoad(i:u32)->u32{return pagedShadowFilterableMerged[i];}`,
          ]
        : []),
      PAGED_SHADOW_PROJECTION_PIXEL_WGSL,
      ...(surfaces ? [PAGED_SHADOW_PROJECTION_OPAQUE_WGSL] : []),
      pagedShadowProjectionRegionWgsl(input),
      PAGED_SHADOW_PROJECTION_SUBSURFACE_WGSL,
      disk
        ? pagedShadowSunDisksEntryWgsl(prefiltered)
        : pagedShadowSunsEntryWgsl(prefiltered, input, hair),
    ].join('\n'),
    [
      ...projectionCommon(layout, pixelOfInput(input)),
      ...traceDeps(layout, PAGED_SHADOW_TRACE_KINDS_SUN, input, false, undefined, disk),
      ...(surfaces && !disk ? [] : [FLAT_INDEX_WGSL]),
      FIRST_PERSON_TRACE,
      ...(disk ? [SUN_DISK_WGSL] : surfaces ? [PENUMBRA_REACH_WGSL, SUN_TILE_WGSL] : []),
      ...(prefiltered
        ? [
            pagedShadowProjectionPrefilteredWgsl(
              pagedShadowPoolLoadOf(0, PAGED_SHADOW_PROJECTION_PAGED_SHADOW_SPECS, layout),
            ),
          ]
        : []),
    ],
  )
}

/** The local lights' pass for the pool `layout` over the pixels of `input` (`../../../../lighting/shadows/pagedShadow/inputType.ts`), writing a
 *  mask of `maskFormat`. The strands' reads the light grid's cells in the shadowed lights' grid alone
 *  (`STRANDS_TILE_SLICE_WGSL`). */
export function pagedShadowLocalsProjectionWgsl(
  layout: PagedShadowLayout,
  maskFormat: ReturnType<typeof onePassMaskFormat>,
  input: PagedShadowInputType = 'gbuffer',
  capsule = false,
  hair = false,
) {
  const strands = input === 'strands'
  return wgslProgram(
    [
      PROJECTION_VIEW,
      strands ? STRANDS_BINDINGS_WGSL : BINDINGS_WGSL,
      `@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.mask}) var pagedShadowLocalMask:texture_storage_2d<${maskFormat},write>;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.deferredView}) var<uniform> view:View;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.directLights}) var<storage,read> directLights:DirectLights;${
        strands
          ? ''
          : `
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.tileLights}) var<storage,read> tileLights:array<u32>;`
      }
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.lightGrid}) var<storage,read> pagedShadowLightGrid:array<u32>;${
        capsule
          ? `
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.capsule}) var pagedShadowCapsule:texture_2d_array<f32>;`
          : ''
      }${hair ? HAIR_SHADOW_BINDING_WGSL : ''}`,
      PAGED_SHADOW_PROJECTION_PIXEL_WGSL,
      ...(strands ? [] : [PAGED_SHADOW_PROJECTION_OPAQUE_WGSL]),
      pagedShadowProjectionRegionWgsl(input),
      PAGED_SHADOW_PROJECTION_SUBSURFACE_WGSL,
      pagedShadowLocalsEntryWgsl(input, capsule, hair),
    ].join('\n'),
    [
      ...projectionCommon(layout, pixelOfInput(input)),
      ...traceDeps(layout, PAGED_SHADOW_TRACE_KINDS_LOCAL, input),
      ...(strands ? [FLAT_INDEX_WGSL] : []),
      VIEW_WGSL,
      DIRECT_LIGHT_WGSL,
      strands ? STRANDS_TILE_SLICE_WGSL : TILE_SLICE_WGSL,
      pixelCellWgsl(),
      SHADOW_SLICE_WGSL,
      PAGED_SHADOW_LIGHT_GRID_WGSL,
      ONE_PASS_MASK_WGSL,
      PAGED_SHADOW_OVERFLOW_WGSL,
      PAGED_SHADOW_MAP_FILTER_WGSL,
      ceilDivWgsl,
    ],
  )
}
