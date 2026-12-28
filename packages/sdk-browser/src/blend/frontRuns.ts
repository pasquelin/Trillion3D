// The transparents' front pass's render passes (`frontPass.ts`): the runs drawn into the front layer's targets through the front
// stage's set, the water's apart where its surface is cut, the lit layer in two passes on a device that holds fewer colour bytes a
// sample than its targets take.
import { FRONT_OUTPUTS, type FrontLayer } from '../lighting/reflections/frontLayer.ts'
import { FRONT_TILE_GROUP, type FrontTiles } from '../lighting/reflections/frontTiles.ts'
import { colorBytesPerSample } from '../gpu/core/colorBytes.ts'
import type { FrontStagePipelines, RankedPipelines } from './stagePipelines.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { drawBlendRuns, type BlendRuns } from './draw.ts'
import { frameRecord } from '../frame/frameRecord.ts'
import { RIPPLE_GROUP, WATER_GROUP, waterTableGroup } from '../modules/water/engine.ts'
import { emptyGroup } from './transmission/distortionGroups.ts'
import { REFLECTION_GROUP } from '../lighting/rays/view/viewLayout.ts'

/** The front pass's runs (`BlendRuns`), rewritten by each pass — a frame allocates none — and put
 *  back at a session's close (`frameRecord`), so the group a pass drew on names no closed
 *  session: no reflection read, near to far — the depth it writes rejects early what lies behind
 *  —, on the items group (`blendItemsGroup`), which the front stages' layout holds; the water's
 *  with the others, or apart where its surface is cut. */
const frontRuns: BlendRuns = frameRecord({ reflected: false, nearFirst: true })

/** What the front pass's render passes draw with: the front stage's set — its second pass's (`base`) where the device draws the lit
 *  layer in two — and the water's cut one where the programs cut its surface, the lit tiles' mask where the layer is lit, the items
 *  group (`blendItemsGroup`). */
export type FrontRunsWith = {
  set: FrontStagePipelines
  cutSet: FrontStagePipelines | undefined
  tiles: FrontTiles | undefined
  group: GPUBindGroup
  /** The group of the water's fine ripples, where the programs hold them. */
  ripples?: GPUBindGroup
}

/**
 * The front pass's render passes over the layer `front`, the first into `descriptor` (`FrontLayer.begin`): one where the device
 * holds the layer's targets in one. Where it draws the lit layer in two (`set.base`, chosen once with the stages, `frontStage.ts`),
 * the base colour's after it (`FrontLayer.basePass()`), over the same runs in the same order — the same fragment kept at each pixel,
 * the same image —, said once a session (`front-layer-split`).
 */
export function encodeFrontRuns(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  front: FrontLayer,
  descriptor: GPURenderPassDescriptor,
  runs: FrontRunsWith,
) {
  drawFrontRuns(rt, device, encoder.beginRenderPass(descriptor), runs, runs.set, runs.cutSet)
  const { base } = runs.set
  if (!base) return
  sayFrontSplit(rt, device)
  const second = encoder.beginRenderPass(front.basePass())
  drawFrontRuns(rt, device, second, runs, base, runs.cutSet?.base)
}

/** The runs drawn into `pass` through `set`, the water's apart through `cutSet` where the programs cut its surface, on the items
 *  group and the lit tiles' mask of `runs`, then the pass ended: the one sequence each pass of a split layer repeats. */
function drawFrontRuns(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  pass: GPURenderPassEncoder,
  { tiles, group, ripples }: FrontRunsWith,
  set: RankedPipelines,
  cutSet: RankedPipelines | undefined,
) {
  if (tiles) pass.setBindGroup(FRONT_TILE_GROUP, tiles.maskGroup)
  pass.setViewport(0, 0, rt.gpu.targetSize[0], rt.gpu.targetSize[1], 0, 1)
  // The fine ripples of the water, which every set of the programs that hold them binds, an empty group at each place before.
  if (ripples) {
    pass.setBindGroup(WATER_GROUP, emptyGroup(device))
    pass.setBindGroup(RIPPLE_GROUP, ripples)
  }
  // The reflection's place holds nothing here, as it does in the water's depth pass.
  if (!tiles && (ripples || cutSet)) pass.setBindGroup(REFLECTION_GROUP, emptyGroup(device))
  frontRuns.group = group
  frontRuns.water = cutSet ? undefined : 'with'
  rt.run.gpuDrawCalls += drawBlendRuns(rt, device, pass, set, frontRuns)
  if (cutSet) {
    pass.setBindGroup(WATER_GROUP, waterTableGroup(rt, device))
    frontRuns.water = 'only'
    rt.run.gpuDrawCalls += drawBlendRuns(rt, device, pass, cutSet, frontRuns)
  }
  pass.end()
}

/** The sessions told that their device draws the lit layer in two passes: once each. */
const splitSaid = new WeakSet<WebgpuPagesRuntime>()

/** Says once a session that its device draws the lit front layer in two passes (`front-layer-split`): the same image, a second pass
 *  over the transparent runs, its five targets' colour bytes a sample (`bytes`) past what the device holds (`limit`). */
function sayFrontSplit(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (splitSaid.has(rt)) return
  splitSaid.add(rt)
  rt.diag.engineDiagnostic(
    'front-layer-split',
    "The device holds fewer colour bytes a sample than the lit front layer's targets take: it is drawn in two passes, the same image",
    {
      kind: 'warning',
      bytes: colorBytesPerSample(FRONT_OUTPUTS[3].map(({ format }) => format)),
      limit: device.limits.maxColorAttachmentBytesPerSample,
    },
  )
}
