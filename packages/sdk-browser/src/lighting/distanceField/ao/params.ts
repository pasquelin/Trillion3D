import type { DistanceFieldOcclusionSettings } from '../../../../../sdk-core/src/contracts/distanceFieldOcclusionOptions.ts'
import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { CENTIMETRES_PER_METRE } from '../../../../../sdk-core/src/page/format.ts'
import { putVec4 } from '../../../gpu/core/fieldLayout.ts'
import {
  eyeFrame,
  eyeFrameRecord,
  putPlanes,
  putScaledColumns,
  putScaledRows,
  writeWorldToView,
} from '../viewParams.ts'
import {
  AO_DOWNSAMPLE,
  BOUNDING_SPHERE_RINGS,
  CONE_HALF_ANGLE,
  CONE_STEPS,
  bentNormalFactorOf,
  coneDirectionList,
  coneDirections,
  coneGridJitter,
  occlusionBuffers,
  putConeDirections,
  tileCounts,
} from './cones.ts'
import { DFAO_FLAG, DFAO_PARAMS } from './layout.ts'

/** What an image tells the occlusion of the camera, in metres: the view-projections of this image and the last
 *  (world to clip, column-major), the camera's world matrix and projection, the depth range, whether the projection is a
 *  perspective, the sizes drawn and the scene buffers are made at, and the image's place in the sequences. */
export interface DfaoImage {
  view: readonly [number, number]
  extent: readonly [number, number]
  viewProjection: ArrayLike<number>
  previousViewProjection: ArrayLike<number>
  world: ArrayLike<number>
  projection: ArrayLike<number>
  near: number
  far: number
  perspective: boolean
  /** The image's number, which the cone directions' jitter follows; and its rank among the four of the cone grid's. */
  frame: number
  temporalIndex: number
  /** The surfaces' vectors of motion are there to read. */
  velocity: boolean
}

/** What the history gives the image: the size, in cells of the grid, of the view the last image drew, or none. */
export interface DfaoHistory {
  lastView: readonly [number, number] | undefined
}

/** What the passes of the image are told of the scene and the light. */
export interface DfaoScene {
  /** The meshes in the scene, and the index count of the bounding sphere's draw. */
  objects: number
  sphereIndices: number
  /** The occlusion distances of the sky light for the meshes' fields and the global one, in centimetres
   *  (`occlusionDistances`). */
  distances: { object: number; global: number }
}

const CM = CENTIMETRES_PER_METRE
/** Metres in a centimetre, worked out once: a fraction made at each call and handed to one the
 *  optimiser leaves in place is boxed. */
const PER_CM = 1 / CM
const scratch = new Float64Array(16)
const inverse = new Float64Array(16)
const current = new Float64Array(16)
const previous = new Float64Array(16)
const clipScaled = new Float32Array(16)
/** What the image's uniform is worked out from, written over at each image: the eye's frame, the cones'
 *  directions, the grid's and the tiles' sizes and the jitter. */
const frame = eyeFrameRecord()
const directions = coneDirectionList()
const sized = { grid: [0, 0] as [number, number], cones: [0, 0] as [number, number] }
const tiled: [number, number] = [0, 0]
const jitter: [number, number] = [0, 0]

/** The eye's frame: the world-to-view matrix and its inverse. */
function putViewFrames(out: Float32Array, image: DfaoImage) {
  const at = DFAO_PARAMS.at
  eyeFrame(image.world, frame)
  writeWorldToView(out, at.worldToView, frame)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out[at.viewToWorld + r * 4 + c] = frame.axes[r][c]
    out[at.viewToWorld + 12 + r] = frame.eye[r]
  }
  out[at.viewToWorld + 15] = 1
}

/** The matrices of the image: the unprojection of this image and the last, the view-projection in centimetres, the
 *  motion of a clip position between the two, the eye's frame and the frustum; the frustum's planes are counted. */
function putMatrices(out: Float32Array, image: DfaoImage) {
  const at = DFAO_PARAMS.at
  current.set(image.viewProjection)
  previous.set(image.previousViewProjection)
  invertMatrix4(inverse, current)
  putScaledRows(out, at.unprojectToWorld, inverse, CM)
  putScaledColumns(out, at.viewProjection, current, PER_CM)
  multiplyMatrix4(scratch, previous, inverse)
  out.set(scratch, at.clipToPreviousClip)
  invertMatrix4(inverse, previous)
  putScaledRows(out, at.previousUnproject, inverse, CM)
  putViewFrames(out, image)
  putScaledColumns(clipScaled, 0, image.viewProjection, PER_CM)
  return putPlanes(out, at.planes, clipScaled)
}

/** The tangent of the cones' half angle, worked out once. */
const CONE_HALF_ANGLE_TAN = Math.tan(CONE_HALF_ANGLE)

/** How the last image's view falls in the history (`HistoryScreenPositionScaleBias`, `HistoryUVMinMax`), in cells
 *  of a grid of `grid`; with no last view the history is not read, and these are zeros. */
function putHistoryView(out: Float32Array, last: DfaoHistory['lastView'], grid: readonly number[]) {
  const scale = DFAO_PARAMS.at.historyScale,
    uv = DFAO_PARAMS.at.historyUv
  if (!last) {
    out.fill(0, scale, scale + 4)
    out.fill(0, uv, uv + 4)
    return
  }
  const w = last[0],
    h = last[1]
  out[scale] = w / grid[0] / 2
  out[scale + 1] = h / grid[1] / -2
  out[scale + 2] = h / 2 / grid[1]
  out[scale + 3] = w / 2 / grid[0]
  out[uv] = 0.5 / grid[0]
  out[uv + 1] = 0.5 / grid[1]
  out[uv + 2] = (w - 0.5) / grid[0]
  out[uv + 3] = (h - 0.5) / grid[1]
}

/** The conservative radius scale of the bounding sphere (`BOUNDING_SPHERE_RINGS`), worked out once. */
const SPHERE_RADIUS_SCALE = 1 / Math.cos(Math.PI / BOUNDING_SPHERE_RINGS)

/** Writes the jitter, the history's weights, the view's bounds, the lens and the depth's range of the uniform. */
function putImageParams(
  floats: Float32Array,
  image: DfaoImage,
  settings: DistanceFieldOcclusionSettings,
  history: DfaoHistory,
  grid: readonly number[],
) {
  const at = DFAO_PARAMS.at
  coneGridJitter(image.temporalIndex, settings.useJitter, settings.useHistory, jitter)
  let o = at.jitter
  floats[o] = jitter[0]
  floats[o + 1] = jitter[1]
  floats[o + 2] = SPHERE_RADIUS_SCALE
  floats[o + 3] = 0
  o = at.history
  floats[o] = settings.historyWeight
  floats[o + 1] = settings.historyDistanceThreshold
  floats[o + 2] = settings.stabilityPass ? 1 : 0
  floats[o + 3] = 0
  const viewX = Math.floor(image.view[0] / AO_DOWNSAMPLE),
    viewY = Math.floor(image.view[1] / AO_DOWNSAMPLE)
  putHistoryView(floats, history.lastView, grid)
  o = at.uvMax
  floats[o] = (viewX - 0.51) / grid[0]
  floats[o + 1] = (viewY - 0.51) / grid[1]
  floats[o + 2] = (viewX - 0.5 - AO_DOWNSAMPLE) / grid[0]
  floats[o + 3] = (viewY - 0.5 - AO_DOWNSAMPLE) / grid[1]
  o = at.lens
  floats[o] = image.projection[0]
  floats[o + 1] = image.projection[5]
  floats[o + 2] = image.near * CM
  floats[o + 3] = 0
  o = at.depth
  floats[o] = image.perspective ? image.near : image.far - image.near
  floats[o + 1] = image.perspective ? 0 : image.near
  floats[o + 2] = image.perspective ? 1 : 0
  floats[o + 3] = 0
}

/**
 * Writes the uniform of the image (`DFAO_PARAMS`) into `floats` and `words`, two views of the same buffer:
 * everything the passes read of the settings, the image, the scene and the sky light's distances. The share of
 * the last image kept, the cones' directions and the jitter follow the image's rank. `useHistory` says the history
 * is read this image (the settings' and the last image there).
 */
export function writeDfaoParams(
  floats: Float32Array,
  words: Uint32Array,
  image: DfaoImage,
  settings: DistanceFieldOcclusionSettings,
  scene: DfaoScene,
  history: DfaoHistory,
) {
  const at = DFAO_PARAMS.at
  const planes = putMatrices(floats, image)
  coneDirections(
    settings.relaxedSampleSet,
    settings.jitterConeDirections,
    image.frame,
    directions,
  )
  putConeDirections(floats, at.directions, directions)
  const { grid, cones } = occlusionBuffers(image.extent, sized)
  const tiles = tileCounts(image.view[0], image.view[1], tiled)
  const flags =
    (image.velocity ? DFAO_FLAG.velocity : 0) |
    (image.view[0] / AO_DOWNSAMPLE < grid[0] || image.view[1] / AO_DOWNSAMPLE < grid[1]
      ? DFAO_FLAG.clampView
      : 0)
  putVec4(words, at.grid, grid[0], grid[1], image.view[0], image.view[1])
  putVec4(words, at.cones, cones[0], cones[1], tiles[0], tiles[1])
  putVec4(words, at.counts, planes, scene.objects, scene.sphereIndices, flags)
  // The fractions written here, none handed to a call: one the optimiser leaves a call is boxed.
  const exponent = settings.stepExponentScale,
    reach = scene.distances.object
  let o = at.distances
  floats[o] = reach
  // The step the cones' samples start at: the farthest sample of a cone over the meshes' reach.
  floats[o + 1] = reach / (1 + CONE_HALF_ANGLE_TAN) / 2 ** (exponent * (CONE_STEPS - 1))
  floats[o + 2] = exponent
  floats[o + 3] = settings.maxViewDistance
  o = at.global
  floats[o] = scene.distances.global
  floats[o + 1] = CONE_HALF_ANGLE_TAN
  floats[o + 2] = bentNormalFactorOf(settings.relaxedSampleSet)
  floats[o + 3] = 1 / ((1 - settings.viewFadeDistanceScale) * settings.maxViewDistance)
  putImageParams(floats, image, settings, history, grid)
}
