/**
 * THE PROJECTION'S PIPELINES (`projectionPass.ts`): its group layouts and one module per pool layout
 * for each of its two passes — the suns' and the local lights' (`projectionWgsl.ts`) —, the local
 * lights' once for each format of the mask it writes (`maskFormat.ts`). A pass of suns alone or of
 * local lights alone holds that kind's map, ray and reach alone — no register of the other kind's
 * peak (the crossing ray's second line, the clipmap's fallback).
 */
import {
  COMPUTE,
  computeBufferEntry,
  computeStorageEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { hizDepthEntries } from '../../../../visibility/hiz/gpu/pyramidTexture.ts'
import type { PreparedPipeline } from '../../../../lighting/deferred/fullscreen.ts'
import { preparedPipelines } from '../../../../gpu/core/preparedPipelines.ts'
import {
  PAGED_SHADOW_PROJECTION_BINDING,
  PAGED_SHADOW_PROJECTION_PAGED_SHADOW_SPECS,
  pagedShadowLocalsProjectionWgsl,
  pagedShadowSunsProjectionWgsl,
} from './projectionWgsl.ts'
import {
  onePassMaskFormat,
  PAGED_SHADOW_SUN_MASK_FORMAT,
} from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { SUBSURFACE_FORMAT } from '../../../../materials/surface/subsurface.ts'
import { PHYSICAL_LOBES_FORMAT } from '../../../../materials/surface/physicalLobes.ts'
import {
  pagedShadowBindGroupLayoutEntries,
  pagedShadowSpecGroup,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import type { PagedShadowInputType } from '../../../../lighting/shadows/pagedShadow/inputType.ts'
import type { PerLightPipelines } from './perLightPipelines.ts'
import { PAGED_SHADOW_FRONT_CONSTANTS } from './projectionPixelWgsl.ts'
import {
  PAGED_SHADOW_SUN_DISKS_PASS,
  PAGED_SHADOW_PROJECTION_PASS,
} from '../../../../diagnostic/time/stage/passLabels.ts'
import { moduleStageOver, preparedComputeStage } from '../../../../gpu/core/computeStages.ts'

type MaskFormat = ReturnType<typeof onePassMaskFormat>

/** One of the projection's passes for one pool layout: its group layout, pipeline layout and
 *  module(s) and pipelines, each made the first time it is asked (`sunsPipeline`, `localsPipeline`): the
 *  prepare step asks them, compiled off the frame; the groups are each set's (`PagedShadowProjectionState`). */
export interface Pipelines extends InputPipelines {
  device: GPUDevice
  pagedShadowLayout: GPUBindGroupLayout
  layout: PagedShadowLayout
  /** The passes over the hair strands and over the water (inputs `strands` and `water`, `../../../../lighting/shadows/pagedShadow/inputType.ts`), made at their first ask. */
  strands?: InputPipelines
  water?: InputPipelines
  /** The per-light path's pipelines (`perLightPipelines.ts`), made at the first light that asks. */
  perLight?: PerLightPipelines
  /** The same of the `hair` cut: a pass that reads the strands' shadow on the surfaces. */
  perLightHair?: PerLightPipelines
  /** The suns' pass over the opaque surfaces where they trace no ray (`raylessSunsPipeline`). */
  sunsRayless?: ReturnType<typeof sunsStage>
  /** The same for suns that hold a first-person clipmap (`firstPersonSuns`). */
  sunsRaylessFirstPerson?: ReturnType<typeof sunsStage>
  /** The passes of the suns' disks over the tiles a penumbra reaches (`sunDisksPass`), by their cut: the surfaces' alone. */
  sunDisks?: Partial<Record<SunDisksCut, SunDisksPass>>
}
/** The passes of one input type: the suns' group layout, pipeline layout and pipeline, and the local
 *  lights' pass for each format of the mask, with the group layout its mask is bound by. */
interface InputPipelines {
  sunsLayout: GPUBindGroupLayout
  sunsPipelineLayout: GPUPipelineLayout
  /** The suns' module, made at the first ask of a pipeline of it. */
  sunsModule?: GPUShaderModule
  suns?: PreparedPipeline<GPUComputePipeline>
  /** The suns' pipeline over the nearest translucent layer: the same module, its pixel the receiver its fragment's own trace makes (`PAGED_SHADOW_FRONT_LAYER`). */
  sunsFront?: PreparedPipeline<GPUComputePipeline>
  /** The suns' pass of the `hair` cut: a pass that reads the strands' shadow on the surfaces (`PAGED_SHADOW_PROJECTION_BINDING.hairShadow`), made at its first ask. */
  sunsHair?: LocalsPass
  locals: Map<string, LocalsPass>
}
/** The cuts of the suns' disks' pass: the opaque surfaces', theirs under a first-person clipmap, the nearest translucent layer's. */
type SunDisksCut = 'opaque' | 'opaqueFirstPerson' | 'front'
export interface LocalsPass {
  groupLayout: GPUBindGroupLayout
  pipeline: PreparedPipeline<GPUComputePipeline>
}
interface SunDisksPass extends LocalsPass {
  module: GPUShaderModule
}

/** The bindings the two passes' groups share: the view uniform, the scene's depth, normals and
 *  surface flags, the blue noise, the depth pyramid and the thin transmission. */
export const sharedEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(PAGED_SHADOW_PROJECTION_BINDING.view),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.sceneDepth, 'depth'),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.normalRough, 'unfilterable-float'),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.flags, 'uint'),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.blueNoise, 'unfilterable-float'),
  ...hizDepthEntries(PAGED_SHADOW_PROJECTION_BINDING.hizDepth, COMPUTE),
  computeStorageTextureEntry(
    PAGED_SHADOW_PROJECTION_BINDING.subsurface,
    SUBSURFACE_FORMAT,
    'read-only',
  ),
  computeStorageTextureEntry(
    PAGED_SHADOW_PROJECTION_BINDING.lobes,
    PHYSICAL_LOBES_FORMAT,
    'read-only',
  ),
]

/** The bindings the two passes' groups share over the hair strands: the view uniform, the depth of the
 *  nearest strand, the blue noise, the depth pyramid, the tiles' counts (a uniform) and their list. */
const strandsSharedEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(PAGED_SHADOW_PROJECTION_BINDING.view),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.sceneDepth, 'unfilterable-float'),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.blueNoise, 'unfilterable-float'),
  ...hizDepthEntries(PAGED_SHADOW_PROJECTION_BINDING.hizDepth, COMPUTE),
  computeUniformEntry(PAGED_SHADOW_PROJECTION_BINDING.strandsCounts),
  computeBufferEntry(PAGED_SHADOW_PROJECTION_BINDING.strandsTiles, 'read-only-storage'),
]

/** The bindings the suns' pass over the thin water shares: the view uniform, the water's depth and
 *  normals, the blue noise, the depth pyramid, the tiles' count (a uniform) and their list. */
const waterSharedEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(PAGED_SHADOW_PROJECTION_BINDING.view),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.sceneDepth, 'depth'),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.normalRough, 'unfilterable-float'),
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.blueNoise, 'unfilterable-float'),
  ...hizDepthEntries(PAGED_SHADOW_PROJECTION_BINDING.hizDepth, COMPUTE),
  computeUniformEntry(PAGED_SHADOW_PROJECTION_BINDING.strandsCounts),
  computeBufferEntry(PAGED_SHADOW_PROJECTION_BINDING.strandsTiles, 'read-only-storage'),
]

/** The bindings the two passes of `input` share. */
const sharedEntriesOf = (input: PagedShadowInputType) =>
  input === 'strands'
    ? strandsSharedEntries()
    : input === 'water'
      ? waterSharedEntries()
      : sharedEntries()

/** The label of a pass's layout, group and pipeline of `input`: the surfaces' plain, the strands' marked. */
const inputLabel = (label: string, input: PagedShadowInputType) =>
  input === 'gbuffer' ? label : `${label}.${input}`

/** The suns' pass group of `input`: the shared bindings, the suns' mask the pass writes and, where the
 *  set holds the prefiltered distant shadow (`prefiltered`), its merged pool; the surfaces', the words of its tiles, or for the pass of the suns' disks (`disk`) the tiles' list and flags. */
const sunsLayoutOf = (
  device: GPUDevice,
  prefiltered: boolean,
  input: PagedShadowInputType,
  hair = false,
  disk = false,
) =>
  device.createBindGroupLayout({
    label: inputLabel(
      `pagedShadow.projection.suns${disk ? '.disks' : ''}${hair ? '.hair' : ''}`,
      input,
    ),
    entries: [
      ...sharedEntriesOf(input),
      computeStorageTextureEntry(
        PAGED_SHADOW_PROJECTION_BINDING.mask,
        PAGED_SHADOW_SUN_MASK_FORMAT,
        'write-only',
        '2d-array',
      ),
      ...(prefiltered
        ? [
            computeBufferEntry(
              PAGED_SHADOW_PROJECTION_BINDING.filterableMerged,
              'read-only-storage',
            ),
          ]
        : []),
      ...(hair ? [hairShadowEntry()] : []),
      ...(input !== 'gbuffer'
        ? []
        : disk
          ? [
              computeStorageEntry(PAGED_SHADOW_PROJECTION_BINDING.diskList, false),
              computeStorageEntry(PAGED_SHADOW_PROJECTION_BINDING.diskFlags, false),
            ]
          : [computeStorageEntry(PAGED_SHADOW_PROJECTION_BINDING.sunTiles, true)]),
    ],
  })

/** The layer array of the strands' shadow on the surfaces, a binding of the passes of the `hair` cut. */
export const hairShadowEntry = () =>
  computeTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.hairShadow, 'unfilterable-float', '2d-array')

/** The local lights' pass group of `input`: the shared bindings, the engine's deferred view, the lights
 *  and the light grid's lists the pass walks (the strands' reads its cells in the shadowed lights' grid
 *  alone), the shadowed lights' grid the marking pruned, and the mask it writes. */
const localsLayoutOf = (
  device: GPUDevice,
  format: MaskFormat,
  input: PagedShadowInputType,
  capsule: boolean,
  hair: boolean,
) =>
  device.createBindGroupLayout({
    label: inputLabel(
      `pagedShadow.projection.locals.${format}${capsule ? '.capsule' : ''}${hair ? '.hair' : ''}`,
      input,
    ),
    entries: [
      ...sharedEntriesOf(input),
      computeUniformEntry(PAGED_SHADOW_PROJECTION_BINDING.deferredView),
      computeBufferEntry(PAGED_SHADOW_PROJECTION_BINDING.directLights, 'read-only-storage'),
      ...(input === 'strands'
        ? []
        : [computeBufferEntry(PAGED_SHADOW_PROJECTION_BINDING.tileLights, 'read-only-storage')]),
      computeBufferEntry(PAGED_SHADOW_PROJECTION_BINDING.lightGrid, 'read-only-storage'),
      computeStorageTextureEntry(PAGED_SHADOW_PROJECTION_BINDING.mask, format, 'write-only'),
      ...(capsule
        ? [
            computeTextureEntry(
              PAGED_SHADOW_PROJECTION_BINDING.capsule,
              'unfilterable-float',
              '2d-array',
            ),
          ]
        : []),
      ...(hair ? [hairShadowEntry()] : []),
    ],
  })

/** The passes of `input` over the tables' group `pagedShadowLayout`, for the pool `layout`: the suns' layouts
 *  made, the pipelines when asked. */
function inputPipelines(
  device: GPUDevice,
  pagedShadowLayout: GPUBindGroupLayout,
  layout: PagedShadowLayout,
  input: PagedShadowInputType,
): InputPipelines {
  const sunsLayout = sunsLayoutOf(device, layout.prefilteredDistant, input)
  return {
    sunsLayout,
    sunsPipelineLayout: device.createPipelineLayout({
      bindGroupLayouts: [pagedShadowLayout, sunsLayout],
    }),
    locals: new Map(),
  }
}

/** The projection's layouts and pipelines for the pool `layout`; its pipelines made when asked. */
function makePipelines(device: GPUDevice, layout: PagedShadowLayout): Pipelines {
  const pagedShadowLayout = device.createBindGroupLayout({
    label: 'pagedShadow.projection.pagedShadow',
    entries: pagedShadowBindGroupLayoutEntries(PAGED_SHADOW_PROJECTION_PAGED_SHADOW_SPECS, COMPUTE),
  })
  return {
    device,
    layout,
    pagedShadowLayout,
    ...inputPipelines(device, pagedShadowLayout, layout, 'gbuffer'),
  }
}

/** The passes of `p` for `input`, the strands' and the water's made at their first ask. */
export const passesOf = (p: Pipelines, input: PagedShadowInputType): InputPipelines =>
  input === 'gbuffer'
    ? p
    : (p[input] ??= inputPipelines(p.device, p.pagedShadowLayout, p.layout, input))

/** The suns' pass of `p` of the `hair` cut over the pixels of `input` (the group layout it is bound by and its pipeline), made at its first ask. */
export function sunsHairPass(p: Pipelines, input: PagedShadowInputType = 'gbuffer'): LocalsPass {
  const passes = passesOf(p, input)
  if (passes.sunsHair) return passes.sunsHair
  const groupLayout = sunsLayoutOf(p.device, p.layout.prefilteredDistant, input, true)
  const label = `${inputLabel('pagedShadow.projection.suns.hair', input)}`
  return (passes.sunsHair = {
    groupLayout,
    pipeline: moduleStageOver(
      p.device,
      [p.pagedShadowLayout, groupLayout],
      p.device.createShaderModule({
        label,
        code: pagedShadowSunsProjectionWgsl(p.layout, input, true),
      }),
      'pagedShadowProjectSuns',
      PAGED_SHADOW_PROJECTION_PASS,
    ),
  })
}

/** The constants of a pipeline for suns without a first-person clipmap: its second trace is compiled out. */
const NO_FIRST_PERSON = { PAGED_SHADOW_FIRST_PERSON: 0 }

/** The constants of each cut of the suns' disks' pass. */
const SUN_DISKS_CONSTANTS: Record<SunDisksCut, Record<string, number> | undefined> = {
  opaque: NO_FIRST_PERSON,
  opaqueFirstPerson: undefined,
  front: PAGED_SHADOW_FRONT_CONSTANTS,
}

/** The pass of the suns' disks of `p` for `cut` (its group layout and its pipeline), made at its first ask; every cut
 *  is of the opaque surfaces' module and layout, told apart by its constants (`SUN_DISKS_CONSTANTS`). */
export function sunDisksPass(p: Pipelines, cut: SunDisksCut): SunDisksPass {
  const passes = (p.sunDisks ??= {})
  const made = passes[cut]
  if (made) return made
  const { groupLayout, module } =
    cut === 'opaque'
      ? {
          groupLayout: sunsLayoutOf(p.device, p.layout.prefilteredDistant, 'gbuffer', false, true),
          module: p.device.createShaderModule({
            label: 'pagedShadow.projection.suns.disks',
            code: pagedShadowSunsProjectionWgsl(p.layout, 'gbuffer', false, true),
          }),
        }
      : sunDisksPass(p, 'opaque')
  return (passes[cut] = {
    groupLayout,
    module,
    pipeline: moduleStageOver(
      p.device,
      [p.pagedShadowLayout, groupLayout],
      module,
      'pagedShadowProjectSunDisks',
      PAGED_SHADOW_SUN_DISKS_PASS,
      SUN_DISKS_CONSTANTS[cut],
    ),
  })
}

/** The suns' module of `p` over the pixels of `input`, made at its first ask. */
function sunsModuleOf(p: Pipelines, input: PagedShadowInputType) {
  const passes = passesOf(p, input)
  const label = `${inputLabel('pagedShadow.projection.suns', input)}`
  return (passes.sunsModule ??= p.device.createShaderModule({
    label,
    code: pagedShadowSunsProjectionWgsl(p.layout, input),
  }))
}

/** A suns' pipeline of `p` over the pixels of `input`, of `constants`. */
const sunsStage = (p: Pipelines, input: PagedShadowInputType, constants?: Record<string, number>) =>
  preparedComputeStage(
    p.device,
    passesOf(p, input).sunsPipelineLayout,
    sunsModuleOf(p, input),
    'pagedShadowProjectSuns',
    constants,
    PAGED_SHADOW_PROJECTION_PASS,
  )

/** The suns' pipeline of `p` over the pixels of `input`, made at its first ask; with `front`, over the nearest translucent layer
 *  (`frontSunProjection.ts`): the surfaces' module, its pixel the receiver its fragment's own trace makes (`PAGED_SHADOW_FRONT_LAYER`). */
export function sunsPipeline(p: Pipelines, input: PagedShadowInputType = 'gbuffer', front = false) {
  const passes = passesOf(p, input)
  return front
    ? (passes.sunsFront ??= sunsStage(p, input, PAGED_SHADOW_FRONT_CONSTANTS))
    : (passes.suns ??= sunsStage(p, input))
}

/** Whether a sun of `lights` holds a first-person clipmap, which its trace merges in (`FIRST_PERSON_TRACE`). */
export const firstPersonSuns = (lights: ArrayLike<{ firstPersonMapId?: number }>) => {
  for (let k = 0; k < lights.length; k++) if ((lights[k]!.firstPersonMapId ?? -1) >= 0) return true
  return false
}

/** The suns' pipeline of `p` over the opaque surfaces for suns that trace no ray (`PAGED_SHADOW_RAYLESS`), made at its first ask: the
 *  shares of `sunsPipeline`'s, to the bit, with no march compiled, nor the first-person clipmap's trace without `firstPerson`. */
const raylessSunsPipeline = (p: Pipelines, firstPerson: boolean) =>
  firstPerson
    ? (p.sunsRaylessFirstPerson ??= sunsStage(p, 'gbuffer', { PAGED_SHADOW_RAYLESS: 1 }))
    : (p.sunsRayless ??= sunsStage(p, 'gbuffer', { PAGED_SHADOW_RAYLESS: 1, ...NO_FIRST_PERSON }))

/** The suns' pipeline of `p` over the opaque surfaces for suns of `rays` rays: with none, the one without the march, once compiled.
 *  Both are made with the set, so a change of the count compiles nothing; the one of a `firstPerson` clipmap is made at the first
 *  image that holds it, `sunsPipeline` drawn meanwhile. Classic maps march nothing in either. */
export function opaqueSunsPipeline(p: Pipelines, rays: number, firstPerson: boolean) {
  if (rays > 0 || p.layout.classic) return sunsPipeline(p)
  const rayless = raylessSunsPipeline(p, firstPerson)
  if (rayless.ready) return rayless
  // No landing to tell: its shares are those of the pipeline drawn meanwhile, to the bit.
  if (firstPerson) rayless.start()
  return sunsPipeline(p)
}

/** The local lights' pipeline of `p` over the pixels of `input` writing a mask of `format`, made at its
 *  first ask. */
export function localsPipeline(
  p: Pipelines,
  format: MaskFormat,
  input: PagedShadowInputType = 'gbuffer',
  capsule = false,
  hair = false,
) {
  const { locals } = passesOf(p, input)
  const key = `${format}${capsule ? ':capsule' : ''}${hair ? ':hair' : ''}`
  let pass = locals.get(key)
  if (!pass) {
    const groupLayout = localsLayoutOf(p.device, format, input, capsule, hair)
    const layout = p.device.createPipelineLayout({
      bindGroupLayouts: [p.pagedShadowLayout, groupLayout],
    })
    const label = `${inputLabel(`pagedShadow.projection.locals.${key.replaceAll(':', '.')}`, input)}`
    const module = p.device.createShaderModule({
      label,
      code: pagedShadowLocalsProjectionWgsl(p.layout, format, input, capsule, hair),
    })
    pass = {
      groupLayout,
      pipeline: preparedComputeStage(
        p.device,
        layout,
        module,
        'pagedShadowProjectLocals',
        undefined,
        PAGED_SHADOW_PROJECTION_PASS,
      ),
    }
    locals.set(key, pass)
  }
  return pass
}

/** The device's projections, by the pool layout they were compiled for (its row shift, and whether it holds
 *  the prefiltered distant shadow), made once a device. */
const projections = oncePerDevice((device: GPUDevice) =>
  preparedPipelines(
    (layout: PagedShadowLayout) => makePipelines(device, layout),
    (layout) =>
      `${layout.poolRowShift}${layout.prefilteredDistant ? ':prefiltered' : ''}${layout.classic ? ':classic' : ''}`,
  ),
)

/** The projection of `device` for `layout` (`projections`). */
export const pipelinesFor = (device: GPUDevice, layout: PagedShadowLayout) =>
  projections(device).of(layout)

/** Group 0 of `p` over the tables of `res.current` (`pagedShadowPerFrameSet`). */
export const tablesGroup = (res: PagedShadowResources, p: Pipelines) =>
  pagedShadowSpecGroup(
    p.device,
    p.pagedShadowLayout,
    res,
    PAGED_SHADOW_PROJECTION_PAGED_SHADOW_SPECS,
    'pagedShadow.projection.pagedShadow',
  )

/** The passes of the suns' disks for `layout`: over the opaque surfaces, without a first-person clipmap and with one — both, for a disk
 *  has no other pass to be read by: made at the first image that holds a clipmap, it would leave every penumbra to the filtered read
 *  until it is compiled —, and with `front` over the nearest translucent layer. */
export const pagedShadowSunDisksStages = (
  device: GPUDevice,
  layout: PagedShadowLayout,
  front = false,
) => {
  const p = pipelinesFor(device, layout)
  const cuts: SunDisksCut[] = ['opaque', 'opaqueFirstPerson']
  if (front) cuts.push('front')
  return cuts.map((cut) => sunDisksPass(p, cut).pipeline)
}

/** The projection's pipelines for `layout` over the image's pixels: the suns' and the local lights'
 *  of the mask's `format` — prepared by the prepare step (`preparePagedShadowPipelines`), asked with the
 *  rest of a set's frame (`../frame/pagedShadowPipelines.ts`) —, and with `front` the suns' over the nearest translucent layer
 *  (`frontSunProjection.ts`), which the prepare step compiles where the translucent surfaces' shadow is traced. */
export const pagedShadowProjectionStages = (
  device: GPUDevice,
  layout: PagedShadowLayout,
  format: MaskFormat,
  front = false,
) => {
  const p = pipelinesFor(device, layout)
  return [
    sunsPipeline(p),
    ...(layout.classic ? [] : [raylessSunsPipeline(p, false)]),
    localsPipeline(p, format).pipeline,
    ...(front ? [sunsPipeline(p, 'gbuffer', true)] : []),
  ]
}
