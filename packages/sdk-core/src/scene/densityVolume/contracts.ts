import type { MaterialGraph } from '../../world/material/graph/api.ts'
import { volumeGraphFields } from '../volume/contracts.ts'
import {
  IDENTITY_MATRIX,
  checkMatrix,
  volumeRefusal,
  type VolumeRefusal,
} from '../volume/objectFields.ts'

/**
 * A DENSITY VOLUME (`SceneDensityVolume`): a placed volume whose medium is a sparse
 * volume texture the compiler wrote (`sparseVolumes.bin`, a node of the scene that cites a `.vdb`
 * file), read by the sample in place of the fog's constant box (`../volume/contracts.ts`). Its
 * fields: its place, the frame it plays or the animation that
 * picks it, the streaming bias, whether it pivots at its centroid, the step factors of its march
 * and of its shadows, and the downsample of its lighting.
 */

/** What a vector of three numbers is. */
type Vec3 = readonly [number, number, number]

/** A density volume, as a host declares it. */
export interface SceneDensityVolume {
  /** Its name; unique among the density volumes. */
  id: string
  /** The node of the compiled scene that cites the volume (`TRILLION3D_sparse_volume`). */
  source: number
  /** The folder of the cache whose node `source` is, where several the scene draws from cite a volume
   *  at that node: the first of them that does, by default. */
  cache?: string
  /** Its place: sixteen numbers, column-major, its own space to the world's, metres. The identity
   *  by default. */
  matrix?: readonly number[]
  /** The frame it shows while it does not play (0). */
  frame?: number
  /** The frames a second it plays at (24). */
  frameRate?: number
  /** The first and the last frame it plays between (0 and the volume's last). */
  startFrame?: number
  endFrame?: number
  /** Whether it plays (false), and whether it starts again at its end
   *  (false). */
  playing?: boolean
  looping?: boolean
  /** Added to the mip level it streams at; higher is earlier coarser (0). */
  streamingMipBias?: number
  /** Whether it waits for its tiles instead of showing a coarser mip
   *  (false). */
  blockingRequests?: boolean
  /** Whether its pivot is its centre, else its lowest corner (false). */
  pivotAtCentroid?: boolean
  /** The march's step, in voxels (1); its shadow rays' (2); the bias of its shadows (0.5); the
   *  downsample of its lighting (2). */
  stepFactor?: number
  shadowStepFactor?: number
  shadowBiasFactor?: number
  lightingDownsampleFactor?: number
  /** Whether it casts shadows onto the scene (true), when the setting allows it. */
  castShadow?: boolean
  /** Whether it shows in the scene's main pass (true); off, only its shadow stays. */
  visible?: boolean
  /** Whether it draws black with an alpha of 0 while its shadows, reflections and indirect light stay (false). */
  holdout?: boolean
  /** A graph of the volume domain (`material.graph('volume')`) that gives its extinction
   *  (`subsurfaceColor`), its albedo (`baseColor`) and its emission (`emissive`) at each point of its
   *  march, reading the sparse volume with the sparse volume nodes. A volume with none is not drawn. */
  graph?: MaterialGraph
}

/** A volume with every field set and held to its range. */
export interface ResolvedDensityVolume {
  id: string
  source: number
  cache: string | undefined
  matrix: readonly number[]
  frame: number
  frameRate: number
  startFrame: number
  /** None: the volume's last frame. */
  endFrame: number | undefined
  playing: boolean
  looping: boolean
  streamingMipBias: number
  blockingRequests: boolean
  pivotAtCentroid: boolean
  stepFactor: number
  shadowStepFactor: number
  shadowBiasFactor: number
  lightingDownsampleFactor: number
  castShadow: boolean
  visible: boolean
  holdout: boolean
  /** Its graph, and the graph's version when it was resolved: a write to the graph changes the record. */
  graph?: MaterialGraph
  graphVersion?: number
}

const refuse: VolumeRefusal = volumeRefusal('INVALID_SCENE_DENSITY_VOLUME', 'density volume')

function finite(id: string, name: string, value: unknown, fallback: number, least = -Infinity) {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value) || value < least)
    refuse(id, `${name} expects a finite number${least > -Infinity ? ` of at least ${least}` : ''}`)
  return value
}

function flag(id: string, name: string, value: unknown, fallback: boolean) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') refuse(id, `${name} expects true or false`)
  return value
}

/**
 * The volume `volume` declares with every field set: the defaults where it
 * names none, the identity placement, frames held at or above zero and the end not before the start.
 * @throws EngineError `INVALID_SCENE_DENSITY_VOLUME` naming the field that is not what it
 * expects.
 */
export function resolveDensityVolume(volume: SceneDensityVolume): ResolvedDensityVolume {
  const { id, matrix = IDENTITY_MATRIX } = volume
  if (typeof id !== 'string' || !id) refuse(id, 'id expects a non-empty string')
  if (!Number.isInteger(volume.source) || volume.source < 0)
    refuse(id, 'source expects the index of a node of the scene')
  if (volume.cache !== undefined && typeof volume.cache !== 'string')
    refuse(id, 'cache expects the folder of a cache')
  checkMatrix(refuse, id, matrix)
  const startFrame = finite(id, 'startFrame', volume.startFrame, 0, 0)
  const endFrame =
    volume.endFrame === undefined
      ? undefined
      : finite(id, 'endFrame', volume.endFrame, 0, startFrame)
  return {
    id,
    source: volume.source,
    cache: volume.cache,
    matrix: [...matrix],
    frame: finite(id, 'frame', volume.frame, 0, 0),
    frameRate: finite(id, 'frameRate', volume.frameRate, 24, 0),
    startFrame,
    endFrame,
    playing: flag(id, 'playing', volume.playing, false),
    looping: flag(id, 'looping', volume.looping, false),
    streamingMipBias: finite(id, 'streamingMipBias', volume.streamingMipBias, 0),
    blockingRequests: flag(id, 'blockingRequests', volume.blockingRequests, false),
    pivotAtCentroid: flag(id, 'pivotAtCentroid', volume.pivotAtCentroid, false),
    stepFactor: finite(id, 'stepFactor', volume.stepFactor, 1, Number.MIN_VALUE),
    shadowStepFactor: finite(id, 'shadowStepFactor', volume.shadowStepFactor, 2, Number.MIN_VALUE),
    shadowBiasFactor: finite(id, 'shadowBiasFactor', volume.shadowBiasFactor, 0.5, 0),
    lightingDownsampleFactor: finite(
      id,
      'lightingDownsampleFactor',
      volume.lightingDownsampleFactor,
      2,
      1,
    ),
    castShadow: flag(id, 'castShadow', volume.castShadow, true),
    visible: flag(id, 'visible', volume.visible, true),
    holdout: flag(id, 'holdout', volume.holdout, false),
    ...volumeGraphFields(refuse, id, volume.graph),
  }
}

/** The corners of a volume of `resolution` voxels in its own space: its lowest corner at the origin,
 * or centred on it where it pivots at its centroid.
 * Written into `out`, which a frame may hold. */
export function densityVolumeBounds(
  resolution: Vec3,
  pivotAtCentroid: boolean,
  out: { min: [number, number, number]; max: [number, number, number] } = {
    min: [0, 0, 0],
    max: [0, 0, 0],
  },
): { min: Vec3; max: Vec3 } {
  for (let k = 0; k < 3; k++) {
    const half = resolution[k] * 0.5,
      centre = pivotAtCentroid ? 0 : half
    out.min[k] = centre - half
    out.max[k] = centre + half
  }
  return out
}
