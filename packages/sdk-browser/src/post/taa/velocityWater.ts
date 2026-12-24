// The thin water's patch of the motion vectors (`velocity.ts`): its programs over the view and over the tiles that hold water,
// and the dispatch it shares with the hair strands' patch.
import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { preparedComputeStage, type ComputeStage } from '../../gpu/core/computeStages.ts'
import { VELOCITY_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { WATER_VELOCITY_BINDINGS } from './surfaceVelocityWgsl.ts'
import { TEXEL_TILE } from './velocityWgsl.ts'

/** The descriptor of every pass of the vectors. */
export const PASS: GPUComputePassDescriptor = { label: VELOCITY_PASS }

/** The thin water's velocity patch of the stage's `module`: the stage's group (`layout`), then a group of the water's depth and of its
 *  tiles, its layout, and its pipelines over the view and over the listed tiles. */
export function waterPrograms(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  module: GPUShaderModule,
) {
  const B = WATER_VELOCITY_BINDINGS
  const visibility = GPUShaderStage.COMPUTE
  const waterLayout = device.createBindGroupLayout({
    label: `${VELOCITY_PASS} water`,
    entries: [
      { binding: B.depth, visibility, texture: { sampleType: 'depth' } },
      { binding: B.tiles, visibility, buffer: { type: 'read-only-storage' } },
      { binding: B.args, visibility, buffer: { type: 'read-only-storage' } },
      { binding: B.view, visibility, buffer: { type: 'uniform' } },
    ],
  })
  const pipeline = device.createPipelineLayout({ bindGroupLayouts: [layout, waterLayout] })
  const stage = (entry: string) =>
    preparedComputeStage(device, pipeline, module, entry, undefined, VELOCITY_PASS)
  let tiles: ReturnType<typeof stage> | undefined
  return {
    water: stage('waterVelocity'),
    /** The one over the listed tiles, made at the first call: a page that draws no water compiles none of it. */
    waterTiles: () => (tiles ??= stage('waterTileVelocity')),
    waterLayout,
  }
}

/** `stage`'s pipeline where it landed, none while it compiles: a compile in flight is read, never
 *  asked again — whoever started it said whether the frames wait for it (`askVelocity`: asked, or
 *  swapped in with no frame held, `programSwapped`) —, and one nothing started is asked
 *  (`PreparedPipeline.get`). */
export const landedStage = (stage: ComputeStage & { readonly pending: boolean }) =>
  stage.pending ? undefined : stage.get()

/** A patch pass (the water's, the hair strands') over the `last` render grid: the stage's `group`, then the patch's own. */
export function dispatchPatch(
  steps: ComputeRun,
  pipeline: GPUComputePipeline | undefined,
  group: GPUBindGroup,
  depthGroup: GPUBindGroup,
  last: readonly number[],
) {
  if (pipeline)
    steps.tiled(PASS, pipeline, group, last[0], last[1], TEXEL_TILE, TEXEL_TILE, depthGroup)
}

/** The tiles that hold water as the water's passes list them (`waterTileWgsl.ts`), of as many texels a side as this stage's: the
 *  list, its count (the second word of its draw) and the dispatch of a workgroup a tile. */
export interface WaterVelocityTiles {
  readonly tileList: GPUBuffer
  readonly tileArgs: GPUBuffer
  readonly tileDispatch: GPUBuffer
  /** The water's uniform. */
  readonly params: GPUBuffer
}

/** The thin water's patch of the vectors (`encodeWater`): the group of its depth and tiles, kept for
 *  the view it names — made again where the depth moved, the tiles' buffers with it. While the program over the tiles
 *  compiles, or where none asked it yet, the one over the view writes the same vectors. */
export function waterPatch(
  device: GPUDevice,
  { water, waterTiles, waterLayout }: ReturnType<typeof waterPrograms>,
) {
  let depthGroup: GPUBindGroup | undefined, depthOver: GPUTextureView | undefined
  return {
    encode(
      steps: ComputeRun,
      waterDepth: GPUTextureView,
      tiles: WaterVelocityTiles,
      listed: boolean,
      group: GPUBindGroup,
      last: readonly number[],
    ) {
      if (depthOver !== waterDepth || !depthGroup) {
        depthGroup = device.createBindGroup({
          layout: waterLayout,
          entries: [
            { binding: WATER_VELOCITY_BINDINGS.depth, resource: waterDepth },
            { binding: WATER_VELOCITY_BINDINGS.tiles, resource: { buffer: tiles.tileList } },
            { binding: WATER_VELOCITY_BINDINGS.args, resource: { buffer: tiles.tileArgs } },
            { binding: WATER_VELOCITY_BINDINGS.view, resource: { buffer: tiles.params } },
          ],
        })
        depthOver = waterDepth
      }
      const pipeline = listed && waterTiles().ready ? waterTiles().get() : undefined
      if (!pipeline) return dispatchPatch(steps, landedStage(water), group, depthGroup, last)
      const compute = steps.pass(PASS)
      compute.setPipeline(pipeline)
      compute.setBindGroup(0, group)
      compute.setBindGroup(1, depthGroup)
      compute.dispatchWorkgroupsIndirect(tiles.tileDispatch, 0)
    },
    forget: () => void (depthGroup = depthOver = undefined),
  }
}
