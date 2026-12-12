import { wholeBuffer } from '../../../gpu/core/computeBindings.ts'
import { VG_PARAMS_STRIDE } from '../voxelGrid/gridPasses.ts'
import { BOX_HEADER_WORDS, boxHeader, type boxLayout } from './boxHierarchyPlan.ts'
import { computePassOnce } from '../../../gpu/core/computeStages.ts'
import {
  encodeGenerateSparseVoxels,
  encodeSparseVoxelBoxes,
  type Encoding,
  type SparseVoxelScratch,
} from './sparseVoxelEncode.ts'
import { mipCountOf, mipVolumeResolution, voxelCountOf } from './sparseVoxelPlan.ts'
import { SV_PARAMS_BYTES } from './voxelDataWgsl.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'

type Vec3 = readonly [number, number, number]

/** The uniform slots the min texture's levels take: one each. */
export const minLevelParameterSlots = (resolution: Vec3) => mipCountOf(resolution)

/** The bytes of the parameters of a min level (`MinParams`): the size of the level written, then 0 to copy or 1 to reduce. */
const packMinParams = (size: Vec3, reduce: boolean) => new Uint32Array([...size, reduce ? 1 : 0])

/** What `encodeBoxHierarchy` reads: the encoding, the volume and its min texture, the buffers written and the scratch. */
type BoxHierarchyEncoding = Encoding & {
  extinction: GPUTexture
  minTexture: GPUTexture
  resolution: Vec3
  bias: number
  refine: boolean
  boundsOrigin: Vec3
  boundsExtent: Vec3
  layout: ReturnType<typeof boxLayout>
  numVoxels: GPUBuffer
  voxels: GPUBuffer
  boxes: GPUBuffer
  scratch: SparseVoxelScratch
  boxParameters: GPUBuffer
  minParameters: GPUBuffer
}

/** The view of one level of the min texture. */
const minLevelView = (minTexture: GPUTexture, level: number) =>
  minTexture.createView({ dimension: '3d', baseMipLevel: level, mipLevelCount: 1 })

/**
 * The hierarchy of boxes of a volume of `resolution` voxels from its baked `extinction`: the min texture's levels, the sparse voxels cut out
 * of them from mip `bias` up (merged level by level with `refine`), the box of each voxel, and the hierarchy built over the voxels into `boxes`
 * (`boxLayout`). `minTexture` holds `mipCountOf(resolution)` levels; the scratch `parameters` of the generation, `boxParameters` (two slots,
 * the second unused) and `minParameters` (`minLevelParameterSlots` slots) are separate uniform buffers, `VG_PARAMS_STRIDE` apart.
 */
export function encodeBoxHierarchy(c: BoxHierarchyEncoding) {
  const levels = mipCountOf(c.resolution)
  encodeMinLevels(c, levels)
  const minResolution = mipVolumeResolution(c.resolution, c.bias)
  encodeGenerateSparseVoxels({
    ...c,
    minViewOf: (level) => minLevelView(c.minTexture, c.bias + level),
    minResolution,
    mipCount: levels - c.bias,
    volumeResolution: c.resolution,
    mipLevel: c.bias,
  })
  const capacity = voxelCountOf(minResolution)
  encodeSparseVoxelBoxes({
    ...c,
    volumeResolution: c.resolution,
    positions: { buffer: c.boxes, offset: c.layout.positions * 4, size: capacity * 24 },
    args: c.scratch.args,
    parameters: c.boxParameters,
  })
  encodeHierarchy(c)
}

/** The min texture's `levels` levels, each from the one below (the first from the extinction), one pass a level. */
function encodeMinLevels(c: BoxHierarchyEncoding, levels: number) {
  for (let level = 0; level < levels; level++) {
    const size = mipVolumeResolution(c.resolution, level)
    c.device.queue.writeBuffer(
      c.minParameters,
      level * VG_PARAMS_STRIDE,
      packMinParams(size, level > 0),
    )
    computePassOnce(
      c.device,
      c.encoder,
      c.passes.minLevel,
      'Trillion3D density volume sparse voxels min level',
      [
        {
          binding: 0,
          resource: { buffer: c.minParameters, offset: level * VG_PARAMS_STRIDE, size: 16 },
        },
        {
          binding: 1,
          resource: level === 0 ? c.extinction.createView() : minLevelView(c.minTexture, level - 1),
        },
        { binding: 2, resource: minLevelView(c.minTexture, level) },
      ],
      size.map((n) => ceilDiv(n, 4)) as unknown as Vec3,
    )
  }
}

/** The hierarchy over the voxels: the header written, the nodes cleared, then built by the indirect pass the boxes sized. */
function encodeHierarchy(c: BoxHierarchyEncoding) {
  c.device.queue.writeBuffer(c.boxes, 0, boxHeader(c.resolution, c.layout))
  c.encoder.clearBuffer(c.boxes, BOX_HEADER_WORDS * 4, (c.layout.nodesEnd - BOX_HEADER_WORDS) * 4)
  computePassOnce(
    c.device,
    c.encoder,
    c.passes.hierarchy,
    'Trillion3D density volume sparse voxels box hierarchy',
    [
      { binding: 0, resource: { buffer: c.boxParameters, size: SV_PARAMS_BYTES } },
      { binding: 1, resource: wholeBuffer(c.numVoxels) },
      { binding: 2, resource: wholeBuffer(c.voxels) },
      { binding: 3, resource: wholeBuffer(c.boxes) },
    ],
    { indirect: c.scratch.args },
  )
}
