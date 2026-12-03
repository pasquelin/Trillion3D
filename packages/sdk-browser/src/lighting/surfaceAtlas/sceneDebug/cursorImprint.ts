import { directUpdateTiles } from '../../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { computeBufferEntry } from '../../../gpu/core/computeBindings.ts'
import { uniformBlock } from '../../../gpu/core/uniformBlock.ts'
import { startedComputeStages } from '../../../gpu/core/computeStages.ts'
import { createCachedGroup } from '../../../gpu/bind/cachedGroup.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { hasFloat32Filterable } from '../../../gpu/core/float32Filterable.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { retireOrDestroy } from '../../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { DISPLAY_FORMAT } from '../../../scene/targetFormats.ts'
import { preparedPipeline } from '../../deferred/fullscreen.ts'
import {
  surfaceHitImprintsEntries,
  surfaceHitImprintsLayoutEntries,
  surfaceHitEntries,
  surfaceHitLayoutEntries,
} from '../hitWgsl.ts'
import { surfaceHitReads } from '../frame.ts'
import { surfaceAtlasLightOf } from '../light.ts'
import { VISUALIZE_MODE } from '../visualizeModes.ts'
import type { SceneDebug } from './views.ts'
import type { GpuLines } from './gpuLines.ts'
import { visualizeTonemapBindings, type VisualizeTonemapBindings } from './visualizeTonemap.ts'
import { sceneKernelKey, sceneKernelOf } from './sceneVisualizeWgsl.ts'
import { toneReadEntries } from '../../toneLutRead.ts'
import {
  CURSOR_IMPRINT_BINDINGS as B,
  CURSOR_IMPRINT_FOUND_WORDS,
  CURSOR_IMPRINT_PREVIEW,
  CURSOR_IMPRINT_PREVIEW_BINDINGS as P,
  CURSOR_IMPRINT_QUERY_WORDS,
  cursorImprintHit,
  cursorImprintPreviewHit,
  cursorImprintPreviewWgsl,
  cursorImprintWgsl,
} from './cursorImprintWgsl.ts'

/**
 * THE IMPRINT UNDER THE CURSOR over the image (`cursorImprintWgsl.ts`): the kernels that find it and append the boxes of the imprints and tiles, and the preview of its layer drawn at the
 * bottom left of the display. The layer `surfaceAtlasCursorImprintLayer` names (0 the albedo, 1 the normal, 2 the emission, 3 the direct light, 4 the indirect light) is one of the cache's
 * layer modes (`visualizeModes.ts`).
 */

const LABEL = 'Trillion3D debug cursor imprint'
const LAYER_MODES = [
  VISUALIZE_MODE.albedo,
  VISUALIZE_MODE.normals,
  VISUALIZE_MODE.emissive,
  VISUALIZE_MODE.directLighting,
  VISUALIZE_MODE.indirectLighting,
] as const
const WORKGROUP = 64
/** The found words of a view with no cursor: no imprint. */
const NO_IMPRINT = new Uint32Array(CURSOR_IMPRINT_FOUND_WORDS).fill(0xffffffff)

/** The pick and outlines kernels for a device and the format the light is stored in. */
const pickOf = oncePerDeviceKey((device: GPUDevice, light: string) => {
  const format = light as LightAtlasFormat
  const filterableMip = hasFloat32Filterable(device.features)
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      computeBufferEntry(B.query, 'uniform'),
      computeBufferEntry(B.found, 'storage'),
      computeBufferEntry(B.view, 'uniform'),
      computeBufferEntry(B.params, 'uniform'),
      computeBufferEntry(B.context, 'read-only-storage'),
      computeBufferEntry(B.lines, 'storage'),
      computeBufferEntry(B.count, 'storage'),
      ...surfaceHitLayoutEntries(cursorImprintHit(), format, filterableMip),
    ],
  })
  const stages = startedComputeStages(
    device,
    LABEL,
    device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    device.createShaderModule({ label: LABEL, code: cursorImprintWgsl(format, filterableMip) }),
    ['debugCursorImprint', 'debugImprintOutlines'] as const,
  )
  return { layout, stages }
})

/** The preview's layout and pipeline for the format the light is stored in, the layer mode and
 *  whether its layer is compressed, by their key (`sceneKernelKey`). */
const previewOf = oncePerDeviceKey((device: GPUDevice, key: number) => {
  const { light, mode, compressed: packed } = sceneKernelOf(key)
  const hit = cursorImprintPreviewHit(mode, packed)
  const FRAGMENT = GPUShaderStage.FRAGMENT
  const layout = device.createBindGroupLayout({
    label: `${LABEL} preview`,
    entries: [
      computeBufferEntry(P.query, 'uniform', FRAGMENT),
      computeBufferEntry(P.found, 'read-only-storage', FRAGMENT),
      computeBufferEntry(P.tone, 'uniform', FRAGMENT),
      ...toneReadEntries(P.tone + 1, FRAGMENT),
      ...surfaceHitImprintsLayoutEntries(hit, light).map((entry) => ({
        ...entry,
        visibility: entry.visibility | FRAGMENT,
      })),
    ],
  })
  const module = device.createShaderModule({
    label: `${LABEL} preview`,
    code: cursorImprintPreviewWgsl(light, mode, hit.compressed === true),
  })
  return {
    layout,
    hit,
    draw: preparedPipeline(device, {
      label: `${LABEL} preview`,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'fullscreen' },
      fragment: {
        module,
        entryPoint: 'cursorImprintPreviewFs',
        targets: [{ format: DISPLAY_FORMAT }],
      },
      primitive: { topology: 'triangle-list' },
    }).ask(),
  }
})

/** What the pick binds besides the view's own this image: the deferred view's uniform, the
 *  update's context, the lines and the surface atlas's reads. */
interface Picked {
  uniform: GPUBuffer
  context: { readonly params: GPUBuffer; readonly context: GPUBuffer }
  lines: GpuLines
  readonly reads: ReturnType<typeof surfaceHitReads>
}

/** What the preview of an imprint's layer draws with this image: the pipeline made for it and the
 *  composition's table. */
interface Previewed {
  made: ReturnType<typeof previewOf>
  tone: VisualizeTonemapBindings
}

/** What the imprint view keeps between images (`createCursorImprint`): the query's uniform, the found
 *  words, whether they hold no imprint since the cursor went off (the pick rewrites them while it is
 *  on), and the groups the pick and the preview bind, with what they read this image and the names
 *  of their groups, rewritten in place, and the entries their groups are made of where a name moved. */
interface ImprintKept {
  readonly query: ReturnType<typeof uniformBlock>
  readonly found: GPUBuffer
  emptied: boolean
  readonly pickGroup: ReturnType<typeof createCachedGroup>
  readonly previewGroup: ReturnType<typeof createCachedGroup>
  readonly picked: Picked
  readonly pickNames: unknown[]
  readonly pickEntries: () => GPUBindGroupEntry[]
  readonly previewed: Previewed
  readonly previewNames: unknown[]
  readonly previewEntries: () => GPUBindGroupEntry[]
}

/** The passes of the view: their descriptors, the preview's attachment rewritten at each image. */
const PICK_PASS: GPUComputePassDescriptor = { label: LABEL }
const previewAttachment: GPURenderPassColorAttachment = {
  view: undefined as unknown as GPUTextureView,
  loadOp: 'load',
  storeOp: 'store',
}
const PREVIEW_PASS: GPURenderPassDescriptor = {
  label: `${LABEL} preview`,
  colorAttachments: [previewAttachment],
}

/** Draws the preview of the imprint's layer `kept.previewed` names, with `draw`, over the bottom left
 *  of `target` (`size` pixels). */
function drawImprintPreview(
  device: GPUDevice,
  kept: ImprintKept,
  encoder: GPUCommandEncoder,
  target: GPUTextureView,
  size: readonly [number, number],
  draw: GPURenderPipeline,
) {
  const { query, found, previewed, previewNames: names } = kept
  previewAttachment.view = target
  const pass = encoder.beginRenderPass(PREVIEW_PASS)
  previewAttachment.view = undefined as unknown as GPUTextureView
  pass.setViewport(
    0,
    Math.max(0, size[1] - CURSOR_IMPRINT_PREVIEW),
    Math.min(CURSOR_IMPRINT_PREVIEW, size[0]),
    Math.min(CURSOR_IMPRINT_PREVIEW, size[1]),
    0,
    1,
  )
  pass.setScissorRect(
    0,
    Math.max(0, size[1] - CURSOR_IMPRINT_PREVIEW),
    Math.min(CURSOR_IMPRINT_PREVIEW, size[0]),
    Math.min(CURSOR_IMPRINT_PREVIEW, size[1]),
  )
  pass.setPipeline(draw)
  names[0] = query.buffer
  names[1] = found
  for (let k = 0; k < 4; k++) names[2 + k] = previewed.tone.resources[k]
  names[6] = kept.picked.reads.hit
  const preview = kept.previewGroup(
    device,
    previewed.made.layout,
    names,
    kept.previewEntries,
    PREVIEW_PASS.label,
  )
  pass.setBindGroup(0, preview)
  pass.draw(3)
  pass.end()
}

/** Finds the imprint under the cursor (where `cursorOn`) and appends the boxes the view asks to the
 *  lines `kept.picked` names, with the pick's kernels `kernels`, over `tiles` tiles. */
function pickImprint(
  device: GPUDevice,
  kept: ImprintKept,
  encoder: GPUCommandEncoder,
  kernels: ReturnType<typeof pickOf>,
  cursorOn: boolean,
  tiles: number,
) {
  const { query, found, picked: inputs, pickNames: names } = kept
  names[0] = query.buffer
  names[1] = found
  names[2] = inputs.uniform
  names[3] = inputs.context.params
  names[4] = inputs.context.context
  names[5] = inputs.lines.lines
  names[6] = inputs.lines.count
  names[7] = inputs.reads.field
  names[8] = inputs.reads.hit
  const picked = kept.pickGroup(device, kernels.layout, names, kept.pickEntries, LABEL)
  if (cursorOn) kept.emptied = false
  else if (!kept.emptied) {
    device.queue.writeBuffer(found, 0, NO_IMPRINT)
    kept.emptied = true
  }
  const pass = encoder.beginComputePass(PICK_PASS)
  pass.setBindGroup(0, picked)
  if (cursorOn) {
    pass.setPipeline(kernels.stages.pipelineOf('debugCursorImprint'))
    pass.dispatchWorkgroups(1)
  }
  pass.setPipeline(kernels.stages.pipelineOf('debugImprintOutlines'))
  pass.dispatchWorkgroups(ceilDiv(tiles, WORKGROUP))
  pass.end()
}

/** Finds the imprint under `cursor` and appends the boxes `view` asks to `lines`, then draws the preview of its layer over `target`; false where the cache had nothing to read yet.
 *  Nothing made at an image whose resources stand. */
function encodeCursorImprint(
  device: GPUDevice,
  kept: ImprintKept,
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  lines: GpuLines,
  target: GPUTextureView,
  size: readonly [number, number],
  cursor: readonly [number, number],
  view: SceneDebug,
): boolean {
  const surface = rt.surfaceAtlas
  const context = surface?.lighting?.resources
  const deferred = rt.gpu.deferred
  if (!surface?.atlases || !context || !deferred) return false
  const light = surfaceAtlasLightOf(rt, device)
  const kernels = pickOf(device, light)
  if (!kernels.stages.swapped(rt.run.gate)) return false
  const { picked } = kept
  surfaceHitReads(rt, device, picked.reads, light)
  const cursorOn = view.cursorImprint
  // The preview needs the composition's table and its pipeline; the boxes need neither.
  const tone = cursorOn ? visualizeTonemapBindings(rt) : undefined
  const mode = LAYER_MODES[view.cursorImprintLayer] ?? VISUALIZE_MODE.directLighting
  // Only the emission's layer reads the compressed store.
  const packed = mode === VISUALIZE_MODE.emissive && !!surface.atlases.compressed
  const made = tone ? previewOf(device, sceneKernelKey(light, mode, false, packed)) : undefined
  const draw = made?.draw.get()
  const { f: floats, u: uints } = kept.query.words
  floats[0] = cursorOn ? cursor[0] : -1
  floats[1] = cursorOn ? cursor[1] : -1
  floats[2] = size[0]
  floats[3] = size[1]
  uints[4] = view.viewImprints ? 1 : 0
  uints[5] = view.viewTiles ? 1 : 0
  uints[6] = tone?.baked ? 1 : 0
  uints[7] = draw ? 1 : 0
  kept.query.send()
  picked.uniform = deferred.uniform
  picked.context = context
  picked.lines = lines
  const tiles = directUpdateTiles(surface.settings, surface.atlases.side)
  pickImprint(device, kept, encoder, kernels, cursorOn, tiles)
  if (made && draw && tone) {
    kept.previewed.made = made
    kept.previewed.tone = tone
    drawImprintPreview(device, kept, encoder, target, size, draw)
  }
  return true
}

/** What the imprint view keeps between images: the query's uniform and the found words, made at the first image the view is shown. */
export function createCursorImprint(device: GPUDevice) {
  const query = uniformBlock(device, `${LABEL} query`, CURSOR_IMPRINT_QUERY_WORDS * 4)
  const found = device.createBuffer({
    label: `${LABEL} found`,
    size: CURSOR_IMPRINT_FOUND_WORDS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const picked = { reads: {} } as Picked
  const previewed = {} as Previewed
  const kept: ImprintKept = {
    query,
    found,
    emptied: false,
    pickGroup: createCachedGroup(),
    previewGroup: createCachedGroup(),
    picked,
    pickNames: [],
    // Listed where a name moved, of what the image names.
    pickEntries: () => [
      { binding: B.query, resource: { buffer: query.buffer } },
      { binding: B.found, resource: { buffer: found } },
      { binding: B.view, resource: { buffer: picked.uniform } },
      { binding: B.params, resource: { buffer: picked.context.params } },
      { binding: B.context, resource: { buffer: picked.context.context } },
      { binding: B.lines, resource: { buffer: picked.lines.lines } },
      { binding: B.count, resource: { buffer: picked.lines.count } },
      ...surfaceHitEntries(cursorImprintHit(), picked.reads.field, picked.reads.hit),
    ],
    previewed,
    previewNames: [],
    previewEntries: () => [
      { binding: P.query, resource: { buffer: query.buffer } },
      { binding: P.found, resource: { buffer: found } },
      ...previewed.tone.resources.map((resource, k) => ({ binding: P.tone + k, resource })),
      ...surfaceHitImprintsEntries(previewed.made.hit, picked.reads.hit),
    ],
  }
  return {
    /** Finds the imprint under `cursor`, appends its boxes and draws its preview (`encodeCursorImprint`). */
    encode: (
      rt: WebgpuPagesRuntime,
      encoder: GPUCommandEncoder,
      lines: GpuLines,
      target: GPUTextureView,
      size: readonly [number, number],
      cursor: readonly [number, number],
      view: SceneDebug,
    ): boolean => encodeCursorImprint(device, kept, rt, encoder, lines, target, size, cursor, view),
    /** Gives the query and the found words back, each retired on `on` — the device the owner holds
     *  now — with the image that may still name it, destroyed at once where it holds none. */
    dispose(on: GPUDevice | undefined) {
      retireOrDestroy(on, query.buffer)
      retireOrDestroy(on, found)
    },
  }
}

/** The imprint view's state (`createCursorImprint`). */
export type CursorImprint = ReturnType<typeof createCursorImprint>
