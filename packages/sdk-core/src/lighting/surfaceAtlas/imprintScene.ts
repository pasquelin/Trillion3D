import { maxStretch } from '../../../../math/src/projection/projectionOracles.ts'
import {
  dotScalar3,
  length3,
  transformAffinePoint,
  transformDirectionRow,
  writeCrossVector3,
  writeNormalizedVector3,
} from '../../../../math/src/vector/vector.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../contracts/distanceFieldAbi.ts'
import type { SurfaceAtlasSettings } from '../../contracts/surfaceAtlasOptions.ts'
import {
  AXIS_DIRECTIONS,
  MAX_IMPRINTS_PER_MESH,
  RES_LEVELS,
  resLevelBias,
} from './imprintResolution.ts'
import {
  directionIndex,
  directionVector,
  type Imprint,
  type MeshImprint,
  type MeshImprints,
  type MeshImprintsInstance,
  type SurfaceMip,
  type Vec3,
} from './imprintTypes.ts'

/**
 * THE IMPRINTS PLACED: the imprints each mesh carries (`MeshImprints`, `./imprintTypes.ts`), put where a
 * placement of the mesh stands. A placement keeps the imprints whose face is wide enough — a mesh keeps
 * 32 at most —, puts the mesh imprints instance at its matrix, and each imprint in the world: the centre,
 * the frame (the width taken from the other two axes so that it stays right-handed, `axisXFlipped`
 * saying the matrix turned the width round) and the half sides; and in the space of its mesh imprints,
 * the object space scaled by the placement, where the eye's distance to the imprint is measured. A
 * matrix that is not a placement — an axis vanishes, or the axes are not orthogonal — keeps none.
 *
 * Lengths are in centimetres, the unit of the world field's scene; a placement's matrix
 * and a mesh's boxes are in metres, as the field's are, and are scaled once, here.
 */

/** The length under which a vector is taken to be of no length, and a scale to be nothing. */
const VANISHING = 1e-8
/** The length a frame's axis is divided by at least, and a frame's axis under which another is
 *  chosen. */
const DEGENERATE = 1e-5
/** The scale under which a matrix is no placement, and the dot product under which two axes are
 *  orthogonal. */
const ORTHOGONAL = 1e-4

const newMip = (): SurfaceMip => ({
  locked: false,
  sizeX: 0,
  sizeY: 0,
  resLevelX: 0,
  resLevelY: 0,
  spanSize: 0,
  spanOffset: -1,
})

/** What a move reads its matrix in: every placement of a turning group moves each image. */
const MOVED = new Float64Array(16)

/** The matrix `world` (metres, by column) in centimetres. */
function matrixInCentimetres(world: ArrayLike<number>, m = new Float64Array(16)) {
  m.set(world)
  m[12] *= CM
  m[13] *= CM
  m[14] *= CM
  return m
}

/** The scale of each axis of the matrix `m`: the length of its column, 0 where that is vanishing. */
function axisScales(m: ArrayLike<number>, out: Float64Array) {
  for (let axis = 0; axis < 3; axis++) {
    const x = m[axis * 4],
      y = m[axis * 4 + 1],
      z = m[axis * 4 + 2]
    out[axis] = x * x + y * y + z * z > VANISHING ? length3(x, y, z) : 0
  }
}

/** Whether the matrix `m` is a placement the imprints can follow: no axis vanishes and the axes are
 *  orthogonal. */
function isOrthogonal(m: ArrayLike<number>) {
  const scale = new Float64Array(3)
  axisScales(m, scale)
  if (Math.min(scale[0], scale[1], scale[2]) < ORTHOGONAL) return false
  const unit = (axis: number, k: number) => m[axis * 4 + k] / scale[axis]
  const dot = (a: number, b: number) =>
    dotScalar3(unit(a, 0), unit(a, 1), unit(a, 2), unit(b, 0), unit(b, 1), unit(b, 2))
  return (
    Math.abs(dot(0, 1)) < ORTHOGONAL &&
    Math.abs(dot(0, 2)) < ORTHOGONAL &&
    Math.abs(dot(1, 2)) < ORTHOGONAL
  )
}

/** The rows of a rotation laid out as the columns of a matrix, four numbers apart, as `maxStretch` reads them: a
 *  matrix and its transpose stretch alike. */
const ROWS = new Float64Array(12)

/** Puts `instance` at the matrix `m`: its scale, its rotation without the scale, and how much that stretches. */
function placeInstance(instance: MeshImprintsInstance, m: ArrayLike<number>) {
  instance.localToWorld.set(m)
  axisScales(m, instance.scale)
  for (let axis = 0; axis < 3; axis++) {
    // A vanishing axis, its scale 0, is not divided.
    const reach = instance.scale[axis] || 1
    for (let k = 0; k < 3; k++)
      ROWS[axis * 4 + k] = instance.rotation[axis * 3 + k] = m[axis * 4 + k] / reach
  }
  instance.stretch = maxStretch(ROWS)
}

/** Makes the axes `x`, `y`, `z` an orthonormal frame about `z`: `x` and `y` lose what they hold of
 *  `z`, a vanishing one is chosen again from the other two, and all three are made unit. */
function orthonormalize(x: Float64Array, y: Float64Array, z: Float64Array) {
  const zz = dotScalar3(z[0], z[1], z[2], z[0], z[1], z[2])
  const alongX = dotScalar3(x[0], x[1], x[2], z[0], z[1], z[2]) / zz
  const alongY = dotScalar3(y[0], y[1], y[2], z[0], z[1], z[2]) / zz
  for (let k = 0; k < 3; k++) {
    x[k] -= alongX * z[k]
    y[k] -= alongY * z[k]
  }
  if (dotScalar3(x[0], x[1], x[2], x[0], x[1], x[2]) < DEGENERATE * DEGENERATE)
    writeCrossVector3(x, 0, y[0], y[1], y[2], z[0], z[1], z[2])
  if (dotScalar3(y[0], y[1], y[2], y[0], y[1], y[2]) < DEGENERATE * DEGENERATE)
    writeCrossVector3(y, 0, x[0], x[1], x[2], z[0], z[1], z[2])
  writeNormalizedVector3(x, 0, x[0], x[1], x[2])
  writeNormalizedVector3(y, 0, y[0], y[1], y[2])
  writeNormalizedVector3(z, 0, z[0], z[1], z[2])
}

/** Puts the world box of `imprint` where the placement of `instance` puts it: the centre, the axes —
 *  the width taken from the other two, so the frame stays right-handed, and `axisXFlipped` saying the
 *  matrix turned it round — and the half sides, the depth at least a centimetre. */
function placeImprint(imprint: Imprint, instance: MeshImprintsInstance) {
  const m = instance.localToWorld
  const local = imprint.localOrigin
  transformAffinePoint(imprint.origin, m, local[0], local[1], local[2])
  const dx = directionVector(imprint.axes[0]),
    dy = directionVector(imprint.axes[1]),
    dz = directionVector(imprint.axes[2])
  const sx0 = transformDirectionRow(m, 0, dx[0], dx[1], dx[2]),
    sx1 = transformDirectionRow(m, 1, dx[0], dx[1], dx[2]),
    sx2 = transformDirectionRow(m, 2, dx[0], dx[1], dx[2])
  const sy0 = transformDirectionRow(m, 0, dy[0], dy[1], dy[2]),
    sy1 = transformDirectionRow(m, 1, dy[0], dy[1], dy[2]),
    sy2 = transformDirectionRow(m, 2, dy[0], dy[1], dy[2])
  const sz0 = transformDirectionRow(m, 0, dz[0], dz[1], dz[2]),
    sz1 = transformDirectionRow(m, 1, dz[0], dz[1], dz[2]),
    sz2 = transformDirectionRow(m, 2, dz[0], dz[1], dz[2])
  const lengthX = length3(sx0, sx1, sx2)
  const lengthY = length3(sy0, sy1, sy2)
  const lengthZ = length3(sz0, sz1, sz2)
  const holdY = Math.max(lengthY, DEGENERATE),
    holdZ = Math.max(lengthZ, DEGENERATE)
  imprint.axisY[0] = sy0 / holdY
  imprint.axisY[1] = sy1 / holdY
  imprint.axisY[2] = sy2 / holdY
  imprint.axisZ[0] = sz0 / holdZ
  imprint.axisZ[1] = sz1 / holdZ
  imprint.axisZ[2] = sz2 / holdZ
  writeCrossVector3(
    imprint.axisX,
    0,
    imprint.axisZ[0],
    imprint.axisZ[1],
    imprint.axisZ[2],
    imprint.axisY[0],
    imprint.axisY[1],
    imprint.axisY[2],
  )
  orthonormalize(imprint.axisX, imprint.axisY, imprint.axisZ)
  imprint.axisXFlipped =
    dotScalar3(sx0, sx1, sx2, imprint.axisX[0], imprint.axisX[1], imprint.axisX[2]) < 0
  imprint.extent[0] = imprint.localExtent[0] * lengthX
  imprint.extent[1] = imprint.localExtent[1] * lengthY
  imprint.extent[2] = Math.max(imprint.localExtent[2] * lengthZ, 1)
}

/** Puts the box of `imprint` in the space of its mesh imprints: its centre and half sides scaled by the
 *  placement's scale, each half side to the object axis it lies along. */
function placeBox(imprint: Imprint, scale: Float64Array) {
  const half = [0, 0, 0]
  for (let k = 0; k < 3; k++) {
    const axis = imprint.axes[k] >> 1
    half[axis] = imprint.localExtent[k] * scale[axis]
  }
  for (let axis = 0; axis < 3; axis++) {
    const centre = imprint.localOrigin[axis] * scale[axis]
    imprint.box[axis] = centre - half[axis]
    imprint.box[axis + 3] = centre + half[axis]
  }
  const normal = imprint.axes[2] >> 1
  imprint.maxExtent = Math.max(half[(normal + 1) % 3], half[(normal + 2) % 3])
}

/** The key two imprints that may copy one another share, -1 where `shareId` says there is none: the
 *  mesh and its materials, the face and the proportion. */
function sharingKey(shareId: number, direction: number, biasX: number, biasY: number) {
  return shareId < 0 ? -1 : shareId * 2048 + direction * 256 + biasY * 16 + biasX
}

/** An imprint made of `source`, the imprint `indexInMesh` of its mesh and the `indexInMeshImprints`-th the
 *  placement kept, not yet placed. */
function makeImprint(
  source: MeshImprint,
  indexInMesh: number,
  indexInMeshImprints: number,
): Imprint {
  const axes = [source.axisX, source.axisY, source.axisZ].map(directionIndex) as [
    number,
    number,
    number,
  ]
  if (
    axes.some((axis) => axis < 0) ||
    new Set(axes.map((axis) => axis >> 1)).size !== 3 ||
    source.direction < 0 ||
    source.direction >= AXIS_DIRECTIONS
  )
    throw new RangeError(
      `mesh imprint ${indexInMesh}: its axes are not the axes of the object space`,
    )
  const scaled = (v: Vec3): Vec3 => [v[0] * CM, v[1] * CM, v[2] * CM]
  return {
    indexInMesh,
    indexInMeshImprints,
    direction: source.direction,
    axes,
    localOrigin: scaled(source.origin),
    localExtent: scaled(source.extent),
    resBiasX: 0,
    resBiasY: 0,
    sharingId: -1,
    meshImprints: -1,
    axisXFlipped: false,
    origin: new Float64Array(3),
    axisX: new Float64Array(3),
    axisY: new Float64Array(3),
    axisZ: new Float64Array(3),
    extent: new Float64Array(3),
    box: new Float64Array(6),
    maxExtent: 0,
    mips: Array.from({ length: RES_LEVELS }, newMip),
    minResLevel: 255,
    maxResLevel: 0,
    sharingIndex: -1,
    desiredLockedResLevel: 0,
    desiredOnLastAlloc: 0,
    visible: false,
  }
}

/** The area, in square centimetres, under which a face does not get an imprint. */
const minFaceArea = (settings: SurfaceAtlasSettings, emissive: boolean) =>
  settings.surfaceAtlasMeshImprintsMinSize ** 2 * (emissive ? 0.2 : 1)

/** The area of the largest face of the box of `mesh` scaled by `scale` (centimetres). */
function largestFaceArea(mesh: MeshImprints, scale: ArrayLike<number>) {
  const size = [0, 1, 2].map((k) => (mesh.max[k] - mesh.min[k]) * CM * scale[k])
  return Math.max(size[1] * size[2], size[0] * size[2], size[1] * size[0])
}

/** Whether a placement of `mesh` at `world` (metres, by column) is worth following: its largest face
 *  is over the least area of an imprint — a fifth of it for an emissive mesh. */
export function isTracked(
  world: ArrayLike<number>,
  mesh: MeshImprints,
  settings: SurfaceAtlasSettings,
  emissive: boolean,
) {
  const scale = new Float64Array(3)
  axisScales(matrixInCentimetres(world), scale)
  return largestFaceArea(mesh, scale) > minFaceArea(settings, emissive)
}

/** The indices of the imprints of `mesh` the placement keeps, 32 at most: with `cullFaces`, those whose
 *  face, scaled by the placement, is over `minArea`. */
function keptImprints(
  mesh: MeshImprints,
  scale: Float64Array,
  minArea: number,
  cullFaces: boolean,
) {
  const kept: number[] = []
  for (let at = 0; at < mesh.imprints.length && kept.length < MAX_IMPRINTS_PER_MESH; at++) {
    const imprint = mesh.imprints[at]
    const widthAxis = directionIndex(imprint.axisX) >> 1
    const heightAxis = directionIndex(imprint.axisY) >> 1
    const area =
      2 *
      imprint.extent[0] *
      CM *
      scale[widthAxis] *
      (2 * imprint.extent[1] * CM * scale[heightAxis])
    if (!cullFaces || area > minArea) kept.push(at)
  }
  return kept
}

/** The bit masks of the imprints of each direction. */
function fillLookup(instance: MeshImprintsInstance, imprints: readonly Imprint[]) {
  for (const imprint of imprints)
    instance.lookup[imprint.direction] |= 1 << imprint.indexInMeshImprints
}

/** The imprints one placement keeps, and where it puts them. */
interface PlacedMeshImprints {
  readonly instance: MeshImprintsInstance
  readonly imprints: readonly Imprint[]
}

/**
 * The imprints of the placement `placement` of `mesh` at `world` (metres, by column): none if its
 * largest face, scaled by the matrix, is under the least area — a fifth of it for an emissive mesh —,
 * if the matrix is not a placement (an axis vanishes, or the axes are not orthogonal) or if no imprint
 * passes. `shareId` is the same for placements of one mesh with the same materials, -1 for one whose
 * imprints copy none.
 */
export function buildMeshImprints(
  placement: number,
  world: ArrayLike<number>,
  mesh: MeshImprints,
  settings: SurfaceAtlasSettings,
  properties: {
    readonly emissive: boolean
    readonly shareId: number
    readonly lightGroups: number
  },
): PlacedMeshImprints | undefined {
  const m = matrixInCentimetres(world)
  const scale = new Float64Array(3)
  axisScales(m, scale)
  const minArea = minFaceArea(settings, properties.emissive)
  if (!(largestFaceArea(mesh, scale) > minArea) || !isOrthogonal(m)) return undefined
  const kept = keptImprints(mesh, scale, minArea, settings.surfaceAtlasMeshImprintsCullFaces)
  if (kept.length === 0) return undefined
  const instance: MeshImprintsInstance = {
    placement,
    index: -1,
    firstImprint: 0,
    numImprints: kept.length,
    localToWorld: new Float64Array(16),
    scale: new Float64Array(3),
    rotation: new Float64Array(9),
    stretch: 1,
    resolutionScale: 1,
    mostlyTwoSided: mesh.mostlyTwoSided,
    emissive: properties.emissive,
    lightGroups: properties.lightGroups,
    movedAt: 0,
    lookup: new Uint32Array(AXIS_DIRECTIONS),
    lawEyes: new Float64Array(0),
    lawSlack: 0,
    lawRequests: [],
    lawRequestCount: 0,
  }
  placeInstance(instance, m)
  const imprints = kept.map((at, local) => makeImprint(mesh.imprints[at], at, local))
  for (const imprint of imprints) {
    placeImprint(imprint, instance)
    placeBox(imprint, instance.scale)
    ;[imprint.resBiasX, imprint.resBiasY] = resLevelBias(imprint.extent[0] / imprint.extent[1])
    imprint.sharingId = sharingKey(
      properties.shareId,
      imprint.direction,
      imprint.resBiasX,
      imprint.resBiasY,
    )
  }
  fillLookup(instance, imprints)
  return { instance, imprints }
}

/** Moves the imprints of `instance` to the matrix `world` (metres, by column); false, and nothing
 *  moved, if it is not a placement the imprints can follow. */
export function moveMeshImprints(
  instance: MeshImprintsInstance,
  imprints: readonly Imprint[],
  world: ArrayLike<number>,
) {
  const m = matrixInCentimetres(world, MOVED)
  if (!isOrthogonal(m)) return false
  const { scale } = instance
  const x = scale[0],
    y = scale[1],
    z = scale[2]
  placeInstance(instance, m)
  // A new scale gives its imprints other boxes: the law is asked about them again. A move or a turn reaches the law
  // through the eyes, which it takes in the space of the mesh imprints (`planMemo.ts`) when the move is told.
  if (scale[0] !== x || scale[1] !== y || scale[2] !== z) instance.lawSlack = 0
  for (const imprint of imprints) {
    placeImprint(imprint, instance)
    placeBox(imprint, instance.scale)
  }
  return true
}

/** How far the point `(dx, dy, dz)` from a box's centre lies past its side along `axis`, whose half length is `half`:
 *  a function of its own, not a closure made at each distance. */
const pastSide = (axis: Float64Array, half: number, dx: number, dy: number, dz: number) =>
  Math.max(Math.abs(dotScalar3(dx, dy, dz, axis[0], axis[1], axis[2])) - half, 0)

/** The distance from the point `(x, y, z)`, centimetres, to the box of `imprint` in the world. */
export function imprintDistance(imprint: Imprint, x: number, y: number, z: number) {
  const dx = x - imprint.origin[0],
    dy = y - imprint.origin[1],
    dz = z - imprint.origin[2]
  return length3(
    pastSide(imprint.axisX, imprint.extent[0], dx, dy, dz),
    pastSide(imprint.axisY, imprint.extent[1], dx, dy, dz),
    pastSide(imprint.axisZ, imprint.extent[2], dx, dy, dz),
  )
}
