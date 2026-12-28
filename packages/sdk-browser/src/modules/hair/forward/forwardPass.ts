import { pipelineGroup } from '../../../gpu/core/computeBindings.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { autoKernel } from '../../../gpu/core/computeStages.ts'
import type { ResourceAllocator } from '../../../gpu/core/resourceAllocator.ts'
import { writeChanged } from '../../../gpu/core/writeChanged.ts'
import { wordViews } from '../../../gpu/core/wordViews.ts'
import { dispatchRows } from '../../../gpu/dispatch/grid.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../../diagnostic/time/stage/passLabels.ts'
import { boundGroups } from '../../../gpu/bind/boundGroups.ts'
import type { HairNodes } from '../compactionPass.ts'
import type { DrawnInstance } from '../ribbonBinds.ts'
import type { HairInstance } from '../scene.ts'
import type { HairImageTargets } from '../transmittancePass.ts'
import { FORWARD_BIN_WGSL, FORWARD_DEPTH_GRID_WGSL } from './forwardBinWgsl.ts'
import { FORWARD_CLEAR_WGSL } from './forwardClearWgsl.ts'
import { FORWARD_PARAM_WORDS } from './forwardCommonWgsl.ts'
import { FORWARD_CULL_WGSL } from './forwardCullWgsl.ts'
import { FORWARD_GATHER_WGSL } from './forwardGatherWgsl.ts'
import {
  FORWARD_THREADS,
  FORWARD_COUNTER,
  FORWARD_TILE,
  type ForwardLayout,
} from './forwardMath.ts'
import { FORWARD_COLOR_FORMAT, forwardRasterWgsl } from './forwardRasterWgsl.ts'

const label = (name: string) => `${HAIR_STRANDS_PASS_PREFIX}forward ${name}`
/** The colour raster's own pass (`encodeForwardColor`). */
const COLOR_PASS: GPUComputePassDescriptor = { label: label('colour raster') }
const kernels = {
  cull: autoKernel(label('cull'), FORWARD_CULL_WGSL, 'forwardCull'),
  depthGrid: autoKernel(label('depth grid'), FORWARD_DEPTH_GRID_WGSL, 'forwardDepthGrid'),
  bin: autoKernel(label('binning'), FORWARD_BIN_WGSL, 'forwardBin'),
  gather: autoKernel(label('gather'), FORWARD_GATHER_WGSL, 'forwardGather'),
  depth: autoKernel(label('depth raster'), forwardRasterWgsl(false), 'forwardRaster'),
  color: autoKernel(label('colour raster'), forwardRasterWgsl(true), 'forwardRaster'),
  clear: autoKernel(label('clear'), FORWARD_CLEAR_WGSL, 'forwardClear'),
}

/** The pipelines of the forward raster on `device`, none while one compiles. */
export function forwardPipelines(device: GPUDevice) {
  const made = {
    cull: kernels.cull(device).get(),
    depthGrid: kernels.depthGrid(device).get(),
    bin: kernels.bin(device).get(),
    gather: kernels.gather(device).get(),
    depth: kernels.depth(device).get(),
    color: kernels.color(device).get(),
    clear: kernels.clear(device).get(),
  }
  return Object.values(made).every(Boolean)
    ? (made as { [K in keyof typeof made]: GPUComputePipeline })
    : undefined
}
export type ForwardPipelines = NonNullable<ReturnType<typeof forwardPipelines>>

/** The buffers and textures of the forward raster for `layout`, `capacity` control points and an image of `size`. */
export const allocateForward = (
  allocator: ResourceAllocator,
  layout: ForwardLayout,
  capacity: number,
  size: readonly [number, number],
) => ({
  params: allocator.buffer('parameters', FORWARD_PARAM_WORDS, 'uniform'),
  points: allocator.buffer('control points', capacity * 4, 'storage'),
  grid: allocator.buffer('binners grid', layout.gridWords, 'storage'),
  prims: allocator.buffer('binned segments', layout.primWords, 'storage'),
  primDepths: allocator.buffer('binned depths', layout.primWords, 'storage'),
  tiles: allocator.buffer('binned lists', layout.maxTiles * FORWARD_TILE.words, 'storage'),
  gatheredPrims: allocator.buffer('gathered segments', layout.primWords, 'storage'),
  gatheredTiles: allocator.buffer(
    'gathered lists',
    layout.maxTiles * FORWARD_TILE.words,
    'storage',
  ),
  work: allocator.buffer('tiles to shade', layout.binRes[0] * layout.binRes[1] * 2, 'storage'),
  counters: allocator.buffer('counters', FORWARD_COUNTER.words, 'storage'),
  color: allocator.texture('colour', size, FORWARD_COLOR_FORMAT),
})

const buf = (buffer: GPUBuffer): GPUBindingResource => ({ buffer })

/** The forward raster's own resources (`allocateForward`), which its groups are made with. */
type ForwardMade = ReturnType<typeof allocateForward>

/** The entries the depth and the colour raster share: the gathered tiles and curves with the work list and the counters. */
const gatheredRasterEntries = (f: ForwardMade, view: GPUBuffer): GPUBindingResource[] => [
  buf(f.params),
  buf(view),
  buf(f.points),
  buf(f.gatheredPrims),
  buf(f.gatheredTiles),
  buf(f.work),
  buf(f.counters),
]

/** The cull's group over the curves `curves` (group 1), kept while the pipeline, the view block and the compacted samples stay. */
const cullBinds = (f: ForwardMade, curves: GPUBuffer) =>
  boundGroups<GPUBuffer, HairNodes, undefined>(1, (device, pipeline, view, nodes) =>
    pipelineGroup(
      device,
      pipeline,
      [
        buf(view),
        buf(f.params),
        buf(curves),
        buf(nodes.nodeVis),
        buf(nodes.nodeCoord),
        buf(nodes.nodeCounter),
        buf(f.points),
      ],
      1,
    ),
  )

/** The binning's group (group 1): the compacted samples' points sorted into the tiles they cover, kept while the pipeline,
 *  the view block and the compacted samples stay. */
const binBinds = (f: ForwardMade) =>
  boundGroups<GPUBuffer, HairNodes, undefined>(1, (device, pipeline, view, nodes) =>
    pipelineGroup(device, pipeline, [
      buf(f.params),
      buf(view),
      buf(f.points),
      buf(nodes.nodeCounter),
      buf(f.grid),
      buf(f.prims),
      buf(f.primDepths),
      buf(f.tiles),
      buf(f.counters),
    ]),
  )

/** The gather's group (group 1): the binned tiles packed into the work the rasters walk, kept while the pipeline stays. */
const gatherBinds = (f: ForwardMade) =>
  boundGroups<undefined, undefined, undefined>(1, (device, pipeline) =>
    pipelineGroup(device, pipeline, [
      buf(f.params),
      buf(f.tiles),
      buf(f.prims),
      buf(f.primDepths),
      buf(f.gatheredTiles),
      buf(f.gatheredPrims),
      buf(f.work),
      buf(f.counters),
    ]),
  )

/**
 * The bind groups of the forward raster, made with its resources `f` and kept while the pipeline and what they name of the
 * image stay (`boundGroups`): the view block, the opaque depth, the compacted samples, the strands' targets — one set, made
 * again where one of them moves — and the lit grid. An image that finds them all makes none. The cull's is one for each group
 * of curves it reads, kept with the curves' buffer (many at once, each read every image: `bindIdentity.ts`).
 */
function forwardBinds(f: ForwardMade) {
  return {
    cull: new WeakMap<GPUBuffer, ReturnType<typeof cullBinds>>(),
    clear: boundGroups<HairImageTargets, undefined, undefined>(1, (device, pipeline, targets) =>
      pipelineGroup(device, pipeline, [
        buf(f.params),
        targets.transmittanceView,
        targets.hairOnlyDepthView,
        targets.coverageView,
        f.color,
      ]),
    ),
    depthGrid: boundGroups<GPUTextureView, undefined, undefined>(
      1,
      (device, pipeline, sceneDepth) =>
        pipelineGroup(device, pipeline, [buf(f.params), sceneDepth, buf(f.grid)]),
    ),
    bin: binBinds(f),
    gather: gatherBinds(f),
    depth: boundGroups<GPUBuffer, GPUTextureView, HairImageTargets>(
      1,
      (device, pipeline, view, sceneDepth, targets) =>
        pipelineGroup(device, pipeline, [
          ...gatheredRasterEntries(f, view),
          sceneDepth,
          targets.transmittanceView,
          targets.hairOnlyDepthView,
          targets.coverageView,
        ]),
    ),
    color: boundGroups<GPUBuffer, GPUTextureView, GPUTextureView, HairNodes>(
      1,
      (device, pipeline, view, sceneDepth, light, nodes) =>
        pipelineGroup(device, pipeline, [
          ...gatheredRasterEntries(f, view),
          sceneDepth,
          light,
          buf(nodes.nodeCounter),
          f.color,
        ]),
    ),
  }
}

/** What the passes read of the image: the view block, the opaque depth, the compacted samples' buffers, the strands' targets
 *  and, for the colour raster, the lit grid. */
export interface Sources {
  readonly view: GPUBuffer
  readonly sceneDepth: GPUTextureView
  readonly nodes: HairNodes
  /** The strands' targets: the depth raster writes their transmittance, nearest depth and coverage, the clear empties them. */
  readonly targets: HairImageTargets
  readonly light?: GPUTextureView
}

/** The forward raster's resources and what it keeps beside them. */
export type ForwardResources = ForwardMade & {
  layout: ForwardLayout
  readonly binds: ReturnType<typeof forwardBinds>
  readonly paramWords: ReturnType<typeof wordViews>
}

/** The extension of the resources `made`: the layout they were made for, their bind groups and the words of the parameters. */
export const extendForward =
  (layout: ForwardLayout) =>
  (made: ForwardMade): Omit<ForwardResources, keyof ForwardMade> => ({
    layout,
    binds: forwardBinds(made),
    paramWords: wordViews(new ArrayBuffer(FORWARD_PARAM_WORDS * 4)),
  })

/** Writes the parameters of the image of `size` where they changed. */
export function sendForwardParams(
  device: GPUDevice,
  f: ForwardResources,
  size: readonly [number, number],
  fullCoverage: number,
  needed: number,
) {
  const { u, f: floats } = f.paramWords
  const { layout } = f
  u[0] = size[0]
  u[1] = size[1]
  u[2] = layout.binRes[0]
  u[3] = layout.binRes[1]
  u[4] = layout.rasterRes[0]
  u[5] = layout.rasterRes[1]
  u[6] = layout.numBinners
  u[7] = layout.numRasterizers
  u[8] = layout.maxTiles
  // The samples the lit strands are given room for, no more: a buffer that grew for a larger image holds past them.
  u[9] = needed
  floats[10] = fullCoverage
  writeChanged(device, f.params, u, 0, FORWARD_PARAM_WORDS)
}

/** Empties what the passes fill, outside any pass of `encoder`: the binners' grid and the counters. */
export function clearForward(encoder: GPUCommandEncoder, f: ForwardResources) {
  encoder.clearBuffer(f.grid)
  encoder.clearBuffer(f.counters)
}

/**
 * The visibility stage, in `pass`: the image's targets emptied, every control point of the drawn instances made a sample (the cull), the furthest opaque
 * depth of each tile of 32 pixels, the segments binned into the tiles, the lists of a tile gathered and ordered by depth, and the depth raster, which
 * writes the transmittance, the depth of the nearest strand and the coverage of each pixel. The cull reads each member's group's curves, the
 * member drawn by the instance of `drawn` at its place.
 */
export function encodeForwardVisibility(
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  p: ForwardPipelines,
  f: ForwardResources,
  s: Sources,
  members: readonly Pick<HairInstance, 'group'>[],
  drawn: readonly DrawnInstance[],
  size: readonly [number, number],
) {
  const { binds, layout } = f
  const { view, sceneDepth, nodes, targets } = s
  pass.setPipeline(p.clear)
  pass.setBindGroup(0, binds.clear(device, p.clear, targets, undefined, undefined))
  pass.dispatchWorkgroups(ceilDiv(size[0], 8), ceilDiv(size[1], 8))
  pass.setPipeline(p.cull)
  for (let at = 0; at < members.length; at++) {
    const { curves, curveCount } = members[at]!.group
    let curveBinds = binds.cull.get(curves)
    if (!curveBinds) binds.cull.set(curves, (curveBinds = cullBinds(f, curves)))
    pass.setBindGroup(0, drawn[at]!.group(p.cull))
    pass.setBindGroup(1, curveBinds(device, p.cull, view, nodes, undefined))
    dispatchRows(pass, ceilDiv(curveCount, FORWARD_THREADS))
  }
  pass.setPipeline(p.depthGrid)
  pass.setBindGroup(0, binds.depthGrid(device, p.depthGrid, sceneDepth, undefined, undefined))
  pass.dispatchWorkgroups(layout.binRes[0], layout.binRes[1])
  pass.setPipeline(p.bin)
  pass.setBindGroup(0, binds.bin(device, p.bin, view, nodes, undefined))
  pass.dispatchWorkgroups(layout.numBinners)
  pass.setPipeline(p.gather)
  pass.setBindGroup(0, binds.gather(device, p.gather, undefined, undefined, undefined))
  pass.dispatchWorkgroups(layout.binRes[0], layout.binRes[1])
  pass.setPipeline(p.depth)
  pass.setBindGroup(0, binds.depth(device, p.depth, view, sceneDepth, targets))
  pass.dispatchWorkgroups(layout.numRasterizers)
}

/** The colour raster, in its own pass of `encoder`: the segments shaded with the lit points' colours (`s.light`), into the colour texture the composition lays on the image. */
export function encodeForwardColor(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  p: ForwardPipelines,
  f: ForwardResources,
  s: Sources,
) {
  const pass = encoder.beginComputePass(COLOR_PASS)
  pass.setPipeline(p.color)
  pass.setBindGroup(0, f.binds.color(device, p.color, s.view, s.sceneDepth, s.light!, s.nodes))
  pass.dispatchWorkgroups(f.layout.numRasterizers)
  pass.end()
}
