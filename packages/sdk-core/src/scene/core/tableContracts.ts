/**
 * The tables the compiler writes beside the pages (`scene-tables.json`,
 * `packages/asset-compiler-rust/src/compiler/tables.rs`): the node graph, the cameras, the surfaces
 * and the geometry layout of the prepared scene — everything the runtime builds that scene from,
 * said by the cache instead of being read back out of the source file. The source's lamps are not
 * among them: `lights.json` carries them, read once (`sdk-browser/src/lighting/importedLights.ts`).
 *
 * A texture slot names a glTF rank, never a host object: the tables are read by a runtime that
 * has no rendering library, and the rank is what ties a slot to the previews the sidecar bakes.
 */
import { EngineError } from '../../contracts/cache.ts'
import type { TableDocument } from './tableDocuments.ts'
import type { TableMaterial, TableTexture } from './tableSurfaces.ts'
import type { TableAnimation, TableSkin } from './tableMotion.ts'
import type { TableDrawDistance, TableRootParent } from './tableCell.ts'
import type { RagdollAsset } from '../../physics/ragdoll/ragdollAsset.ts'
import { readTableRagdoll } from './tableRagdoll.ts'
import {
  assertTablePartition,
  type TablePartition,
  type TablePartitionRoot,
} from './tablePartition.ts'

/** The name of the file that holds the scene tables. */
export const SCENE_TABLES_FILE = 'scene-tables.json'
/** Version of the product as a whole; each table it carries is versioned in turn. 5 names the
 *  manifest pages the node table needs (`meshPages`, #751), 6 carries the skins and the clips
 *  (#357), 7 lays out the one published document (`document`), not a map of them (#1483), 8
 *  carries no `lights`: `lights.json` is the one reading of a lamp, 9 names the table rank of each
 *  flattened material the world's HLOD actors wear (`hlodMaterials`), 10 adds to the partition's root
 *  the box around what its cells hold (`TablePartitionRoot.content`), 11 the ragdoll fitted to the
 *  model's skin (`ragdoll`), 12 a clip's events and, for one of events alone, its length
 *  (`TableAnimation.events`, `TableAnimation.length`). */
const SCENE_TABLES_VERSION = 12
/** The versions before it, read too: nothing else changed. A model 11 wrote has clips with no
 *  event, one 10 wrote no ragdoll, one 9 wrote keeps the box around its cells' bounds, until it is
 *  compiled again. */
const SCENE_TABLES_READ = [SCENE_TABLES_VERSION, 11, 10, 9] as const
/** The first version that always names the ragdoll fitted to the model's skin (`ragdoll`). */
const SCENE_TABLES_RAGDOLL = 11
/** The version whose partition root names no box of what its cells hold. */
const SCENE_TABLES_UNBOXED = 9
/** The version of the node table this runtime reads: every node but those a cell places, with its
 *  local pose, whether it is visible and the skin it bends its mesh by. 6 names no light, 7 says
 *  which animated node a cell draws (`streamed`) and which node plays a track of the scene's
 *  animation banks (`bank`). */
const NODE_TABLE_VERSION = 7
/** The version of the material table this runtime reads: 6 names an entry's responsiveness level
 *  (`responsive`, above `off` only), where 4 wrote `responsive: true` and 5 a
 *  `temporalAntialiasing` number. */
const MATERIAL_TABLE_VERSION = 6
/** The version of the geometry layout this runtime reads. */
const GEOMETRY_TABLE_VERSION = 1

/**
 * One node of the scene graph, at its glTF rank: its children, the mesh and the camera it carries,
 * and its LOCAL pose exactly as declared — a matrix, or any of translation, rotation and scale,
 * each `null` when silent. Several nodes naming one mesh is what instancing is here.
 */
export interface TableNode {
  /** Original u32 source rank as eight lowercase hexadecimal digits: fixed-width through partition renumbering. */
  sourceNode?: string
  /** The node's name. */
  name: string
  /** Its children, in order. */
  children: readonly number[]
  /** The mesh it draws. */
  mesh: number | null
  /** The camera it carries. */
  camera: number | null
  /** The skin its mesh bends by, a rank of `skins`. */
  skin: number | null
  /** Morph weights that override its mesh's; `null` when silent. */
  weights: readonly number[] | null
  /** Its local matrix, column-major. */
  matrix: readonly number[] | null
  /** Where it stands. */
  translation: readonly number[] | null
  /** How it is turned, as a quaternion. */
  rotation: readonly number[] | null
  /** How it is stretched. */
  scale: readonly number[] | null
  /** `false` when it declares itself hidden (`KHR_node_visibility`): it and the nodes under it
   *  are not drawn until a page shows it. */
  visible: boolean
  /** An animated node — skinned, morphed or moved by a clip — that streams: its mesh is drawn only
   *  by a row of the cell that holds it, while that cell is placed (`CellNode.source`), its own
   *  host mesh that row's animation source. */
  streamed?: true
  /** A static object with nodes under it whose mesh streams: the core keeps it as their frame, its
   *  mesh left out, and a row of the cell that holds it draws that mesh while the cell is placed
   *  (`CellNode` `{parent, mesh}`); its collider is made and let go of with that cell. Left out
   *  otherwise, as an older runtime, which streams the collider by distance alone, reads it. */
  meshStreams?: true
  /** An instanced skinned node loaded with the scene: the item of the scene's animation banks its
   *  mesh plays (`./animationBanks.ts`); the node hangs under its skin's frame at no pose. */
  bank?: number
  /** The distances its mesh is drawn at, left out for a node that names none
   *  (`CellNode.drawDistance`). */
  drawDistance?: TableDrawDistance
  /** Its mesh is drawn by a view's primed depth (`farField` of the job's object settings); left
   *  out otherwise. */
  farField?: true
  /** An instance of an assembly: per primitive of its mesh, the group that replaces its root,
   *  `null` for a primitive none replaces (`CellNode.rootParents`); left out otherwise. */
  rootParents?: readonly (TableRootParent | null)[]
}
/** A camera as the glTF file declares it, each silent field `null`. */
export interface TableCamera {
  /** Its name. */
  name: string
  /** Its projection. */
  type: 'perspective' | 'orthographic'
  /** Vertical field of view of a perspective camera, in radians. */
  yfov: number | null
  /** Width over height of a perspective camera. */
  aspectRatio: number | null
  /** Half width of an orthographic camera. */
  xmag: number | null
  /** Half height of an orthographic camera. */
  ymag: number | null
  /** Nearest distance drawn. */
  znear: number | null
  /** Farthest distance drawn. */
  zfar: number | null
}
/** The tables a compiled model carries. */
export interface PreparedSceneTables {
  /** Product version. */
  version: number
  /** Node table version. */
  nodeTableVersion: number
  /** Material table version. */
  materialTableVersion: number
  /** Geometry layout version. */
  geometryTableVersion: number
  /** The scene the host opens, and the nodes at its top. */
  scene: { name: string; nodes: readonly number[] }
  /** Every node the cells do not place, at its rank in this table. */
  nodes: TableNode[]
  /** The cells that place the other nodes, read by distance; `null` when the scene has none. */
  partition: TablePartition | null
  /** The slots of the manifest's mesh pages the meshes of `nodes` lie in: what a runtime that
   *  holds the manifest by the view reads at open, the cells naming the rest (#751). */
  meshPages: readonly string[]
  /** The cameras the nodes carry. */
  cameras: TableCamera[]
  /** The skins the nodes' meshes bend by. */
  skins: TableSkin[]
  /** The clips the file plays. */
  animations: TableAnimation[]
  /** The surfaces. */
  materials: TableMaterial[]
  /** The textures. */
  textures: TableTexture[]
  /** The geometry layout of the published scene file (`source.gltf`). */
  document: TableDocument
  /** Per HLOD actor above HLOD 0, by the rank its world clusters name, the rank in `materials` of
   *  the flattened material it wears (`hlod/flatten`). */
  hlodMaterials: readonly number[]
  /** The ragdoll fitted to the model's skin (`tableRagdoll.ts`); `null` for a model with no skin or
   *  body worth one, a job that asked for none, or tables written before it. */
  ragdoll: RagdollAsset | null
}

/** The tables as `scene-tables.json` carries them: of the partition, only its root
 *  (`tablePartition`), whose pages the runtime reads as its view reaches them. */
export type SceneTablesFile = Omit<PreparedSceneTables, 'partition'> & {
  partition: TablePartitionRoot | null
}

/**
 * The tables, or a named refusal. An unknown version is never guessed at: a product written by
 * another compiler, or before a table changed shape, cannot be built into a scene, and reading it
 * half way would turn a format change into a wrong image.
 */
export function assertSceneTables(value: unknown): SceneTablesFile {
  const tables = value as SceneTablesFile | null
  if (!tables || typeof tables !== 'object' || Array.isArray(tables))
    throw new EngineError('INVALID_SCENE_TABLES', 'scene tables are not a JSON object', {})
  for (const [field, ...read] of [
    ['version', ...SCENE_TABLES_READ],
    ['nodeTableVersion', NODE_TABLE_VERSION],
    ['materialTableVersion', MATERIAL_TABLE_VERSION],
    ['geometryTableVersion', GEOMETRY_TABLE_VERSION],
  ] as const)
    if (!(read as readonly unknown[]).includes(tables[field]))
      throw new EngineError(
        'UNSUPPORTED_SCENE_TABLES',
        `scene tables ${field} ${String(tables[field])} is not the ${read.join(' or ')} this runtime reads: ` +
          `the cache was written by another compiler — recompile it with this one ` +
          `(pnpm run build:native, then trillion3d-compiler <source> <cache> …)`,
        { [field]: tables[field] ?? null },
      )
  const tabled = [
    'nodes',
    'meshPages',
    'cameras',
    'skins',
    'animations',
    'materials',
    'textures',
    'hlodMaterials',
  ] as const
  const missing = tabled.filter((field) => !Array.isArray(tables[field]))
  const laidOut = !!tables.document && typeof tables.document === 'object'
  // Tables from version 11 on always name the ragdoll, `null` for none; older ones never do.
  const named = tables.version >= SCENE_TABLES_RAGDOLL,
    ragdolled = !named || 'ragdoll' in tables
  if (missing.length || !tables.scene || !laidOut || !ragdolled)
    throw new EngineError('INVALID_SCENE_TABLES', 'scene tables miss a table', {
      missing: [
        ...missing,
        ...(tables.scene ? [] : ['scene']),
        ...(laidOut ? [] : ['document']),
        ...(ragdolled ? [] : ['ragdoll']),
      ],
    })
  tables.ragdoll = readTableRagdoll(named ? tables.ragdoll : null)
  tables.partition = assertTablePartition(tables.partition)
  if (tables.partition && tables.version !== SCENE_TABLES_UNBOXED && !tables.partition.content)
    throw new EngineError(
      'INVALID_SCENE_TABLES',
      'scene tables miss the box of what their cells hold',
      {},
    )
  return tables
}
