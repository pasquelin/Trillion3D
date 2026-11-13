import { validationScope } from '../../gpu/core/errorScope.ts'
import { buildRenderPipeline } from '../../lighting/deferred/fullscreen.ts'
import { variesVisibility, visVariantFragment } from '../../diagnostic/experiments/gpuGeometry.ts'
import { VIS_OWN_DEPTH_FRAGMENT, VIS_UNMASKED } from '../shader/visWgsl.ts'
import type { Clipping } from '../../gpu/core/clipDistances.ts'
import { NO_WPO, type WpoSet } from '../../materials/graph/wpoProgram.ts'
import { VIS_VOXEL_FRAGMENT, VIS_VOXEL_VERTEX, visVoxelShader } from '../shader/visVoxelWgsl.ts'
import { BIN_KIND, BIN_KINDS, type BinKind } from '../bins/contract.ts'
import type { DiagnosticGpuVariant } from '../../diagnostic/experiments/gpuVariant.ts'
import { DEPTH_FORMAT } from '../../scene/targetFormats.ts'
import { hardwareWorkLayout } from '../raster/bindings.ts'
import { hasWideAtomics } from '../../gpu/core/wideAtomics.ts'
import { DEPTH_COMPARE_OR_EQUAL } from '../../camera/depthConvention.ts'
import { log } from '../../diagnostic/events/log.ts'
import { deviceLost } from '../../gpu/core/deviceOwners.ts'
import { sessionReleased } from '../../gpu/core/sessionHandle.ts'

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
const VIS_DEPTH: GPUDepthStencilState = {
  format: DEPTH_FORMAT,
  depthWriteEnabled: false,
  depthCompare: 'always',
}
/** The same, on a device without it: the hardware raster draws each triangle once, into the scene's
 *  depth attachment, the nearer fragment kept by the hardware depth test — the engine's depth is
 *  reversed, the greater winning, a tie going to the later draw (`../../camera/depthConvention.ts`)
 *  — and its identifier into a colour attachment (`VIS_ID_TARGET`). */
const VIS_DEPTH_TESTED: GPUDepthStencilState = {
  format: DEPTH_FORMAT,
  depthWriteEnabled: true,
  depthCompare: DEPTH_COMPARE_OR_EQUAL,
}
/** The identifiers' colour target of the hardware raster on a device without the 64-bit word. */
export const VIS_ID_TARGET: GPUColorTargetState = { format: 'r32uint' }

/**
 * Each pipeline's twins, by the kind of rows a slot holds (`BIN_KIND`), keyed by the pipeline
 * itself, so a twin follows its pipeline wherever it is replaced or dropped. The pipeline itself is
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
 *   `pixelDepthOffset` row draws in a cutout slot and writes its own.
 * A slot without its twin draws with the pipeline itself. A voxel slot's twin is a session's own
 * (`VoxelTwins`).
 */
const twins = new WeakMap<GPURenderPipeline, Array<GPURenderPipeline | undefined>>()
/** `pipeline`'s twin of `kind`, on coplanar layer 0 (`firstLayer`) its own-depth one where made. */
export const twinOf = (pipeline: GPURenderPipeline, kind: BinKind, firstLayer = false) => {
  const held = twins.get(pipeline)
  return (firstLayer ? held?.[BIN_KINDS + kind] : undefined) ?? held?.[kind]
}
/**
 * A session's voxel twins, by the pipeline each twins: the same states, the voxel module's stages
 * (`visVoxelShader`), which trace the bricks and write their depth; the one-sided pipelines alone
 * have one — a voxel row draws by one side (`FLAG_BACK`) —, and every variant but the one that draws
 * no fragment keeps it: a view shows the voxels' own shape, the x-ray view the boxes. Its recipe is
 * compiled — its module cutting at the view's plane where the project switch is on (`Clipping`),
 * moving a brick by the session's surfaces' offsets — the first time a frame holds a voxel row
 * (`askVoxelTwin`): a scene without voxels compiles none.
 *
 * The session's own, held in its state and made anew at each of its preparations, where the
 * pipeline is the device's, which every session drawing the same module shares: another session's
 * twin is never one it reads nor one it resets, and a compile that lands after a new preparation
 * lands in the one that asked it; and none outlives the session, where a table of the module's held
 * the last session to build it, and its world, as long as the device. A session that drew voxels
 * by a face mode has the twin of its next preparation made ahead, before its pipelines swap in, so
 * its rows never blink out; the others land after their first ask, counted (`landed`): the slot
 * walk is keyed on the twins and that count (`drawVis`).
 */
export type VoxelTwins = { readonly of: Map<GPURenderPipeline, VoxelTwin>; landed: number }
/** A voxel twin of a face mode (`cull`): its recipe until it is asked, the pipeline once landed. */
type VoxelTwin = {
  readonly cull: string
  recipe?: () => Promise<GPURenderPipeline>
  made?: GPURenderPipeline
}
/** `pipeline`'s voxel twin of the session of `voxels`, its compile started the first time it asks
 *  it: none until it lands. */
export function askVoxelTwin(voxels: VoxelTwins | undefined, pipeline: GPURenderPipeline) {
  const twin = voxels?.of.get(pipeline)
  const recipe = twin?.recipe
  if (!recipe) return twin?.made
  twin.recipe = undefined
  recipe().then(
    (voxel) => {
      twin.made = voxel
      voxels!.landed++
    },
    () => undefined,
  )
  return undefined
}
/** Whether the session's twins `shown` drew voxels by the face mode `cull`. */
const drewVoxels = (shown: VoxelTwins | undefined, cull: string) =>
  !!shown && [...shown.of.values()].some((twin) => twin.cull === cull && twin.made)
/** `build`'s voxel twin over `primitive`, its module made at the first: a compile the device
 *  refuses is said, and the slot stays undrawn — not one a lost device or a closed session cut. */
const voxelRecipe =
  (build: VisBuild, module: () => GPUShaderModule, primitive: GPUPrimitiveState) => async () => {
    try {
      return await voxelPipeline(build, module(), primitive)
    } catch (error) {
      if (!deviceLost(build.device) && !sessionReleased(build.device))
        log.warn('Visibility voxel twin refused: its voxel rows stay undrawn', error)
      throw error
    }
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
/** A pipeline's voxel twin over `build`'s layout and the states `primitive`: the voxel module's
 *  stages `module`. */
function voxelPipeline(build: VisBuild, module: GPUShaderModule, primitive: GPUPrimitiveState) {
  return buildRenderPipeline(build.device, {
    layout: build.layout,
    vertex: { module, entryPoint: VIS_VOXEL_VERTEX },
    fragment: { module, entryPoint: VIS_VOXEL_FRAGMENT, targets: build.targets },
    primitive,
    depthStencil: build.depth,
  })
}

/** The pipeline of a face mode, both halves', and its twins (above). */
async function visPipeline(
  build: VisBuild,
  [cullMode, frontFace]: [GPUCullMode, GPUFrontFace],
  voxels: VoxelTwins,
  shown: VoxelTwins | undefined,
) {
  const { device, layout, module } = build
  const primitive: GPUPrimitiveState = { topology: 'triangle-list', cullMode, frontFace }
  const descriptor = (
    constants = build.fragment.constants,
    entryPoint = build.fragment.entryPoint,
  ): GPURenderPipelineDescriptor => ({
    layout,
    vertex: { module, entryPoint: 'vis_vs' },
    fragment: { module, entryPoint, targets: build.targets, ...(constants && { constants }) },
    primitive,
    depthStencil: build.depth,
  })
  const kindConstants = (kind: BinKind) => (kind === BIN_KIND.OPAQUE ? VIS_UNMASKED : undefined)
  const [pipeline, opaque, ...ownDepth] = await Promise.all([
    buildRenderPipeline(device, descriptor()),
    build.twins && buildRenderPipeline(device, descriptor(VIS_UNMASKED)),
    ...build.ownDepth.map((kind) =>
      buildRenderPipeline(device, descriptor(kindConstants(kind), VIS_OWN_DEPTH_FRAGMENT)),
    ),
  ])
  const held: Array<GPURenderPipeline | undefined> = []
  if (opaque) held[BIN_KIND.OPAQUE] = opaque
  build.ownDepth.forEach((kind, i) => (held[BIN_KINDS + kind] = ownDepth[i]))
  twins.set(pipeline, held)
  const voxelModule = cullMode === 'none' ? undefined : build.voxelModule
  if (voxelModule) {
    const cull = `${cullMode} ${frontFace}`
    const twin: VoxelTwin = { cull, recipe: voxelRecipe(build, voxelModule, primitive) }
    voxels.of.set(pipeline, twin)
    // Drawn by the session's last preparation: made ahead, before the swap.
    if (drewVoxels(shown, cull)) {
      twin.recipe = undefined
      twin.made = await voxelRecipe(build, voxelModule, primitive)().catch(() => undefined)
    }
  }
  return pipeline
}

/** The visibility raster's pipelines: one per face mode, for both halves and every coplanar
 *  layer — a layer is the row's own depth units in the visibility write
 *  (`page.depthBias`), never a pipeline's. `clipping`, the way `visModule` cuts at a view's plane
 *  (the voxel slots' module cuts the same way, and moves a brick by the offsets `wpo` holds);
 *  `depthMoves`, whether a surface of `visModule` moves its depth (`maskMovesDepth`); `shown`, the
 *  voxel twins of the session's last preparation: a face mode they drew voxels by has its twin
 *  made ahead. */
export function createWebgpuVisibilityRasterPipelines(
  device: GPUDevice,
  visModule: GPUShaderModule,
  bindGroupLayout: GPUBindGroupLayout,
  variant?: DiagnosticGpuVariant,
  clipping?: Clipping,
  wpo: WpoSet = NO_WPO,
  depthMoves = false,
  shown?: VoxelTwins,
) {
  return scoped(device, async () => {
    const build = visBuild(device, visModule, bindGroupLayout, variant, clipping, wpo, depthMoves)
    const voxelTwins: VoxelTwins = { of: new Map(), landed: 0 }
    const [back, none, front] = await Promise.all(
      LAYER_CULLS.map((cull) => visPipeline(build, cull, voxelTwins, shown)),
    )
    return { visPipelineBack: back, visPipelineNone: none, visPipelineFront: front, voxelTwins }
  })
}
