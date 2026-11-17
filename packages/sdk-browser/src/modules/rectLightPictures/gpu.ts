import { retire } from '../../gpu/core/frameRetire.ts'
import { oncePerDevice, oncePerDeviceKey } from '../../gpu/core/oncePerDevice.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { levelView } from '../../gpu/core/textureViews.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import type { HostImage } from '../../../../sdk-core/src/contracts/hostImage.ts'
import { gpuCapsOf } from '../../gpu/core/gpuCaps.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import {
  listSwapped,
  preparedComputePipeline,
  preparedPipeline,
} from '../../lighting/deferred/fullscreen.ts'
import {
  RECT_ATLAS_ADD_PASS,
  RECT_ATLAS_CLEAR_PASS,
  RECT_ATLAS_COPY_PASS,
  RECT_ATLAS_FILTER_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import {
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import type { AtlasConfig, AtlasUpdate } from './manager.ts'
import { atlasMipCount, type AtlasSlot, type Point } from './layout.ts'
import { ADD_WGSL, CLEAR_WGSL, COPY_WGSL, FILTER_WGSL } from './passWgsl.ts'
import { pictureGroup, pictureProgram, type Pictures } from './pictures.ts'
import {
  FIGURE_BYTES,
  SLOT_WORDS,
  writeAddSlots,
  writeCopySlots,
  writeFigures,
  writeFilterSlots,
  type Figures,
} from './slotData.ts'

/** The pictures drawn into the atlas in one pass at most: eight bound textures. */
const SLOTS_PER_ADD_PASS = 8

const VERTEX = 1
const FRAGMENT = 2

/** The texture format the atlas is made in: 11, 11 and 10 bits where the setting asks (0) and the device draws into it, else four 16-bit floats. */
export const atlasFormatFor = (device: GPUDevice, setting: number): GPUTextureFormat =>
  setting === 0 && gpuCapsOf(device).rg11b10Renderable ? 'rg11b10ufloat' : 'rgba16float'

/** The atlas on the device: its texture, with the size and format it was made with, and a view of
 *  each of its mip levels alone, made with it. */
export interface AtlasTexture {
  texture: GPUTexture | undefined
  size: Point
  format: GPUTextureFormat | undefined
  levels: readonly GPUTextureView[]
}

export const noAtlasTexture = (): AtlasTexture => ({
  texture: undefined,
  size: { x: 0, y: 0 },
  format: undefined,
  levels: [],
})

/** The pipelines and layouts of the passes that write into an atlas of `format`, once a device and format. */
const programs = oncePerDeviceKey((device: GPUDevice, format: GPUTextureFormat) => {
  const figures = [
    computeBufferEntry(0, 'read-only-storage', VERTEX),
    computeBufferEntry(1, 'read-only-storage', VERTEX),
    computeUniformEntry(2, {}, VERTEX | FRAGMENT),
  ]
  const layout = (label: string, entries: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({ label, entries })
  const layouts = {
    figures: layout('rect light atlas figures', figures),
    add: layout('rect light atlas add', [
      computeTextureEntry(0, 'float', '2d', FRAGMENT),
      computeSamplerEntry(1, 'filtering', FRAGMENT),
    ]),
    copy: layout('rect light atlas copy', [
      computeBufferEntry(0, 'read-only-storage', FRAGMENT),
      computeTextureEntry(1, 'unfilterable-float', '2d', FRAGMENT),
    ]),
    filter: layout('rect light atlas filter', [
      computeBufferEntry(0, 'read-only-storage', FRAGMENT),
      computeTextureEntry(1, 'float', '2d', FRAGMENT),
      computeSamplerEntry(2, 'filtering', FRAGMENT),
    ]),
  }
  const pipelineOf = (label: string, code: string, second: GPUBindGroupLayout) => {
    const module = device.createShaderModule({ label, code })
    return preparedPipeline(device, {
      label,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layouts.figures, second] }),
      vertex: { module, entryPoint: 'mainVs' },
      fragment: { module, entryPoint: 'mainPs', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    })
  }
  return {
    layouts,
    add: pipelineOf(RECT_ATLAS_ADD_PASS, ADD_WGSL, layouts.add),
    copy: pipelineOf(RECT_ATLAS_COPY_PASS, COPY_WGSL, layouts.copy),
    filter: pipelineOf(RECT_ATLAS_FILTER_PASS, FILTER_WGSL, layouts.filter),
  }
})

/** The atlas as a texture of `size` in `format`, every mip level (`atlasMipCount`) drawable and
 *  sampled, a view of each made with it. */
export function makeAtlasTexture(
  device: GPUDevice,
  size: Point,
  format: GPUTextureFormat,
): AtlasTexture {
  const storage = format === 'rgba16float' ? GPUTextureUsage.STORAGE_BINDING : 0
  const texture = device.createTexture({
    label: 'Trillion3D rect light atlas',
    size: [size.x, size.y],
    format,
    mipLevelCount: Math.max(1, atlasMipCount(size)),
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.COPY_SRC |
      GPUTextureUsage.COPY_DST |
      storage,
  })
  const levels: GPUTextureView[] = []
  for (let level = 0; level < texture.mipLevelCount; level++) levels.push(levelView(texture, level))
  return { texture, size, format, levels }
}

/** A side of `side` texels at mip level `level`. */
const levelSide = (side: number, level: number) => Math.max(1, side >> level)

/** The debug clear's layout and compute pipeline, once a device. */
const clearProgram = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    entries: [computeUniformEntry(0), computeStorageTextureEntry(1, 'rgba16float')],
  })
  const module = device.createShaderModule({ label: RECT_ATLAS_CLEAR_PASS, code: CLEAR_WGSL })
  return {
    layout,
    pipeline: preparedComputePipeline(device, {
      label: RECT_ATLAS_CLEAR_PASS,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module, entryPoint: 'mainCs' },
    }),
  }
})

/** The pipelines an update of an atlas in `format` draws with, held once a device and format. */
const updateChain = oncePerDeviceKey((device: GPUDevice, format: GPUTextureFormat) => {
  const p = programs(device, format)
  return [p.add, p.copy, p.filter, pictureProgram(device)]
})

/** `updateChain` of the storage format with the debug clear's, held once a device: the one format
 *  the clear writes. */
const clearedChain = oncePerDevice((device: GPUDevice) => [
  ...updateChain(device, 'rgba16float'),
  clearProgram(device).pipeline,
])

/** Whether the pipelines an update with these settings draws with are compiled, those that are not swapped in, each asked
 *  whatever the others answer (`listSwapped`): no frame held, their landing told `gate`. */
export const rectAtlasProgramsReady = (
  device: GPUDevice,
  gate: LandingGate,
  format: GPUTextureFormat,
  debugClear: boolean,
) =>
  listSwapped(
    device,
    debugClear && format === 'rgba16float' ? clearedChain(device) : updateChain(device, format),
    gate,
  )

/** Clears every mip level of the atlas to transparent, or to the magenta of the debug clear: by the compute shader where the texture is a storage
 *  texture, else by clearing the levels as render targets. */
export function encodeClear(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  target: AtlasTexture,
  debug: boolean,
) {
  for (let level = 0; level < target.levels.length; level++) {
    const size = { x: levelSide(target.size.x, level), y: levelSide(target.size.y, level) }
    if (debug && target.format === 'rgba16float') {
      const { layout, pipeline } = clearProgram(device)
      const sizes = device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })
      device.queue.writeBuffer(sizes, 0, new Uint32Array([size.x, size.y, 0, 0]))
      retire(device, sizes)
      const pass = encoder.beginComputePass({ label: RECT_ATLAS_CLEAR_PASS })
      pass.setPipeline(pipeline.get()!)
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout,
          entries: [
            { binding: 0, resource: { buffer: sizes } },
            { binding: 1, resource: target.levels[level]! },
          ],
        }),
      )
      pass.dispatchWorkgroups(ceilDiv(size.x, 8), ceilDiv(size.y, 8))
      pass.end()
      continue
    }
    encoder
      .beginRenderPass({
        label: RECT_ATLAS_CLEAR_PASS,
        colorAttachments: [
          {
            view: target.levels[level]!,
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: debug ? { r: 1, g: 0, b: 1, a: 1 } : { r: 0, g: 0, b: 0, a: 0 },
          },
        ],
      })
      .end()
  }
}

/** Bytes of a slot in the buffers the passes read. */
const SLOT_BYTES = SLOT_WORDS * 4

/**
 * One pass over the atlas as the device holds it from image to image: the rectangles it draws
 * (`rects`) and what it reads beside them (`from`: the pictures' shares the add reads, or the slots
 * of the level a filter reads or of the atlas a copy reads), each room for `capacity` slots and
 * grown by it, its figures, and the groups over them — the figures' (the rectangles, `from` and the
 * figures) and the source's —, made again only where a buffer grew or what they name moved.
 */
export interface HeldPass {
  capacity: number
  rects: GPUBuffer | undefined
  from: GPUBuffer | undefined
  figures: GPUBuffer | undefined
  group: GPUBindGroup | undefined
  groupLayout: GPUBindGroupLayout | undefined
  source: GPUBindGroup | undefined
  sourceLayout: GPUBindGroupLayout | undefined
  sourceView: GPUTextureView | undefined
}

const heldPass = (): HeldPass => ({
  capacity: 0,
  rects: undefined,
  from: undefined,
  figures: undefined,
  group: undefined,
  groupLayout: undefined,
  source: undefined,
  sourceLayout: undefined,
  sourceView: undefined,
})

/** The passes the atlas holds on the device: the add's, and a filter's and a copy's a mip level. */
export interface AtlasPasses {
  readonly add: HeldPass
  readonly filter: (HeldPass | undefined)[]
  readonly copy: (HeldPass | undefined)[]
}

export const atlasPasses = (): AtlasPasses => ({ add: heldPass(), filter: [], copy: [] })

/** The buffers of `pass` handed to the retire list. */
function retirePass(device: GPUDevice, pass: HeldPass | undefined) {
  if (pass?.rects) retire(device, pass.rects)
  if (pass?.from) retire(device, pass.from)
  if (pass?.figures) retire(device, pass.figures)
}

/** Every buffer `passes` hold handed to the retire list: the atlas let go. */
export function releaseAtlasPasses(device: GPUDevice, passes: AtlasPasses) {
  retirePass(device, passes.add)
  for (const pass of passes.filter) retirePass(device, pass)
  for (const pass of passes.copy) retirePass(device, pass)
}

/** `pass` with room for `count` slots: its figures made once, its rectangles and `from` grown —
 *  the old retired, the groups over them made again — where it holds fewer. */
function holdSlots(device: GPUDevice, pass: HeldPass, count: number) {
  pass.figures ??= device.createBuffer({
    label: 'rect light atlas figures',
    size: FIGURE_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  if (count <= pass.capacity) return
  if (pass.rects) retire(device, pass.rects)
  if (pass.from) retire(device, pass.from)
  pass.capacity = Math.max(count, 2 * pass.capacity)
  const size = pass.capacity * SLOT_BYTES
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  pass.rects = device.createBuffer({ label: 'rect light slots', size, usage })
  pass.from = device.createBuffer({ label: 'rect light slots read', size, usage })
  pass.group = pass.source = undefined
}

/** The words the passes' slots are written from before they go up, grown with the slots an update
 *  draws: the queue takes them at its write. */
const scratch = {
  rects: new Uint32Array(8 * SLOT_WORDS),
  from: new Uint32Array(8 * SLOT_WORDS),
  shares: new Float32Array(8 * SLOT_WORDS),
}

/** `scratch` with room for `count` slots. */
function scratchFor(count: number) {
  const words = count * SLOT_WORDS
  if (scratch.rects.length < words) {
    scratch.rects = new Uint32Array(words)
    scratch.from = new Uint32Array(words)
    scratch.shares = new Float32Array(words)
  }
  return scratch
}

/** The figures of the pass being written, filled in place (`writeFigures`), and their words. */
const figures: Figures = {
  atlasX: 0,
  atlasY: 0,
  hasScaleOffset: false,
  mipBias: 0,
  mip: 0,
  quality: 0,
  sourceX: 0,
  sourceY: 0,
}
const figureFloats = new Float32Array(FIGURE_BYTES / 4)
const figureInts = new Int32Array(figureFloats.buffer)

/** `figures` set for a pass over level `level` of an atlas of `size`: each slot's share read where
 *  `shares` says, the pictures read `mipBias` levels below their own, the slots copied at level
 *  `copied`, filtered by `quality` from level `source` (-1: a pass that filters none). */
function setFigures(
  size: Point,
  level: number,
  shares: boolean,
  mipBias: number,
  copied: number,
  quality: number,
  source: number,
) {
  figures.atlasX = levelSide(size.x, level)
  figures.atlasY = levelSide(size.y, level)
  figures.hasScaleOffset = shares
  figures.mipBias = mipBias
  figures.mip = copied
  figures.quality = quality
  figures.sourceX = source < 0 ? 0 : levelSide(size.x, source)
  figures.sourceY = source < 0 ? 0 : levelSide(size.y, source)
}

/** The `count` slots of `rects` and `from` and the figures written into `pass`'s buffers. */
function writePass(
  device: GPUDevice,
  pass: HeldPass,
  count: number,
  rects: Uint32Array,
  from: Uint32Array | Float32Array,
) {
  const bytes = count * SLOT_BYTES
  device.queue.writeBuffer(pass.rects!, 0, rects.buffer, 0, bytes)
  device.queue.writeBuffer(pass.from!, 0, from.buffer, 0, bytes)
  writeFigures(figures, figureFloats, figureInts)
  device.queue.writeBuffer(pass.figures!, 0, figureFloats.buffer, 0, FIGURE_BYTES)
}

/** The group of the rectangles, `from` and the figures `pass` draws with, on `layout`. */
function figuresGroupOf(device: GPUDevice, pass: HeldPass, layout: GPUBindGroupLayout) {
  if (pass.group && pass.groupLayout === layout) return pass.group
  pass.groupLayout = layout
  return (pass.group = device.createBindGroup({
    layout,
    entries: [
      { binding: 0, resource: { buffer: pass.rects! } },
      { binding: 1, resource: { buffer: pass.from! } },
      { binding: 2, resource: { buffer: pass.figures! } },
    ],
  }))
}

/** The group of what `pass` reads its slots from on `layout`: the slots `from`, the level or atlas
 *  `view`, and `sampler` where the pass samples it. */
function sourceGroupOf(
  device: GPUDevice,
  pass: HeldPass,
  layout: GPUBindGroupLayout,
  view: GPUTextureView,
  sampler?: GPUSampler,
) {
  if (pass.source && pass.sourceLayout === layout && pass.sourceView === view) return pass.source
  pass.sourceLayout = layout
  pass.sourceView = view
  const read: GPUBindGroupEntry[] = [
    { binding: 0, resource: { buffer: pass.from! } },
    { binding: 1, resource: view },
  ]
  if (sampler) read.push({ binding: 2, resource: sampler })
  return (pass.source = device.createBindGroup({ layout, entries: read }))
}

/** The pass over one level of the atlas, loading what it holds: its attachment and descriptor,
 *  written in place by each pass. */
const attachment = frameRecord({
  view: undefined as unknown as GPUTextureView,
  loadOp: 'load' as GPULoadOp,
  storeOp: 'store' as GPUStoreOp,
})
const levelPass = frameRecord({ label: '', colorAttachments: [attachment] })

/** A render pass over the atlas's level `view`, loading what it holds, with `pipeline` and the
 *  figures' group `figures` set. */
function beginLevel(
  encoder: GPUCommandEncoder,
  label: string,
  view: GPUTextureView,
  pipeline: GPURenderPipeline,
  group: GPUBindGroup,
) {
  levelPass.label = label
  attachment.view = view
  const pass = encoder.beginRenderPass(levelPass)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  return pass
}

/** Every slot of `copies` moved from `from` to `to`, a mip level at a time. */
export function encodeCopy(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  from: AtlasTexture,
  to: AtlasTexture,
  copies: AtlasUpdate['copySlots'],
  passes: AtlasPasses,
) {
  const program = programs(device, to.format!)
  const words = scratchFor(copies.length)
  const read = from.texture!.createView()
  for (let mip = 0; mip < from.levels.length; mip++) {
    const count = writeCopySlots(copies, mip, words.rects, words.from)
    if (!count) continue
    const pass = (passes.copy[mip] ??= heldPass())
    holdSlots(device, pass, count)
    setFigures(to.size, mip, false, 0, mip, 0, -1)
    writePass(device, pass, count, words.rects, words.from)
    const drawn = beginLevel(
      encoder,
      RECT_ATLAS_COPY_PASS,
      to.levels[mip]!,
      program.copy.get()!,
      figuresGroupOf(device, pass, program.layouts.figures),
    )
    drawn.setBindGroup(1, sourceGroupOf(device, pass, program.layouts.copy, read))
    drawn.draw(6, count)
    drawn.end()
  }
}

/** The groups the add pass reads each slot's picture through, written in place by each update. */
const pictureGroups = frameRecord<GPUBindGroup[]>([])

/** The pictures of `drawn` drawn into level 0 of the atlas, eight a pass (`SLOTS_PER_ADD_PASS`),
 *  each read `mipBias` levels smaller than its own, through what `pictures` holds of it
 *  (`pictureGroup`: its mip chain drawn before the passes). */
export function encodeAdd(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  target: AtlasTexture,
  passes: AtlasPasses,
  pictures: Pictures,
  drawn: readonly AtlasSlot[],
  mipBias: number,
) {
  const program = programs(device, target.format!)
  const sampler = postSamplers(device).clamped
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each redraw.
  for (let at = 0; at < drawn.length; at++)
    pictureGroups[at] = pictureGroup(
      device,
      encoder,
      pictures,
      drawn[at]!.source as HostImage,
      program.layouts.add,
      sampler,
    )
  if (pictureGroups.length !== drawn.length) pictureGroups.length = drawn.length
  const words = scratchFor(drawn.length)
  writeAddSlots(drawn, words.rects, words.shares)
  const pass = passes.add
  holdSlots(device, pass, drawn.length)
  setFigures(target.size, 0, true, mipBias, 0, 0, -1)
  writePass(device, pass, drawn.length, words.rects, words.shares)
  const group = figuresGroupOf(device, pass, program.layouts.figures)
  for (let first = 0; first < drawn.length; first += SLOTS_PER_ADD_PASS) {
    const added = beginLevel(
      encoder,
      RECT_ATLAS_ADD_PASS,
      target.levels[0]!,
      program.add.get()!,
      group,
    )
    const end = Math.min(drawn.length, first + SLOTS_PER_ADD_PASS)
    for (let at = first; at < end; at++) {
      added.setBindGroup(1, pictureGroups[at]!)
      added.draw(6, 1, 0, at)
    }
    added.end()
  }
}

/** Every mip level past the first of the slots `drawn` filtered from the level over it (`quality` 0 a box of 2 by 2 texels, 1 a Gaussian approximation). */
export function encodeFilter(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  target: AtlasTexture,
  passes: AtlasPasses,
  drawn: readonly AtlasSlot[],
  config: Pick<AtlasConfig, 'filterQuality'>,
) {
  const program = programs(device, target.format!)
  const sampler = postSamplers(device).clamped
  const words = scratchFor(drawn.length)
  for (let mip = 1; mip < target.levels.length; mip++) {
    const count = writeFilterSlots(drawn, mip, words.rects, words.from)
    if (!count) continue
    const pass = (passes.filter[mip] ??= heldPass())
    holdSlots(device, pass, count)
    setFigures(target.size, mip, false, 0, 0, config.filterQuality, mip - 1)
    writePass(device, pass, count, words.rects, words.from)
    const filtered = beginLevel(
      encoder,
      RECT_ATLAS_FILTER_PASS,
      target.levels[mip]!,
      program.filter.get()!,
      figuresGroupOf(device, pass, program.layouts.figures),
    )
    filtered.setBindGroup(
      1,
      sourceGroupOf(device, pass, program.layouts.filter, target.levels[mip - 1]!, sampler),
    )
    filtered.draw(6, count)
    filtered.end()
  }
}
