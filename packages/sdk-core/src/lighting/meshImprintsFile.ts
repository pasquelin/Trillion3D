import {
  assertSidecarSection,
  checkSidecarHead,
  sidecarRefusal,
  type SidecarRefusal,
} from '../contracts/sidecarSection.ts'
import {
  MESH_IMPRINTS_IMPRINT_BYTES,
  MESH_IMPRINTS_DIRECTIONS,
  MESH_IMPRINTS_FLAG_HLOD_CELL,
  MESH_IMPRINTS_FLAG_TWO_SIDED,
  MESH_IMPRINTS_HEAD_BYTES,
  MESH_IMPRINTS_MAGIC,
  MESH_IMPRINTS_MESH_BYTES,
  MESH_IMPRINTS_VERSION,
} from '../contracts/meshImprintsAbi.ts'

/**
 * The mesh imprints' file, as the compiler writes it
 * (`packages/asset-compiler-rust/src/imprint_representation/encode.rs`, `meshImprints.bin`): for each
 * compiled mesh that keeps imprints — and each HLOD cell whose actors' layer allowed a distance field —,
 * the box the imprints were fitted in and the imprints themselves, in metres. An imprint is a box looking at
 * the mesh along one of the six axis directions: its centre, its half-extents along its own axes,
 * its three axes — unit vectors in the mesh's space, the third facing out of the mesh — and the
 * direction it looks along.
 */

type Vec3 = readonly [number, number, number]

/** One imprint of a mesh. */
export interface MeshImprint {
  /** The centre of the imprint's box, in the mesh's object space, metres. */
  readonly origin: Vec3
  /** The half-extents of the box along the imprint's three axes, metres. */
  readonly extent: Vec3
  /** The imprint's axes: the first two span its face, the third faces out of the mesh. */
  readonly axisX: Vec3
  readonly axisY: Vec3
  readonly axisZ: Vec3
  /** The axis direction the imprint looks along, 0 to 5: `-x`, `+x`, `-y`, `+y`, `-z`, `+z`. */
  readonly direction: number
}

/** One mesh's imprints. */
export interface MeshImprints {
  /** The compiled mesh they belong to; for an HLOD cell's imprints (`hlodCell`), the cell, a rank of
   *  the world's chain of HLOD cells. */
  readonly mesh: number
  /** Whether they are the imprints of an HLOD cell's actors (`MESH_IMPRINTS_FLAG_HLOD_CELL`): their
   *  merged triangles in the world DAG's space, placed where the world DAG is. */
  readonly hlodCell: boolean
  /** Whether a quarter of the mesh's triangles or more are two-sided: it was covered as foliage is,
   *  by its outer imprints alone. */
  readonly mostlyTwoSided: boolean
  /** The box the imprints were fitted in, in the mesh's object space, metres. */
  readonly min: Vec3
  readonly max: Vec3
  readonly imprints: readonly MeshImprint[]
  /** Whether they are those of a run-time mesh that deforms, whose surface moves in them. */
  readonly deforms?: boolean
}

const refuse: SidecarRefusal = sidecarRefusal('mesh imprints')

/** The flag bits a record may carry. */
const KNOWN_FLAGS = MESH_IMPRINTS_FLAG_TWO_SIDED | MESH_IMPRINTS_FLAG_HLOD_CELL

/**
 * The manifest's `meshImprints` section, or undefined when the cache has none (a scene whose meshes
 * keep no imprint writes neither the section nor the file); a section of another version throws
 * `UNSUPPORTED_FORMAT`, one that names no file `INVALID_CACHE`.
 */
export const assertMeshImprintsSection = (section: unknown) =>
  assertSidecarSection(section, MESH_IMPRINTS_VERSION, 'mesh imprints')

/** The three floats from byte `at` of `view`, which must all be finite. */
function vec3(view: DataView, at: number, what: string): Vec3 {
  const value: Vec3 = [
    view.getFloat32(at, true),
    view.getFloat32(at + 4, true),
    view.getFloat32(at + 8, true),
  ]
  if (!value.every((part) => Number.isFinite(part)))
    refuse(`${what} holds a number that is not finite`)
  return value
}

/** The imprint whose record starts at byte `at` of `view`. */
function readImprint(view: DataView, at: number): MeshImprint {
  const extent = vec3(view, at + 12, 'an imprint')
  const direction = view.getUint32(at + 60, true)
  if (direction >= MESH_IMPRINTS_DIRECTIONS)
    refuse(`an imprint looking along direction ${direction}`)
  if (extent.some((half) => half < 0)) refuse('an imprint of negative extent')
  return {
    origin: vec3(view, at, 'an imprint'),
    extent,
    axisX: vec3(view, at + 24, 'an imprint'),
    axisY: vec3(view, at + 36, 'an imprint'),
    axisZ: vec3(view, at + 48, 'an imprint'),
    direction,
  }
}

/**
 * Reads the file `bytes` hold, or throws `INVALID_CACHE`; a file of another version throws
 * `UNSUPPORTED_FORMAT`. The file must be its head, its mesh records and its imprints, no more: each
 * mesh's imprints follow the previous mesh's in the imprint table.
 */
export function parseMeshImprints(bytes: Uint8Array): MeshImprints[] {
  checkSidecarHead(bytes, {
    magic: MESH_IMPRINTS_MAGIC,
    version: MESH_IMPRINTS_VERSION,
    headBytes: MESH_IMPRINTS_HEAD_BYTES,
    what: 'mesh imprints',
  })
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const meshCount = view.getUint32(8, true)
  const imprintCount = view.getUint32(12, true)
  const imprintsAt = MESH_IMPRINTS_HEAD_BYTES + meshCount * MESH_IMPRINTS_MESH_BYTES
  if (imprintsAt + imprintCount * MESH_IMPRINTS_IMPRINT_BYTES !== bytes.byteLength)
    refuse('not its head, its records and its imprints')
  let next = 0
  const meshes = Array.from({ length: meshCount }, (_, k) => {
    const at = MESH_IMPRINTS_HEAD_BYTES + k * MESH_IMPRINTS_MESH_BYTES
    const flags = view.getUint32(at + 4, true)
    if ((flags & ~KNOWN_FLAGS) !== 0) refuse(`a record with flags ${flags}`)
    const min = vec3(view, at + 8, 'a box')
    const max = vec3(view, at + 20, 'a box')
    if (min.some((low, axis) => low > (max[axis] ?? low)))
      refuse('a box whose low corner lies past its high')
    const first = view.getUint32(at + 32, true)
    const count = view.getUint32(at + 36, true)
    if (first !== next || first + count > imprintCount)
      refuse('imprints out of the order of their meshes')
    next = first + count
    return {
      mesh: view.getUint32(at, true),
      hlodCell: (flags & MESH_IMPRINTS_FLAG_HLOD_CELL) !== 0,
      mostlyTwoSided: (flags & MESH_IMPRINTS_FLAG_TWO_SIDED) !== 0,
      min,
      max,
      imprints: Array.from({ length: count }, (_, c) =>
        readImprint(view, imprintsAt + (first + c) * MESH_IMPRINTS_IMPRINT_BYTES),
      ),
    }
  })
  if (next !== imprintCount) refuse('imprints that no mesh holds')
  return meshes
}
