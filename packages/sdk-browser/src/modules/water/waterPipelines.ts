import { FEEDBACK_FORMAT, HDR_FORMAT } from '../../scene/targetFormats.ts'
import { feedbackConstants } from '../../materials/virtual/requestWgsl.ts'
import { KEEP_ALPHA, LIGHT_THROUGH } from '../../materials/surface/materialBlending.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { preparedPipeline, type PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { reflectedGroups, stageDescriptors } from '../../blend/stagePipelines.ts'
import { cullOf } from '../../blend/plan/planCull.ts'
import { emptyLayout } from '../../blend/transmission/distortionGroups.ts'
import { waterRipplesLayout } from './ripples/ripplesLent.ts'
import { waterExclusionEntry, waterTableLayout } from './waterExclusionTable.ts'
import { waterBlendLayout, type WaterBlendPass } from './waterBlendGroups.ts'
import { PLAIN_VARIANT, type BlendVariant } from '../../blend/variant.ts'
import {
  STAGE,
  VERTEX_FRAGMENT,
  WATER_BINDINGS,
  WATER_NORMALS_FORMAT,
  WATER_SPECULAR_FORMAT,
  WATER_SUN_FORMAT,
} from './waterLayout.ts'

/** Every entry of the water's group (`WATER_GROUP`, `waterLayout.ts`) but the volumes' table. */
const waterEntries = (): GPUBindGroupLayoutEntry[] => [
  { binding: WATER_BINDINGS.params, visibility: VERTEX_FRAGMENT, buffer: { type: 'uniform' } },
  { binding: WATER_BINDINGS.color, visibility: STAGE.fragment, texture: { sampleType: 'float' } },
  {
    binding: WATER_BINDINGS.depth,
    visibility: STAGE.fragment,
    texture: { sampleType: 'unfilterable-float' },
  },
  { binding: WATER_BINDINGS.mask, visibility: STAGE.fragment, texture: { sampleType: 'float' } },
  { binding: WATER_BINDINGS.point, visibility: STAGE.fragment, sampler: { type: 'non-filtering' } },
  { binding: WATER_BINDINGS.normals, visibility: STAGE.fragment, texture: { sampleType: 'float' } },
  {
    binding: WATER_BINDINGS.specular,
    visibility: STAGE.fragment,
    texture: { sampleType: 'uint' },
  },
  {
    binding: WATER_BINDINGS.waterDepth,
    visibility: STAGE.fragment,
    texture: { sampleType: 'depth' },
  },
  {
    binding: WATER_BINDINGS.tiles,
    visibility: STAGE.vertex,
    buffer: { type: 'read-only-storage' },
  },
  { binding: WATER_BINDINGS.sun, visibility: STAGE.fragment, texture: { sampleType: 'float' } },
]

/** What each pass reads of the water's group: the shading the scene's copy and its depth, the refraction mask and the point sampler they
 *  are read through (`waterBehind`, `waterBehindColor`); the composite the depth and mask behind the water, the surface and the separated
 *  sun the shading wrote, the water's depth and, from its tiled vertex stage, the tiles' list; both the view's parameters. Neither binds a
 *  target it draws into. */
const READS: Record<WaterBlendPass, ReadonlySet<number>> = {
  shade: new Set([
    WATER_BINDINGS.params,
    WATER_BINDINGS.color,
    WATER_BINDINGS.depth,
    WATER_BINDINGS.mask,
    WATER_BINDINGS.point,
  ]),
  composite: new Set([
    WATER_BINDINGS.params,
    WATER_BINDINGS.depth,
    WATER_BINDINGS.mask,
    WATER_BINDINGS.point,
    WATER_BINDINGS.normals,
    WATER_BINDINGS.specular,
    WATER_BINDINGS.waterDepth,
    WATER_BINDINGS.tiles,
    WATER_BINDINGS.sun,
  ]),
}

/** @internal The entries of the water's group the `pass` binds (`READS`): with `exclusion`, the shading reads the volumes' table besides
 *  (`waterCut`); the depth pass binds the table alone (`waterTableLayout`). */
export const waterGroupEntries = (pass: WaterBlendPass, exclusion = false) => [
  ...waterEntries().filter((entry) => READS[pass].has(entry.binding)),
  ...(pass === 'shade' && exclusion ? [waterExclusionEntry()] : []),
]

const shadeLayout = oncePerDevice((device) =>
  device.createBindGroupLayout({
    label: 'Trillion3D water shade',
    entries: waterGroupEntries('shade'),
  }),
)
const excludingShadeLayout = oncePerDevice((device) =>
  device.createBindGroupLayout({
    label: 'Trillion3D water shade',
    entries: waterGroupEntries('shade', true),
  }),
)
const compositeLayout = oncePerDevice((device) =>
  device.createBindGroupLayout({
    label: 'Trillion3D water composite',
    entries: waterGroupEntries('composite'),
  }),
)

/** The layout of the water's group of `pass`: with `exclusion`, the shading's variant for a world that holds an exclusion volume, which
 *  adds the volumes' table (a texture, `waterExclusionEntry`). */
export const waterGroupLayout = (device: GPUDevice, pass: WaterBlendPass, exclusion = false) =>
  pass === 'composite'
    ? compositeLayout(device)
    : (exclusion ? excludingShadeLayout : shadeLayout)(device)

/**
 * What a blend program draws its thin water with: its three culls each of the water's
 * depth (`depth`, `fsWaterDepth`: no colour, the depth written), of its shading (`shade`, `fsWater`: the
 * scene's colour, the virtual textures' request, the water's surface and, for an image that keeps the sun
 * apart, the separated sun (`apart`); the depth written or only tested — after the depth pass has written it —) and
 * of the composite (`composite`, `fsWaterComposite`: over the whole target or, `tiled`, the tiles of the
 * list), then the compile of all. The pipelines of a rank are picked by its cull (`cullOf`). The water
 * pass's own programs are its code's (`passes/waterSceneStages.ts`), asked by it (`PassSlotCode.ask`).
 */
export interface WaterPipelines {
  /** Each, none until it is compiled: the draw that needs it is skipped. */
  depth(rank: number): GPURenderPipeline | undefined
  shade(
    rank: number,
    writesDepth: boolean,
    apart: boolean,
    sky: boolean,
    steady: boolean,
  ): GPURenderPipeline | undefined
  composite(tiled: boolean): GPURenderPipeline | undefined
  /** Whether the programs are the variant for a world with an exclusion volume: the depth pass binds the volumes' table at the water's place too, after an empty group at the reflection's. */
  readonly exclusion: boolean
  /** Whether the shading reads the fine ripples, in the group after the water's own (`RIPPLE_GROUP`). */
  readonly ripples: boolean
  /** Every pipeline of the passes, every cull each — the depth pass, the shading with and without
   *  its depth, the composite over the tiles or not —, which the water's set swaps in as one with
   *  the passes' own (`waterProgramsLanded`). */
  readonly programs: readonly PreparedPipeline<unknown>[]
  /** The shading that writes beside the separated sun (`apart`), the sky's share of its colour (`sky`), where it read its bed (`steady`,
   *  `thinWaterSteadyBed`), or several, compiled for the first image that reads them alone (`waterShadeLanded`). */
  shadePrograms(apart: boolean, sky: boolean, steady: boolean): readonly PreparedPipeline<unknown>[]
  prepare(): Promise<unknown>
}

/** The colour targets of the water's shading: the scene, the request, the surface and the separated
 *  sun — 32 bytes a sample with all five, WebGPU's default `maxColorAttachmentBytesPerSample` (the
 *  reflectance in an integer target, `WATER_SPECULAR_FORMAT`). */
const waterShadeTargets = (feedback: boolean, apart: boolean) => [
  { format: HDR_FORMAT },
  feedback ? { format: FEEDBACK_FORMAT } : null,
  { format: WATER_NORMALS_FORMAT },
  { format: WATER_SPECULAR_FORMAT },
  ...(apart ? [{ format: WATER_SUN_FORMAT }] : []),
]

/** The composite's two pipelines, over the whole target and over the tiles of the list: on the part of the blend group it reads
 *  (`waterBlendLayout`), the reflection's group and its part of the water's. */
function compositePipelines(device: GPUDevice, module: GPUShaderModule, blend: GPUBindGroupLayout) {
  const layout = waterBlendLayout(device, blend, 'composite')
  const groups = [...reflectedGroups(device), waterGroupLayout(device, 'composite')]
  // The composite adds over the water: `src + dst · srcAlpha`, the alpha one above the water.
  const added: GPUColorTargetState = {
    format: HDR_FORMAT,
    blend: {
      color: LIGHT_THROUGH,
      alpha: KEEP_ALPHA,
    },
  }
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout, ...groups] })
  return [false, true].map((tiled) =>
    preparedPipeline(device, {
      label: 'Trillion3D water composite',
      layout: pipelineLayout,
      vertex: { module, entryPoint: tiled ? 'waterTileVertex' : 'fullscreen' },
      fragment: { module, entryPoint: 'fsWaterComposite', targets: [added] },
      primitive: { topology: 'triangle-list' },
    }),
  )
}

/** The groups the shading binds after its blend group: the reflection's, its part of the water's, then the fine ripples' where it reads them. */
const shadeGroups = (device: GPUDevice, exclusion: boolean, ripples: boolean) => [
  ...reflectedGroups(device),
  waterGroupLayout(device, 'shade', exclusion),
  ...(ripples ? [waterRipplesLayout(device)] : []),
]

/** The three culls of an entry of the water's program, on the groups it reads. */
const waterStage =
  (device: GPUDevice, module: GPUShaderModule, feedback: boolean) =>
  (
    entryPoint: string,
    targets: (GPUColorTargetState | null)[],
    depthWrite: boolean,
    blend: GPUBindGroupLayout,
    groups: GPUBindGroupLayout[],
    more?: Record<string, number>,
  ) =>
    stageDescriptors(
      device,
      module,
      blend,
      { module, entryPoint, constants: { ...feedbackConstants(feedback), ...more }, targets },
      depthWrite,
      groups,
    ).map((descriptor) => preparedPipeline(device, descriptor))

/** The water pipelines of the blend program `module`, whose bind group is `layout`; `feedback`
 *  whether its pipelines write the virtual textures' request, `apart` whether a filter reads the separated sun as they are prepared. */
export function createWaterPipelines(
  device: GPUDevice,
  module: GPUShaderModule,
  layout: GPUBindGroupLayout,
  feedback: boolean,
  apart: () => boolean,
  world: BlendVariant = PLAIN_VARIANT,
): WaterPipelines {
  const { exclusion, ripples = false } = world
  const prepared = waterStage(device, module, feedback)
  // The depth pass runs before the lights: it binds no reflection group, an empty one holds its place before the volumes' table.
  const depth = prepared(
    'fsWaterDepth',
    [],
    true,
    layout,
    exclusion ? [emptyLayout(device), waterTableLayout(device)] : [],
  )
  // The shading on the part of the blend group it reads (`waterBlendLayout`), the reflection's group and its part of the water's.
  const shadeBlend = waterBlendLayout(device, layout, 'shade')
  const groups = shadeGroups(device, exclusion, ripples)
  const shades: ReturnType<typeof prepared>[][] = []
  // Each made as an image first asks it: that of the sky's share, and that of the steady bed, are for a setting or a fog most images lack.
  const shadeOf = (sun: boolean, sky: boolean, steady: boolean) =>
    (shades[+sun + 2 * +sky + 4 * +steady] ??= [false, true].map((depthWrite) =>
      prepared('fsWater', waterShadeTargets(feedback, sun), depthWrite, shadeBlend, groups, {
        ...(sky && { WATER_SKY_SHARE: 1 }),
        ...(steady && { WATER_STEADY_BED: 1 }),
      }),
    ))
  const composite = compositePipelines(device, module, layout)
  const programs = [...depth, ...shadeOf(false, false, false).flat(), ...composite]
  const shadePrograms = (sun: boolean, sky: boolean, steady: boolean) =>
    shadeOf(sun, sky, steady).flat()
  return {
    exclusion,
    ripples,
    depth: (rank) => depth[cullOf(rank)].get(),
    shade: (rank, writesDepth, sun, sky, steady) =>
      shadeOf(sun, sky, steady)[+writesDepth]![cullOf(rank)]!.get(),
    composite: (tiled) => composite[+tiled].get(),
    programs,
    shadePrograms,
    prepare: () =>
      Promise.all(
        [programs, apart() ? shadePrograms(true, false, false) : []]
          .flat()
          .map((held) => held.prepare()),
      ),
  }
}
