import { postSamplers } from '../../../gpu/core/postSamplers.ts'
import { depthScale, CAPTURE_CLOUD_SETUP } from '../clouds/cloudModes.ts'
import { CLOUD_FORMAT } from '../clouds/reconstructLayout.ts'
import { CLOUD_DEPTH_RANGE_FORMAT } from '../clouds/traceWgsl.ts'
import {
  BLOCK_STRIDE,
  CAPTURED_CUBE_USAGE,
  CLOUD_FACE_USAGE,
  CUBE_FACES,
  FILTERED_CUBE_USAGE,
  FILTERED_CUBES,
  HARMONICS_SET_BYTES,
  HARMONICS_SETS,
  IRRADIANCE_VECTORS,
  SKY_LIGHT_CUBE_FORMAT,
} from './layout.ts'
import { skyLightMipCount } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import {
  cubeFaceTargets,
  cubeMipView,
  cubeOfArray,
  filterBindGroup,
  storageMip,
  wholeCube,
  wholeCubeArray,
} from './cubeViews.ts'
import type { SkyLightPipelines } from './pipelines.ts'

/** The dispatches of one capture frame that read a block at a dynamic offset: the whole capture
 *  runs the mips and the filter of every level, never more than twice the levels of the largest
 *  cube. */
const FILTER_SLOTS = 64

/** The captured cube, and the array of the two filtered cubes, of side `width`, with their mips. */
function createCubes(device: GPUDevice, width: number, mips: number) {
  const cubes = (label: string, usage: number, count: number) =>
    device.createTexture({
      label,
      size: { width, height: width, depthOrArrayLayers: CUBE_FACES * count },
      mipLevelCount: mips,
      format: SKY_LIGHT_CUBE_FORMAT,
      usage,
    })
  const captured = cubes('Trillion3D sky light captured cube', CAPTURED_CUBE_USAGE, 1)
  const filtered = cubes('Trillion3D sky light filtered cubes', FILTERED_CUBE_USAGE, FILTERED_CUBES)
  return { captured, filtered }
}

/** The blocks the passes read, a slot to a face or a dispatch, `BLOCK_STRIDE` bytes apart. */
function createBlocks(device: GPUDevice) {
  const block = (label: string, slots: number) =>
    device.createBuffer({
      label,
      size: slots * BLOCK_STRIDE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
  return {
    face: block('Trillion3D sky light faces', CUBE_FACES),
    /** The air's frame and the trace block the clouds of a frame's faces are traced in: one each,
     *  the faces' rays differing by their matrices alone (`faces`). */
    frame: block('Trillion3D sky light cloud frame', 1),
    /** The frame the sky table is built and read in: one for the capture, whatever the face. */
    skyFrame: block('Trillion3D sky light sky table frame', 1),
    trace: block('Trillion3D sky light cloud trace', 1),
    /** The matrix of each face the clouds are traced along, and the first face of the dispatch
     *  (`CLOUD_FACES_LAYOUT`). */
    faces: block('Trillion3D sky light cloud faces', 1),
    filter: block('Trillion3D sky light filter blocks', FILTER_SLOTS),
    irradiance: block('Trillion3D sky light harmonics block', 1),
    /** A specified cubemap's copy: a slot to a face, the 16-bit cube's then the 32-bit float
     *  one's. */
    copy: block('Trillion3D sky light cubemap copies', 2 * CUBE_FACES),
  }
}

/** The sky table the faces' sky is read from, of the size the quality settings give the sky's
 *  own: written by the table's builder, then sampled by the faces. */
function createSkyView(device: GPUDevice, { skyView }: SkyLightPipelines['shape']) {
  return device.createTexture({
    label: 'Trillion3D sky light sky table',
    size: { width: skyView.width, height: skyView.height },
    format: 'rgba16float',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
}

/** The textures of the faces' clouds: the traced colour at `cloudSide`, a layer a face (the faces
 *  of a frame are traced in one dispatch, each into its own layer, then composed from it; the trace
 *  writes no depth, which the capture reads none of), and the depth range at the side the trace
 *  reads it at (`depthScale` of the capture's setup), one for every face. */
function createCloudImages(device: GPUDevice, cloudSide: number) {
  return {
    colour: device.createTexture({
      label: 'Trillion3D sky light clouds',
      size: { width: cloudSide, height: cloudSide, depthOrArrayLayers: CUBE_FACES },
      format: CLOUD_FORMAT,
      usage: CLOUD_FACE_USAGE,
    }),
    depthRange: device.createTexture({
      label: 'Trillion3D sky light depth range',
      size: {
        width: cloudSide * depthScale(CAPTURE_CLOUD_SETUP),
        height: cloudSide * depthScale(CAPTURE_CLOUD_SETUP),
      },
      format: CLOUD_DEPTH_RANGE_FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING,
    }),
  }
}

/** Face `face`'s layer of the faces' clouds, the composition's to read. */
const faceLayer = (face: number): GPUTextureViewDescriptor => ({
  dimension: '2d',
  baseArrayLayer: face,
  arrayLayerCount: 1,
})

/** What the bind groups are made over. */
interface GroupSources {
  readonly mips: number
  readonly captured: GPUTexture
  readonly filtered: GPUTexture
  readonly filteredCubes: readonly [GPUTextureView, GPUTextureView]
  readonly blocks: ReturnType<typeof createBlocks>
  readonly harmonics: GPUBuffer
  /** The clouds' traced colour, a view of each face's layer. */
  readonly clouds: readonly GPUTextureView[]
}

/** The bind groups of the clouds' composition, the mips, the filter and the harmonics. */
function createGroups(device: GPUDevice, pipelines: SkyLightPipelines, over: GroupSources) {
  const { mips, captured, filtered, filteredCubes, blocks, harmonics } = over
  const { layouts } = pipelines
  const { clamped: bilinear, mipped: trilinear, point: nearest } = postSamplers(device)
  const filterBlock = { buffer: blocks.filter, size: 16 }
  const filterGroup = (source: GPUTextureView, sampler: GPUSampler, output: GPUTextureView) =>
    filterBindGroup(device, layouts.filter, filterBlock, source, sampler, output)
  const capturedCube = wholeCube(captured)
  const irradianceGroup = (source: GPUTextureView, sampler: GPUSampler, set: number) =>
    device.createBindGroup({
      layout: layouts.irradiance,
      entries: [
        { binding: 0, resource: { buffer: blocks.irradiance } },
        { binding: 1, resource: source },
        { binding: 2, resource: sampler },
        {
          binding: 3,
          resource: {
            buffer: harmonics,
            offset: set * HARMONICS_SET_BYTES,
            size: IRRADIANCE_VECTORS * 16,
          },
        },
      ],
    })
  const range = Array.from({ length: mips }, (_, mip) => mip)
  return {
    /** The clouds of each face, its layer read bilinearly by the composition. */
    clouds: over.clouds.map((layer) =>
      device.createBindGroup({
        layout: layouts.picture,
        entries: [
          { binding: 0, resource: layer },
          { binding: 1, resource: bilinear },
        ],
      }),
    ),
    /** Mip `m` from mip `m - 1` of the captured cube (none for the top mip). */
    downsample: range.map((mip) =>
      mip === 0
        ? undefined
        : filterGroup(cubeMipView(captured, mip - 1), bilinear, storageMip(captured, mip)),
    ),
    /** Mip `m` of filtered cube `w` from the captured cube. */
    convolve: [0, 1].map((cube) =>
      range.map((mip) => filterGroup(capturedCube, trilinear, storageMip(filtered, mip, cube))),
    ),
    /** The harmonics set `w` from filtered cube `w`, one texel at a time. */
    irradiance: filteredCubes.map((view, w) => irradianceGroup(view, nearest, w)),
    /** The harmonics set `w` from the captured cube's mips, read bilinearly. */
    capturedIrradiance: [0, 1].map((w) => irradianceGroup(capturedCube, bilinear, w)),
  }
}

/**
 * WHAT THE CAPTURE WRITES INTO AND READS, made for a cube of side `width` and clouds traced at
 * `cloudSide`, and made again when either changes:
 * - the captured cube: the sky of the faces, then its mips;
 * - the two filtered cubes, one texture of two cubes, one ready to be read while the other is written;
 * - the harmonics' buffer, a set of `IRRADIANCE_VECTORS` vec4s for each filtered cube, which the surfaces read;
 * - the clouds of the faces: the traced colour, a layer a face, and the depth range (zero: nothing
 *   in front), as large as the trace reads it;
 * - the blocks the passes read, a slot to a face or a dispatch, `BLOCK_STRIDE` bytes apart;
 * and the bind groups of the clouds' composition, the filter and the harmonics over them.
 */
export function createSkyLightTargets(
  device: GPUDevice,
  pipelines: SkyLightPipelines,
  width: number,
  cloudSide: number,
) {
  const mips = skyLightMipCount(width)
  const { captured, filtered } = createCubes(device, width, mips)
  const harmonics = device.createBuffer({
    label: 'Trillion3D sky light harmonics',
    size: HARMONICS_SET_BYTES * HARMONICS_SETS,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM,
  })
  const blocks = createBlocks(device)
  const skyView = createSkyView(device, pipelines.shape)
  const clouds = createCloudImages(device, cloudSide)
  /** What the trace writes and reads: every face's layer of the colour, and the depth range. */
  const cloudViews = {
    colour: clouds.colour.createView({ dimension: '2d-array' }),
    depthRange: clouds.depthRange.createView(),
  }
  const filteredCubes = [cubeOfArray(filtered, 0), cubeOfArray(filtered, 1)] as const
  const groups = createGroups(device, pipelines, {
    mips,
    captured,
    filtered,
    filteredCubes,
    blocks,
    harmonics,
    clouds: Array.from({ length: CUBE_FACES }, (_, face) =>
      clouds.colour.createView(faceLayer(face)),
    ),
  })
  return {
    width,
    cloudSide,
    mips,
    captured,
    filtered,
    harmonics,
    blocks,
    cloudViews,
    groups,
    /** The sky table of the capture, and its view. */
    skyView,
    skyViewView: skyView.createView(),
    /** The views the harmonics are summed from, a cube each. */
    filteredCubes,
    /** The view the lighting reads the filtered cubes through: both, as a cube array. */
    filteredArray: wholeCubeArray(filtered),
    /** Face `face` of the captured cube, mip 0, as a colour target. */
    faceTargets: cubeFaceTargets(captured),
    destroy() {
      for (const texture of [captured, filtered, skyView, ...Object.values(clouds)])
        texture.destroy()
      for (const buffer of [harmonics, ...Object.values(blocks)]) buffer.destroy()
    },
  }
}

/** What `createSkyLightTargets` made. */
export type SkyLightTargets = ReturnType<typeof createSkyLightTargets>
