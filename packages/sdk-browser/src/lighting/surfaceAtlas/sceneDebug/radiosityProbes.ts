import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE } from '../../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import { PAGE_SIZE } from '../../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import { DEPTH_CLEAR, DEPTH_COMPARE_OR_EQUAL } from '../../../camera/depthConvention.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createCachedGroup } from '../../../gpu/bind/cachedGroup.ts'
import { computeBufferEntry, computeTextureEntry } from '../../../gpu/core/computeBindings.ts'
import { uniformBlock } from '../../../gpu/core/uniformBlock.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { dispatchRows, groupWidth, WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { DISPLAY_FORMAT } from '../../../scene/targetFormats.ts'
import { cachedLightingPreExposureOf } from '../../../post/exposure/frame.ts'
import { preparedPipeline } from '../../deferred/fullscreen.ts'
import { programSwapped } from '../../deferred/compileLedger.ts'
import { toneReadEntries } from '../../toneLutRead.ts'
import { createKernel } from '../kernel.ts'
import { blankShape, shapeOf, type HeldShape } from '../lighting/params.ts'
import { RADIANCE_PROBE_VERTICES } from './radianceProbesWgsl.ts'
import {
  RADIOSITY_PROBES_DRAW_BINDINGS as D,
  RADIOSITY_PROBES_DRAW_WORDS,
  RADIOSITY_PROBES_LIST_BINDINGS as L,
  RADIOSITY_PROBES_LIST_ENTRY,
  radiosityProbesDrawWgsl,
  radiosityProbesListWgsl,
} from './radiosityProbesWgsl.ts'
import type { SceneDebug } from './views.ts'
import { visualizeTonemapBindings, type VisualizeTonemapBindings } from './visualizeTonemap.ts'
import { retireOrDestroy } from '../../../gpu/core/frameRetire.ts'

/**
 * THE SPHERES AT THE RADIOSITY'S PROBES over the display image (`radiosityProbesWgsl.ts`): the listing of the probes of every page, then the draw of a sphere at each, coloured by the
 * light its harmonics give along the sphere's normal, over the display image and behind the surfaces (against the opaque depth, and against each other in a depth of its own).
 */

const LABEL = 'Trillion3D debug radiosity probes'
const DEPTH_FORMAT = 'depth32float'
const ro = 'read-only-storage' as const

/** The listing's kernel for a device. */
const listingOf = oncePerDevice((device: GPUDevice) =>
  createKernel(
    device,
    'radiosity probes',
    radiosityProbesListWgsl,
    [RADIOSITY_PROBES_LIST_ENTRY],
    [
      computeBufferEntry(L.tables, ro),
      computeTextureEntry(L.depth, 'uint'),
      computeTextureEntry(L.normal, 'float'),
      computeBufferEntry(L.args, 'storage'),
      computeBufferEntry(L.list, 'storage'),
      computeBufferEntry(L.view, 'uniform'),
    ],
  ),
)

/** The draw's layout and pipeline for a device. */
const drawOf = oncePerDevice((device: GPUDevice) => {
  const vertexFragment = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      computeBufferEntry(D.draw, 'uniform', vertexFragment),
      computeBufferEntry(D.list, ro, GPUShaderStage.VERTEX),
      computeTextureEntry(D.harmonics, 'float', '2d-array', GPUShaderStage.FRAGMENT),
      computeTextureEntry(D.depth, 'depth', '2d', GPUShaderStage.FRAGMENT),
      computeBufferEntry(D.tone, 'uniform', GPUShaderStage.FRAGMENT),
      ...toneReadEntries(D.tone + 1, GPUShaderStage.FRAGMENT),
    ],
  })
  const module = device.createShaderModule({ label: LABEL, code: radiosityProbesDrawWgsl })
  return {
    layout,
    draw: preparedPipeline(device, {
      label: LABEL,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'radiosityProbeVs' },
      fragment: { module, entryPoint: 'radiosityProbeFs', targets: [{ format: DISPLAY_FORMAT }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: DEPTH_COMPARE_OR_EQUAL,
      },
    }),
  }
})

/** The surface atlas's atlases and lighting resources, as a session holds them. */
type CacheAtlases = NonNullable<NonNullable<WebgpuPagesRuntime['surfaceAtlas']>['atlases']>
type CacheLighting = NonNullable<
  NonNullable<NonNullable<WebgpuPagesRuntime['surfaceAtlas']>['lighting']>['resources']
>

/** What the listing of the probes reads this image: the update's parameters, the imprints' table, the
 *  atlas's depth and normal, the deferred view's uniform and the probes' list. */
interface Listed {
  params: CacheLighting['params']
  tables: GPUBuffer
  depth: CacheAtlases['physical']['depth']
  normal: CacheAtlases['physical']['normal']
  view: GPUBuffer
  list: GPUBuffer
}

/** What the spheres' draw reads this image besides the kept: the probes listed, the imprints'
 *  harmonics, the scene's depth and the composition's table. */
interface Drawn {
  list: GPUBuffer
  harmonics: CacheLighting['harmonics']
  sceneDepth: GPUTextureView
  tone: VisualizeTonemapBindings
}

/** What the spheres keep between images (`createRadiosityProbes`): the uniform, the arguments of
 *  the draw, the draw's group, the probes listed and the depth the spheres are tested against each
 *  other in; what the listing and the draw read this image and the names of their groups, each
 *  rewritten in place, with the entries their groups are made of where a name moved; the shape of
 *  the cache's lighting, worked out in place. */
interface RadiosityKept {
  readonly uniform: ReturnType<typeof uniformBlock>
  readonly args: GPUBuffer
  readonly drawGroup: ReturnType<typeof createCachedGroup>
  list?: GPUBuffer
  depth?: { texture: GPUTexture; view: GPUTextureView }
  readonly listed: Listed
  readonly listNames: unknown[]
  readonly listEntries: () => GPUBindGroupEntry[]
  readonly drawn: Drawn
  readonly drawNames: unknown[]
  readonly drawEntries: () => GPUBindGroupEntry[]
  readonly shape: HeldShape
}

/** The list of `probes` probes `kept` holds, made again where their count changed. */
function probeListOf(device: GPUDevice, kept: RadiosityKept, probes: number) {
  if (kept.list?.size !== probes * 16) {
    retireOrDestroy(device, kept.list)
    kept.list = device.createBuffer({
      label: `${LABEL} list`,
      size: probes * 16,
      usage: GPUBufferUsage.STORAGE,
    })
  }
  return kept.list
}

/** The depth the spheres are tested in, of `size`, made again where the display's size changed. */
function probeDepthOf(device: GPUDevice, kept: RadiosityKept, size: readonly [number, number]) {
  if (kept.depth?.texture.width !== size[0] || kept.depth.texture.height !== size[1]) {
    retireOrDestroy(device, kept.depth?.texture)
    const texture = device.createTexture({
      label: `${LABEL} depth`,
      size,
      format: DEPTH_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })
    kept.depth = { texture, view: texture.createView() }
  }
  return kept.depth.view
}

/** The listing's pass: one descriptor, made once. */
const LIST_PASS: GPUComputePassDescriptor = { label: LABEL }

/** Lists the probes of the imprints' pages `kept.listed` names into its list, the draw's instance
 *  count with them, over `threads` threads. */
function listProbes(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  kept: RadiosityKept,
  threads: number,
) {
  const listing = listingOf(device)
  const { listed, listNames: names } = kept
  names[0] = listed.params
  names[1] = listed.tables
  names[2] = listed.depth
  names[3] = listed.normal
  names[4] = kept.args
  names[5] = listed.list
  names[6] = listed.view
  const pass = encoder.beginComputePass(LIST_PASS)
  pass.setPipeline(listing.pipeline(RADIOSITY_PROBES_LIST_ENTRY))
  pass.setBindGroup(0, listing.group(names, kept.listEntries))
  dispatchRows(pass, ceilDiv(threads, WORKGROUP_THREADS), 1, groupWidth(device.limits))
  pass.end()
}

/** The draw's pass, its attachments rewritten at each image: no descriptor made at a draw. */
const colourAttachment: GPURenderPassColorAttachment = {
  view: undefined as unknown as GPUTextureView,
  loadOp: 'load',
  storeOp: 'store',
}
const depthAttachment: GPURenderPassDepthStencilAttachment = {
  view: undefined as unknown as GPUTextureView,
  depthClearValue: DEPTH_CLEAR,
  depthLoadOp: 'clear',
  depthStoreOp: 'discard',
}
const DRAW_PASS: GPURenderPassDescriptor = {
  label: LABEL,
  colorAttachments: [colourAttachment],
  depthStencilAttachment: depthAttachment,
}

/** Draws the spheres `kept.drawn` names over `target` (`size` display pixels), tested against each other. */
function drawProbeSpheres(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  kept: RadiosityKept,
  target: GPUTextureView,
  size: readonly [number, number],
  draw: GPURenderPipeline,
) {
  const { uniform, args, drawn, drawNames: names } = kept
  colourAttachment.view = target
  depthAttachment.view = probeDepthOf(device, kept, size)
  const render = encoder.beginRenderPass(DRAW_PASS)
  colourAttachment.view = depthAttachment.view = undefined as unknown as GPUTextureView
  render.setPipeline(draw)
  names[0] = uniform.buffer
  names[1] = drawn.list
  names[2] = drawn.harmonics
  names[3] = drawn.sceneDepth
  // The tone's bindings stand while their buffers do (`visualizeTonemapBindings`).
  for (let k = 0; k < 4; k++) names[4 + k] = drawn.tone.resources[k]
  render.setBindGroup(
    0,
    kept.drawGroup(device, drawOf(device).layout, names, kept.drawEntries, LABEL),
  )
  render.drawIndirect(args, 0)
  render.end()
}

/** Writes the draw's words: the view, the spheres' radius, whether the probes off a surface are
 *  drawn, the exposure undone and the display's size. */
function writeSphereWords(
  rt: WebgpuPagesRuntime,
  { uniform }: RadiosityKept,
  viewProjection: ArrayLike<number>,
  size: readonly [number, number],
  view: SceneDebug,
) {
  const { f: words, u: uints } = uniform.words
  words.set(viewProjection, 0)
  // The radius is in centimetres, the spheres' unit is the metre.
  words[16] = view.radiosityProbeRadius / DISTANCE_FIELD_UNITS_PER_METRE
  uints[17] = view.radiosityProbesShowInvalid ? 1 : 0
  words[18] = 1 / cachedLightingPreExposureOf(rt)
  words[19] = 0
  words[20] = size[0]
  words[21] = size[1]
  uniform.send()
}

/** Draws the spheres `view` asks over `target` (`size` display pixels) seen through `viewProjection`; whether it did. Nothing made at an image whose
 *  resources stand. */
function encodeRadiosityProbes(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kept: RadiosityKept,
  encoder: GPUCommandEncoder,
  target: GPUTextureView,
  size: readonly [number, number],
  viewProjection: ArrayLike<number>,
  view: SceneDebug,
) {
  const atlas = rt.surfaceAtlas
  const resources = atlas?.lighting?.resources
  const atlases = atlas?.atlases
  const sceneDepth = rt.gpu.depthView
  const deferred = rt.gpu.deferred
  const tone = visualizeTonemapBindings(rt)
  // Nothing is drawn before the final lighting has been written once.
  if (!atlas?.settings.surfaceAtlasRadiosity || !resources || !atlases || !sceneDepth) return false
  if (!atlas.lighting?.begun) return false
  if (!deferred || !tone || !atlas.tables.buffer || !atlas.cache.pages.length) return false
  // Both swapped in, whatever the other answers: the view is drawn without the spheres until they land, no frame held.
  const listing = listingOf(device),
    { draw } = drawOf(device)
  const listLanded = listing.swapped(rt.run.gate),
    drawLanded = programSwapped(device, draw, rt.run.gate)
  if (!listLanded || !drawLanded) return false
  const { spacing } = shapeOf(
    atlas.settings,
    atlases.side,
    atlases.compressed,
    atlases.light,
    kept.shape,
  )
  const perPage = PAGE_SIZE / spacing
  const probes = Math.min(
    (atlases.side / spacing) ** 2,
    Math.floor(device.limits.maxStorageBufferBindingSize / 16),
  )
  const list = probeListOf(device, kept, probes)
  // The instance count and the words after it are cleared: no instance yet.
  encoder.clearBuffer(kept.args, 4)
  writeSphereWords(rt, kept, viewProjection, size, view)
  const { listed, drawn } = kept
  listed.params = resources.params
  listed.tables = atlas.tables.buffer
  listed.depth = atlases.physical.depth
  listed.normal = atlases.physical.normal
  listed.view = deferred.uniform
  listed.list = list
  listProbes(device, encoder, kept, atlas.cache.pages.length * perPage * perPage)
  drawn.list = list
  drawn.harmonics = resources.harmonics
  drawn.sceneDepth = sceneDepth
  drawn.tone = tone
  drawProbeSpheres(device, encoder, kept, target, size, draw.get()!)
  return true
}

/** What the spheres keep between images: the probes listed, the arguments of the draw, the uniform and the depth the spheres are tested against each other in. */
export function createRadiosityProbes(device: GPUDevice) {
  const uniform = uniformBlock(device, `${LABEL} uniform`, RADIOSITY_PROBES_DRAW_WORDS * 4)
  // The arguments: the vertices of a cube, which nothing changes, then the instance count the listing adds to and each image clears.
  const args = device.createBuffer({
    label: `${LABEL} arguments`,
    size: 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
    mappedAtCreation: true,
  })
  new Uint32Array(args.getMappedRange())[0] = RADIANCE_PROBE_VERTICES
  args.unmap()
  const listed = {} as Listed
  const drawn = {} as Drawn
  const kept: RadiosityKept = {
    uniform,
    args,
    drawGroup: createCachedGroup(),
    listed,
    listNames: [],
    // Listed where a name moved, of what the image names.
    listEntries: () => [
      { binding: 0, resource: { buffer: listed.params } },
      { binding: L.tables, resource: { buffer: listed.tables } },
      { binding: L.depth, resource: listed.depth },
      { binding: L.normal, resource: listed.normal },
      { binding: L.args, resource: { buffer: args } },
      { binding: L.list, resource: { buffer: listed.list } },
      { binding: L.view, resource: { buffer: listed.view } },
    ],
    drawn,
    drawNames: [],
    drawEntries: () => [
      { binding: D.draw, resource: { buffer: uniform.buffer } },
      { binding: D.list, resource: { buffer: drawn.list } },
      { binding: D.harmonics, resource: drawn.harmonics },
      { binding: D.depth, resource: drawn.sceneDepth },
      ...drawn.tone.resources.map((resource, at) => ({ binding: D.tone + at, resource })),
    ],
    shape: blankShape(),
  }
  return {
    /** Draws the spheres `view` asks over `target` (`encodeRadiosityProbes`); whether it did. */
    encode: (
      rt: WebgpuPagesRuntime,
      encoder: GPUCommandEncoder,
      target: GPUTextureView,
      size: readonly [number, number],
      viewProjection: ArrayLike<number>,
      view: SceneDebug,
    ) => encodeRadiosityProbes(rt, device, kept, encoder, target, size, viewProjection, view),
    /** Gives the buffers and the depth back, each retired on `on` — the device the owner holds
     *  now — with the image that may still name it, destroyed at once where it holds none. */
    dispose(on: GPUDevice | undefined) {
      retireOrDestroy(on, uniform.buffer)
      retireOrDestroy(on, args)
      retireOrDestroy(on, kept.list)
      retireOrDestroy(on, kept.depth?.texture)
      kept.list = kept.depth = undefined
    },
  }
}

/** The spheres at the radiosity probes (`createRadiosityProbes`). */
export type RadiosityProbes = ReturnType<typeof createRadiosityProbes>
