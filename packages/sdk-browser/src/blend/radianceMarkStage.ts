import {
  computeBufferEntry,
  computeStorageTextureEntry,
  computeUniformEntry,
} from '../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../gpu/core/oncePerDevice.ts'
import { grantsVertexTextures } from '../gpu/core/vertexTextures.ts'
import { blendLayoutEntries } from '../gpu/bind/blendBindEntries.ts'
import { BLEND_BINDINGS } from '../gpu/bind/bindLayout.ts'
import { hizDepthEntries } from '../visibility/hiz/gpu/pyramidTexture.ts'
import { TRANSLUCENT_MARK_BINDINGS } from '../lighting/bounce/pool/translucentMark.ts'
import { stageDescriptors, type FrontStagePipelines } from './stagePipelines.ts'
import { preparedPipeline, type PreparedPipeline } from '../lighting/deferred/fullscreen.ts'
import { cullOf } from './plan/planCull.ts'
import { BLEND_VIEW_SIZE } from './viewLayout.ts'
import { MARK_FORMAT } from '../lighting/translucency/layout.ts'
import {
  blendRadianceMarkShader,
  RADIANCE_MARK_DEPTH_BINDING,
  VOLUME_MARK_FRAME_BINDING,
  VOLUME_MARK_TEXTURE_BINDING,
} from './radianceMarkWgsl.ts'
import type { Clipping } from '../gpu/core/clipDistances.ts'
import type { SurfaceProgram } from '../materials/graph/surfaceProgram.ts'
import { NO_WPO, type WpoSet } from '../materials/graph/wpoProgram.ts'

/** The format of the depth the mark pass holds for its attachment alone: a pass needs one, and the pass tests and writes none. */
export const RADIANCE_MARK_TARGET_FORMAT: GPUTextureFormat = 'depth16unorm'

/** The blend group's bindings the mark stage reads: the geometry, the items' records, the view, the surfaces' records and the two atlases with
 *  their sampler, and the graph frame. The lights, shadows, fog and the layers' volumes are not read, so they are not in its layout. */
const MARK_BLEND_BINDINGS: ReadonlySet<number> = new Set([
  BLEND_BINDINGS.indices,
  BLEND_BINDINGS.positions,
  BLEND_BINDINGS.uvs,
  BLEND_BINDINGS.uniform,
  BLEND_BINDINGS.items,
  BLEND_BINDINGS.sampler,
  BLEND_BINDINGS.normals,
  BLEND_BINDINGS.planInstances,
  BLEND_BINDINGS.clusterSpans,
  BLEND_BINDINGS.material,
  BLEND_BINDINGS.frame,
  ...BLEND_BINDINGS.color.lanes,
  BLEND_BINDINGS.color.pages,
  ...BLEND_BINDINGS.data.lanes,
  BLEND_BINDINGS.data.pages,
])

/** Whether the blend group's entry `entry` is one the mark stage reads (`MARK_BLEND_BINDINGS`). */
export const readByRadianceMark = (entry: { binding: number }) =>
  MARK_BLEND_BINDINGS.has(entry.binding)

/** The first group's layout of the stages that draw the transparent runs and light nothing — the mark stage, the translucent object
 *  shadows' depth stage and the front stage (`frontStage.ts`) —, once a device: the blend group's entries they read, as the blend layout
 *  declares them (`blendLayoutEntries`), none of the others. Their fragment stage so holds two storage buffers of the eight and none of the
 *  four storage textures a device at WebGPU's defaults grants a stage, where the blend group's holds them all: a group of their own fits
 *  beside it (the mark's bitmap, the lit front layer's tile mask). */
export const radianceMarkBlendLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D translucent items',
    entries: blendLayoutEntries(BLEND_VIEW_SIZE, grantsVertexTextures(device)).filter(
      readByRadianceMark,
    ),
  }),
)

/** Whether a cull's compile is in flight (`PreparedPipeline.pending`): one function, so a read
 *  allocates nothing. */
const compiling = (cull: PreparedPipeline<GPURenderPipeline>) => cull.pending

/** A stage's three culls behind one envelope (`FrontStagePipelines`): `describe` is called once, at the first ask or prepare, and each
 *  descriptor is made a prepared pipeline; a rank picks its cull's. Nothing is described nor compiled before. Named `label` in the
 *  compile ledger where a pass swaps it in (`compiledOrSwapped`). */
export function stageOfCulls(
  device: GPUDevice,
  describe: () => GPURenderPipelineDescriptor[],
  label?: string,
): FrontStagePipelines {
  let culls: PreparedPipeline<GPURenderPipeline>[] | undefined
  const made = () =>
    (culls ??= describe().map((descriptor) => preparedPipeline(device, descriptor)))
  return {
    label,
    get ready() {
      return !!culls && culls.every((cull) => cull.ready)
    },
    get pending() {
      return !!culls && culls.some(compiling)
    },
    ask() {
      for (const cull of made()) cull.ask()
    },
    start() {
      for (const cull of made()) cull.start()
    },
    prepare: () => Promise.all(made().map((cull) => cull.prepare())),
    at: (rank) => made()[cullOf(rank)].get(),
  }
}

/** The mark group's layout (after the blend group's), once a device: the parameters and the levels' uniform, the bitmap the fragments mark,
 *  the depth pyramid, and the translucent light volume's frame and marks (`translucentLightVolumeMarkWgsl`), all seen by the fragment stage. */
export const radianceMarkLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D translucent radiance mark',
    entries: [
      computeUniformEntry(TRANSLUCENT_MARK_BINDINGS.params, {}, GPUShaderStage.FRAGMENT),
      computeUniformEntry(TRANSLUCENT_MARK_BINDINGS.grid, {}, GPUShaderStage.FRAGMENT),
      computeBufferEntry(TRANSLUCENT_MARK_BINDINGS.marks, 'storage', GPUShaderStage.FRAGMENT),
      ...hizDepthEntries(RADIANCE_MARK_DEPTH_BINDING, GPUShaderStage.FRAGMENT),
      computeUniformEntry(VOLUME_MARK_FRAME_BINDING, {}, GPUShaderStage.FRAGMENT),
      computeStorageTextureEntry(
        VOLUME_MARK_TEXTURE_BINDING,
        MARK_FORMAT,
        'write-only',
        '3d',
        GPUShaderStage.FRAGMENT,
      ),
    ],
  }),
)

/** The radiance mark stage's pipelines of a device's blend layout (`radianceMarkWgsl.ts`): three culls on the group of what it reads of the blend's (`radianceMarkBlendLayout`) then the mark's,
 *  no colour, and the dummy depth attachment's format, never tested nor written. Described and compiled at the first ask, a frame's that
 *  marks. `clipping`, `graphs` and `offsets` are the blend programs' (`createFrontStages`). */
export function createRadianceMarkStage(
  device: GPUDevice,
  clipping?: Clipping,
  graphs: readonly SurfaceProgram[] = [],
  offsets: WpoSet = NO_WPO,
): FrontStagePipelines {
  return stageOfCulls(device, () => {
    const module = device.createShaderModule({
      label: 'Trillion3D translucent radiance mark',
      code: blendRadianceMarkShader(clipping, graphs, offsets),
    })
    const fragment = { module, entryPoint: 'fsRadianceMark', targets: [] }
    return stageDescriptors(
      device,
      module,
      radianceMarkBlendLayout(device),
      fragment,
      false,
      [radianceMarkLayout(device)],
      { format: RADIANCE_MARK_TARGET_FORMAT, depthCompare: 'always' },
    )
  })
}

/** Prepare's compile of the mark stage, where the settings mark the probe cache from the translucent surfaces (`marks`) and the scene has any
 *  (`items`), off the frame as the front stage's is (`prepareFrontStage`); none else, and a refusal leaves the mark asked at its first frame. */
export const prepareRadianceMarkStage = (
  stage: FrontStagePipelines,
  items: readonly unknown[],
  marks: boolean,
) => (marks && items.length ? stage.prepare().catch(() => undefined) : undefined)
