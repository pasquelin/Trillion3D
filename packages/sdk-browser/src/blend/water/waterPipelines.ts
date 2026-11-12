import { FEEDBACK_FORMAT, HDR_FORMAT } from '../../scene/targetFormats.ts'
import { feedbackConstants } from '../../materials/virtual/requestWgsl.ts'
import { KEEP_ALPHA, LIGHT_THROUGH } from '../../materials/surface/materialBlending.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { stagePastLimits } from '../../gpu/core/stageFit.ts'
import { log } from '../../diagnostic/events/log.ts'
import { reflectionForwardEntries } from '../../lighting/reflections/reflectionPipelines.ts'
import { preparedPipeline, type PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { reflectedGroups, stageDescriptors } from '../stagePipelines.ts'
import { cullOf } from '../plan/planCull.ts'
import { emptyLayout } from '../transmission/distortionGroups.ts'
import { waterExclusionEntry, waterTableLayout } from './waterExclusionTable.ts'
import { waterBlendEntries, waterBlendLayout, type WaterBlendPass } from './waterBlendGroups.ts'
import { PLAIN_VARIANT, type BlendVariant } from '../variant.ts'
import { WATER_BINDINGS, WATER_NORMALS_FORMAT, WATER_SPECULAR_FORMAT } from './waterLayout.ts'
import {
  STAGE,
  VERTEX_FRAGMENT,
  WATER_SUN_FORMAT,
  waterScenePipelines,
} from './waterSceneStages.ts'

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
    texture: { sampleType: 'float' },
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

/** The devices told that the water is not drawn on them (`waterDrawable`): said once a device. */
const told = new WeakSet<object>()

/**
 * Whether `device` holds the water's passes over the blend layout `blend`, each counted before any layout is made (`stagePastLimits`):
 * the shading and the composite over the part of the blend group each reads (`waterBlendEntries`), the reflection group and their part of
 * the water's; with `exclusion`, the depth pass over the blend group and the table. The order a device short of bindings is met in:
 *  1. each pass binds what it reads and nothing more — no image change, always; on WebGPU's guarantee (16 sampled textures a stage) every
 *     pass fits, past it the more the device grants the more the blends read (`BLEND_TEXTURE_FEATURES`), the water's passes with them;
 *  2. a pass that still binds past what the device grants: the water is not drawn — the scene behind it shows, the world opens —, said once
 *     a device by name with the counts; never a layout the device refuses, which loses the device and the session with it.
 */
export function waterDrawable(
  device: GPUDevice,
  blend: readonly GPUBindGroupLayoutEntry[],
  exclusion: boolean,
) {
  const reflection = reflectionForwardEntries(device)
  const passes: Record<string, (readonly GPUBindGroupLayoutEntry[])[]> = {
    shading: [waterBlendEntries('shade', blend), reflection, waterGroupEntries('shade', exclusion)],
    composite: [waterBlendEntries('composite', blend), reflection, waterGroupEntries('composite')],
    ...(exclusion && { 'depth pass': [blend, [], [waterExclusionEntry()]] }),
  }
  const past = Object.entries(passes).flatMap(([name, groups]) =>
    stagePastLimits(device, groups).map((line) => `its ${name} binds ${line}`),
  )
  if (!past.length) return true
  if (!told.has(device)) {
    told.add(device)
    log.warn(`single-layer water is not drawn on this device: ${past.join('; ')}`)
  }
  return false
}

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
 * What a blend program draws its single-layer water with: its three culls each of the water's
 * depth (`depth`, `fsWaterDepth`: no colour, the depth written), of its shading (`shade`, `fsWater`: the
 * scene's colour, the virtual textures' request, the water's surface and, in a program that keeps the sun
 * apart, the separated sun; the depth written or only tested — after the depth pass has written it —) and
 * of the composite (`composite`, `fsWaterComposite`: over the whole target or, `tiled`, the tiles of the
 * list), then the compile of all. The pipelines of a rank are picked by its cull (`cullOf`).
 */
export interface WaterPipelines {
  /** Each, none until it is compiled: the draw that needs it is skipped. */
  depth(rank: number): GPURenderPipeline | undefined
  shade(rank: number, writesDepth: boolean): GPURenderPipeline | undefined
  composite(tiled: boolean): GPURenderPipeline | undefined
  /** Whether the shading writes the separated sun beside. */
  readonly separate: boolean
  /** Whether the programs are the variant for a world with an exclusion volume: the depth pass binds the volumes' table at the water's place too, after an empty group at the reflection's. */
  readonly exclusion: boolean
  /** The pipelines of the passes an image draws, every cull each (`chainReady`): the shading, the
   *  depth pass `prepass`, the composite (`composite`: over the tiles or not, none when not drawn). */
  chain(steps: { prepass: boolean; composite: boolean | undefined }): PreparedPipeline<unknown>[]
  prepare(): Promise<unknown>
}

/** The colour targets of the water's shading: the scene, the request, the surface and the separated sun. */
const waterShadeTargets = (feedback: boolean, separate: boolean) => [
  { format: HDR_FORMAT },
  feedback ? { format: FEEDBACK_FORMAT } : null,
  { format: WATER_NORMALS_FORMAT },
  { format: WATER_SPECULAR_FORMAT },
  ...(separate ? [{ format: WATER_SUN_FORMAT }] : []),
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

/** The water pipelines of the blend program `module`, whose bind group is `layout`; `feedback`
 *  whether its pipelines write the virtual textures' request, `separate` whether the program keeps the sun apart. */
export function createWaterPipelines(
  device: GPUDevice,
  module: GPUShaderModule,
  layout: GPUBindGroupLayout,
  feedback: boolean,
  separate: boolean,
  world: BlendVariant = PLAIN_VARIANT,
): WaterPipelines {
  const { exclusion } = world
  const prepared = (
    entryPoint: string,
    targets: (GPUColorTargetState | null)[],
    depthWrite: boolean,
    blend: GPUBindGroupLayout,
    groups: GPUBindGroupLayout[],
  ) =>
    stageDescriptors(
      device,
      module,
      blend,
      { module, entryPoint, constants: feedbackConstants(feedback), targets },
      depthWrite,
      groups,
    ).map((descriptor) => preparedPipeline(device, descriptor))
  // The depth pass runs before the lights: it binds no reflection group, an empty one holds its place before the volumes' table.
  const depth = prepared(
    'fsWaterDepth',
    [],
    true,
    layout,
    exclusion ? [emptyLayout(device), waterTableLayout(device)] : [],
  )
  const colour = waterShadeTargets(feedback, separate)
  // The shading on the part of the blend group it reads (`waterBlendLayout`), the reflection's group and its part of the water's.
  const shadeBlend = waterBlendLayout(device, layout, 'shade')
  const groups = [...reflectedGroups(device), waterGroupLayout(device, 'shade', exclusion)]
  const shade = [
    prepared('fsWater', colour, false, shadeBlend, groups),
    prepared('fsWater', colour, true, shadeBlend, groups),
  ]
  const composite = compositePipelines(device, module, layout)
  return {
    separate,
    exclusion,
    depth: (rank) => depth[cullOf(rank)].get(),
    shade: (rank, writesDepth) => shade[+writesDepth][cullOf(rank)].get(),
    composite: (tiled) => composite[+tiled].get(),
    chain: ({ prepass, composite: tiled }) => [
      ...(prepass ? depth : []),
      ...shade[+!prepass],
      ...(tiled === undefined ? [] : [composite[+tiled]]),
    ],
    prepare: () =>
      Promise.all([
        waterScenePipelines(device).prepare(),
        ...[...depth, ...shade.flat(), ...composite].map((pipeline) => pipeline.prepare()),
      ]),
  }
}
