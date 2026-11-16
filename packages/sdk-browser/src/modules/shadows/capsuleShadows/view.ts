import { alignUp, nextPow2 } from '../../../../../math/src/scalar/integers.ts'
import { shapeView, type ShapeHolder, type ShapeMaker } from '../../../gpu/core/shapeView.ts'
import { textureBytesOf } from '../../../gpu/core/textureBytes.ts'
import { viewResources, type ViewTexture } from '../../../lighting/distanceField/viewResources.ts'
import {
  CAPSULE_BENT_NORMAL_FORMAT,
  CAPSULE_FACTORS_FORMAT,
  CAPSULE_PARAM_BYTES,
  LIGHT_DIRECTION_PARAM_FLOATS,
  UPSAMPLE_PARAM_BYTES,
} from './layout.ts'
import { capsuleFactorsSize, capsuleGrid } from './plan.ts'
import {
  CAPSULE_SHAPE_FLOATS,
  LIGHT_DIRECTION_WORDS,
} from '../../../lighting/capsuleShadows/shapes.ts'

const LABEL = 'Trillion3D capsule shadows'

/** The passes of an image a view has room for: one for each light that casts capsule shadows, then the indirect and the sky light's. */
export const CAPSULE_SLOTS = 16

/** The alignment of a window of a buffer a bind group names. */
const ALIGN = 256
const aligned = (bytes: number) => alignUp(bytes, ALIGN)

/**
 * What decides the size of a view's resources: the image's extent and the factors' downsample, the shapes, the light records and the
 * distance-field casters a pass has room for (rounded up to a power of two, only growing), and the size of the bent normal the sky light's pass
 * writes (none until it is asked).
 */
export interface CapsuleShape {
  extent: readonly [number, number]
  downsample: number
  shapes: number
  records: number
  casters: number
  bent: readonly [number, number] | undefined
}

/** The room a count asks, a power of two of at least 64. */
export const capsuleRoom = (count: number) => nextPow2(Math.max(count, 64))

/** Whether two shapes agree. */
const sameShape = (a: CapsuleShape, b: CapsuleShape) =>
  a.extent[0] === b.extent[0] &&
  a.extent[1] === b.extent[1] &&
  a.downsample === b.downsample &&
  a.shapes === b.shapes &&
  a.records === b.records &&
  a.casters === b.casters &&
  (a.bent === b.bent ||
    (!!a.bent && !!b.bent && a.bent[0] === b.bent[0] && a.bent[1] === b.bent[1]))

/**
 * A VIEW'S CAPSULE SHADOW RESOURCES: the shadow factors (a texture at a fraction of the image) and the tiles' counts, the windows of the
 * shapes, light records and casters each pass of an image writes (one window a pass, so the passes of an image do not overwrite one
 * another's data before the commands run), the passes' uniforms, the light directions the GPU derives, and the bent normal the sky light's pass
 * writes. Held on the frame's state and counted in its bytes.
 */
export interface CapsuleView {
  readonly shape: CapsuleShape
  readonly factors: ViewTexture
  readonly tileCounts: GPUBuffer
  readonly params: GPUBuffer
  readonly upsampleParams: GPUBuffer
  readonly shapes: GPUBuffer
  readonly lights: GPUBuffer
  readonly derivedLights: GPUBuffer
  readonly directionParams: GPUBuffer
  readonly casters: GPUBuffer
  readonly bent: ViewTexture | undefined
  /** The windows' sizes in bytes. */
  readonly window: { readonly shapes: number; readonly lights: number; readonly casters: number }
  /** The bind groups the passes were made over, kept while what they name is the same (`frame.ts`). */
  readonly groups: CapsuleGroups
  readonly bytes: number
  dispose(): void
}

/** A bind group a view keeps while what it was made over is the same (`frame.ts`, `keptGroup`):
 *  those values and the group. */
export interface Kept {
  readonly over: unknown[]
  group: GPUBindGroup | undefined
  /** Whether a pass of this image bound it: the image's end lets an unused one go (`letGoUnusedReads`). */
  used: boolean
}

/** The groups a view keeps: one of the lightmap, the sky light and the fields' scene; by slot those
 *  of the light directions, the upsample and the composition into a sun's mask; by slot and program
 *  those of the shadow passes (`slot * CAPSULE_KEY_COUNT + key.index`). */
export interface CapsuleGroups {
  readonly lightmap: Kept
  readonly sky: Kept
  readonly scene: Kept
  readonly directions: Kept[]
  readonly upsample: Kept[]
  readonly compose: Kept[]
  readonly shadow: Kept[]
}

/** A kept group, none made yet. */
const kept = (): Kept => ({ over: [], group: undefined, used: false })

/** The groups of a view, none made yet. */
export const createCapsuleGroups = (): CapsuleGroups => ({
  lightmap: kept(),
  sky: kept(),
  scene: kept(),
  directions: [],
  upsample: [],
  compose: [],
  shadow: [],
})

/** The kept group at `at` of `list`, made where none is. */
export const keptAt = (list: Kept[], at: number) => (list[at] ??= kept())

/** The factors' size: the image's extent over the downsample. */
const factorsExtent = (shape: CapsuleShape) => capsuleFactorsSize(shape.extent, shape.downsample)

/** The sizes in bytes of the view's buffers, by name. */
function bufferSizes(shape: CapsuleShape) {
  const grid = capsuleGrid(shape.extent, shape.downsample, false)
  const tiles = grid.tilesAcross * grid.tilesDown
  return {
    tileCounts: tiles * 4,
    params: CAPSULE_SLOTS * aligned(CAPSULE_PARAM_BYTES),
    upsampleParams: CAPSULE_SLOTS * aligned(UPSAMPLE_PARAM_BYTES),
    shapes: CAPSULE_SLOTS * aligned(shape.shapes * CAPSULE_SHAPE_FLOATS * 4),
    lights: CAPSULE_SLOTS * aligned(shape.records * LIGHT_DIRECTION_WORDS * 4),
    derivedLights: CAPSULE_SLOTS * aligned(shape.records * LIGHT_DIRECTION_WORDS * 4),
    directionParams: CAPSULE_SLOTS * aligned(LIGHT_DIRECTION_PARAM_FLOATS * 4),
    casters: CAPSULE_SLOTS * aligned(shape.casters * 4),
  }
}

function capsuleViewBytes(shape: CapsuleShape) {
  const texture = (size: readonly number[], format: GPUTextureFormat) =>
    textureBytesOf({ size: [size[0], size[1]], format }) ?? 0
  return (
    Object.values(bufferSizes(shape)).reduce((sum, bytes) => sum + bytes, 0) +
    texture(factorsExtent(shape), CAPSULE_FACTORS_FORMAT) +
    (shape.bent ? texture(shape.bent, CAPSULE_BENT_NORMAL_FORMAT) : 0)
  )
}

function makeView(device: GPUDevice, shape: CapsuleShape, bytes: number): CapsuleView {
  const sizes = bufferSizes(shape)
  const { sized: buffer, texture, dispose } = viewResources(device, LABEL, sizes)
  const STORAGE = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
  const UNIFORM = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
  return {
    shape,
    factors: texture(
      'factors',
      factorsExtent(shape),
      CAPSULE_FACTORS_FORMAT,
      GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    ),
    tileCounts: buffer('tileCounts', STORAGE),
    params: buffer('params', UNIFORM),
    upsampleParams: buffer('upsampleParams', UNIFORM),
    shapes: buffer('shapes', STORAGE),
    lights: buffer('lights', STORAGE),
    derivedLights: buffer('derivedLights', STORAGE),
    directionParams: buffer('directionParams', UNIFORM),
    casters: buffer('casters', STORAGE),
    bent: shape.bent
      ? texture(
          'bent normal',
          shape.bent,
          CAPSULE_BENT_NORMAL_FORMAT,
          GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
        )
      : undefined,
    window: {
      shapes: aligned(shape.shapes * CAPSULE_SHAPE_FLOATS * 4),
      lights: aligned(shape.records * LIGHT_DIRECTION_WORDS * 4),
      casters: aligned(shape.casters * 4),
    },
    groups: createCapsuleGroups(),
    bytes,
    dispose,
  }
}

/** The byte offsets of the windows of a slot. */
export interface SlotOffsets {
  params: number
  upsampleParams: number
  shapes: number
  lights: number
  casters: number
  directionParams: number
}

/** The byte offsets of the windows of a slot, written into `out`: the uniforms' blocks are one stride a slot. */
export function slotOffsets(
  view: Pick<CapsuleView, 'window'>,
  slot: number,
  out: SlotOffsets = {
    params: 0,
    upsampleParams: 0,
    shapes: 0,
    lights: 0,
    casters: 0,
    directionParams: 0,
  },
) {
  out.params = slot * aligned(CAPSULE_PARAM_BYTES)
  out.upsampleParams = slot * aligned(UPSAMPLE_PARAM_BYTES)
  out.shapes = slot * view.window.shapes
  out.lights = slot * view.window.lights
  out.casters = slot * view.window.casters
  out.directionParams = slot * aligned(LIGHT_DIRECTION_PARAM_FLOATS * 4)
  return out
}

/** The binding of the window of a buffer of `size` bytes at `offset`. */
export const windowOf = (buffer: GPUBuffer, offset: number, size: number): GPUBufferBinding => ({
  buffer,
  offset,
  size,
})

/** The blocks' sizes the uniforms are bound at. */
export const BLOCK_BYTES = {
  params: CAPSULE_PARAM_BYTES,
  upsampleParams: UPSAMPLE_PARAM_BYTES,
} as const

/** The capsule shadows' views: a view keeps a copy of the shape it is made of. */
const CAPSULE_VIEWS: ShapeMaker<CapsuleShape, CapsuleView> = {
  what: 'the capsule shadows',
  bytes: capsuleViewBytes,
  make: (device, shape, asked) =>
    makeView(
      device,
      {
        ...shape,
        extent: [shape.extent[0], shape.extent[1]],
        bent: shape.bent && [shape.bent[0], shape.bent[1]],
      },
      asked,
    ),
}

/**
 * The view of `shape`, held by `holder` (`shapeView`): the one it holds while it is that — asked at each pass, it makes nothing —, else
 * made where the device's budget leaves room; none where it does not, and the reason: the image is then lit without the capsule shadows.
 */
export const ensureCapsuleView = (
  holder: ShapeHolder<CapsuleView>,
  device: GPUDevice,
  shape: CapsuleShape,
) =>
  shapeView(
    holder,
    device,
    !!holder.view && sameShape(holder.view.shape, shape),
    shape,
    CAPSULE_VIEWS,
  )
