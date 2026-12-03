import { MIN_IMPRINT_LEVEL, RES_LEVELS, mipDesc, mipTexels } from './imprintResolution.ts'
import type { HeldRequest } from './state.ts'

/**
 * THE IMPRINTS OF A SCENE: the imprints each mesh carries, put where a placement of the mesh stands.
 *
 * A mesh carries up to 32 imprints, flat boxes along its faces, each looking along one of the six
 * axis directions of the mesh's object space (`MeshImprints`, built by the compiler). A placement of
 * the mesh puts them in the world: a MESH IMPRINTS INSTANCE holds the placement's matrix and the
 * imprints it kept, an IMPRINT its box in the world — where the imprint's surface is captured from — and in
 * the space of the mesh imprints, the object space scaled by the placement, where the eye's distance
 * to it is measured. An imprint also holds what the atlas holds of it: its mips (`SurfaceMip`), one for
 * each resolution level, as runs of pages of the page table.
 *
 * Lengths are in centimetres, the unit of the world field's scene; a placement's matrix
 * and a mesh's boxes are in metres, as the field's are, and are scaled once, here.
 */

/** A vector of three numbers. */
export type Vec3 = readonly [number, number, number]

export type { MeshImprint, MeshImprints } from '../meshImprintsFile.ts'

/** What one level of an imprint holds of the page table: a run of its pages. */
export interface SurfaceMip {
  /** Whether its pages stay in the atlas as long as the imprint is wanted. */
  locked: boolean
  /** The pages along each axis. */
  sizeX: number
  sizeY: number
  /** The level of each axis (`MipDesc`). */
  resLevelX: number
  resLevelY: number
  /** The pages of the run, 0 while the mip is not made; and the page table index of the first. */
  spanSize: number
  spanOffset: number
}

/** An imprint placed in the world, and what the atlas holds of it. */
export interface Imprint {
  /** Its place among the imprints of the mesh, and among those the placement kept. */
  readonly indexInMesh: number
  readonly indexInMeshImprints: number
  /** The face it looks at: 0 to 5. */
  readonly direction: number
  /** The direction each of its axes points along in the object space, from 0 to 5. */
  readonly axes: readonly [number, number, number]
  /** Its box in the object space, centimetres. */
  readonly localOrigin: Vec3
  readonly localExtent: Vec3
  /** The levels the width and the height lie below the imprint's level: its proportion, fixed when the
   *  imprint was made. */
  resBiasX: number
  resBiasY: number
  /** What imprints that may copy one another have in common: the mesh, its materials, the face and the
   *  proportion; -1 for an imprint that copies none. */
  sharingId: number
  /** The index of its mesh imprints. */
  meshImprints: number
  /** Whether the placement turned the imprint's width round: the world axes keep the right-handed
   *  frame, so the copy of an imprint that is the mirror of this one is read mirrored. */
  axisXFlipped: boolean
  /** Its box in the world: the centre, the unit axes and the half sides. */
  readonly origin: Float64Array
  readonly axisX: Float64Array
  readonly axisY: Float64Array
  readonly axisZ: Float64Array
  readonly extent: Float64Array
  /** Its box in the space of its mesh imprints: `minX, minY, minZ, maxX, maxY, maxZ`. */
  readonly box: Float64Array
  /** The greater half side of the face, in that space. */
  maxExtent: number
  /** The mip of each level, from the coarsest (index 0 is level 3). */
  readonly mips: SurfaceMip[]
  /** The coarsest and the finest level with a mip made: the imprint is in the atlas when the first is
   *  not over the second. */
  minResLevel: number
  maxResLevel: number
  /** Its place in the list of imprints that copy one another, -1 if it is in none. */
  sharingIndex: number
  /** The level the resolution law asked last, and the one asked when the coarsest mip was last
   *  made. */
  desiredLockedResLevel: number
  desiredOnLastAlloc: number
  /** Whether the law keeps the imprint. */
  visible: boolean
}

/** The imprints one placement kept, and where it puts them. */
export interface MeshImprintsInstance {
  /** The placement it belongs to. */
  readonly placement: number
  /** Its index in the cache's table of mesh imprints, -1 before it is in it. */
  index: number
  /** The index of its first imprint, and how many it has: its imprints are a run. */
  firstImprint: number
  readonly numImprints: number
  /** The placement's matrix, by column, centimetres. */
  readonly localToWorld: Float64Array
  /** The scale of each of its axes. */
  readonly scale: Float64Array
  /** Row k is the unit vector of the k-th axis of the object space in the world: a world vector
   *  taken to the object space by the dot product of each row with it. */
  readonly rotation: Float64Array
  /** The most `rotation` stretches a step (`maxStretch`): 1 for axes at right angles, a little more for axes that
   *  stand a hair off them, so an eye's step in the space of its mesh imprints may be a little longer than in the world. */
  stretch: number
  /** A factor on the resolution of its imprints. */
  readonly resolutionScale: number
  readonly mostlyTwoSided: boolean
  readonly emissive: boolean
  /** The mask of the light groups of the placement's object (`../../contracts/lightGroupsAbi.ts`): a light
   *  lights its imprints only where it shares one. */
  lightGroups: number
  /** The update clock (`SurfaceAtlas.frame`) of the image whose update last told its matrix changed, 0 while it never moved:
   *  told before that image's lighting, which runs at the clock's next tick (`advanceFrame`), so a page of its imprints last lit
   *  at this clock or before was lit where the imprints no longer stand (`imprintRecords.ts`, the lighting's moved queue). */
  movedAt: number
  /** For each direction, the bit mask of its imprints: bit `i` is its i-th imprint. */
  readonly lookup: Uint32Array
  /** What the law's last asking of its imprints left (`planMemo.ts`): the eyes in its space, three numbers each; the
   *  least slack of its imprints, 0 to be asked again; the requests its imprints made, in their order, the first
   *  `lawRequestCount` of `lawRequests` (the others are kept to be written again). */
  lawEyes: Float64Array
  lawSlack: number
  readonly lawRequests: HeldRequest[]
  lawRequestCount: number
}

/** The six directions, by index: a unit along an axis. */
const DIRECTIONS: readonly Vec3[] = [
  [-1, 0, 0],
  [1, 0, 0],
  [0, -1, 0],
  [0, 1, 0],
  [0, 0, -1],
  [0, 0, 1],
]

/** The index of the direction a unit axis points along, -1 if it is none of the six. */
export function directionIndex(axis: Vec3) {
  const [x, y, z] = axis
  const ax = Math.abs(x),
    ay = Math.abs(y),
    az = Math.abs(z)
  if (ax === 1 && ay === 0 && az === 0) return x > 0 ? 1 : 0
  if (ay === 1 && ax === 0 && az === 0) return y > 0 ? 3 : 2
  if (az === 1 && ax === 0 && ay === 0) return z > 0 ? 5 : 4
  return -1
}

/** The unit vector of direction `index`. */
export const directionVector = (index: number): Vec3 => DIRECTIONS[index]

/** Whether `imprint` is in the atlas: it has a mip made. */
export const imprintIsAllocated = (imprint: Imprint) => imprint.minResLevel <= imprint.maxResLevel

/** Whether a finer page of `imprint` at `resLevel` is one the update serves: an imprint the view keeps, a level above its coarsest made — the
 *  hi-res pages to map. Any other is dropped there, and asks nothing of a still view. */
export const servesFinePage = (imprint: Imprint, resLevel: number) =>
  imprint.visible && resLevel > imprint.minResLevel

/** The mip of `imprint` at `resLevel`, from 3 to 11. */
export const mipOf = (imprint: Imprint, resLevel: number) =>
  imprint.mips[resLevel - MIN_IMPRINT_LEVEL]

/** Sets the coarsest and the finest level of `imprint` from the mips made. */
export function updateLevelRange(imprint: Imprint) {
  imprint.minResLevel = 255
  imprint.maxResLevel = 0
  for (let at = 0; at < RES_LEVELS; at++) {
    if (imprint.mips[at].spanSize === 0) continue
    imprint.minResLevel = Math.min(imprint.minResLevel, at + MIN_IMPRINT_LEVEL)
    imprint.maxResLevel = Math.max(imprint.maxResLevel, at + MIN_IMPRINT_LEVEL)
  }
}

/** The mip of `imprint` at `resLevel`, as the description of its levels. */
export const imprintMipDesc = (imprint: Imprint, resLevel: number) =>
  mipDesc(resLevel, imprint.resBiasX, imprint.resBiasY)

/**
 * Tells `imprint` the level the law asks of it, `0` for none; the change of the texels the imprint would
 * take in the atlas at the level it is asked, for the count of the texels wanted.
 */
export function setDesiredLevel(imprint: Imprint, level: number) {
  const before = imprint.desiredLockedResLevel
  if (before === level) return 0
  imprint.desiredLockedResLevel = level
  let delta = 0
  if (before > 0) delta -= mipTexels(imprintMipDesc(imprint, before))
  if (level > 0) delta += mipTexels(imprintMipDesc(imprint, level))
  return delta
}
