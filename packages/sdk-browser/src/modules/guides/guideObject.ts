import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { firstMaterial } from '../../../../sdk-core/src/contracts/material.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { multiplyMatrix4, copyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { pointAt } from '../../../../sdk-core/src/world/geometry/bounds.ts'
import { drawnGroups } from '../../../../sdk-core/src/world/geometry/corners.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import { sameElements } from '../../../../math/src/matrix/matrixElements.ts'
import { transformAffinePoint } from '../../../../math/src/vector/vector.ts'
import type { GuideEntry } from './guidePack.ts'

/** Segments of one colour and width, two ends of three numbers each; a point is a segment whose
 *  two ends are the same, held once where the piece is of `dots` (`Guides.points`). `vertices` is
 *  what the ceiling counts: two per segment and two per point, each drawn as a whole instance.
 *  A piece of `faces` holds triangles instead, three corners each, in its colour, `width` unread,
 *  three vertices a triangle, as opaque as `opacity` says (1 unset): below 1, blended over what is
 *  drawn. `colors`, where the page gave one a vertex (`GuideLines.colors`), holds three linear
 *  numbers a vertex in place of `color`, a piece of faces none; `words` their packed colour a
 *  vertex, the packer's to make once (`./guidePack.ts`). `node`, the mesh `Guides.add` read it
 *  from, is what a pick names (`./guidePick.ts`); `lines` and `points` read none. */
export interface GuidePiece {
  ends: Float64Array
  color: number
  width: number
  vertices: number
  faces?: boolean
  dots?: boolean
  opacity?: number
  colors?: Float32Array
  words?: Uint32Array
  node?: Object3D
}

const inverse = new Float64Array(16),
  local = new Float64Array(16),
  point = [0, 0, 0]

/** The positions of `mesh`'s corners `read`, in the frame `frame` takes them to, three numbers
 *  each. */
function placedCorners(mesh: Mesh, read: ArrayLike<number>, frame: Float64Array) {
  const position = mesh.geometry.attributes.position!
  const ends = new Float64Array(read.length * 3)
  for (let k = 0; k < read.length; k++) {
    const [x, y, z] = pointAt(position, read[k], point)
    transformAffinePoint(ends, frame, x, y, z, k * 3)
  }
  return ends
}

/** The triangles the triangle mesh `mesh` draws (`drawnGroups`), nine numbers each, in the frame
 *  `frame` (a matrix of sixteen) takes its positions to: what a guide of its faces draws, and what
 *  a pick on it meets (`./guidePick.ts`). */
function meshTriangles(mesh: Mesh, frame: Float64Array) {
  return placedCorners(mesh, drawnGroups(mesh.geometry, 'triangles'), frame)
}

/** The piece of `mesh`, its positions in the frame `local` takes them to: the segments, dots (two
 *  equal ends) or, when `faces` is asked, triangles its primitive draws (`drawnGroups`), the
 *  triangles as opaque as a `transparent` material's `opacity`, `mesh` its node; none for a mesh
 *  of no position or a primitive not drawn so. */
function meshPiece(mesh: Mesh, width: number, size: number, faces: boolean) {
  const solid = mesh.primitive === 'triangles'
  if (mesh.primitive === 'sprite' || (solid && !faces)) return undefined
  const position = mesh.geometry.attributes.position
  if (!position?.count) return undefined
  if (solid) {
    const ends = meshTriangles(mesh, local)
    const material = firstMaterial(mesh.material) as Material
    // A see-through material is blended at its opacity, as the scene would draw it.
    const opacity = material.transparent ? material.opacity : 1
    return {
      ends,
      color: material.color.getHex(),
      width: 0,
      vertices: ends.length / 3,
      faces: true,
      opacity,
      node: mesh,
    }
  }
  const drawn = drawnGroups(mesh.geometry, mesh.primitive)
  const points = mesh.primitive === 'points'
  const read = points ? Array.from({ length: drawn.length * 2 }, (_, k) => drawn[k >> 1]) : drawn
  const ends = placedCorners(mesh, read, local)
  const color = (firstMaterial(mesh.material) as Material).color.getHex()
  return {
    ends,
    color,
    width: points ? size : width,
    vertices: read.length,
    node: mesh,
  }
}

/**
 * What `guides.add` draws of `object`: one piece per line or point mesh of its subtree, hidden
 * nodes left out —
 * per triangle mesh too where `faces` is asked —, its positions in `object`'s own frame (the
 * mesh's pose relative to it applied), in the colour of its first material. `drawnGroups` reads
 * its corners and `pointAt` its positions as the scene path reads them.
 */
export function objectPieces(
  object: Object3D,
  width: number,
  size: number,
  faces = false,
): GuidePiece[] {
  invertMatrix4(inverse, object.matrixWorld.elements)
  const pieces: GuidePiece[] = []
  const visit = (node: Object3D) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) return
    multiplyMatrix4(local, inverse, mesh.matrixWorld.elements)
    const piece = meshPiece(mesh, width, size, faces)
    if (piece) pieces.push(piece)
  }
  // Hidden nodes hide their subtree, as the scene draws it — but `object` itself, which a page
  // may hide in the scene and draw as a guide alone.
  visit(object)
  for (const child of object.children) child.traverseVisible(visit)
  return pieces
}

/** A guide with the node whose world pose it follows, if `add` drew it and the page did not
 *  place it. */
export interface FollowedEntry extends GuideEntry {
  node?: Object3D
}

/** Puts `entry` at `next`; false when it stood there already, so a held frame stays. */
export function placeGuide(entry: GuideEntry, next: ArrayLike<number>) {
  if (sameElements(entry.matrix, next)) return false
  copyMatrix4(entry.matrix, next)
  return true
}

/** Puts `entry` where its node stands now, its world pose resolved through the engine's one
 *  contract (`resolveCameraWorld`); false when nothing moved. A node the page destroyed is let
 *  go: its guide stays where it last stood, and the frame goes on. */
export function followNode(entry: FollowedEntry) {
  const { node } = entry
  if (!node) return false
  try {
    resolveCameraWorld(node)
  } catch (error) {
    if (!(error instanceof EngineError) || error.code !== 'STALE_SCENE_NODE') throw error
    entry.node = undefined
    return false
  }
  return placeGuide(entry, node.matrixWorld.elements)
}
