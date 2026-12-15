import { EngineError } from '../contracts/cache.ts'
import type { PhysicsOption } from './options.ts'
import {
  JOLT_COMMIT,
  PHYSICS_FORMAT_VERSION,
  PIECES_FORMAT_VERSION,
} from '../contracts/writtenFormats.ts'

/**
 * `physics.json`, the physics a compiled model carries (stage `physics-cook` of the native
 * compiler, `packages/asset-compiler-rust/src/physics_cook/`). Its version is its own; the shapes it
 * names are the module's binary state, readable only by the build that wrote them: the file names that
 * commit, and a reader refuses another. Formats 2 and 3 are read; 3's pieces wait unused.
 */
const PHYSICS_FORMAT_VERSIONS: readonly unknown[] = [PHYSICS_FORMAT_VERSION, PIECES_FORMAT_VERSION]

/** One cooked shape: a SHA-addressed object beside the manifest. */
export interface CookedTile {
  url: string
  sha256: string
  bytes: number
  /** Triangles the shape holds. */
  triangles: number
  /** Its box in the primitive's frame: min x, y, z, max x, y, z. */
  bounds: [number, number, number, number, number, number]
  /** The triangles its shape is cooked from, as the page reads them (`T3SF`, cook stage 13 on):
   *  an object beside the manifest; none in a cook of an earlier stage. */
  surface?: { url: string; sha256: string; bytes: number }
}

/** The collision of one compiled primitive: a DAG cut in tiles, or one height field. */
interface CookedCollider {
  kind: 'mesh' | 'heightField'
  primitive: number
  /** The glTF material of every triangle, or `null`. */
  material: number | null
  /** The object's DAG error the level holds, and its distance measured to the drawn level 0, at
   *  or under that tolerance. */
  tolerance: number
  hausdorff: number
  triangles: number
  tiles: CookedTile[]
}

/** A collider placed by a node of the model: static ground, of the matter the node's collider
 *  declares (`KHR_physics_rigid_bodies` `physicsMaterial`), when it declares one. */
export interface CookedInstance {
  node: number
  collider: number
  position: [number, number, number]
  rotation: [number, number, number, number]
  scale: [number, number, number]
  friction?: number
  restitution?: number
}

/** A soft body a node of the model declares (`extras.physics`, the options of `obj.physics`),
 *  cooked: its `SoftBodySharedSettings` in the module's binary state, already at `scale`, and placed by
 *  the node; the matter its collider declares, when it declares one, which the friction and
 *  restitution of `physics` override, as `obj.physics` overrides its material's. */
export interface CookedSoftBody extends Omit<CookedInstance, 'collider'> {
  /** The options the node declares, read by the page as `obj.physics` reads them. */
  physics: PhysicsOption
  /** The settings object, beside the manifest. */
  settings: CookedObject
  /** Simulated vertices, what it counts against `budget.physics.softVertices`. */
  vertices: number
  /** The gas's pressure at rest, Pa; 0 without gas. */
  pressure: number
  /** Versioned simulation-space source used by pages flagged SOFT_SOURCE (format 6). */
  render?: { version: 1; positions: number[]; indices: number[] }
}

/** A cooked object beside the manifest, as a tile is but for its triangles and bounds: a hull's or
 *  a soft body's settings. */
type CookedObject = Omit<CookedTile, 'triangles' | 'bounds'>

/** The motion a node declares (`KHR_physics_rigid_bodies`), as `physics.json` carries it. */
interface DeclaredMotion {
  isKinematic?: boolean
  mass?: number
  centerOfMass?: readonly [number, number, number]
  inertiaDiagonal?: readonly [number, number, number]
  /** The turn of the inertia's principal axes, `[x, y, z, w]`. */
  inertiaOrientation?: readonly [number, number, number, number]
  gravityFactor?: number
}

/** A capsule's or a cylinder's sizes: `height` between its caps' centres, or its faces. */
type Rounded = { height?: number; radiusTop?: number; radiusBottom?: number }
/** A `KHR_implicit_shapes` shape, as declared: its sizes under its type's name. */
export type ImplicitShape =
  | { type: 'box'; box?: { size?: readonly [number, number, number] } }
  | { type: 'sphere'; sphere?: { radius?: number } }
  | { type: 'capsule'; capsule?: Rounded }
  | { type: 'cylinder'; cylinder?: Rounded }

/** The exact weighing of the solid a cooked hull's mesh bounds, at the body's `scale` and 1000
 *  kg/m³: its centre of mass and the inertia about it (nine, column-major), in the body's frame. */
export interface CookedMass {
  mass: number
  centerOfMass: [number, number, number]
  inertia: number[]
}

/** A shapeless body's convex hull, cooked at unit scale in its frame: a SHA-addressed object, and
 *  a dynamic body's mass. */
type CookedHull = CookedObject & {
  type: 'cooked'
  mass?: CookedMass
}

/** A rigid body a node of the model declares, placed by it, with its collider's matter. */
export interface CookedBody extends Omit<CookedInstance, 'collider'> {
  motion: DeclaredMotion
  /** The other node whose mesh its hull is cooked from, when its collider names one (absent
   *  from a file cooked before it was recorded): that node's static ground is the body's too. */
  colliderNode?: number
  shape: ImplicitShape | CookedHull
}

/** A primitive whose collider the module refused: it collides with nothing, and is drawn all the same. */
interface CookRefusal {
  primitive: number
  mesh: number
  meshPrimitive: number
  /** The module's own error. */
  reason: string
}

/** The stage's counts, its largest tolerance and measured distance, and the refused primitives. */
interface CookReport {
  colliders: number
  instances: number
  unplaced: number
  triangles: number
  hausdorff: number
  tolerance: number
  refused: CookRefusal[]
  /** Soft bodies cooked, and those refused: a node and the cook's reason. */
  softBodies?: number
  softRefused?: { node: number; reason: string }[]
  /** Declared bodies cooked, and those refused: static ground alone. */
  bodies?: number
  bodiesRefused?: { node: number; reason: string }[]
}

/** The whole file. */
export interface CookedPhysics {
  formatVersion: number
  jolt: string
  stage: { name: string; version: number }
  colliders: CookedCollider[]
  instances: CookedInstance[]
  /** Absent from a file cooked before soft bodies were. */
  softBodies?: CookedSoftBody[]
  /** Absent from a file cooked before declared bodies were. */
  bodies?: CookedBody[]
  report: CookReport
}

/** `physics.json` refused, naming why (`PHYSICS_FORMAT`): the same file is refused again
 *  whenever read, until its model is compiled anew (`details.lasting`). */
const refusedCook = (why: string, details: Record<string, unknown> = {}) =>
  new EngineError('PHYSICS_FORMAT', why, { ...details, lasting: true })

/**
 * Reads a `physics.json` body: another format version, or shapes cooked by another build, is
 * refused by name (`PHYSICS_FORMAT`, `details.lasting`), never read as something it is not.
 */
export function readCookedPhysics(file: unknown, jolt = JOLT_COMMIT): CookedPhysics {
  const cooked = file as Partial<CookedPhysics> | null
  if (!cooked || !PHYSICS_FORMAT_VERSIONS.includes(cooked.formatVersion))
    throw refusedCook(
      `physics.json format ${cooked?.formatVersion} is not ${PHYSICS_FORMAT_VERSIONS.join(' or ')}: recompile the model.`,
      { formatVersion: cooked?.formatVersion ?? null },
    )
  if (cooked.jolt !== jolt)
    throw refusedCook(
      `physics.json was cooked with Jolt ${cooked.jolt}, the engine runs ${jolt}: recompile the model.`,
      { jolt: cooked.jolt ?? null },
    )
  if (!Array.isArray(cooked.colliders) || !Array.isArray(cooked.instances))
    throw refusedCook('physics.json lists no colliders or instances.')
  for (const key of ['softBodies', 'bodies'] as const)
    if (cooked[key] !== undefined && !Array.isArray(cooked[key]))
      throw refusedCook(`physics.json ${key} is no list.`)
  return cooked as CookedPhysics
}
