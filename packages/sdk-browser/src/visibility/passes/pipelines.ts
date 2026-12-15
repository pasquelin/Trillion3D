import { validationScope } from '../../gpu/core/errorScope.ts'
import {
  buildRenderPipeline,
  preparedLazyPipeline,
  type PreparedPipeline,
} from '../../lighting/deferred/fullscreen.ts'
import { variesVisibility, visVariantFragment } from '../../diagnostic/experiments/gpuGeometry.ts'
import { VIS_OWN_DEPTH_FRAGMENT, VIS_UNMASKED } from '../shader/visWgsl.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { NO_WPO, type WpoSet } from '../../materials/graph/wpoProgram.ts'
import { VIS_VOXEL_FRAGMENT, VIS_VOXEL_VERTEX, visVoxelShader } from '../shader/visVoxelWgsl.ts'
import { BIN_KIND, BIN_KINDS, type BinKind } from '../bins/contract.ts'
import type { DiagnosticGpuVariant } from '../../diagnostic/experiments/gpuVariant.ts'
import { sceneDepthState } from '../../scene/targetFormats.ts'
import { hardwareWorkLayout } from '../raster/bindings.ts'
import { hasWideAtomics } from '../../gpu/core/wideAtomics.ts'
import { DEPTH_COMPARE_OR_EQUAL } from '../../camera/depthConvention.ts'

/** What a refused voxel twin is named by (`refuse`). */
const VOXEL_TWIN_LABEL = 'Trillion3D visibility voxel twin'
/** A slot's face modes, in its bins' order (`CULL_BINS`): a mirrored placement draws in the bin
 *  of the side it shows (`visBin`), so no clockwise pipeline is made. */
const LAYER_CULLS: Array<[GPUCullMode, GPUFrontFace]> = [
  ['back', 'ccw'],
  ['none', 'ccw'],
  ['front', 'ccw'],
]
/** `run` under a validation scope; its pipelines compile off the thread, together. */
export async function scoped<T>(device: GPUDevice, run: () => Promise<T>): Promise<T> {
  const { value, error } = await validationScope(device, run)
  if (error) throw new Error(error.message)
  return value
}
/** The visibility raster's depth attachment on a device with the 64-bit atomic maximum, held
 *  read-only: no fragment is tested against it, the visibility write decides every pixel
 *  (`visWriteWgsl`), and the export writes the scene's depth (`../raster/export.ts`). A render pass
 *  needs one attachment; the raster writes none. */
const VIS_DEPTH: GPUDepthStencilState = sceneDepthState(false, 'always')
/** The same, on a device without it: the hardware raster draws each triangle once, into the scene's
 *  depth attachment, the nearer fragment kept by the hardware depth test — the engine's depth is
 *  reversed, the greater winning, a tie going to the later draw (`../../camera/depthConvention.ts`)
 *  — and its identifier into a colour attachment (`VIS_ID_TARGET`). */
const VIS_DEPTH_TESTED: GPUDepthStencilState = sceneDepthState(true, DEPTH_COMPARE_OR_EQUAL)
/** The identifiers' colour target of the hardware raster on a device without the 64-bit word. */
export const VIS_ID_TARGET: GPUColorTargetState = { format: 'r32uint' }

/**
 * A SESSION'S VISIBILITY RASTER as one of its preparations made it
 * (`createWebgpuVisibilityRasterPipelines`): the owner of its pipelines in the device's cache
 * (`cachedBuild`), which every session drawing the same module shares — so a module drawn again
 * compiles nothing —, let go once the session's next preparation swaps in (`releasePipelines`) or
 * the session closes, kept a while then for a session that opens on the same module
 * (`lingerPipelines`), so a module no session draws any more is no longer kept; and the twins of
 * each face mode's pipeline, by the kind of rows a slot holds (`BIN_KIND`). The pipeline itself is
 * the cutout slots':
 * - an opaque slot's: the same states and stages, its mask test compiled out (`VIS_UNMASKED`): it
 *   neither reads the page nor cuts; none under a diagnostic variant of the raster stage, which
 *   imposes its one stage on every draw;
 * - on a device without the 64-bit word, an opaque or a cutout slot's of coplanar layer 0 (past the
 *   kinds, `BIN_KINDS`): the same states, the stage that writes no depth (`VIS_OWN_DEPTH_FRAGMENT`)
 *   — a row of layer 0 has no coplanar units (`slotOf`), so the rasterizer's own depth stands for
 *   its key, within one unit in the last place —, which lets the GPU reject a hidden fragment
 *   before it runs. The cutout one only where no surface of the module moves its depth
 *   (`maskMovesDepth`), the module's every layer-0 cutout slot then writing its key: a
 *   `pixelDepthOffset` row draws in a cutout slot and writes its own;
 * - a voxel slot's: the same states, the voxel module's stages (`visVoxelShader`), which trace the
 *   bricks and write their depth; the one-sided pipelines alone have one — a voxel row draws by one
 *   side (`FLAG_BACK`) —, and every variant but the one that draws no fragment keeps it: a view
 *   shows the voxels' own shape, the x-ray view the boxes. Prepared off the frame
 *   (`PreparedPipeline`), its module — cut at the view's plane where the project switch is on
 *   (`Clipping`), moving a brick by the session's surfaces' offsets — made at its first compile,
 *   started the first time a frame holds a voxel row (`voxelTwinOf`): a scene without voxels
 *   compiles none. A face mode the session's last preparation drew voxels by has it made ahead,
 *   beside its own pipelines, so its rows never blink out at the swap.
 * A slot without its twin draws with the pipeline itself. The session's own, held in its state:
 * another session's twins are never ones it reads nor ones it resets, and none outlives it.
 */
export type VisRaster = { readonly twins: Map<GPURenderPipeline, Twins> }
/** A face mode's (`cull`) twins: by kind, and its voxel twin. */
type Twins = {
  readonly cull: string
  readonly kinds: readonly (GPURenderPipeline | undefined)[]
  readonly voxel?: PreparedPipeline<GPURenderPipeline>
}
/** `pipeline`'s twin of `kind` in `raster`, the drawn view's set (`drawnRaster`); for a slot whose
 *  rows carry no coplanar units (`ownDepth`: layer 0's, unless a lifted placement waits for its
 *  slots, `liftedOnLayerZero`, `walkSlots`), its own-depth one where made. */
export const twinOf = (
  raster: VisRaster | undefined,
  pipeline: GPURenderPipeline,
  kind: BinKind,
  ownDepth = false,
) => {
  const kinds = raster?.twins.get(pipeline)?.kinds
  return (ownDepth ? kinds?.[BIN_KINDS + kind] : undefined) ?? kinds?.[kind]
}
/** `pipeline`'s voxel twin in `raster`, the drawn view's set (`drawnRaster`), its compile started the first time it is
 *  asked, no frame waiting for it: none until it lands. */
export function voxelTwinOf(raster: VisRaster | undefined, pipeline: GPURenderPipeline) {
  const voxel = raster?.twins.get(pipeline)?.voxel
  return voxel?.start().ready ? voxel.get() : undefined
}
/** Whether `pipeline`'s voxel twin in `raster` is on its way: compiling, or refused but tried
 *  again — never one refused for good. */
export function voxelTwinComing(raster: VisRaster | undefined, pipeline: GPURenderPipeline) {
  const voxel = raster?.twins.get(pipeline)?.voxel
  return !!voxel && !voxel.ready && !voxel.unavailable
}
/** Whether the session's raster `shown` drew voxels by the face mode `cull`. */
function drewVoxels(shown: VisRaster | undefined, cull: string) {
  if (shown)
    for (const twins of shown.twins.values())
      if (twins.cull === cull && twins.voxel?.ready) return true
  return false
}

/** The kinds with an own-depth twin: the opaque one where a surface of the module moves its depth,
 *  both where none does. */
const OWN_DEPTH_OPAQUE: readonly BinKind[] = [BIN_KIND.OPAQUE],
  OWN_DEPTH_BOTH: readonly BinKind[] = [BIN_KIND.OPAQUE, BIN_KIND.CUTOUT]
/** What every visibility pipeline of one build shares. */
type VisBuild = {
  device: GPUDevice
  layout: GPUPipelineLayout
  module: GPUShaderModule
  fragment: ReturnType<typeof visVariantFragment>
  /** The fragment targets and the depth state of the device's write: none and the read-only depth
   *  with the 64-bit word, the identifiers and the hardware depth test without it. */
  targets: GPUColorTargetState[]
  depth: GPUDepthStencilState
  twins: boolean
  /** The kinds whose slots of coplanar layer 0 draw with the stage that writes no depth: the opaque
   *  one, and the cutout one where no surface of the module moves its depth; none with the 64-bit
   *  word, whose stage writes no depth, nor under a diagnostic variant. */
  ownDepth: readonly BinKind[]
  /** The voxel slots' module, made the first time one is asked; none under the variant that
   *  draws no fragment. */
  voxelModule?: () => GPUShaderModule
}
function visBuild(
  device: GPUDevice,
  module: GPUShaderModule,
  bindGroupLayout: GPUBindGroupLayout,
  variant?: DiagnosticGpuVariant,
  clipping?: Clipping,
  wpo: WpoSet = NO_WPO,
  depthMoves = false,
): VisBuild {
  const twins = !variesVisibility(variant),
    wide = hasWideAtomics(device)
  let voxel: GPUShaderModule | undefined
  const voxelModule = () =>
    (voxel ??= device.createShaderModule({ code: visVoxelShader(clipping, wpo, wide) }))
  return {
    ...{ device, module },
    layout: device.createPipelineLayout({
      bindGroupLayouts: wide ? [bindGroupLayout, hardwareWorkLayout(device)] : [bindGroupLayout],
    }),
    fragment: visVariantFragment(variant),
    targets: wide ? [] : [VIS_ID_TARGET],
    depth: wide ? VIS_DEPTH : VIS_DEPTH_TESTED,
    twins,
    ownDepth: !twins || wide ? [] : depthMoves ? OWN_DEPTH_OPAQUE : OWN_DEPTH_BOTH,
    voxelModule: visVariantFragment(variant).fragmentless ? undefined : voxelModule,
  }
}
/** A pipeline over `build`'s layout, targets and depth and the states `primitive`: the stages
 *  `vertex` and `fragment` of `module`, the fragment's overridable `constants` where it takes some. */
const visDescriptor = (
  build: VisBuild,
  module: GPUShaderModule,
  primitive: GPUPrimitiveState,
  vertex: string,
  fragment: string,
  constants?: Record<string, number>,
): GPURenderPipelineDescriptor => ({
  layout: build.layout,
  vertex: { module, entryPoint: vertex },
  fragment: {
    module,
    entryPoint: fragment,
    targets: build.targets,
    ...(constants && { constants }),
  },
  primitive,
  depthStencil: build.depth,
})

/** The pipeline of a face mode, both halves', and its twins (`VisRaster`), kept for `raster`. */
async function visPipeline(
  build: VisBuild,
  [cullMode, frontFace]: [GPUCullMode, GPUFrontFace],
  raster: VisRaster,
  shown: VisRaster | undefined,
) {
  const { device, module } = build
  const primitive: GPUPrimitiveState = { topology: 'triangle-list', cullMode, frontFace }
  const descriptor = (
    constants = build.fragment.constants,
    entryPoint = build.fragment.entryPoint,
  ) => visDescriptor(build, module, primitive, 'vis_vs', entryPoint, constants)
  const kindConstants = (kind: BinKind) => (kind === BIN_KIND.OPAQUE ? VIS_UNMASKED : undefined)
  const cull = `${cullMode} ${frontFace}`,
    voxelModule = cullMode === 'none' ? undefined : build.voxelModule
  const voxel =
    voxelModule &&
    preparedLazyPipeline(
      device,
      VOXEL_TWIN_LABEL,
      () => visDescriptor(build, voxelModule(), primitive, VIS_VOXEL_VERTEX, VIS_VOXEL_FRAGMENT),
      raster,
    )
  // Drawn by the session's last preparation: made ahead, beside the face mode's own pipelines.
  const ahead =
    voxel && drewVoxels(shown, cull) ? voxel.prepare().catch(() => undefined) : undefined
  const [pipeline, opaque, ...ownDepth] = await Promise.all([
    buildRenderPipeline(device, descriptor(), raster),
    build.twins && buildRenderPipeline(device, descriptor(VIS_UNMASKED), raster),
    ...build.ownDepth.map((kind) =>
      buildRenderPipeline(device, descriptor(kindConstants(kind), VIS_OWN_DEPTH_FRAGMENT), raster),
    ),
  ])
  await ahead
  const kinds: Array<GPURenderPipeline | undefined> = []
  if (opaque) kinds[BIN_KIND.OPAQUE] = opaque
  build.ownDepth.forEach((kind, i) => (kinds[BIN_KINDS + kind] = ownDepth[i]))
  raster.twins.set(pipeline, { cull, kinds, voxel })
  return pipeline
}

/** What a preparation of the raster's pipelines reads besides its module: the diagnostic
 *  `variant`; `clipping`, the way the module cuts at a view's plane (the voxel slots' module cuts
 *  the same way, and moves a brick by the offsets `wpo` holds); `depthMoves`, whether a surface of
 *  the module moves its depth (`maskMovesDepth`); `shown`, the session's raster its last
 *  preparation made: a face mode it drew voxels by has its voxel twin made ahead. */
export type RasterOptions = {
  variant?: DiagnosticGpuVariant
  clipping?: Clipping
  wpo?: WpoSet
  depthMoves?: boolean
  shown?: VisRaster
}

/** The visibility raster's pipelines: one per face mode, for both halves and every coplanar
 *  layer — a layer is the row's own depth units in the visibility write (`page.depthBias`), never
 *  a pipeline's —, and the session's raster that owns them and their twins (`VisRaster`). */
export function createWebgpuVisibilityRasterPipelines(
  device: GPUDevice,
  visModule: GPUShaderModule,
  bindGroupLayout: GPUBindGroupLayout,
  { variant, clipping, wpo = NO_WPO, depthMoves = false, shown }: RasterOptions = {},
) {
  return scoped(device, async () => {
    const build = visBuild(device, visModule, bindGroupLayout, variant, clipping, wpo, depthMoves)
    const raster: VisRaster = { twins: new Map() }
    const [back, none, front] = await Promise.all(
      LAYER_CULLS.map((cull) => visPipeline(build, cull, raster, shown)),
    )
    return { visPipelineBack: back, visPipelineNone: none, visPipelineFront: front, raster }
  })
}
