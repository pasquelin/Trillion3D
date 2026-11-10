import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { standInTexture } from '../../gpu/core/standIns.ts'
import { texelBytesOf } from '../../gpu/core/textureBytes.ts'
import { arrayView, layerView } from '../../gpu/core/textureViews.ts'
import { keptTexture } from './keptTexture.ts'
import { CLOSEST_FORMAT, MARKS_FORMAT } from './velocityWgsl.ts'
import { REPROJECTED_FORMAT, FLICKER_FORMAT } from './reprojectWgsl.ts'
import { THIN_GEOMETRY_FORMAT } from './thinGeometryWgsl.ts'
import { REJECTION_FORMAT } from './rejectionWgsl.ts'
import { LDR_LUMA, type StorageForm, type StorageResource } from './storageForms.ts'
import { SCENE_COLOR_WORDS } from './colorSpaceWgsl.ts'
import { MEASURE_LAYER_COUNT, MEASURE_LAYERS } from './flickerLumaWgsl.ts'
import { FIELD_FORMAT, FIELD_LAYERS } from './reprojectionFieldWgsl.ts'
import { slotsOf, type FrameSequence } from './historyFrames.ts'
import type { HistoryFormats } from './historyShape.ts'
import type { AnalysisStep } from './levels.ts'
import type { ShadingGridTerms } from './view.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'

/** The closest occluders scattered where they stood: a word per render texel, and a second one
 *  under an orthographic projection (`velocityWgsl.ts`), made by the first orthographic image. */
const OCCLUDER_BYTES = 4

/** The render-resolution targets of one image, each named by what it holds between which passes:
 *  the closest depth, the reprojection word and the velocity marks. The vectors the reprojection
 *  starts from are the velocity stage's (`../velocity.ts`), which the motion blur reads after the
 *  pass: none is kept here. */
const TRANSIENT_FORMATS = {
  closest: CLOSEST_FORMAT,
  reprojected: REPROJECTED_FORMAT,
  marks: MARKS_FORMAT,
} as const
/** The layers of the reprojection field (`FIELD_LAYERS`): the hole-filled vector, and the jacobian
 *  where the history reprojects by the field. */
const fieldLayersOf = (field: boolean) => (field ? 2 : 1)
/** The flicker histories: two taking turns, one read while the other is written (`flickerSlots`). */
const FLICKER_SLOTS = 2
/** The scene colour the reprojection writes as a buffer in the history's colour format
 *  (`SCENE_COLOR_WORDS`), which the history update reads. */
const SCENE_COLOR_BYTES = 4 * SCENE_COLOR_WORDS
/** What the reprojection field adds beside its layers: its boundary. */
const BOUNDARY_FORMAT = FIELD_FORMAT

const bytesOf = (formats: Record<string, GPUTextureFormat>) =>
  Object.values(formats).reduce((bytes, format) => bytes + texelBytesOf(format), 0)

/** Bytes per render pixel of the analysis's render-resolution targets for a history that reprojects
 *  by the field when `field` and runs the anti-aliaser when `antiAliased` (the LDR luma it browses
 *  is made then alone), whose anti-aliaser's target is of `formats` (`HistoryFormats`): its scene
 *  colour buffer, its targets, the anti-aliaser's, the layers of the field, the thin geometry
 *  history, the field's boundary where it reprojects by it, and a perspective's occluder word — an
 *  orthographic view adds one word more. */
export const analysisBytesPerPixel = (
  field: boolean,
  antiAliased: boolean,
  { antiAlias, measure, luma }: AnalysisFormats,
) =>
  bytesOf(TRANSIENT_FORMATS) +
  MEASURE_LAYER_COUNT * texelBytesOf(measure) +
  SCENE_COLOR_BYTES +
  texelBytesOf(antiAlias) +
  (antiAliased ? LDR_LUMA.texelBytes[luma] : 0) +
  fieldLayersOf(field) * texelBytesOf(FIELD_FORMAT) +
  texelBytesOf(THIN_GEOMETRY_FORMAT) +
  (field ? texelBytesOf(BOUNDARY_FORMAT) : 0) +
  OCCLUDER_BYTES

/** Bytes per texel of the grid the shading analysis runs on (`gridSizeOf`) for a history that keeps
 *  the frames of `sequence`, whose shading histories are of `formats`: the rejection, the two flicker
 *  histories and a shading history for each frame. */
export const gridBytesPerTexel = (sequence: FrameSequence, { guide }: AnalysisFormats) =>
  texelBytesOf(REJECTION_FORMAT) +
  FLICKER_SLOTS * texelBytesOf(FLICKER_FORMAT) +
  slotsOf(sequence) * texelBytesOf(guide)

/** The grid texels of `step` render texels a side along a side of `side` render texels: those over
 *  the step, rounded up — what a frame reads without making a pair (`gridSizeOf`). */
export const gridSideOf = (side: number, step: AnalysisStep) => ceilDiv(side, step)

/** @internal The grid of `step` render texels a side over `width × height` render texels
 *  (`gridSideOf`); read by `analysisGrid.test.ts`. */
export const gridSizeOf = (width: number, height: number, step: AnalysisStep) =>
  [gridSideOf(width, step), gridSideOf(height, step)] as const

/** The bytes of the analysis's targets at the render size `width × height` for a history of `shape`
 *  on a grid of `step`, `extraOccluderSlices` occluder words a texel beyond the first (an
 *  orthographic image's): its render-resolution targets and those of its grid. */
export const analysisBytes = (
  width: number,
  height: number,
  { sequence, field, antiAlias, formats }: Omit<AnalysisShape, 'step'>,
  step: AnalysisStep,
  extraOccluderSlices: number,
) => {
  const [gridWidth, gridHeight] = gridSizeOf(width, height, step)
  return (
    width *
      height *
      (analysisBytesPerPixel(field, antiAlias, formats) + extraOccluderSlices * OCCLUDER_BYTES) +
    gridWidth * gridHeight * gridBytesPerTexel(sequence, formats)
  )
}

/** The formats an analysis stores to: the anti-aliaser's target, the shading histories and the
 *  scene colour, in the history's colour format. */
export type AnalysisFormats = Pick<
  HistoryFormats,
  'antiAlias' | 'guide' | 'color' | 'measure' | 'luma'
>

/** What an analysis is made for: the frames its history keeps, whether it reprojects by the field,
 *  its formats and the step of its grid. */
export interface AnalysisShape {
  readonly sequence: FrameSequence
  readonly field: boolean
  /** Whether the level runs the spatial anti-aliaser, which the LDR luma is made for. */
  readonly antiAlias: boolean
  readonly formats: AnalysisFormats
  /** The step of the grid the shading analysis runs on (`analysisStepOf`). */
  readonly step: AnalysisStep
}

/** The analysis's targets: the views its passes name, at the render size and on its grid, and the
 *  occluder words. */
export type AnalysisTargetViews = Record<keyof typeof TRANSIENT_FORMATS, GPUTextureView> & {
  /** The shading rejection on its grid, which the anti-aliaser and the history update read. */
  rejection: GPUTextureView
  /** The reprojection field, all its layers (the shading rejection writes the resurrected pixels'),
   *  then its vector's layer alone (the reprojection writes it, the history update reads it), its
   *  jacobian's (the nearest velocity writes it; a stand-in where the history reprojects by no
   *  field) and its boundary (likewise). */
  field: GPUTextureView
  vectors: GPUTextureView
  jacobian: GPUTextureView
  boundary: GPUTextureView
  /** The flicker histories on the grid, taking turns: the shading rejection reads the one the last
   *  image wrote and writes the other. */
  flickers: GPUTextureView[]
  /** The scene colour (`sceneColorWgsl`) of each render texel. */
  sceneColor: GPUBuffer
  /** The LDR luma the reprojection writes as the groups bind it: an `r8unorm` texture, or a buffer
   *  of packed bytes (`StorageForm`), where the level runs the anti-aliaser; a texel or a word
   *  standing in else. */
  luma: GPUTextureView | GPUBufferBinding
  /** The thin geometry detection's output, which its weight relaxation reads (`thinGeometryWgsl.ts`). */
  thin: GPUTextureView
  /** The measures and the thin geometry's outputs, a layer each (`MEASURE_LAYERS`): the flicker
   *  luma and the material's coverage measured before the translucency, the thin geometry's mask
   *  and coverage history. */
  measureLuma: GPUTextureView
  measureCoverage: GPUTextureView
  thinMask: GPUTextureView
  thinHistory: GPUTextureView
  /** The shading history of each frame of the history on the grid, by slot (`slotsOf`). */
  guides: GPUTextureView[]
  antiAliasing: GPUTextureView
  occluders: GPUBuffer
  /** The occluder words a render texel has: one, two once an orthographic image was drawn. */
  occluderSlices: number
}

/** The textures of one size the analysis makes, kept in `textures`: `target` and `named` make them
 *  at `size`, `layered` one of layers, `standIn` one that stands for a target not made. */
function createTextureMaker(
  device: GPUDevice,
  size: { width: number; height: number },
  textures: GPUTexture[],
) {
  /** A target of `format` at the size, `layers` of them. */
  const texture = (label: string, format: GPUTextureFormat, layers = 1) => {
    return keptTexture(device, textures, {
      label,
      size: { ...size, depthOrArrayLayers: layers },
      format,
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    })
  }
  return {
    target: (label: string, format: GPUTextureFormat) => texture(label, format).createView(),
    /** What stands in for a target of `format` that is not made: a texel bound, never read, written
     *  where a program's store is folded away. */
    standIn(label: string, format: GPUTextureFormat) {
      const made = standInTexture(device, label, format, { storage: true })
      textures.push(made)
      return made.createView()
    },
    /** A target of `layers` layers of `format`: the view of all of them, and one of each. */
    layered(label: string, format: GPUTextureFormat, layers: number) {
      const made = texture(label, format, layers)
      return {
        all: arrayView(made),
        layer: (at: number) => layerView(made, at),
      }
    },
    /** One target for each of `formats`, named by it. */
    named: <Name extends string>(formats: Record<Name, GPUTextureFormat>) =>
      Object.fromEntries(
        Object.entries<GPUTextureFormat>(formats).map(([name, format]) => [
          name,
          texture(`Trillion3D TAA ${name}`, format).createView(),
        ]),
      ) as Record<Name, GPUTextureView>,
  }
}

/** The textures and buffers the analysis makes, given back together (`clear`): those of the render
 *  size, and those of its grid's (`grid`); `occluders` makes the buffer the views remake and give
 *  back itself. */
function createTargetPool(device: GPUDevice) {
  const textures: GPUTexture[] = [],
    buffers: GPUBuffer[] = []
  const size = { width: 0, height: 0 }
  const gridSize = { width: 0, height: 0 }
  const storageBuffer = (label: string, words: number) =>
    device.createBuffer({ label, size: Math.max(4, 4 * words), usage: GPUBufferUsage.STORAGE })
  return {
    size,
    gridSize,
    ...createTextureMaker(device, size, textures),
    grid: createTextureMaker(device, gridSize, textures),
    /** A storage buffer of `words` words. */
    buffer: (label: string, words: number) => {
      const made = storageBuffer(label, words)
      buffers.push(made)
      return made
    },
    /** The buffer of `slices` occluder words for each texel of the size. */
    occluders: (slices: number) =>
      device.createBuffer({
        label: 'Trillion3D TAA closest occluders',
        size: slices * size.width * size.height * OCCLUDER_BYTES,
        usage: GPUBufferUsage.STORAGE,
      }),
    /** Retires every texture and buffer and forgets the size. */
    clear() {
      for (const made of textures) retire(device, made)
      for (const made of buffers) retire(device, made)
      textures.length = buffers.length = 0
      size.width = size.height = gridSize.width = gridSize.height = 0
    },
  }
}

/** The target of `resource` in `form`: made where `used`, else a texel or a word standing in. */
function storageTarget(
  pool: ReturnType<typeof createTargetPool>,
  resource: StorageResource,
  form: StorageForm,
  used: boolean,
) {
  const { label, format } = resource
  if (form === 'texture')
    return used ? pool.target(label, format) : pool.standIn(`${label} none`, format)
  const words = used ? resource.words(pool.size.width * pool.size.height) : 1
  return { buffer: pool.buffer(label, words) }
}

/** The views of the analysis's targets at the pool's sizes for a history of `shape`. */
function makeViews(
  pool: ReturnType<typeof createTargetPool>,
  shape: AnalysisShape,
): AnalysisTargetViews {
  const transient = pool.named(TRANSIENT_FORMATS)
  const field = pool.layered('Trillion3D TAA field', FIELD_FORMAT, fieldLayersOf(shape.field))
  const measure = pool.layered(
    'Trillion3D TAA measures',
    shape.formats.measure,
    MEASURE_LAYER_COUNT,
  )
  const guides = Array.from({ length: slotsOf(shape.sequence) }, (_, slot) =>
    pool.grid.target(`Trillion3D TAA shading history ${slot}`, shape.formats.guide),
  )
  return {
    ...transient,
    rejection: pool.grid.target('Trillion3D TAA rejection', REJECTION_FORMAT),
    field: field.all,
    vectors: field.layer(FIELD_LAYERS.vector),
    jacobian: shape.field
      ? field.layer(FIELD_LAYERS.jacobian)
      : pool.standIn('Trillion3D TAA jacobian none', FIELD_FORMAT),
    boundary: shape.field
      ? pool.target('Trillion3D TAA boundary', BOUNDARY_FORMAT)
      : pool.standIn('Trillion3D TAA boundary none', BOUNDARY_FORMAT),
    flickers: Array.from({ length: FLICKER_SLOTS }, (_, slot) =>
      pool.grid.target(`Trillion3D TAA flicker history ${slot}`, FLICKER_FORMAT),
    ),
    sceneColor: pool.buffer(
      'Trillion3D TAA scene colour',
      pool.size.width * pool.size.height * SCENE_COLOR_WORDS,
    ),
    luma: storageTarget(pool, LDR_LUMA, shape.formats.luma, shape.antiAlias),
    thin: pool.target('Trillion3D TAA thin geometry', THIN_GEOMETRY_FORMAT),
    measureLuma: measure.layer(MEASURE_LAYERS.luma),
    measureCoverage: measure.layer(MEASURE_LAYERS.coverage),
    thinMask: measure.layer(MEASURE_LAYERS.mask),
    thinHistory: measure.layer(MEASURE_LAYERS.history),
    guides,
    antiAliasing: pool.target('Trillion3D TAA spatial anti-aliasing', shape.formats.antiAlias),
    occluders: pool.occluders(1),
    occluderSlices: 1,
  }
}

/** What the targets of an analysis change after they are made, each making the groups that name them again
 *  (`onDrop`). */
function regrowthOf(
  device: GPUDevice,
  pool: ReturnType<typeof createTargetPool>,
  onDrop: () => void,
) {
  return {
    /** The second occluder word of every render texel, for the first orthographic image: the groups
     *  that name the words are made again. */
    addOccluderSlice(views: AnalysisTargetViews) {
      retire(device, views.occluders)
      views.occluders = pool.occluders(2)
      views.occluderSlices = 2
      onDrop()
    },
  }
}

/**
 * THE TARGETS OF THE TEMPORAL PASS'S ANALYSIS, made at the render targets' size (`allocate`), the
 * largest a frame is drawn at, and on the grid of the step its shading analysis runs on over that
 * size (`gridSizeOf`) — its shading, flicker and rejection —, for the history of a `shape`, and
 * given back (`release`; `onDrop` tells the groups that name them).
 */
export function createAnalysisTargets(device: GPUDevice, onDrop: () => void) {
  const pool = createTargetPool(device)
  let made: AnalysisTargetViews | undefined
  let kept: AnalysisShape | undefined
  const shading: { grid: number[]; step: AnalysisStep } = { grid: [0, 0], step: 2 }
  const drop = () => {
    if (made) {
      retire(device, made.occluders)
    }
    pool.clear()
    made = undefined
    onDrop()
  }
  return joined({
    /** The targets, made. */
    get views() {
      if (!made) throw new Error('TAA_ANALYSIS_TARGETS_MISSING')
      return made
    },
    /** The shape the targets were made for, none before `allocate`. */
    get shape() {
      return kept
    },
    /** The size the targets are made at, 0 × 0 before `allocate`. */
    get width() {
      return pool.size.width
    },
    get height() {
      return pool.size.height
    },
    /** The grid the shading analysis runs on, the uniform's (`writeTaaView`): the size its targets
     *  are made at, 0 × 0 before `allocate`, and the step they were made for, the 2 before. */
    get shading(): ShadingGridTerms {
      shading.grid[0] = pool.gridSize.width
      shading.grid[1] = pool.gridSize.height
      shading.step = kept?.step ?? 2
      return shading
    },
    /** Bytes of the targets as allocated. */
    get bytes() {
      if (!made || !kept) return 0
      const { width, height } = pool.size
      return analysisBytes(width, height, kept, kept.step, made.occluderSlices - 1)
    },
    /** Makes the targets at `w × h` for `shape`, the former ones dropped: the render-resolution
     *  histories start empty. */
    allocate(w: number, h: number, shape: AnalysisShape) {
      drop()
      pool.size.width = w
      pool.size.height = h
      const [gridWidth, gridHeight] = gridSizeOf(w, h, shape.step)
      pool.gridSize.width = gridWidth
      pool.gridSize.height = gridHeight
      kept = shape
      made = makeViews(pool, shape)
    },
    ...regrowthOf(device, pool, onDrop),
    release: drop,
  })
}
