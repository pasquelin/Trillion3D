import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import {
  COMPUTE,
  computeBufferEntry,
  computeTextureEntry,
} from '../../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { lightAtlasSampleType, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { preparedPipeline } from '../../deferred/fullscreen.ts'
import { toneReadEntries } from '../../toneLutRead.ts'
import { DISPLAY_FORMAT } from '../../../scene/targetFormats.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { atlasEntry } from '../../bounce/atlas.ts'
import { indirectSourceOf } from '../../bounce/screen/cast.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import {
  skyLightReadBindEntries,
  skyLightReadLayoutEntries,
} from '../../../modules/sky/read/engine.ts'
import { screenProbeSettingsOf } from '../../bounce/screen/settingsOf.ts'
import { POOL_ADAPTIVE } from '../../bounce/pool/poolLayout.ts'
import type { ProbeDebug } from './probeTables.ts'
import { visualizeTonemapBindings, type VisualizeTonemapBindings } from './visualizeTonemap.ts'
import {
  RADIANCE_PROBE_BINDINGS as B,
  RADIANCE_PROBE_FLAG,
  RADIANCE_PROBE_SKY_LIGHT,
  RADIANCE_PROBE_VIEW_WORDS,
  radianceProbeDrawWgsl,
  radianceProbeListWgsl,
} from './radianceProbesWgsl.ts'
import { retireOrDestroy } from '../../../gpu/core/frameRetire.ts'
import { createWebgpuBindIdentity, type WebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/**
 * THE SPHERES AT THE WORLD'S PROBES (`radianceCacheVisualize`, `radianceProbesWgsl.ts`): for each level the view asks for, a kernel lists the probes and the draw puts a sphere at
 * each, over the display image and behind the surfaces. The probes drawn are those the indirect light reads: the irradiance field's where it gathers the light, else the screen probes'.
 */

const VERTEX_FRAGMENT = 1 | 2
const LABEL = 'Trillion3D debug radiance probes'
/** What the probes drawn are made of: the levels' uniform, the cell table, the maps and the pool's buffers. */
export interface ProbeSource {
  probes: NonNullable<WebgpuPagesRuntime['bounce']['probes']>
  light: LightAtlasFormat
  final: GPUTextureView
  sky: GPUTextureView
  skyKept: boolean
  /** The irradiance maps and the validity of the probes, none where the maps are the radiance cache's. */
  irradiance?: { maps: GPUTextureView; valid: GPUBuffer }
  /** The texels a side of the final maps and the irradiance maps, and the levels of detail of the final maps. */
  readonly resolution: [number, number, number]
}

/** The answer of `probeSourceOf` and its irradiance's: one record each, rewritten at each ask —
 *  every image a view of the probes shows —, read before the next; let go of at a session's close
 *  (`frameRecord`). */
const heldSource = frameRecord({
  probes: undefined,
  light: 'r32uint',
  final: undefined,
  sky: undefined,
  skyKept: false,
  irradiance: undefined,
  resolution: [0, 0, 0],
} as unknown as ProbeSource)
const heldIrradiance = frameRecord({ maps: undefined, valid: undefined } as unknown as {
  maps: GPUTextureView
  valid: GPUBuffer
})

/** The probes the indirect light reads, none where the world has none: one record, rewritten at
 *  each ask (`heldSource`). */
export function probeSourceOf(rt: WebgpuPagesRuntime): ProbeSource | undefined {
  const field = rt.bounce.irradianceField
  const settings = screenProbeSettingsOf(rt)
  const fieldProbes = indirectSourceOf(rt) === 'field' ? field : undefined
  const probes = fieldProbes?.probes ?? rt.bounce.probes
  const views = probes?.cache.views
  if (!probes || !views) return undefined
  const maps = fieldProbes?.maps
  const gathered = fieldProbes?.settings?.irradianceField
  const source = heldSource
  source.probes = probes
  source.light = views.light
  source.final = views.final
  source.sky = views.sky
  source.skyKept = !!settings.cache.skyVisibility && !maps
  if (maps) {
    heldIrradiance.maps = maps.views.irradiance
    heldIrradiance.valid = maps.views.valid
  }
  source.irradiance = maps && heldIrradiance
  const { resolution } = source
  resolution[0] = gathered ? gathered.probeResolution : settings.cache.resolution
  resolution[1] = gathered ? gathered.irradianceResolution : 1
  resolution[2] = gathered ? gathered.mipmaps : settings.cache.mipmaps
  return source
}

/** The bind group layouts and pipelines for a device and the format the final maps are stored in. */
const kernels = oncePerDeviceKey((device: GPUDevice, light: LightAtlasFormat) => {
  const shared = (visibility: number, list: GPUBufferBindingType): GPUBindGroupLayoutEntry[] => [
    computeBufferEntry(B.grid, 'uniform', visibility),
    { ...atlasEntry(B.table), visibility },
    computeBufferEntry(B.view, 'uniform', visibility),
    computeBufferEntry(B.adaptive, 'read-only-storage', visibility),
    computeBufferEntry(B.slots, 'read-only-storage', visibility),
    computeBufferEntry(B.list, list, visibility),
  ]
  const listLayout = device.createBindGroupLayout({
    label: `${LABEL} list`,
    entries: [...shared(COMPUTE, 'storage'), computeBufferEntry(B.args, 'storage')],
  })
  const drawLayout = device.createBindGroupLayout({
    label: `${LABEL} draw`,
    entries: [
      ...shared(VERTEX_FRAGMENT, 'read-only-storage'),
      computeBufferEntry(B.maps, 'uniform', 2),
      computeTextureEntry(B.final, lightAtlasSampleType(light), '2d', 2),
      computeTextureEntry(B.irradiance, 'unfilterable-float', '2d', 2),
      computeBufferEntry(B.valid, 'read-only-storage', 2),
      computeTextureEntry(B.sky, 'unfilterable-float', '2d', 2),
      computeTextureEntry(B.depth, 'depth', '2d', 2),
      computeBufferEntry(B.tone, 'uniform', 2),
      ...toneReadEntries(B.tone + 1, 2),
      ...skyLightReadLayoutEntries(RADIANCE_PROBE_SKY_LIGHT, 2),
    ],
  })
  const list = device.createShaderModule({ label: `${LABEL} list`, code: radianceProbeListWgsl })
  const stage = (entry: string) =>
    preparedComputeStage(
      device,
      device.createPipelineLayout({ bindGroupLayouts: [listLayout] }),
      list,
      entry,
      undefined,
      `${LABEL} ${entry}`,
    )
  const draw = device.createShaderModule({
    label: `${LABEL} draw`,
    code: radianceProbeDrawWgsl(light),
  })
  return {
    listLayout,
    drawLayout,
    clear: stage('debugRadianceProbeClear'),
    build: stage('debugRadianceProbeBuild'),
    draw: preparedPipeline(device, {
      label: `${LABEL} draw`,
      layout: device.createPipelineLayout({ bindGroupLayouts: [drawLayout] }),
      vertex: { module: draw, entryPoint: 'radianceProbeVs' },
      fragment: {
        module: draw,
        entryPoint: 'radianceProbeFs',
        targets: [{ format: DISPLAY_FORMAT }],
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    }).ask(),
  }
})

/** The spheres of every level are drawn at once: one view uniform, list and arguments for each,
 *  and the groups its list kernels and its draw bind, kept while what they
 *  name stands (`createWebgpuBindIdentity`). */
interface LevelBuffers {
  readonly view: GPUBuffer
  readonly list: GPUBuffer
  readonly args: GPUBuffer
  readonly listIdentity: WebgpuBindIdentity
  listGroup?: GPUBindGroup
  readonly drawIdentity: WebgpuBindIdentity
  drawGroup?: GPUBindGroup
}

/** Gives the buffers of a level back, each retired on `on` with the image that may still name it,
 *  destroyed at once where there is no device. */
function releaseLevel(on: GPUDevice | undefined, level: LevelBuffers) {
  retireOrDestroy(on, level.view)
  retireOrDestroy(on, level.list)
  retireOrDestroy(on, level.args)
}

/** What the spheres keep between images (`createRadianceProbes`): each level's buffers and the
 *  cells they hold room for, the stand-in of a validity the probes lack, the view's words and the
 *  maps' uniform. */
interface SpheresKept {
  readonly levels: LevelBuffers[]
  capacity: number
  readonly dummy: GPUBuffer
  readonly words: Float32Array<ArrayBuffer>
  readonly uints: Uint32Array<ArrayBuffer>
  readonly maps: Float32Array<ArrayBuffer>
  readonly mapsBuffer: GPUBuffer
}

/** The buffers of level `level` for `cells` probes, every level's made again where they outgrow
 *  the room held, those they replace retired. */
function levelBuffersOf(device: GPUDevice, kept: SpheresKept, level: number, cells: number) {
  const { levels, words } = kept
  if (cells > kept.capacity) {
    for (const held of levels) if (held) releaseLevel(device, held)
    levels.length = 0
    kept.capacity = cells
  }
  return (levels[level] ??= {
    view: device.createBuffer({
      label: `${LABEL} view ${level}`,
      size: words.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    list: device.createBuffer({
      label: `${LABEL} list ${level}`,
      size: cells * 16,
      usage: GPUBufferUsage.STORAGE,
    }),
    args: device.createBuffer({
      label: `${LABEL} arguments ${level}`,
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    }),
    listIdentity: createWebgpuBindIdentity(),
    drawIdentity: createWebgpuBindIdentity(),
  })
}

/** Writes into `names` from 1 what a level's kernels and draw bind first, the probes' and the
 *  level's own, by binding (`B`); the length past them. */
function nameLevel(names: unknown[], source: ProbeSource, level: LevelBuffers) {
  names[1] = source.probes.uniform
  names[2] = source.probes.table
  names[3] = level.view
  names[4] = source.probes.adaptive.probes
  names[5] = source.probes.adaptive.slots
  names[6] = level.list
  return 7
}

/** The entries of what `nameLevel` names. */
const levelEntries = (source: ProbeSource, level: LevelBuffers): GPUBindGroupEntry[] => [
  { binding: B.grid, resource: { buffer: source.probes.uniform } },
  { binding: B.table, resource: source.probes.table },
  { binding: B.view, resource: { buffer: level.view } },
  { binding: B.adaptive, resource: { buffer: source.probes.adaptive.probes } },
  { binding: B.slots, resource: { buffer: source.probes.adaptive.slots } },
  { binding: B.list, resource: { buffer: level.list } },
]

/** The group of a level's list kernels, made again only where what it names moved. */
function listGroupOf(
  device: GPUDevice,
  made: ReturnType<typeof kernels>,
  source: ProbeSource,
  level: LevelBuffers,
) {
  const { next } = level.listIdentity
  next[0] = made.listLayout
  const at = nameLevel(next, source, level)
  next[at] = level.args
  next.length = at + 1
  if (level.listIdentity.moved())
    level.listGroup = device.createBindGroup({
      label: `${LABEL} list`,
      layout: made.listLayout,
      entries: [
        ...levelEntries(source, level),
        { binding: B.args, resource: { buffer: level.args } },
      ],
    })
  return level.listGroup!
}

/** The group of a level's draw over the probes, the opaque depth `depth` and the composition's
 *  table `tone`, made again only where what it names moved. */
function drawGroupOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kept: SpheresKept,
  made: ReturnType<typeof kernels>,
  source: ProbeSource,
  level: LevelBuffers,
  depth: GPUTextureView,
  tone: VisualizeTonemapBindings,
) {
  const sky = skyLightReadOf(rt)
  const irradiance = source.irradiance?.maps ?? source.sky
  const valid = source.irradiance?.valid ?? kept.dummy
  const { next } = level.drawIdentity
  next[0] = made.drawLayout
  let at = nameLevel(next, source, level)
  next[at++] = kept.mapsBuffer
  next[at++] = source.final
  next[at++] = irradiance
  next[at++] = valid
  next[at++] = source.sky
  next[at++] = depth
  for (let k = 0; k < 4; k++) next[at++] = tone.resources[k]
  next[at++] = sky
  next.length = at
  if (level.drawIdentity.moved())
    level.drawGroup = device.createBindGroup({
      layout: made.drawLayout,
      entries: [
        ...levelEntries(source, level),
        { binding: B.maps, resource: { buffer: kept.mapsBuffer } },
        { binding: B.final, resource: source.final },
        { binding: B.irradiance, resource: irradiance },
        { binding: B.valid, resource: { buffer: valid } },
        { binding: B.sky, resource: source.sky },
        { binding: B.depth, resource: depth },
        ...tone.resources.map((resource, k) => ({ binding: B.tone + k, resource })),
        ...skyLightReadBindEntries(RADIANCE_PROBE_SKY_LIGHT, sky),
      ],
    })
  return level.drawGroup!
}

/** Whether the view draws level `level` (`radianceCacheVisualizeClipmapIndex`, negative: all). */
const levelShown = (view: ProbeDebug, level: number) =>
  view.radianceProbeLevel < 0 || view.radianceProbeLevel === level

/** The passes of the spheres: their descriptors, the draw's one attachment rewritten at each image. */
const LIST_PASS: GPUComputePassDescriptor = { label: `${LABEL} list` }
const drawAttachment: GPURenderPassColorAttachment = {
  view: undefined as unknown as GPUTextureView,
  loadOp: 'load',
  storeOp: 'store',
}
const DRAW_PASS: GPURenderPassDescriptor = { label: LABEL, colorAttachments: [drawAttachment] }

/** Draws the spheres of `view` over `target` (`size` display pixels) seen through `viewProjection`; whether it did. Each shown level's
 *  probes listed, then drawn, in one pass each: nothing made at an image whose levels and resources stand. */
function encodeRadianceProbes(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kept: SpheresKept,
  encoder: GPUCommandEncoder,
  target: GPUTextureView,
  size: readonly [number, number],
  viewProjection: ArrayLike<number>,
  view: ProbeDebug,
) {
  const source = probeSourceOf(rt)
  const depth = rt.gpu.depthView
  const tone = visualizeTonemapBindings(rt)
  if (!source || !depth || !tone) return false
  const made = kernels(device, source.light)
  const draw = made.draw.get()
  const clear = made.clear.get()
  const build = made.build.get()
  if (!clear || !build || !draw) return false
  const { words, uints, maps } = kept
  const { cascades } = source.probes
  const adaptive = source.probes.adaptive.probes.size > 4
  const perCell = adaptive ? 1 + POOL_ADAPTIVE.probes : 1
  maps.fill(0)
  maps[0] = source.resolution[1]
  maps[6] = source.resolution[0]
  maps[7] = source.resolution[2]
  device.queue.writeBuffer(kept.mapsBuffer, 0, maps)
  const flags =
    (source.irradiance ? RADIANCE_PROBE_FLAG.irradiance : 0) |
    (source.skyKept ? RADIANCE_PROBE_FLAG.sky : 0)
  const count = cascades.levels.length
  const groups = ceilDiv(cascades.size ** 3, 64)
  const pass = encoder.beginComputePass(LIST_PASS)
  for (let level = 0; level < count; level++) {
    if (!levelShown(view, level)) continue
    const buffers = levelBuffersOf(device, kept, level, cascades.cells * perCell)
    words.set(viewProjection, 0)
    uints[16] = level
    uints[17] = view.radianceProbes
    uints[18] = flags
    uints[19] = adaptive ? POOL_ADAPTIVE.probes : 0
    words[20] = view.radianceProbeRadius
    words[21] = size[0]
    words[22] = size[1]
    words[23] = 0
    device.queue.writeBuffer(buffers.view, 0, words)
    pass.setBindGroup(0, listGroupOf(device, made, source, buffers))
    pass.setPipeline(clear)
    pass.dispatchWorkgroups(1)
    pass.setPipeline(build)
    pass.dispatchWorkgroups(groups)
  }
  pass.end()
  drawAttachment.view = target
  const spheres = encoder.beginRenderPass(DRAW_PASS)
  drawAttachment.view = undefined as unknown as GPUTextureView
  spheres.setPipeline(draw)
  for (let level = 0; level < count; level++) {
    if (!levelShown(view, level)) continue
    const buffers = kept.levels[level]!
    spheres.setBindGroup(0, drawGroupOf(rt, device, kept, made, source, buffers, depth, tone))
    spheres.drawIndirect(buffers.args, 0)
  }
  spheres.end()
  return true
}

/** The buffers the spheres need and the view's words, kept between images and given back with the view. */
export function createRadianceProbes(device: GPUDevice) {
  const dummy = device.createBuffer({
    label: `${LABEL} stand-in`,
    size: 16,
    usage: GPUBufferUsage.STORAGE,
  })
  const words = new Float32Array(RADIANCE_PROBE_VIEW_WORDS)
  const maps = new Float32Array(12)
  const mapsBuffer = device.createBuffer({
    label: `${LABEL} maps`,
    size: maps.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const kept: SpheresKept = {
    levels: [],
    capacity: 0,
    dummy,
    words,
    uints: new Uint32Array(words.buffer),
    maps,
    mapsBuffer,
  }
  return {
    /** Draws the spheres of `view` over `target` (`encodeRadianceProbes`); whether it did. */
    encode: (
      rt: WebgpuPagesRuntime,
      encoder: GPUCommandEncoder,
      target: GPUTextureView,
      size: readonly [number, number],
      viewProjection: ArrayLike<number>,
      view: ProbeDebug,
    ) => encodeRadianceProbes(rt, device, kept, encoder, target, size, viewProjection, view),
    /** Gives the buffers back, each retired on `on` — the device the owner holds now — with the
     *  image that may still name it, destroyed at once where it holds none. */
    dispose(on: GPUDevice | undefined) {
      for (const level of kept.levels) if (level) releaseLevel(on, level)
      kept.levels.length = 0
      retireOrDestroy(on, mapsBuffer)
      retireOrDestroy(on, dummy)
    },
  }
}

/** The spheres at the world's probes (`createRadianceProbes`). */
export type RadianceProbes = ReturnType<typeof createRadianceProbes>
