import { postSamplers } from '../../gpu/core/postSamplers.ts'
import {
  BLOCK_STRIDE,
  CAPTURED_CUBE_USAGE,
  CUBE_FACES,
  FILTERED_CUBE_USAGE,
  IRRADIANCE_VECTORS,
  SKY_LIGHT_CUBE_FORMAT,
  capturedIrradianceMip,
} from '../sky/read/engine.ts'
import {
  cubeFaceTargets,
  cubeMipView,
  filterBindGroup,
  storageMip,
  wholeCube,
  wholeCubeArray,
} from '../sky/skyLight/engine.ts'
import {
  CAPTURE_DIFFUSE_REFERENCE_MIP,
  CAPTURE_DIFFUSE_RESULT_MIPS,
  captureMipCount,
} from '../../lighting/cubeCapture/layout.ts'
import type { CubeCapturePipelines } from './pipelines.ts'
import { CAPTURE_COPY_LAYOUT } from './captureWgsl.ts'
import { cleared, distanceTargets } from './distances.ts'
import { createSeenFold } from './seenRead.ts'

/** The dispatches of one capture that read the filter block at a dynamic offset: the mips and the filter of every level. */
const FILTER_SLOTS = 64

/** The side of the cube the diffuse light is convolved into before it is copied to the mips. */
const TEMPORARY_SIDE = 1 << (CAPTURE_DIFFUSE_RESULT_MIPS - 1)

const uniform = (
  device: GPUDevice,
  label: string,
  data: ArrayBufferView,
  size = data.byteLength,
) => {
  const buffer = device.createBuffer({
    label,
    size,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(buffer, 0, data.buffer, data.byteOffset, data.byteLength)
  return buffer
}

/** The array view of mip `mip` of the six faces of `texture`. */
const arrayMip = (texture: GPUTexture, mip: number) =>
  texture.createView({ dimension: '2d-array', baseMipLevel: mip, mipLevelCount: 1 })

/** The cubes a capture is made in, of side `side` and `mips` mips: the scratch cube the faces are drawn into, the cube array of
 *  `capacity` filtered cubes the lighting reads, and the temporary cube of 8 texels the exhaustive diffuse light is convolved in. */
function captureCubes(device: GPUDevice, side: number, mips: number, capacity: number) {
  const cube = (label: string, usage: number, layers: number, size = side, count = mips) =>
    device.createTexture({
      label,
      size: { width: size, height: size, depthOrArrayLayers: CUBE_FACES * layers },
      mipLevelCount: count,
      format: SKY_LIGHT_CUBE_FORMAT,
      usage,
    })
  return {
    captured: cube('Trillion3D cube capture scratch cube', CAPTURED_CUBE_USAGE, 1),
    filtered: cube(
      'Trillion3D cube captures',
      FILTERED_CUBE_USAGE | GPUTextureUsage.COPY_DST,
      capacity,
    ),
    temporary: cube(
      'Trillion3D cube capture diffuse',
      FILTERED_CUBE_USAGE | GPUTextureUsage.COPY_SRC,
      1,
      TEMPORARY_SIDE,
      CAPTURE_DIFFUSE_RESULT_MIPS,
    ),
  }
}

/** What `captureCubes` made. */
type CaptureCubes = ReturnType<typeof captureCubes>

/** The buffers of a capture's passes: its harmonics, seven vectors, the filter's blocks and the face copy's, one a face. */
function captureBuffers(device: GPUDevice) {
  const blocks = (label: string, size: number) =>
    device.createBuffer({ label, size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
  return {
    harmonics: device.createBuffer({
      label: 'Trillion3D cube capture harmonics',
      size: IRRADIANCE_VECTORS * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM,
    }),
    filterBlock: blocks('Trillion3D cube capture filter blocks', FILTER_SLOTS * BLOCK_STRIDE),
    copyBlock: blocks('Trillion3D cube capture copy blocks', CUBE_FACES * BLOCK_STRIDE),
  }
}

/** The blocks of the diffuse passes of a cube of side `side` and `mips` mips: the mips they fill (`resultMips`), the mip the exhaustive
 *  light is convolved from and its block, the harmonics' block of each mip filled, and the mip the harmonics are summed from. */
function diffuseBlocks(device: GPUDevice, side: number, mips: number) {
  // The block's `sides`: the source mip's side minus one, its inverse and the output's inverse.
  const sidesOf = (source: number, output: number) =>
    new Float32Array([source - 1, 1 / source, 1 / output, 0])
  const resultMips = Array.from(
    { length: Math.min(CAPTURE_DIFFUSE_RESULT_MIPS, mips) },
    (_, l) => l,
  )
  const sourceMip = mips - 1 - Math.min(CAPTURE_DIFFUSE_REFERENCE_MIP, mips - 1)
  return {
    resultMips,
    sourceMip,
    referenceBlock: uniform(
      device,
      'Trillion3D cube capture irradiance block',
      sidesOf(side >> sourceMip, TEMPORARY_SIDE),
    ),
    shBlocks: resultMips.map((l) =>
      uniform(device, 'Trillion3D cube capture harmonics block', sidesOf(1, 1 << l)),
    ),
    mipBlock: uniform(
      device,
      'Trillion3D cube capture harmonics mip',
      new Uint32Array([capturedIrradianceMip(mips)]),
    ),
  }
}

/** The groups of the filter (the sky light's, `filterBindGroup`) over the cubes: each mip of the captured cube from the one above
 *  (`downsample`, none for mip 0), and mip `m` of capture layer `layer` from the captured cube (`convolve`). */
function filterGroups(
  device: GPUDevice,
  own: CubeCapturePipelines,
  { captured, filtered }: CaptureCubes,
  filterBlock: GPUBuffer,
  mips: number,
  capacity: number,
) {
  const { clamped: bilinear, mipped: trilinear } = postSamplers(device)
  const group = (source: GPUTextureView, sampler: GPUSampler, output: GPUTextureView) =>
    filterBindGroup(
      device,
      own.cube.layouts.filter,
      { buffer: filterBlock, size: 16 },
      source,
      sampler,
      output,
    )
  const range = Array.from({ length: mips }, (_, mip) => mip)
  const capturedCube = wholeCube(captured)
  return {
    downsample: range.map((mip) =>
      mip === 0
        ? undefined
        : group(cubeMipView(captured, mip - 1), bilinear, storageMip(captured, mip)),
    ),
    convolve: Array.from({ length: capacity }, (_, layer) =>
      range.map((mip) => group(capturedCube, trilinear, storageMip(filtered, mip, layer))),
    ),
  }
}

/** The groups of the diffuse passes over the cubes: the captured cube's harmonics (the sky light's sum, `capturedIrradianceMain`), the
 *  cube's small mips from them (`sh`, mip `l` of the result of capture layer `layer`), the exhaustive convolution of the captured cube's
 *  mip of 8 texels into the temporary cube (`reference`), and the temporary cube's mip `m` from the one above (`halve`). */
function diffuseGroups(
  device: GPUDevice,
  own: CubeCapturePipelines,
  { captured, filtered, temporary }: CaptureCubes,
  harmonics: GPUBuffer,
  blocks: ReturnType<typeof diffuseBlocks>,
  mips: number,
  capacity: number,
) {
  const { resultMips, sourceMip, referenceBlock, shBlocks, mipBlock } = blocks
  const group = (block: GPUBuffer, source: GPUTextureView, output: GPUTextureView) =>
    device.createBindGroup({
      layout: own.layouts.diffuse,
      entries: [
        { binding: 0, resource: { buffer: block } },
        { binding: 1, resource: { buffer: harmonics, size: IRRADIANCE_VECTORS * 16 } },
        { binding: 2, resource: source },
        { binding: 3, resource: output },
      ],
    })
  const anyArray = arrayMip(captured, 0)
  return {
    harmonics: device.createBindGroup({
      layout: own.cube.layouts.irradiance,
      entries: [
        { binding: 0, resource: { buffer: mipBlock } },
        { binding: 1, resource: wholeCube(captured) },
        { binding: 2, resource: postSamplers(device).clamped },
        { binding: 3, resource: { buffer: harmonics } },
      ],
    }),
    sh: Array.from({ length: capacity }, (_, layer) =>
      resultMips.map((l) =>
        group(shBlocks[l], anyArray, storageMip(filtered, mips - 1 - l, layer)),
      ),
    ),
    reference: group(referenceBlock, arrayMip(captured, sourceMip), storageMip(temporary, 0)),
    halve: resultMips
      .slice(1)
      .map((m) => group(referenceBlock, arrayMip(temporary, m - 1), storageMip(temporary, m))),
  }
}

/**
 * WHAT THE CAPTURES WRITE INTO AND READ, for cubes of side `side` and room for `capacity` captures, made again when either changes:
 * - the captured cube, one scratch cube: the faces of the capture being made, then its mips;
 * - the filtered cubes, one texture of `capacity` cubes, a capture's layer written by the roughness filter and, with the diffuse light
 *   on, its four smallest mips by the diffuse programs;
 * - the distances of what each texel saw (`distanceTargets`);
 * - the temporary cube of 8 texels the exhaustive diffuse light is convolved into and halved in, before it is copied;
 * - the capture's harmonics, seven vectors, and the blocks of the passes;
 * and the bind groups of the face copy, the filter and the diffuse passes over them (`captureCubes`, `captureBuffers`, `diffuseBlocks`,
 * `filterGroups`, `diffuseGroups`).
 */
export function createCaptureTargets(
  device: GPUDevice,
  own: CubeCapturePipelines,
  side: number,
  capacity: number,
) {
  const mips = captureMipCount(side)
  const cubes = captureCubes(device, side, mips, capacity)
  const { captured, filtered, temporary } = cubes
  const { harmonics, filterBlock, copyBlock } = captureBuffers(device)
  const diffuse = diffuseBlocks(device, side, mips)
  const distance = distanceTargets(device, side, capacity)
  const { buffer: seenFold, group: seen } = createSeenFold(device, own, distance.scratch)
  const faceTargets = cubeFaceTargets(captured)
  const copy = device.createBindGroup({
    layout: own.layouts.copy,
    entries: [{ binding: 0, resource: { buffer: copyBlock, size: CAPTURE_COPY_LAYOUT.words * 4 } }],
  })
  return {
    side,
    /** The filter's name for the side. */
    width: side,
    mips,
    capacity,
    ...cubes,
    harmonics,
    blocks: { filter: filterBlock, copy: copyBlock },
    distance,
    /** The cube arrays the lighting reads: the colours and the distances. */
    read: { cube: wholeCubeArray(filtered), distance: distance.view },
    faceTargets,
    /** The face copy's targets of face `f`: the face of the captured cube and of its distances. */
    copyTargets: Array.from({ length: CUBE_FACES }, (_, f) => [
      cleared(faceTargets[f]),
      cleared(distance.faceTargets[f]),
    ]),
    /** The fold of what the capture saw, six faces' blocks (`seenRead.ts`). */
    seenFold,
    /** The face copy's block, read at each face's offset (`copyFace`), and the groups of the filter, the diffuse passes and the fold. */
    groups: {
      copy,
      seen,
      ...filterGroups(device, own, cubes, filterBlock, mips, capacity),
      ...diffuseGroups(device, own, cubes, harmonics, diffuse, mips, capacity),
    },
    resultMips: diffuse.resultMips,
    /** Every texture and buffer the targets hold, each handed to `give` (the retire list, where an image still being encoded may
     *  name it), so the device's books count each one given back. */
    release(give: (held: GPUTexture | GPUBuffer) => void) {
      for (const held of [captured, filtered, temporary, distance.scratch, distance.distances])
        give(held)
      for (const held of [harmonics, filterBlock, copyBlock, seenFold, diffuse.referenceBlock])
        give(held)
      give(diffuse.mipBlock)
      for (const block of diffuse.shBlocks) give(block)
    },
  }
}

/** What `createCaptureTargets` made. */
export type CaptureTargets = ReturnType<typeof createCaptureTargets>
