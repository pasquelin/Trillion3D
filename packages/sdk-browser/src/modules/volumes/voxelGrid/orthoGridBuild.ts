import { computePassOnce } from '../../../gpu/core/computeStages.ts'
import {
  chainBytes,
  cellsOf,
  encodeClearTopLevel,
  encodeMajorantGrid,
  encodePerVolume,
  encodeTopLevelBitmask,
  groupsOf,
  type Encoding,
  gridBytes,
} from './gridBuild.ts'
import { VG_PARAMS_STRIDE } from './gridPasses.ts'
import {
  globalBoundsAndMinimumVoxelSize,
  highGridResolution,
  type GridBounds,
  type GridBuildOptions,
  type GridSettings,
  type GridView,
} from './gridPlan.ts'
import { packSizeParams } from './gridPack.ts'
import { packAllocateParams, type RasterGrid } from './rasterPack.ts'
import {
  encodeRasterTiles,
  encodeRasterizeVolume,
  gridPools,
  type GridBuildEnvironment,
  type GridSource,
} from './gridRasterize.ts'
import { STORAGE, UNIFORM } from './bufferUsage.ts'
import { VG_ALLOCATOR_WORDS } from './rasterTilesWgsl.ts'

type Vec3 = readonly [number, number, number]

/** The settings the build reads besides the plan's (`gridPlan.ts`). */
export interface OrthoGridSettings extends GridSettings {
  /** The memory, in megabytes, the bottom level may take. */
  readonly bottomLevelMemoryMegabytes: number
  /** The relative error under which a tile is one voxel, none to leave the tiles whole. */
  readonly homogeneousThreshold: number | undefined
  readonly majorantGrid: boolean
  readonly majorantGridMax: boolean
  readonly topLevelBitmask: boolean
}

/** The ortho grid a build leaves: its buffers and what the passes that read them need of it. */
export interface OrthoGrid {
  readonly resolution: Vec3
  readonly bounds: GridBounds
  readonly indirection: boolean
  /** The voxels along a side of a top-level cell: its bottom level times its indirection grid. */
  readonly cellVoxels: number
  readonly topLevel: GPUBuffer
  readonly indirectionGrid: GPUBuffer
  readonly extinction: GPUBuffer
  readonly material: GPUBuffer
  readonly majorant: GPUBuffer
  readonly bitmask?: GPUBuffer
}

/** What `encodeOrthoGrid` reads. */
type OrthoBuild = GridBuildEnvironment & {
  view: GridView
  orthographic: boolean
  planes: Float32Array
  sources: readonly GridSource[]
  options: GridBuildOptions
  settings: OrthoGridSettings
  jitter: boolean
  frame: number
}

type Box = { readonly min: Vec3; readonly max: Vec3 }
type Pools = ReturnType<typeof gridPools>
/** The grid as the build fills it: its bitmask set last, where the settings ask one. */
type Built = { -readonly [K in keyof OrthoGrid]: OrthoGrid[K] }

/**
 * THE ORTHO GRID BUILT: the bounds of the volumes the view's frustum meets and the smallest voxel they ask give the top
 * level's resolution; each top-level cell a volume's box meets takes the size of voxel its distance asks (`highGridCellSize`); the
 * bottom level is sized (`allocateLowGrid`), cut into raster tiles, every volume rasterized in turn, and the majorants (and, where the
 * settings ask, the bitmask of the occupied cells) taken. Nothing where no volume meets the view's frustum.
 */
export function encodeOrthoGrid(c: OrthoBuild): OrthoGrid | undefined {
  const { settings } = c
  const { bounds, minimumVoxelSize } = globalBoundsAndMinimumVoxelSize(
    [c.view],
    c.sources.map((s) => s.volume),
    c.options,
    settings,
  )
  if (!bounds || !c.sources.length) return undefined
  const resolution = highGridResolution(bounds, minimumVoxelSize, settings)
  const cells = cellsOf(resolution)
  const indirection = settings.indirectionGrid
  const pools = gridPools({
    cells,
    indirection,
    memoryMegabytes: settings.bottomLevelMemoryMegabytes,
    maxBinding: c.maxBinding,
  })
  const grid: Built = {
    resolution,
    bounds,
    indirection,
    cellVoxels:
      settings.bottomLevelGridResolution * (indirection ? settings.indirectionGridResolution : 1),
    topLevel: c.bufferOf('grid ortho top level', cells * 4, STORAGE),
    indirectionGrid: c.bufferOf('grid ortho indirection', pools.indirection * 4, STORAGE),
    extinction: c.bufferOf('grid ortho extinction', pools.bottom * 8, STORAGE),
    material: c.bufferOf('grid ortho material', pools.bottom * 16, STORAGE),
    majorant: c.bufferOf('grid ortho majorant', gridBytes(resolution).majorant, STORAGE),
  }
  const allocators = c.bufferOf('grid ortho allocators', VG_ALLOCATOR_WORDS * 4, STORAGE)
  const box = {
    min: bounds.origin.map((o, i) => o - bounds.extent[i]) as unknown as Vec3,
    max: bounds.origin.map((o, i) => o + bounds.extent[i]) as unknown as Vec3,
  }
  const shared = { device: c.device, encoder: c.encoder, passes: c.passes }
  encodeTopLevel(c, shared, grid, pools, allocators)
  encodeAllocateBottom(c, grid, cells, box, pools, allocators)
  encodeRasterizeSources(c, grid, box, pools, allocators)
  encodeOccupancy(c, shared, grid)
  return grid
}

/** The top level and the indirection grid cleared to the empty cell, the allocators to zero, then the size of voxel each top-level cell
 *  a volume's box meets takes. */
function encodeTopLevel(
  c: OrthoBuild,
  shared: Encoding,
  grid: Built,
  pools: Pools,
  allocators: GPUBuffer,
) {
  const { resolution, topLevel } = grid
  encodeClearTopLevel({ ...shared, topLevel, resolution })
  encodeClearTopLevel({
    ...shared,
    topLevel: grid.indirectionGrid,
    resolution: [pools.indirection, 1, 1],
  })
  c.encoder.clearBuffer(allocators)
  encodePerVolume({
    ...shared,
    stage: c.passes.voxelSize,
    topLevel,
    uniform: c.bufferOf('grid ortho sizes', c.sources.length * VG_PARAMS_STRIDE, UNIFORM),
    params: c.sources.map((s) =>
      packSizeParams({
        resolution,
        bounds: grid.bounds,
        volume: s.volume,
        view: c.view,
        planes: c.planes,
        orthographic: c.orthographic,
        options: c.options,
        settings: c.settings,
      }),
    ),
    resolution,
    label: 'Trillion3D density volume grid voxel size',
  })
}

/** The bottom level sized: from the voxel size, the cells along a side, or the indirection cells. */
function encodeAllocateBottom(
  c: OrthoBuild,
  grid: Built,
  cells: number,
  box: Box,
  pools: Pools,
  allocators: GPUBuffer,
) {
  const allocate = c.bufferOf('grid ortho allocation', 256, UNIFORM)
  c.device.queue.writeBuffer(
    allocate,
    0,
    packAllocateParams({
      resolution: grid.resolution,
      indirection: grid.indirection,
      boundsMin: box.min,
      boundsMax: box.max,
      maxVoxelResolution: c.settings.bottomLevelGridResolution,
      indirectionPool: pools.indirection,
    }),
  )
  computePassOnce(
    c.device,
    c.encoder,
    c.passes.allocate,
    'Trillion3D density volume grid bottom level',
    [
      { binding: 0, resource: { buffer: allocate, size: 48 } },
      { binding: 1, resource: { buffer: grid.topLevel, size: cells * 4 } },
      { binding: 2, resource: { buffer: allocators } },
    ],
    groupsOf(grid.resolution),
  )
}

/** The raster tiles cut, then every volume rasterized in turn into the bottom level. */
function encodeRasterizeSources(
  c: OrthoBuild,
  grid: Built,
  box: Box,
  pools: Pools,
  allocators: GPUBuffer,
) {
  const { resolution, indirection, topLevel } = grid
  const raster = encodeRasterTiles({
    ...c,
    topLevel,
    allocators,
    resolution,
    indirection,
    tilePool: pools.tiles,
    role: 'ortho',
  })
  const rasterGrid: RasterGrid = {
    kind: 'ortho',
    resolution,
    boundsMin: box.min,
    boundsMax: box.max,
    indirection,
    bottomResolution: c.settings.bottomLevelGridResolution,
    viewToWorld: [],
    tanHalfFov: 0,
    near: 0,
    far: 0,
    pool: pools.bottom,
  }
  const parameters = c.bufferOf(
    'grid ortho raster parameters',
    c.sources.length * VG_PARAMS_STRIDE,
    UNIFORM,
  )
  c.sources.forEach((source, slot) =>
    encodeRasterizeVolume({
      ...c,
      grid: rasterGrid,
      source,
      slot,
      parameters,
      topLevel,
      indirectionGrid: grid.indirectionGrid,
      extinction: grid.extinction,
      material: grid.material,
      allocators,
      raster,
      homogeneousThreshold: c.settings.homogeneousThreshold,
    }),
  )
}

/** Where the settings ask, the bitmask of the occupied top-level cells (set on `grid`) and the majorants; the majorant grid cleared
 *  otherwise. */
function encodeOccupancy(c: OrthoBuild, shared: Encoding, grid: Built) {
  const { settings } = c
  const { resolution, topLevel } = grid
  if (settings.topLevelBitmask) {
    const bitmask = c.bufferOf('grid ortho bitmask', gridBytes(resolution).bitmask, STORAGE)
    encodeTopLevelBitmask({
      ...shared,
      topLevel,
      bitmask,
      uniform: c.bufferOf('grid ortho bitmask resolution', 16, UNIFORM),
      resolution,
    })
    grid.bitmask = bitmask
  }
  if (settings.majorantGrid)
    encodeMajorantGrid({
      ...shared,
      topLevel,
      indirection: grid.indirectionGrid,
      extinction: grid.extinction,
      majorant: grid.majorant,
      chain: [
        c.bufferOf('grid ortho majorant chain 0', chainBytes(resolution), STORAGE),
        c.bufferOf('grid ortho majorant chain 1', chainBytes(resolution), STORAGE),
      ],
      parameters: c.bufferOf('grid ortho majorant parameters', 6 * VG_PARAMS_STRIDE + 256, UNIFORM),
      resolution,
      indirectionGrid: grid.indirection,
      maximum: settings.majorantGridMax,
    })
  else c.encoder.clearBuffer(grid.majorant)
}
