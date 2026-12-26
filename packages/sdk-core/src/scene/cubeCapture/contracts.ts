import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import { isFiniteTuple } from '../../../../math/src/scalar/allFinite.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import {
  IDENTITY_MATRIX,
  checkPlaced,
  columnLength,
  heldNumber,
  volumeRefusal,
  type VolumeRefusal,
} from '../volume/objectFields.ts'
import { CUBE_CAPTURE_OBJECT_RULES, CUBE_CAPTURE_SHAPES, type CubeCaptureShape } from './rules.ts'

export type { CubeCaptureShape } from './rules.ts'

/**
 * A CUBE CAPTURE (`SceneCubeCapture`): a place the scene is captured from into a cube, which the
 * surfaces around it read as the light that comes from far away — what a rough surface reflects where neither
 * the screen nor the scene's rays answer it, and the sky light only gives the sky. A capture has a shape, a
 * sphere or a box, that says where it reaches; inside it the cube is read as if the scene it holds were
 * the shape itself (the ray is intersected with the shape, so a reflection moves with the viewer), and it
 * fades out toward the shape's edge so the sky light and the other captures take over there. Where captures
 * overlap, the smallest is read first and lets through what it does not cover (`cubeCaptureSorted`).
 *
 * Its place is a matrix of its own space to the world's, metres, as the objects of the volume have: its
 * translation is the capture's centre, and for a box the lengths of the columns are the box's half extents
 * (a box of the identity is the cube of two metres on a side) and the columns' directions its axes. A sphere
 * takes its radius from `influenceRadius`, whatever the scale; shear and reflection are left out.
 */

/** A cube capture, as a host declares it. */
export interface SceneCubeCapture {
  /** Its name; unique among the cube captures. */
  id: string
  /** What it reaches over: a `'sphere'` (the default) or a `'box'`.
   *  @defaultValue "sphere" */
  shape?: CubeCaptureShape
  /** Its place: sixteen numbers, column-major, its own space to the world's, metres. The identity by default. */
  matrix?: readonly number[]
  /** A sphere's radius, metres, at least 0.08 (held to it); 30 by default. A box has none: its extents are its matrix's scale.
   *  @defaultValue 30 @unit metres */
  influenceRadius?: number
  /** A box's transition, metres, 0 or more (held to it): the distance inside its faces over which its cube fades out; 1 by
   *  default. A sphere has none.
   *  @defaultValue 1 @unit metres */
  boxTransitionDistance?: number
  /** The factor the capture's light is multiplied by, 0 or more (held to it); 1 by default.
   *  @defaultValue 1 */
  brightness?: number
  /** Where the scene is captured from, relative to the capture's centre, in the world's axes, metres; the centre itself by default.
   *  The cube is read as seen from this point too.
   *  @defaultValue [0, 0, 0] @unit metres */
  captureOffset?: readonly [number, number, number]
}

/** A cube capture with every field set and held to its range. */
export interface ResolvedCubeCapture {
  id: string
  shape: CubeCaptureShape
  matrix: readonly number[]
  influenceRadius: number
  boxTransitionDistance: number
  brightness: number
  captureOffset: readonly [number, number, number]
}

const refuse: VolumeRefusal = volumeRefusal('INVALID_SCENE_CUBE_CAPTURE', 'cube capture')

/**
 * The cube capture `capture` declares with every field set and held to its range: the identity placement where
 * it names none, the defaults the rest.
 * @throws EngineError `INVALID_SCENE_CUBE_CAPTURE` naming the field that is no finite number, a shape that is
 *   neither, a captureOffset of other than three numbers, or a matrix of sixteen whose columns are all of a length above 0.
 */
export function resolveCubeCapture(capture: SceneCubeCapture): ResolvedCubeCapture {
  const { id, matrix = IDENTITY_MATRIX } = capture
  checkPlaced(refuse, id, matrix)
  const rules = CUBE_CAPTURE_OBJECT_RULES
  const { shape = rules.shape.default, captureOffset: offset = rules.captureOffset.default } =
    capture
  if (!CUBE_CAPTURE_SHAPES.includes(shape))
    refuse(id, `shape expects ${CUBE_CAPTURE_SHAPES.join(' or ')}`)
  if (!isFiniteTuple(offset, 3)) refuse(id, 'captureOffset expects three finite numbers')
  const given = (name: 'influenceRadius' | 'boxTransitionDistance' | 'brightness') =>
    heldNumber(refuse, id, rules[name], capture[name])
  return {
    id,
    shape,
    matrix: [...matrix],
    influenceRadius: given('influenceRadius'),
    boxTransitionDistance: given('boxTransitionDistance'),
    brightness: given('brightness'),
    captureOffset: [offset[0], offset[1], offset[2]],
  }
}

/** The capture's centre, metres: the translation of its matrix. */
export const cubeCaptureCentre = (capture: Pick<ResolvedCubeCapture, 'matrix'>) =>
  [capture.matrix[12], capture.matrix[13], capture.matrix[14]] as const

/** A box's half extents, metres: the lengths of its matrix's columns. */
export const cubeCaptureScales = (capture: Pick<ResolvedCubeCapture, 'matrix'>) =>
  [
    columnLength(capture.matrix, 0),
    columnLength(capture.matrix, 4),
    columnLength(capture.matrix, 8),
  ] as const

/** How far the capture reaches from its centre, metres: a sphere's radius; a box's the length of its half extents taken as a
 *  vector, the radius of the sphere that holds it. It orders the captures (`cubeCaptureSorted`). */
export const cubeCaptureRadius = (capture: ResolvedCubeCapture) =>
  capture.shape === 'sphere' ? capture.influenceRadius : length3(...cubeCaptureScales(capture))

/** Whether two resolved captures are the same: their numbers. */
export const sameCubeCapture = (a: ResolvedCubeCapture, b: ResolvedCubeCapture) =>
  a.id === b.id &&
  a.shape === b.shape &&
  sameValues(a.matrix, b.matrix) &&
  sameValues(a.captureOffset, b.captureOffset) &&
  a.influenceRadius === b.influenceRadius &&
  a.boxTransitionDistance === b.boxTransitionDistance &&
  a.brightness === b.brightness
