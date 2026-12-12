import { wholeBuffer } from '../../../gpu/core/computeBindings.ts'
import { SV_PARAMS_BYTES } from './voxelDataWgsl.ts'
import { VG_PARAMS_STRIDE } from '../voxelGrid/gridPasses.ts'
import type { SparseVoxelPasses } from './sparseVoxelPasses.ts'
import { mipVolumeResolution } from './sparseVoxelPlan.ts'
import { groupsOf } from '../voxelGrid/gridBuild.ts'
import { computePassOnce, type ComputeProgram } from '../../../gpu/core/computeStages.ts'

type Vec3 = readonly [number, number, number]

/** @internal The parameters of a pass (`SvParams`): the grid it reads, the level of the voxels it emits, the volume's resolution at mip 0 and its
 *  local bounds. */
export function packSparseVoxelParams(c: {
  resolution: Vec3
  mip: number
  volumeResolution: Vec3
  boundsOrigin: Vec3
  boundsExtent: Vec3
}): ArrayBuffer {
  const out = new ArrayBuffer(SV_PARAMS_BYTES)
  const u = new Uint32Array(out)
  const f = new Float32Array(out)
  u.set(c.resolution, 0)
  u[3] = c.mip
  u.set(c.volumeResolution, 4)
  f.set(c.boundsOrigin, 8)
  f.set(c.boundsExtent, 12)
  return out
}

/** What a sparse voxel pass runs over: the device, the encoder, the pipelines. */
export interface Encoding {
  readonly device: GPUDevice
  readonly encoder: GPUCommandEncoder
  readonly passes: SparseVoxelPasses
}

/** The scratch the generation takes: two counters and two lists the refinement ping-pongs between, the dispatch arguments, and the
 *  uniform slots of its passes (`VG_PARAMS_STRIDE` apart). */
export interface SparseVoxelScratch {
  readonly counters: readonly [GPUBuffer, GPUBuffer]
  readonly lists: readonly [GPUBuffer, GPUBuffer]
  readonly args: GPUBuffer
  readonly parameters: GPUBuffer
}

/** The uniform slots a generation takes over a texture of `mipCount` levels: the first step, each level of the refinement, its end. */
export const sparseVoxelParameterSlots = (mipCount: number) => mipCount + 1

/** What `encodeGenerateSparseVoxels` reads. */
type GenerateEncoding = Encoding & {
  minViewOf: (level: number) => GPUTextureView
  minResolution: Vec3
  /** The levels the min texture holds. */
  mipCount: number
  volumeResolution: Vec3
  boundsOrigin: Vec3
  boundsExtent: Vec3
  mipLevel: number
  refine: boolean
  numVoxels: GPUBuffer
  voxels: GPUBuffer
  scratch: SparseVoxelScratch
}

/** Uniform slot `n` of the generation, written now with the parameters of a pass over `resolution` emitting voxels of level `mip`; its binding. */
function parameterSlot(
  c: GenerateEncoding,
  n: number,
  resolution: Vec3,
  mip: number,
): GPUBindGroupEntry {
  const { parameters } = c.scratch
  c.device.queue.writeBuffer(
    parameters,
    n * VG_PARAMS_STRIDE,
    packSparseVoxelParams({
      resolution,
      mip,
      volumeResolution: c.volumeResolution,
      boundsOrigin: c.boundsOrigin,
      boundsExtent: c.boundsExtent,
    }),
  )
  return {
    binding: 0,
    resource: { buffer: parameters, offset: n * VG_PARAMS_STRIDE, size: SV_PARAMS_BYTES },
  }
}

/** `counter` set back to zero. */
const encodeClear = (c: Encoding, counter: GPUBuffer) =>
  computePassOnce(
    c.device,
    c.encoder,
    c.passes.clear,
    'Trillion3D density volume sparse voxels clear',
    [{ binding: 0, resource: wholeBuffer(counter) }],
    [1, 1, 1],
  )

/** The indirect dispatch arguments `args` of a pass over the `counter` voxels. */
const encodeGroupArgs = (c: Encoding, counter: GPUBuffer, args: GPUBuffer) =>
  computePassOnce(
    c.device,
    c.encoder,
    c.passes.groupArgs,
    'Trillion3D density volume sparse voxels group arguments',
    [
      { binding: 0, resource: wholeBuffer(counter) },
      { binding: 1, resource: wholeBuffer(args) },
    ],
    [1, 1, 1],
  )

/**
 * The sparse voxels of a min texture: every voxel whose value is not zero, appended to `voxels` with its level, their count in `numVoxels`. With
 * `refine`, the voxels whose block of eight is filled are merged level by level into one voxel of the next, as far as the texture's levels go.
 * `minView` is a view of the texture's levels one at a time, as `minViewOf(level)` makes it. `parameters` is written now.
 */
export function encodeGenerateSparseVoxels(c: GenerateEncoding) {
  encodeClear(c, c.numVoxels)
  if (!c.refine) {
    encodeFirstLevel(c, c.passes.allocate, 'Trillion3D density volume sparse voxels allocate')
    return
  }
  // The first step runs over the dense first level; the lists then go level to level, the one read and the one written taking turns.
  let input = encodeAllocateToRefine(c, 1)
  for (let level = 1; level < c.mipCount; level++) {
    encodeRefineLevel(c, level, input, 1 - input)
    input = 1 - input
  }
  encodeFlush(c, input)
}

/** A pass of `program` over the dense first level, a thread a voxel: its voxels appended to `voxels`, counted in `numVoxels`;
 *  with `output`, the scratch list (and its counter) the program also binds, after them. */
function encodeFirstLevel(
  c: GenerateEncoding,
  program: ComputeProgram,
  label: string,
  output?: number,
) {
  const entries: GPUBindGroupEntry[] = [
    parameterSlot(c, 0, c.minResolution, c.mipLevel),
    { binding: 1, resource: c.minViewOf(0) },
    { binding: 2, resource: wholeBuffer(c.numVoxels) },
    { binding: 3, resource: wholeBuffer(c.voxels) },
  ]
  if (output !== undefined) {
    entries.push(
      { binding: 4, resource: wholeBuffer(c.scratch.counters[output]) },
      { binding: 5, resource: wholeBuffer(c.scratch.lists[output]) },
    )
  }
  computePassOnce(c.device, c.encoder, program, label, entries, groupsOf(c.minResolution))
}

/** The first step of the refinement: the dense first level's voxels, the full blocks into list `output` to merge, the rest final;
 *  `output`, the list the next level reads. */
function encodeAllocateToRefine(c: GenerateEncoding, output: number) {
  encodeClear(c, c.scratch.counters[output])
  encodeFirstLevel(
    c,
    c.passes.allocateToRefine,
    'Trillion3D density volume sparse voxels allocate to refine',
    output,
  )
  return output
}

/** One level of the refinement: list `input`'s blocks merged into `level`, those still full into list `output`, the rest final. */
function encodeRefineLevel(c: GenerateEncoding, level: number, input: number, output: number) {
  const s = c.scratch
  encodeClear(c, s.counters[output])
  encodeGroupArgs(c, s.counters[input], s.args)
  computePassOnce(
    c.device,
    c.encoder,
    c.passes.refine,
    'Trillion3D density volume sparse voxels refine',
    [
      parameterSlot(c, level, mipVolumeResolution(c.minResolution, level), c.mipLevel + level),
      { binding: 1, resource: c.minViewOf(level) },
      { binding: 2, resource: wholeBuffer(s.counters[input]) },
      { binding: 3, resource: wholeBuffer(s.lists[input]) },
      { binding: 4, resource: wholeBuffer(s.counters[output]) },
      { binding: 5, resource: wholeBuffer(s.lists[output]) },
      { binding: 6, resource: wholeBuffer(c.numVoxels) },
      { binding: 7, resource: wholeBuffer(c.voxels) },
    ],
    { indirect: s.args },
  )
}

/** The end of the refinement: what the last level merged up, in list `input`, is final. */
function encodeFlush(c: GenerateEncoding, input: number) {
  const s = c.scratch
  encodeGroupArgs(c, s.counters[input], s.args)
  computePassOnce(
    c.device,
    c.encoder,
    c.passes.flush,
    'Trillion3D density volume sparse voxels flush',
    [
      parameterSlot(c, c.mipCount, c.minResolution, c.mipLevel),
      { binding: 1, resource: wholeBuffer(s.counters[input]) },
      { binding: 2, resource: wholeBuffer(s.lists[input]) },
      { binding: 3, resource: wholeBuffer(c.numVoxels) },
      { binding: 4, resource: wholeBuffer(c.voxels) },
    ],
    { indirect: s.args },
  )
}

/**
 * The boxes of the acceleration structure over the sparse voxels: six floats a voxel into `positions` (made for every voxel the grid of
 * `mipLevel` can hold), over the voxels `numVoxels` counts. `parameters` and `args` are as the generation's.
 */
export function encodeSparseVoxelBoxes(
  c: Encoding & {
    volumeResolution: Vec3
    boundsOrigin: Vec3
    boundsExtent: Vec3
    numVoxels: GPUBuffer
    voxels: GPUBuffer
    positions: GPUBufferBinding
    args: GPUBuffer
    parameters: GPUBuffer
  },
) {
  c.device.queue.writeBuffer(
    c.parameters,
    0,
    packSparseVoxelParams({
      resolution: c.volumeResolution,
      mip: 0,
      volumeResolution: c.volumeResolution,
      boundsOrigin: c.boundsOrigin,
      boundsExtent: c.boundsExtent,
    }),
  )
  encodeGroupArgs(c, c.numVoxels, c.args)
  encodeOverVoxels(
    c,
    c.passes.blas,
    'Trillion3D density volume sparse voxels boxes',
    c.parameters,
    c.positions,
    c.args,
  )
}

/** A pass of `program` over the voxels `numVoxels` counts, its groups those of the arguments `args`: the parameters at the start of
 *  `parameters`, the count, the voxels, then `written`. */
export function encodeOverVoxels(
  c: Encoding & { numVoxels: GPUBuffer; voxels: GPUBuffer },
  program: ComputeProgram,
  label: string,
  parameters: GPUBuffer,
  written: GPUBufferBinding,
  args: GPUBuffer,
) {
  computePassOnce(
    c.device,
    c.encoder,
    program,
    label,
    [
      { binding: 0, resource: { buffer: parameters, size: SV_PARAMS_BYTES } },
      { binding: 1, resource: wholeBuffer(c.numVoxels) },
      { binding: 2, resource: wholeBuffer(c.voxels) },
      { binding: 3, resource: written },
    ],
    { indirect: args },
  )
}
