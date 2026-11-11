/**
 * What moves in the prepared scene, as the scene tables carry it
 * (`packages/asset-compiler-rust/src/compiler/tables/motion.rs`): the skins meshes bend by and the
 * animation clips the file plays, every number written out, so the runtime builds its skeletons
 * and clips without reading the scene's binary.
 */
import type { ClipEvent, Track, TrackKind } from '../../world/animation/clip.ts'

/** A skin: the nodes that are its joints, the root of its skeleton, and each joint's inverse bind
 *  matrix, sixteen numbers column-major, `null` for identities. */
export interface TableSkin {
  /** Its name. */
  name: string
  /** Its joints, as node ranks; a vertex's joint index is a rank in this list. */
  joints: readonly number[]
  /** The root of its skeleton, when the file names one. */
  skeleton: number | null
  /** Sixteen numbers a joint: what takes the mesh from its bind pose into the joint's frame. */
  inverseBindMatrices: readonly number[] | null
}

/** One channel of a clip: the node it moves, what it drives and its keys. */
export interface TableChannel {
  /** The node it moves, as a rank of the node table. */
  node: number
  /** What it drives: the node's pose parts, or its mesh's morph weights. */
  path: 'translation' | 'rotation' | 'scale' | 'weights'
  /** How the value goes from one key to the next. */
  interpolation: 'LINEAR' | 'STEP' | 'CUBICSPLINE'
  /** When each key happens, in seconds. */
  times: readonly number[]
  /** The value at each key; a cubic spline's is in-tangent, value, out-tangent. */
  values: readonly number[]
}

/** A clip of the file: its name, its channels and its events. */
export interface TableAnimation {
  /** Its name. */
  name: string
  /** Its channels. */
  channels: readonly TableChannel[]
  /** Its events by time, as its animation's `extras.events` lays them
   *  (`compiler/tables/motion/events.rs`); only a clip that has one carries the list. */
  events?: readonly ClipEvent[]
  /** How long it lasts, in seconds, for a clip whose file holds a channel that keeps its length
   *  alone (`extras.clipLength`, a clip of events the engine's glTF export wrote): the compiler
   *  keeps that channel's last key as the length and writes no channel of it; none else, the
   *  clip as long as its channels' last key. */
  length?: number
}

/** What each path of a channel drives on the node it moves: the field a track names
 *  (`node.field`), the kind of track it makes, and the numbers a key holds — none for the weights,
 *  as many as the targets of the node's mesh. The one table the loader (`prepared/motion.ts`) and
 *  the glTF export (`session/saved/gltf/animationTargets.ts`) read. */
export const CHANNEL_PATHS = {
  translation: { field: 'position', kind: 'vector', width: 3 },
  rotation: { field: 'quaternion', kind: 'quaternion', width: 4 },
  scale: { field: 'scale', kind: 'vector', width: 3 },
  weights: { field: 'morphTargetInfluences', kind: 'weights', width: null },
} as const satisfies Record<
  TableChannel['path'],
  { field: string; kind: TrackKind; width: number | null }
>

/** The engine's interpolation (`Track.interpolation`) of each glTF's: the loader's reading and
 *  the export's, inverted. */
export const CHANNEL_INTERPOLATIONS = {
  LINEAR: 'linear',
  STEP: 'step',
  CUBICSPLINE: 'cubic',
} as const satisfies Record<TableChannel['interpolation'], NonNullable<Track['interpolation']>>
